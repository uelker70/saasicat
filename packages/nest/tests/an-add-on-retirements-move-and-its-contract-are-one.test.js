// A tenant told that the version of their add-on is retired from 1 December 2026
// is moved to its replacement by the run that comes then, or later; or the
// booking ends on that day, where the plan and the other add-ons hold the
// replacement whole. What they pay from that day goes by the contract the run
// writes. So the move or the end stands with that contract or not at all, and a
// run nine nights late charges what one on time would have.
//
// | the retirement                                        | November to February |
// | ----------------------------------------------------- | -------------------- |
// | DMS from 15 to 12                                     | 64 / 61 / 61 / 61    |
// | DMS to 12 and Signing from 12 to 8, in one run        | 76 / 69 / 69 / 69    |
// | Scan, whose next version Archive holds whole: ended   | 76 / 61 / 61 / 61    |
// | the same, Archive cancelled for January as it is made | 76 / 75 / 63 / 63    |
// | the same, Archive cancelled once it was made          | 76 / 61 / 49 / 49    |
//
// STANDARD costs 49. DMS costs 15, Signing 12, Scan 15 and its next version 14,
// Archive 12.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { CHANGE, DECEMBER, JANUARY, NOVEMBER, SIGNING } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS, addOn, cancellationOf, ends } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const { dms: DMS, storage: STORAGE, calendar: CALENDAR } = ADD_ONS;
/** The next version of `of`, with `features` at `price` a month. */
const next = (of, features, price, fields = {}) =>
    addOn(`${of.id}-next`, of.label, features, price, {
        bundleId: of.bundleId,
        version: 2,
        ...fields,
    });
const DMS_2 = next(DMS, ['DMS', 'OCR'], 12);
const SIGNING_2 = next(SIGNING, ['SIGN', 'SEAL'], 8);
const SCAN = addOn('bv-scan', 'Scan', ['SCAN', 'FAX'], 15);
const SCAN_2 = next(SCAN, ['SCAN'], 14);
const ARCHIVE = addOn('bv-scan-archive', 'Archive', ['SCAN', 'STORE'], 12);

const FEBRUARY = utc('2027-02-01');
const MONTHS = [NOVEMBER, DECEMBER, JANUARY, FEBRUARY];
const at = (moment) => new Date(`${moment}:00.000Z`);
/** The run a quarter of an hour after the date, the next one, and one nine nights later. */
const ON_TIME = at('2026-12-01T00:15');
const NEXT_RUN = at('2026-12-01T00:30');
const NINE_NIGHTS_LATE = at('2026-12-10T00:15');

const MOVED = { moved: 1, failed: 0 };
const FAILED = { moved: 0, failed: 1 };
/** Also what a run answers that ended a booking in place of its move. */
const NOTHING_MOVED = { moved: 0, failed: 0 };

const DMS_RETIRED = { addOns: [DMS], retired: [[DMS, DMS_2]] };
const SCAN_RETIRED = { addOns: [SCAN, ARCHIVE], retired: [[SCAN, SCAN_2]] };

/** The tenant with `addOns`, told that each `[version, replacement]` of `retired` moves in December. */
async function aTenantTold(t, { retired, alsoSold = [], ...options }) {
    const tenant = await aTenantChangingItsPlan(t, {
        heals: true,
        alsoSold: [DMS_2, SIGNING_2, SCAN, SCAN_2, ARCHIVE, ...alsoSold],
        ...options,
    });
    tenant.at(CHANGE);
    for (const [from, to] of retired) tenant.tellsOfTheAddOns(from, to, DECEMBER);
    return tenant;
}

const runs = (tenant, moment) => {
    tenant.at(moment);
    return tenant.runsTheMovesOfAddOns(moment);
};
/** The renewal of the application at `moment`, which opens what has begun and charges it. */
const renews = (tenant, moment) => {
    tenant.at(moment);
    return tenant.account.renew(moment);
};
const cancelled = (booking, canceledEffectiveAt) =>
    Object.assign(booking, { canceledAt: new Date(), canceledEffectiveAt });
/** What the runs recorded, each as `[action, reason]`. */
const recorded = ({ audited }) =>
    audited.map(({ action, changes }) => [
        action.replace('BUNDLE_VERSION_RETIREMENT_', ''),
        changes.reason ?? null,
    ]);
const contractsOf = ({ account }) => [...account.contracts.byId.values()];
const addOnLinesOf = (contract) =>
    contract.lineItems
        .filter(({ kind }) => kind === 'bundle')
        .map((line) => [line.sourceVersionId, Number(line.priceNet)]);
const planLineOf = (contract) => contract.lineItems.find(({ kind }) => kind === 'plan');

/** Each run of the table: on time, or nine nights late with December begun and charged. */
const COMING = [
    ['on time', ON_TIME],
    ['nine nights late', NINE_NIGHTS_LATE],
];
async function untilTheRun(t, retirement, moment) {
    const tenant = await aTenantTold(t, retirement);
    if (moment === NINE_NIGHTS_LATE) await renews(tenant, at('2026-12-01T03:00'));
    return tenant;
}

// @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
describe('what the months cost once the step of an add-on and its contract are one', () => {
    for (const [when, moment] of COMING) {
        test(`${when}: DMS moves, and December costs its replacement`, async (t) => {
            const tenant = await untilTheRun(t, DMS_RETIRED, moment);

            assert.deepEqual(await runs(tenant, moment), MOVED);

            assert.deepEqual(recorded(tenant), [['MOVE', null]]);
            const [first, second, ...more] = contractsOf(tenant);
            assert.deepEqual(more, []);
            assert.equal(first.effectiveUntil.getTime(), second.effectiveFrom.getTime());
            const line = second.lineItems.find(({ kind }) => kind === 'bundle');
            assert.equal(line.metadata.retirementId, 'bret-1');
            assert.equal(planLineOf(second).metadata?.pricedFrom, undefined);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 61, 61, 61]);
        });

        test(`${when}: the run comes twice in one moment, and moves it once`, async (t) => {
            const tenant = await untilTheRun(t, DMS_RETIRED, moment);
            tenant.at(moment);

            const outcomes = await Promise.all([
                tenant.runsTheMovesOfAddOns(moment),
                tenant.runsTheMovesOfAddOns(moment),
            ]);

            assert.equal(
                outcomes.reduce((sum, { moved }) => sum + moved, 0),
                1,
            );
            assert.equal(contractsOf(tenant).length, 2);
            assert.deepEqual(recorded(tenant), [['MOVE', null]]);
        });

        test(`${when}: two add-ons of the tenant move in one run and one millisecond`, async (t) => {
            const tenant = await untilTheRun(
                t,
                {
                    addOns: [DMS, SIGNING],
                    retired: [
                        [DMS, DMS_2],
                        [SIGNING, SIGNING_2],
                    ],
                },
                moment,
            );

            assert.deepEqual(await runs(tenant, moment), { moved: 2, failed: 0 });

            const last = contractsOf(tenant).at(-1);
            assert.equal(last.effectiveFrom.getTime(), moment.getTime() + 1);
            assert.deepEqual(addOnLinesOf(last).sort(), [
                [DMS_2.id, 12],
                [SIGNING_2.id, 8],
            ]);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 69, 69, 69]);
        });

        test(`${when}: Scan ends on the date where Archive holds its next version, and December of it is not owed`, async (t) => {
            const tenant = await untilTheRun(t, SCAN_RETIRED, moment);
            const scan = tenant.bookingOn(SCAN);

            assert.deepEqual(await runs(tenant, moment), NOTHING_MOVED);

            assert.deepEqual(cancellationOf(scan), [DECEMBER, DECEMBER]);
            assert.deepEqual(ends(tenant.account), [[scan.id, DECEMBER.toISOString()]]);
            assert.deepEqual(recorded(tenant), [['ENDED_INCLUDED', null]]);
            const { coveredBy, endedAt } = tenant.audited[0].changes;
            assert.deepEqual([coveredBy, endedAt], ['Archive', DECEMBER.toISOString()]);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 61, 61, 61]);
        });

        test(`${when}: Archive cancelled for January before the lock holds nothing: Scan moves in the same run`, async (t) => {
            const tenant = await untilTheRun(t, SCAN_RETIRED, moment);
            tenant.beforeAnAddOnMoveLocks((attempt) => {
                if (attempt === 1) cancelled(tenant.bookingOn(ARCHIVE), JANUARY);
            });

            assert.deepEqual(await runs(tenant, moment), MOVED);

            assert.equal(tenant.addOnMoveAttempts(), 2);
            assert.deepEqual(ends(tenant.account), []);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 75, 63, 63]);
        });

        test(`${when}: Archive cancelled once the run has ended Scan leaves it ended`, async (t) => {
            const tenant = await untilTheRun(t, SCAN_RETIRED, moment);

            await runs(tenant, moment);
            cancelled(tenant.bookingOn(ARCHIVE), JANUARY);
            const again = new Date(moment.getTime() + 900_000);
            assert.deepEqual(await runs(tenant, again), NOTHING_MOVED);

            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 61, 49, 49]);
        });

        test(`${when}: Archive that ends by the date holds nothing from it`, async (t) => {
            const tenant = await aTenantTold(t, SCAN_RETIRED);
            cancelled(tenant.bookingOn(ARCHIVE), DECEMBER);
            if (moment === NINE_NIGHTS_LATE) await renews(tenant, at('2026-12-01T03:00'));

            assert.deepEqual(await runs(tenant, moment), MOVED);

            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 63, 63, 63]);
        });
    }

    test('nine nights late, Scan was charged for December and is given back whole', async (t) => {
        const tenant = await aTenantTold(t, { ...SCAN_RETIRED, retired: [] });
        await renews(tenant, at('2026-12-01T03:00'));
        tenant.tellsOfTheAddOns(SCAN, SCAN_2, DECEMBER);

        await runs(tenant, NINE_NIGHTS_LATE);

        const ofScan = tenant.account
            .entries()
            .filter(([start, , , amount]) => start === '2026-12-01' && Math.abs(amount) === 15);
        assert.deepEqual(
            ofScan.map(([, , , amount]) => amount),
            [15, -15],
        );
        assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 61, 61, 61]);
    });

    test('an add-on that ended before the run came is in no contract, and pays the version it ran on', async (t) => {
        const tenant = await untilTheRun(t, SCAN_RETIRED, NINE_NIGHTS_LATE);
        cancelled(tenant.bookingOn(ARCHIVE), utc('2026-12-05'));

        assert.deepEqual(await runs(tenant, NINE_NIGHTS_LATE), MOVED);

        assert.deepEqual(addOnLinesOf(contractsOf(tenant).at(-1)), [[SCAN_2.id, 14]]);
    });

    test('Signing booked in another tab as the run decides: moved in the same run, beside it', async (t) => {
        const tenant = await aTenantTold(t, DMS_RETIRED);
        tenant.beforeAnAddOnMoveLocks((attempt) => (attempt === 1 ? tenant.book(SIGNING) : null));

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.equal(tenant.addOnMoveAttempts(), 2);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 73, 73, 73]);
    });
});

// @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
describe('what the tenant does to the booking around its move', () => {
    test('cancelled for January before the lock, it moves and keeps its cancellation', async (t) => {
        const tenant = await aTenantTold(t, DMS_RETIRED);
        const dms = tenant.bookingOn(DMS);
        tenant.beforeAnAddOnMoveLocks((attempt) => {
            if (attempt === 1) cancelled(dms, JANUARY);
        });

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.equal(dms.bundleVersionId, DMS_2.id);
        assert.deepEqual(cancellationOf(dms), [ON_TIME, JANUARY]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 61, 49, 49]);
    });

    test('a switch of its own it took for February stands', async (t) => {
        const tenant = await aTenantTold(t, DMS_RETIRED);
        const dms = tenant.bookingOn(DMS);
        const scheduled = {
            pendingBundleVersionId: 'bv-dms-later',
            pendingVersionEffectiveAt: FEBRUARY,
        };
        tenant.beforeAnAddOnMoveLocks((attempt) => {
            if (attempt === 1) Object.assign(dms, scheduled);
        });

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.equal(dms.bundleVersionId, DMS_2.id);
        assert.equal(dms.pendingBundleVersionId, scheduled.pendingBundleVersionId);
        assert.equal(dms.pendingVersionEffectiveAt, FEBRUARY);
    });

    for (const [when, endedOn, december] of [
        ['by the date', DECEMBER, 49],
        ['between the date and the run', utc('2026-12-05'), 64],
    ]) {
        test(`ended ${when}, it is not moved, and pays the version it ran on`, async (t) => {
            const tenant = await untilTheRun(t, DMS_RETIRED, NINE_NIGHTS_LATE);
            const dms = tenant.bookingOn(DMS);
            cancelled(dms, endedOn);
            const written = contractsOf(tenant).length;

            assert.deepEqual(await runs(tenant, NINE_NIGHTS_LATE), NOTHING_MOVED);

            assert.equal(dms.bundleVersionId, DMS.id);
            assert.equal(contractsOf(tenant).length, written);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [64, december, 49, 49]);
        });
    }

    test('ended after the date and booked again, only the booking that runs is in the contract', async (t) => {
        const RETIRED = { addOns: [DMS, SIGNING], retired: [[SIGNING, SIGNING_2]] };
        const tenant = await untilTheRun(t, RETIRED, NINE_NIGHTS_LATE);
        cancelled(tenant.bookingOn(DMS), utc('2026-12-05'));
        tenant.at(at('2026-12-06T09:00'));
        await tenant.book(DMS);

        assert.deepEqual(await runs(tenant, NINE_NIGHTS_LATE), MOVED);

        const contract = contractsOf(tenant).at(-1);
        assert.deepEqual(addOnLinesOf(contract).sort(), [
            [DMS.id, 15],
            [SIGNING_2.id, 8],
        ]);
    });
});

// @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
describe('a step that cannot be written leaves nothing of it, and the next run makes it', () => {
    for (const [retirement, place, reason, months, made] of [
        [DMS_RETIRED, 'change', 'failed', [64, 61, 61, 61], MOVED],
        [DMS_RETIRED, 'contract', 'contract-not-written', [64, 61, 61, 61], MOVED],
        [DMS_RETIRED, 'commit', 'failed', [64, 61, 61, 61], MOVED],
        [SCAN_RETIRED, 'end', 'add-on-not-ended', [76, 61, 61, 61], NOTHING_MOVED],
        [SCAN_RETIRED, 'record', 'add-on-not-ended', [76, 61, 61, 61], NOTHING_MOVED],
        [SCAN_RETIRED, 'contract', 'contract-not-written', [76, 61, 61, 61], NOTHING_MOVED],
    ]) {
        const what = retirement === DMS_RETIRED ? 'a move' : 'an end';
        test(`${what}: the store fails at the ${place}`, async (t) => {
            const tenant = await aTenantTold(t, retirement);
            tenant.at(ON_TIME);
            const before = await tenant.stands();
            tenant.failAt(place, new Error('the store is down'));

            assert.deepEqual(await runs(tenant, ON_TIME), FAILED);

            assert.deepEqual(await tenant.stands(), before);
            assert.deepEqual(recorded(tenant), [['MOVE_FAILED', reason]]);
            assert.equal(tenant.audited[0].changes.error, 'Error: the store is down');
            assert.deepEqual(await runs(tenant, NEXT_RUN), made);
            assert.deepEqual(await tenant.chargedBy(MONTHS), months);
        });
    }

    test('something booked before every attempt: recorded as moved, and made by the next run', async (t) => {
        const tenant = await aTenantTold(t, DMS_RETIRED);
        const booked = [SIGNING, STORAGE, CALENDAR];
        tenant.beforeAnAddOnMoveLocks((attempt) =>
            attempt <= booked.length ? tenant.book(booked[attempt - 1]) : null,
        );

        assert.deepEqual(await runs(tenant, ON_TIME), FAILED);

        assert.equal(tenant.bookingOn(DMS).bundleVersionId, DMS.id);
        assert.deepEqual(recorded(tenant), [['MOVE_FAILED', 'subscription-moved']]);
        assert.deepEqual(await runs(tenant, NEXT_RUN), MOVED);
    });

    test('a replacement without a price beside the plan: it stays due, recorded once with what it was refused for', async (t) => {
        const beside = { pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '5.00' }] };
        const UNPRICED = next(DMS, ['DMS', 'OCR'], 12, { monthlyNet: null, ...beside });
        const tenant = await aTenantTold(t, {
            addOns: [DMS],
            retired: [[DMS, UNPRICED]],
            alsoSold: [UNPRICED],
        });
        tenant.sells(UNPRICED);
        tenant.at(ON_TIME);
        const before = await tenant.stands();

        assert.deepEqual(await runs(tenant, ON_TIME), FAILED);
        assert.deepEqual(await runs(tenant, NEXT_RUN), FAILED);

        assert.deepEqual(await tenant.stands(), before);
        assert.deepEqual(
            tenant.audited.map(({ changes: { reason, code, params } }) => [
                reason,
                code,
                params.bundleName,
            ]),
            [['contract-refused', 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN', DMS.label]],
        );
    });
});

// @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
describe('what the contract of the step names', () => {
    test('a code redeemed as the run decides', async (t) => {
        const tenant = await aTenantTold(t, DMS_RETIRED);
        const code = {
            code: 'WELCOME',
            valueType: 'ABSOLUTE',
            value: 5,
            durationType: 'MONTHS',
            durationValue: 2,
            redeemedAt: CHANGE,
        };
        tenant.beforeAnAddOnMoveLocks((attempt) => (attempt === 1 ? tenant.redeems(code) : null));

        assert.deepEqual(await runs(tenant, ON_TIME), MOVED);

        assert.equal(tenant.addOnMoveAttempts(), 2);
        // 5 with the tax of 19 % in it, for the periods that begin under it.
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 61, 56.8, 56.8]);
    });

    for (const [what, retirement] of [
        ['a move', DMS_RETIRED],
        ['an end', SCAN_RETIRED],
    ]) {
        test(`${what}: the notice the subscriber agreed to, whatever the file names today, so a cancellation lands as before`, async (t) => {
            const tenant = await aTenantTold(t, { ...retirement, timeZone: 'UTC', noticeDays: 30 });

            await runs(tenant, ON_TIME);

            assert.equal(contractsOf(tenant).at(-1).cancellationNoticeDays, 30);
            await renews(tenant, at('2026-12-01T03:00'));
            tenant.at(at('2026-12-10T09:00'));
            const { canceledEffectiveAt } = await tenant.cancels();
            assert.deepEqual(canceledEffectiveAt, FEBRUARY);
        });
    }

    test('an add-on at the price its version has beside the plan, whatever the installation’s own source says', async (t) => {
        const PRICED = next(DMS, ['DMS', 'OCR'], 15, {
            pricingOverrides: [{ planId: 'STANDARD', monthlyNet: '12.00', yearlyNet: null }],
        });
        const tenant = await aTenantTold(t, {
            addOns: [DMS],
            retired: [[DMS, PRICED]],
            sourcePriceOf: ({ monthlyNet }) => Number(monthlyNet),
        });
        tenant.sells(PRICED);

        await runs(tenant, ON_TIME);

        assert.deepEqual(addOnLinesOf(contractsOf(tenant).at(-1)), [[PRICED.id, 12]]);
    });
});
