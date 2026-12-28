// A tenant on STANDARD at 49 a month with an add-on, whose plan changes on 1
// December 2026: a retirement moves them onto a replacement, or a change they
// scheduled comes due. The run that makes it comes on the 16th, and on the 15th
// they booked an add-on, or ended theirs at once. They pay what they would have
// paid had the run come on the day, and get back of an add-on what it still
// cost, once.
//
// The routes, the runs, the account and the end of a booking are the platform's
// own; the stores are kept in memory. December has 31 days, and 17 of them are
// left at nine o'clock on the 15th.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { DECEMBER, JANUARY, NOVEMBER } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { invoiceAt } from './helpers/charge-journal.js';
import { ADD_ONS, addOn, credits } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const at = (moment) => new Date(`${moment}:00.000Z`);
const ON_THE_DAY = at('2026-12-01T00:15');
const TWO_WEEKS_LATE = at('2026-12-16T00:15');
const THE_FIFTEENTH = at('2026-12-15T09:00');
const THE_TWENTIETH = at('2026-12-20T09:00');
const AT_NEW_YEAR = at('2026-12-31T00:15');
const MONTHS = [NOVEMBER, DECEMBER, JANUARY];

/** 15 a month. */
const { dms: DMS, dmsPlus: DMS_WITH_STORAGE } = ADD_ONS;
/** 25 a month, and holds everything DMS does. */
const PLUS = addOn('bv-plus', 'Plus', ['DMS', 'PLUS'], 25);
/** 15 a month, held whole only by a plan with DMS and Planner together. */
const OFFICE = addOn('bv-office', 'Office', ['DMS', 'CALENDAR'], 15);
const PLANNER = addOn('bv-planner', 'Planner', ['CALENDAR', 'PLAN'], 10);

const retiredOnto = (version) => (tenant) =>
    tenant.tellsOfTheRetirement('pv-standard', version, DECEMBER);
const scheduled = (plan, version) => (tenant) =>
    tenant.schedule({ plan, names: version, at: DECEMBER });

const DUE = {
    'a move onto 52 with DMS': retiredOnto('pv-standard-5'),
    'a move onto 52 without DMS': retiredOnto('pv-standard-3'),
    'a move onto BUSINESS at 99 with DMS': retiredOnto('pv-business'),
    'a change to 52 with DMS': scheduled('STANDARD', 'pv-standard-5'),
    'a change to 52 without DMS': scheduled('STANDARD', 'pv-standard-3'),
    'a change to BUSINESS at 99 with DMS': scheduled('BUSINESS', 'pv-business'),
};

const runs = async (tenant, now) => {
    tenant.at(now);
    await tenant.runsTheMoves(now);
    await tenant.run(now);
};

/**
 * That tenant with `addOns`, whose `due` is made by the run at `madeAt`, and who
 * does `acts` on the 15th; renewed each month after the runs of its first day.
 */
async function aTenant(t, { due, addOns = [DMS], acts = async () => {}, madeAt }) {
    const tenant = await aTenantChangingItsPlan(t, {
        addOns,
        heals: true,
        alsoSold: [PLUS, OFFICE, PLANNER],
    });
    tenant.at(at('2026-11-16T09:00'));
    await DUE[due](tenant);
    const isLate = madeAt > THE_FIFTEENTH;
    if (!isLate) await runs(tenant, madeAt);
    tenant.at(at('2026-12-01T03:00'));
    await tenant.account.renew(new Date());
    tenant.at(THE_FIFTEENTH);
    await acts(tenant);
    if (isLate) await runs(tenant, madeAt);
    return tenant;
}

const books = (version) => (tenant) => tenant.book(version);
const endsDmsAtOnce = (tenant) =>
    endsAtOnceUnder(tenant, { featureKey: 'DMS', endsAddOn: true, from: DECEMBER }).endsIt();
const bookingOf = ({ account }, version) =>
    account.bookings.find((one) => one.bundleVersionId === version.id);

for (const [due, months] of [
    ['a move onto 52 with DMS', [64, 65.71, 77]],
    ['a move onto 52 without DMS', [64, 72.48, 77]],
    ['a move onto BUSINESS at 99 with DMS', [64, 112.71, 124]],
    ['a change to 52 with DMS', [64, 65.71, 77]],
    ['a change to 52 without DMS', [64, 72.48, 77]],
    ['a change to BUSINESS at 99 with DMS', [64, 112.71, 124]],
]) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    describe(`Plus, which holds DMS, booked after the date of ${due}`, () => {
        for (const [when, madeAt] of [
            ['on the day', ON_THE_DAY],
            ['two weeks late', TWO_WEEKS_LATE],
        ]) {
            test(`costs what it does on the day: made ${when}`, async (t) => {
                const tenant = await aTenant(t, { due, acts: books(PLUS), madeAt });

                assert.deepEqual(await tenant.chargedBy(MONTHS), months);
                const endsOn = due.includes('without') ? THE_FIFTEENTH : DECEMBER;
                assert.deepEqual(bookingOf(tenant, DMS).canceledEffectiveAt, endsOn);
                assert.equal(bookingOf(tenant, PLUS).canceledAt, null);
            });
        }
    });
}

for (const due of ['a move onto 52 with DMS', 'a change to 52 with DMS']) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    describe(`an add-on that ${due} holds only with one booked after its date`, () => {
        for (const [when, madeAt] of [
            ['on the day', ON_THE_DAY],
            ['two weeks late', TWO_WEEKS_LATE],
        ]) {
            test(`ends as that one is booked: made ${when}`, async (t) => {
                const tenant = await aTenant(t, {
                    due,
                    addOns: [OFFICE],
                    acts: books(PLANNER),
                    madeAt,
                });

                // 52, Office to the 15th at 6.77 and Planner from then at 5.48.
                assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 64.25, 62]);
                assert.deepEqual(bookingOf(tenant, OFFICE).canceledEffectiveAt, THE_FIFTEENTH);
            });
        }
    });
}

for (const due of ['a move onto 52 with DMS', 'a change to 52 with DMS']) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    describe(`add-ons booked after the date of ${due}`, () => {
        test('count each from its own booking: one is held whole with the next', async (t) => {
            const booksBoth = async (tenant) => {
                await tenant.book(OFFICE);
                tenant.at(THE_TWENTIETH);
                await tenant.book(PLANNER);
            };
            const late = await aTenant(t, {
                due,
                addOns: [],
                acts: booksBoth,
                madeAt: AT_NEW_YEAR,
            });

            assert.deepEqual(bookingOf(late, OFFICE).canceledEffectiveAt, THE_TWENTIETH);
            // Office for 5 of 31 days at 2.42, Planner for 12 at 3.87.
            assert.deepEqual(await late.chargedBy(MONTHS), [49, 58.29, 62]);
        });

        test('end none where one was cancelled since, which is gone on a day of its own', async (t) => {
            const cancelsAgain = async (tenant) => {
                await tenant.book(PLANNER);
                await tenant.endsAddOn(PLANNER);
            };
            const late = await aTenant(t, {
                due,
                addOns: [OFFICE],
                acts: cancelsAgain,
                madeAt: TWO_WEEKS_LATE,
            });

            assert.equal(bookingOf(late, OFFICE).canceledAt, null);
            assert.equal(late.account.subscription.planVersion.id, 'pv-standard-5');
        });

        for (const [what, version, endsAt] of [
            ['end where the plan holds them, as they were booked', DMS, THE_FIFTEENTH],
            ['run on where they add to a quota', DMS_WITH_STORAGE, null],
        ]) {
            test(what, async (t) => {
                const late = await aTenant(t, {
                    due,
                    addOns: [],
                    acts: books(version),
                    madeAt: TWO_WEEKS_LATE,
                });

                assert.equal(late.account.subscription.planVersion.id, 'pv-standard-5');
                assert.deepEqual(bookingOf(late, version).canceledEffectiveAt, endsAt);
            });
        }
    });
}

// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
test('the contract of a late change names an add-on for the days it ran, and when it ended', async (t) => {
    const tenant = await aTenant(t, {
        due: 'a change to 52 with DMS',
        addOns: [OFFICE],
        acts: books(PLANNER),
        madeAt: TWO_WEEKS_LATE,
    });

    const { lineItems, priceSnapshot } = await tenant.contractAt(new Date());
    const { id } = bookingOf(tenant, OFFICE);
    assert.deepEqual(
        lineItems.map(({ sourceKey, priceNet }) => [sourceKey, priceNet]),
        [
            ['STANDARD', 52],
            ['OFFICE', 15],
            ['PLANNER', 10],
            [`covered-add-on:${id}:${THE_FIFTEENTH.toISOString()}`, 0],
        ],
    );
    // The totals state every line, Office's among them; the account charges it to the 15th.
    assert.equal(priceSnapshot.totalNet, 77);
    assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 64.25, 62]);
});

for (const due of ['a move onto 52 with DMS', 'a change to 52 with DMS']) {
    // @requirement SC-SUB-061 — A retirement's move ends, on its date, the add-ons the replacement includes
    // @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    test(`an add-on ended as of a later booking is credited as of then, not on the invoice of ${due}`, async (t) => {
        const tenant = await aTenant(t, {
            due,
            addOns: [OFFICE],
            acts: books(PLANNER),
            madeAt: TWO_WEEKS_LATE,
        });

        const contract = await tenant.contractAt(new Date());
        assert.deepEqual(invoiceAt(tenant.account, contract, THE_FIFTEENTH), {
            charges: [['credit', 'bundle', -8.23]],
            totalNet: -8.23,
        });
    });
}

for (const [due, month] of [
    ['a move onto 52 with DMS', 52],
    ['a move onto BUSINESS at 99 with DMS', 99],
]) {
    // @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
    describe(`DMS ended at once after the date of ${due}, which includes it`, () => {
        test('is credited no more than it cost', async (t) => {
            const tenant = await aTenant(t, { due, acts: endsDmsAtOnce, madeAt: TWO_WEEKS_LATE });

            assert.deepEqual(await tenant.chargedBy(MONTHS), [64, month, month]);
            assert.deepEqual(bookingOf(tenant, DMS).canceledEffectiveAt, DECEMBER);
        });
    });
}

// @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
describe('a period of DMS credited in part at the first of two ends', () => {
    test('gets the rest of what it cost at the second, and nothing from the runs after', async (t) => {
        const tenant = await aTenant(t, {
            due: 'a move onto 52 with DMS',
            acts: endsDmsAtOnce,
            madeAt: TWO_WEEKS_LATE,
        });
        const { id } = bookingOf(tenant, DMS);
        const credited = [
            [id, -8.23],
            [id, -6.77],
        ];

        assert.deepEqual(credits(tenant.account), credited);
        await runs(tenant, at('2026-12-17T00:15'));
        await tenant.account.charge(new Date());
        assert.deepEqual(credits(tenant.account), credited);
    });
});
