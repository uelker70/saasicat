// A contract names each discount on its own line, and one written by an earlier
// version names them all in one. The account of both asks the same: which line
// a discount stands on says what the customer reads, not what they pay. Nor
// does it change what they pay that the same discounts are agreed once more, in
// an offer concluded while the subscription runs.
//
// STANDARD at 49 a month and 490 a year, DMS at 15 and 150, Calendar at 10 and
// 100, from 1 November 2026, charged until the period that begins on 1 April.
// What each case asks is written out beside it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';

import { anAccount, utc } from './helpers/charge-journal.js';
import {
    CALENDAR,
    DMS,
    asOneLine,
    freeAddOns,
    offeredLines,
    planAt,
} from './helpers/offered-discounts.js';

const NOVEMBER = utc('2026-11-01');
const HALF = utc('2026-11-16');
const DECEMBER = utc('2026-12-01');
const JANUARY = utc('2027-01-01');
const LATER_MONTHS = ['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01'];

const FORMS = {
    'one line': asOneLine,
    'a line each': (lines) => lines,
};

/** The subscription charged for November under a contract of `lines`, its add-ons booked. */
async function novemberCharged(lines) {
    const month = { startedAt: NOVEMBER, currentPeriodStart: NOVEMBER, currentPeriodEnd: DECEMBER };
    const account = anAccount({ subscription: month });
    for (const { kind, sourceVersionId } of lines) {
        if (kind !== 'bundle') continue;
        account.book({ bundleVersionId: sourceVersionId, ...month, createdAt: NOVEMBER });
    }
    await account.contract({ effectiveFrom: NOVEMBER, lineItems: lines });
    await account.charge(NOVEMBER);
    return account;
}

async function changedTo(account, at, lineItems) {
    await account.supersede(at);
    await account.contract({ effectiveFrom: at, lineItems });
    await account.charge(at);
}

async function untilApril(account) {
    for (const day of LATER_MONTHS) await account.renew(utc(day));
}

const withoutDiscounts = (lines) => lines.filter(({ kind }) => kind !== 'discount');
/** `lines` of a plan by the year, its add-ons by the year as well where `follow` says so. */
const byTheYear = (lines, follow) =>
    lines.map((line) => {
        if (line.kind === 'bundle' && !follow) return line;
        const priceNet = { STANDARD: 490, DMS: 150, CALENDAR: 100 }[line.sourceKey];
        return { ...line, priceNet, billingCycle: 'yearly' };
    });

/** The plan turns yearly in December, and its add-ons with it where they `follow`. */
async function turnsYearly(account, lines, { follow = false } = {}) {
    if (follow) for (const booking of account.bookings) booking.billingCycle = null;
    account.subscription.billingCycle = 'YEARLY';
    await account.supersede(DECEMBER);
    await account.contract({
        effectiveFrom: DECEMBER,
        lineItems: byTheYear(withoutDiscounts(lines), follow),
    });
    account.roll(DECEMBER, utc('2027-12-01'));
    await untilApril(account);
}

/** What the same offer agrees, concluded once more in the middle of November. */
const agreedAgain = (account, lines) => changedTo(account, HALF, lines);

const EVENTS = {
    'the subscription runs on': untilApril,
    'the same offer is concluded again': async (account, lines) => {
        await agreedAgain(account, lines);
        await untilApril(account);
    },
    'DMS ends in November and is booked again for January': async (account) => {
        const dms = account.bookings.find(({ bundleVersionId }) => bundleVersionId === DMS.id);
        if (dms) Object.assign(dms, { canceledAt: HALF, canceledEffectiveAt: DECEMBER });
        await account.renew(DECEMBER);
        if (dms) {
            account.book({
                bundleVersionId: DMS.id,
                startedAt: JANUARY,
                currentPeriodStart: JANUARY,
                currentPeriodEnd: utc('2027-02-01'),
                createdAt: JANUARY,
            });
        }
        for (const day of LATER_MONTHS.slice(1)) await account.renew(utc(day));
    },
    'the plan turns yearly beside the months of its add-ons': turnsYearly,
    'the plan turns yearly and its add-ons with it': (account, lines) =>
        turnsYearly(account, lines, { follow: true }),
    'the same offer is concluded again, and then the plan turns yearly': async (account, lines) => {
        await agreedAgain(account, lines);
        await turnsYearly(account, lines);
    },
    'everything ends at once in the middle of November': async (account) => {
        account.toldOfWithdrawal({
            id: 'fw-1',
            featureKey: 'EXPORT',
            effectiveFrom: HALF,
            liftedFrom: null,
            liftedAt: null,
        });
        account.endAtOnce(HALF);
        const { id, tenantId } = await account.contracts.findActiveByTenantId('t1', HALF);
        await account.contracts.terminate(id, { tenantId, effectiveUntil: HALF });
        await account.charge(HALF);
    },
};
const [RUNS_ON, AGAIN, BOOKED_AGAIN, YEARLY, ALL_YEARLY, AGAIN_YEARLY, ENDED] = Object.keys(EVENTS);

// Twenty off the plan, or an add-on for nothing, for three months; ten per cent
// off the plan for two. Six months of the plan and DMS cost 384, of Calendar 60.
const OFFERS = [
    {
        what: 'the plan',
        given: { addOns: [DMS], promotions: [planAt(29)] },
        // The year takes the two months left, 40, at once.
        asks: {
            [RUNS_ON]: 324,
            [BOOKED_AGAIN]: 309,
            [YEARLY]: 569,
            [ALL_YEARLY]: 644,
            [ENDED]: 22,
        },
    },
    {
        what: 'an add-on',
        given: { addOns: [DMS], promotions: [freeAddOns(['DMS'])] },
        // The year of DMS takes the two months left, 30; the plan's never does.
        asks: {
            [RUNS_ON]: 339,
            [BOOKED_AGAIN]: 339,
            [YEARLY]: 584,
            [ALL_YEARLY]: 659,
            [ENDED]: 24.5,
        },
    },
    {
        what: 'both',
        given: { addOns: [DMS], promotions: [planAt(29), freeAddOns(['DMS'])] },
        asks: {
            [RUNS_ON]: 279,
            [BOOKED_AGAIN]: 279,
            [YEARLY]: 524,
            [ALL_YEARLY]: 599,
            [ENDED]: 14.5,
        },
    },
    {
        what: 'the plan by a code, and an add-on',
        given: { addOns: [DMS], promotions: [freeAddOns(['DMS'])], withCode: true },
        // The code takes 4.90 in November and December.
        asks: {
            [RUNS_ON]: 329.2,
            [BOOKED_AGAIN]: 329.2,
            [YEARLY]: 574.2,
            [ALL_YEARLY]: 649.2,
            [ENDED]: 22.05,
        },
    },
    {
        what: 'two add-ons by one promotion',
        given: { addOns: [DMS, CALENDAR], promotions: [freeAddOns(['DMS', 'CALENDAR'])] },
        asks: {
            [RUNS_ON]: 369,
            [BOOKED_AGAIN]: 369,
            [YEARLY]: 614,
            [ALL_YEARLY]: 739,
            [ENDED]: 24.5,
        },
    },
    {
        what: 'the plan by a promotion and a code, and two add-ons',
        given: {
            addOns: [DMS, CALENDAR],
            promotions: [planAt(29), freeAddOns(['DMS', 'CALENDAR'])],
            withCode: true,
        },
        // Ten per cent of the 29 left: 2.90 in November and December.
        asks: {
            [RUNS_ON]: 303.2,
            [BOOKED_AGAIN]: 303.2,
            [YEARLY]: 548.2,
            [ALL_YEARLY]: 673.2,
            [ENDED]: 13.05,
        },
    },
];

const asks = ({ ledger }) =>
    ledger.rows.reduce((cents, { amountNet }) => cents + toCents(amountNet), 0) / 100;
/** What was taken off, when and off what, without the line it stands on. */
const takenOff = ({ ledger }) =>
    ledger.rows
        .filter(({ source }) => source === 'discount')
        .map(({ periodStart, origin, sourceRef, amountNet }) => {
            const [, booking = 'plan'] = sourceRef.split('@');
            return `${periodStart.toISOString().slice(0, 10)} ${booking} ${origin} ${amountNet}`;
        })
        .sort();

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
// @requirement SC-PRIC-132 — A discount keeps to its rhythm, and what is left of it stays with what it is on
// @requirement SC-PRIC-135 — An offer, its contract and its invoices name a discount for each thing it is on
for (const { what, given, asks: amounts } of OFFERS) {
    describe(`a discount on ${what}`, () => {
        const expected = {
            ...amounts,
            [AGAIN]: amounts[RUNS_ON],
            [AGAIN_YEARLY]: amounts[YEARLY],
        };
        for (const [event, happens] of Object.entries(EVENTS)) {
            test(`${event}: ${expected[event]}, agreed in one line or in several`, async () => {
                const lines = await offeredLines(given);
                const taken = [];
                for (const form of Object.values(FORMS)) {
                    const account = await novemberCharged(form(lines));
                    await happens(account, lines);
                    assert.equal(asks(account), expected[event]);
                    const entries = account.entries();
                    await account.charge(account.ledger.rows.at(-1).bookedAt);
                    assert.deepEqual(account.entries(), entries, 'a second run writes nothing');
                    taken.push(takenOff(account));
                }
                assert.deepEqual(taken[0], taken[1]);
            });
        }
    });
}

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
test('a discount on an add-on nobody books takes nothing, not even off a year of the plan', async () => {
    const lines = await offeredLines({ addOns: [DMS], promotions: [freeAddOns(['DMS'])] });
    for (const form of Object.values(FORMS)) {
        const account = await novemberCharged(form(lines));
        account.ledger.rows.splice(0);
        account.bookings.splice(0);
        await account.charge(NOVEMBER);
        await turnsYearly(account, lines);
        assert.deepEqual(takenOff(account), []);
        assert.equal(asks(account), 539);
    }
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
test('agreed again after its agreement ended, a discount on an add-on runs anew', async () => {
    const lines = await offeredLines({ addOns: [DMS], promotions: [freeAddOns(['DMS'])] });
    for (const form of Object.values(FORMS)) {
        const account = await novemberCharged(form(lines));
        const { id, tenantId } = await account.contracts.findActiveByTenantId('t1', NOVEMBER);
        await account.contracts.terminate(id, { tenantId, effectiveUntil: DECEMBER });
        await account.contract({ effectiveFrom: DECEMBER, lineItems: lines });
        await untilApril(account);
        // November of the first agreement, and three months of the second.
        assert.deepEqual(
            takenOff(account).map((entry) => entry.slice(0, 10)),
            ['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01'],
        );
    }
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
test('agreed again on the day everything ended at once, a discount on an add-on takes its first month', async () => {
    const promotions = [planAt(29), freeAddOns(['DMS'])];
    const lines = await offeredLines({ addOns: [DMS], promotions });
    for (const form of Object.values(FORMS)) {
        const account = await novemberCharged(form(lines));
        await EVENTS[ENDED](account);
        account.endAtOnce(HALF, 'booking-1');
        const window = { currentPeriodStart: HALF, currentPeriodEnd: utc('2026-12-16') };
        Object.assign(account.subscription, {
            ...window,
            status: 'ACTIVE',
            canceledAt: null,
            canceledEffectiveAt: null,
            billingAnchorDay: 16,
        });
        account.book({ bundleVersionId: DMS.id, startedAt: HALF, createdAt: HALF, ...window });
        await account.contract({ effectiveFrom: HALF, lineItems: form(lines) });
        await account.charge(HALF);
        assert.deepEqual(
            takenOff(account).filter((entry) => entry.startsWith('2026-11-16')),
            ['2026-11-16 booking-2 bundleBooking -15', '2026-11-16 plan planChange -20'],
        );
    }
});

/** Twenty off the plan for three months, by itself or beside a code of ten per cent for two. */
const promotionOnThePlan = (withCode, fields) =>
    offeredLines({ addOns: [DMS], promotions: [planAt(29, fields)], withCode });
/** `lines` with the code renamed. */
const underAnotherCode = (lines, code) =>
    lines.map((line) => {
        const { promoCodeSnapshot, ...metadata } = line.metadata ?? {};
        if (!promoCodeSnapshot) return line;
        const renamed = { ...metadata, promoCodeSnapshot: { ...promoCodeSnapshot, code } };
        return { ...line, sourceKey: code, metadata: renamed };
    });
/** What came off the plan or an add-on in each month, in cents, from November on. */
const byTheMonth = ({ ledger }, on = 'plan') =>
    ['2026-11-01', ...LATER_MONTHS].map((day) =>
        ledger.rows
            .filter(
                ({ source, periodStart }) => source === 'discount' && +periodStart === +utc(day),
            )
            .filter(({ sourceRef }) => (sourceRef.split('@')[1] ?? 'plan') === on)
            .reduce((cents, { amountNet }) => cents - toCents(amountNet), 0),
    );

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
describe('a promotion agreed once beside a promo code and once without it', () => {
    const PROMOTION = { withCode: false };
    const BESIDE_CODE = { withCode: true };
    const ANOTHER_CODE = { withCode: true, code: 'OTHER' };
    // Twenty a month until January; the code takes 2.90 off two months from the
    // one it is first charged beside.
    const cases = [
        {
            what: 'with the code, then without',
            agrees: [PROMOTION, BESIDE_CODE].reverse(),
            months: [2290, 2290, 2000, 0, 0, 0],
        },
        {
            what: 'without the code, then with it',
            agrees: [PROMOTION, BESIDE_CODE],
            months: [2000, 2290, 2290, 0, 0, 0],
        },
        {
            what: 'beside one code, then beside another',
            agrees: [BESIDE_CODE, ANOTHER_CODE],
            months: [2290, 2580, 2290, 0, 0, 0],
        },
        {
            what: 'with the code, without it and with it again',
            agrees: [BESIDE_CODE, PROMOTION, BESIDE_CODE],
            months: [2290, 2290, 2000, 0, 0, 0],
        },
        {
            what: 'with the code in the last month of the promotion',
            agrees: [PROMOTION, BESIDE_CODE],
            at: ['2027-01-16'],
            months: [2000, 2000, 2000, 290, 290, 0],
        },
        {
            what: 'with the code once the promotion is over',
            agrees: [PROMOTION, BESIDE_CODE],
            at: ['2027-02-16'],
            months: [2000, 2000, 2000, 0, 290, 290],
        },
        {
            what: 'another promotion, without the code',
            agrees: [BESIDE_CODE, { withCode: false, fields: { id: 'winter' } }],
            // Both come off, for three months each.
            months: [2290, 4290, 4000, 2000, 0, 0],
        },
    ];
    for (const { what, agrees, at = ['2026-11-16', '2026-11-20'], months } of cases) {
        test(`${what}: ${months.map((cents) => cents / 100).join(', ')} off the plan`, async () => {
            const offers = [];
            for (const { withCode, code, fields } of agrees) {
                const lines = await promotionOnThePlan(withCode, fields);
                offers.push(code ? underAnotherCode(lines, code) : lines);
            }
            const [first, ...later] = offers;
            const account = await novemberCharged(first);
            const changes = later.map((lines, index) => ({ at: utc(at[index]), lines }));
            const events = [
                ...changes.map(({ at: day, lines }) => [day, () => changedTo(account, day, lines)]),
                ...LATER_MONTHS.map((day) => [utc(day), () => account.renew(utc(day))]),
            ].sort(([a], [b]) => a - b);
            for (const [, happens] of events) await happens();

            assert.deepEqual(byTheMonth(account), months);
            // Six months of the plan and DMS cost 384.
            assert.equal(asks(account), (38400 - months.reduce((sum, one) => sum + one)) / 100);
            const entries = account.entries();
            await account.charge(utc('2027-04-01'));
            assert.deepEqual(account.entries(), entries, 'a second run writes nothing');
        });
    }

    describe('and then on a line an application composed of it and a price held', () => {
        const lineItems = async () => {
            const lines = await promotionOnThePlan(false);
            const promoted = lines.find(({ kind }) => kind === 'discount');
            const priceHold = {
                retirementId: 'r-1',
                planVersionId: lines.find(({ kind }) => kind === 'plan').sourceVersionId,
                until: utc('2027-03-01').toISOString(),
                resolvedAmountNet: 5,
            };
            const lineOf = (sourceKey, metadata) => ({
                ...promoted,
                sourceKey,
                metadata: { generated: true, ...metadata },
            });
            return {
                items: withoutDiscounts(lines),
                held: lineOf('retirement-hold:r-1', { priceHold }),
                together: lineOf('loyalty', { ...promoted.metadata, priceHold }),
            };
        };

        test('the price is held beside what is left of the promotion', async () => {
            const { items, together } = await lineItems();
            const account = await novemberCharged(await promotionOnThePlan(true));
            await changedTo(account, HALF, [...items, together]);
            await untilApril(account);
            assert.deepEqual(byTheMonth(account), [2290, 2790, 2500, 500, 0, 0]);
        });

        test('the price held on a line of its own before is held once', async () => {
            const { items, held, together } = await lineItems();
            const account = await novemberCharged([...items, held]);
            await changedTo(account, HALF, [...items, together]);
            await untilApril(account);
            assert.deepEqual(byTheMonth(account), [500, 2500, 2500, 2500, 0, 0]);
        });
    });

    test('what is left of it is taken once where the plan turns yearly', async () => {
        const account = await novemberCharged(await promotionOnThePlan(true));
        const lines = await promotionOnThePlan(false);
        await changedTo(account, HALF, lines);
        await turnsYearly(account, lines);
        // Two months of the promotion and one of the code.
        assert.deepEqual(byTheMonth(account), [2290, 4290, 0, 0, 0, 0]);
    });

    test('runs anew under an agreement made after the one it was in ended', async () => {
        const account = await novemberCharged(await promotionOnThePlan(true));
        const { id, tenantId } = await account.contracts.findActiveByTenantId('t1', NOVEMBER);
        await account.contracts.terminate(id, { tenantId, effectiveUntil: DECEMBER });
        await account.contract({
            effectiveFrom: DECEMBER,
            lineItems: await promotionOnThePlan(false),
        });
        await untilApril(account);
        assert.deepEqual(byTheMonth(account), [2290, 2000, 2000, 2000, 0, 0]);
    });
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
describe('one line for the plan and an add-on, one of whose promotions runs already', () => {
    const onDms = freeAddOns(['DMS']);
    const both = async (withCode) =>
        asOneLine(await offeredLines({ addOns: [DMS], promotions: [planAt(29), onDms], withCode }));
    const cases = [
        {
            what: 'the one on the plan',
            first: { promotions: [planAt(29)] },
            plan: [2000, 2000, 2000, 0, 0, 0],
            dms: [0, 1500, 1500, 1500, 0, 0],
        },
        {
            what: 'the one on the add-on',
            first: { promotions: [onDms] },
            plan: [0, 2000, 2000, 2000, 0, 0],
            dms: [1500, 1500, 1500, 0, 0, 0],
        },
        {
            what: 'the one on the add-on, the other beside a code',
            first: { promotions: [onDms] },
            withCode: true,
            plan: [0, 2290, 2290, 2000, 0, 0],
            dms: [1500, 1500, 1500, 0, 0, 0],
        },
    ];
    for (const { what, first, withCode = false, plan, dms } of cases) {
        test(`${what}: it ends when it would, and the other runs its months`, async () => {
            const account = await novemberCharged(await offeredLines({ addOns: [DMS], ...first }));
            await changedTo(account, HALF, await both(withCode));
            await untilApril(account);
            assert.deepEqual(byTheMonth(account), plan);
            assert.deepEqual(byTheMonth(account, 'booking-1'), dms);
        });
    }

    test('the one on the plan, the add-on booked inside a month the plan is charged for', async () => {
        const account = await novemberCharged(await offeredLines({ promotions: [planAt(29)] }));
        await changedTo(account, HALF, await both(false));
        await account.renew(DECEMBER);
        const booked = utc('2026-12-16');
        account.book({
            bundleVersionId: DMS.id,
            startedAt: booked,
            currentPeriodStart: booked,
            currentPeriodEnd: JANUARY,
            createdAt: booked,
        });
        await account.charge(booked);
        for (const day of LATER_MONTHS.slice(1)) await account.renew(utc(day));
        assert.deepEqual(byTheMonth(account), [2000, 2000, 2000, 0, 0, 0]);
        // DMS costs nothing from the middle of December until the end of February.
        assert.equal(asks(account), 6 * 49 - 3 * 20 + 2 * 15);
    });
});
