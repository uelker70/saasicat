// A tenant took the next version of their add-on for the end of its term, 1
// December 2026. The run that comes then, or later, switches the booking; or the
// booking ends on that day, where the plan and the other add-ons hold the version
// taken whole. What they pay from that day goes by the contract the run writes.
// So the switch or the end stands with that contract or not at all, what was
// scheduled is cleared with it, and a run nine nights late charges what one on
// time would have.
//
// | the switch taken for December                         | November to February |
// | ----------------------------------------------------- | -------------------- |
// | DMS from 15 to 12                                     | 64 / 61 / 61 / 61    |
// | DMS to 12 and Signing from 12 to 8, in one run        | 76 / 69 / 69 / 69    |
// | Scan, whose next version Archive holds whole: ended   | 76 / 61 / 61 / 61    |
// | the same, Archive cancelled for January as it is made | 76 / 75 / 63 / 63    |
// | the same, Archive cancelled once it was made          | 76 / 61 / 49 / 49    |
// | DMS to 10 in January, retired for one at 20 before    | 64 / 69 / 59 / 59    |
//
// STANDARD costs 49. DMS costs 15, Signing 12, Scan 15 and its next version 14,
// Archive 12.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import { CHANGE, DECEMBER, JANUARY, SIGNING } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import {
    addOnLinesOf,
    ARCHIVE,
    at,
    broughtTo,
    cancelled,
    COMING,
    contractsOf,
    DMS_2,
    FEBRUARY,
    MONTHS,
    NEXT_RUN,
    nextOf,
    NINE_NIGHTS_LATE,
    ON_TIME,
    planLineOf,
    renews,
    SCAN,
    SCAN_2,
    SIGNING_2,
    STEPPED_ON,
} from './helpers/an-add-on-step-on-its-date.js';
import { utc } from './helpers/charge-journal.js';
import { addOn, ADD_ONS, cancellationOf, ends } from './helpers/covered-add-ons.js';

Logger.overrideLogger(false);

const { dms: DMS, storage: STORAGE, calendar: CALENDAR } = ADD_ONS;
/** The replacement DMS is retired for, and a later version its tenant took. */
const DMS_AT_20 = { ...nextOf(DMS, ['DMS', 'OCR'], 20), id: 'bv-dms-2-at-20' };
const DMS_AT_10 = { ...nextOf(DMS, ['DMS'], 10, { version: 3 }), id: 'bv-dms-3-at-10' };

const SWITCHED = { switched: 1, failed: 0 };
const FAILED = { switched: 0, failed: 1 };
/** Also what a run answers that ended a booking in place of its switch. */
const NOTHING_SWITCHED = { switched: 0, failed: 0 };
const NOTHING_SCHEDULED = [null, null, null];

const DMS_TAKEN = { addOns: [DMS], taken: [[DMS, DMS_2]] };
const SCAN_TAKEN = { addOns: [SCAN, ARCHIVE], taken: [[SCAN, SCAN_2]] };

/** What a subscriber agreed to by scheduling a switch, its notice of `days`. */
const agreedTo = (cancellationNoticeDays) => ({
    termsVersion: '2026-10',
    cancellationNoticeDays,
    agreedAt: CHANGE,
});
const scheduled = (booking, to, on, agreement = null) =>
    Object.assign(booking, {
        pendingBundleVersionId: to.id,
        pendingVersionEffectiveAt: on,
        pendingAgreement: agreement,
    });
const scheduledOn = (booking) => [
    booking.pendingBundleVersionId,
    booking.pendingVersionEffectiveAt,
    booking.pendingAgreement,
];

/** The tenant with `addOns` who took each `[version, next, on]` of `taken` for `on`, December unless named. */
async function aTenantWhoTook(t, { taken, agreement, alsoSold = [], ...options }) {
    const tenant = await aTenantChangingItsPlan(t, {
        heals: true,
        alsoSold: [...STEPPED_ON, DMS_AT_20, DMS_AT_10, ...alsoSold],
        ...options,
    });
    tenant.at(CHANGE);
    for (const [from, to, on = DECEMBER] of taken) {
        scheduled(tenant.bookingOn(from), to, on, agreement);
    }
    return tenant;
}
/** The tenant of `switchTaken` as the run of `moment` finds it (`broughtTo`). */
const untilTheRun = async (t, switchTaken, moment) =>
    broughtTo(await aTenantWhoTook(t, switchTaken), moment);

const runs = (tenant, moment) => {
    tenant.at(moment);
    return tenant.runsTheSwitchesOfAddOns(moment);
};
/** What the runs recorded, each as `[action, reason]`. */
const recorded = ({ audited }) =>
    audited.map(({ action, changes }) => [
        action.replace('BUNDLE_VERSION_', ''),
        changes.reason ?? null,
    ]);

// @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
describe('what the months cost once the switch of an add-on and its contract are one', () => {
    for (const [when, moment] of COMING) {
        test(`${when}: DMS is switched, and December costs the version taken`, async (t) => {
            const tenant = await untilTheRun(t, DMS_TAKEN, moment);
            const dms = tenant.bookingOn(DMS);

            assert.deepEqual(await runs(tenant, moment), SWITCHED);

            assert.deepEqual(recorded(tenant), [['SWITCH', null]]);
            assert.equal(dms.bundleVersionId, DMS_2.id);
            assert.deepEqual(scheduledOn(dms), NOTHING_SCHEDULED);
            const [first, second, ...more] = contractsOf(tenant);
            assert.deepEqual(more, []);
            assert.equal(first.effectiveUntil.getTime(), second.effectiveFrom.getTime());
            const line = second.lineItems.find(({ kind }) => kind === 'bundle');
            assert.equal(line.metadata.addOnSwitch.fromBundleVersionId, DMS.id);
            assert.equal(planLineOf(second).metadata?.pricedFrom, undefined);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 61, 61, 61]);
        });

        test(`${when}: the run comes twice in one moment, and switches it once`, async (t) => {
            const tenant = await untilTheRun(t, DMS_TAKEN, moment);
            tenant.at(moment);

            const outcomes = await Promise.all([
                tenant.runsTheSwitchesOfAddOns(moment),
                tenant.runsTheSwitchesOfAddOns(moment),
            ]);

            assert.equal(
                outcomes.reduce((sum, { switched }) => sum + switched, 0),
                1,
            );
            assert.equal(contractsOf(tenant).length, 2);
            assert.deepEqual(recorded(tenant), [['SWITCH', null]]);
        });

        test(`${when}: two add-ons of the tenant are switched in one run and one millisecond`, async (t) => {
            const both = {
                addOns: [DMS, SIGNING],
                taken: [
                    [DMS, DMS_2],
                    [SIGNING, SIGNING_2],
                ],
            };
            const tenant = await untilTheRun(t, both, moment);

            assert.deepEqual(await runs(tenant, moment), { switched: 2, failed: 0 });

            const last = contractsOf(tenant).at(-1);
            assert.equal(last.effectiveFrom.getTime(), moment.getTime() + 1);
            assert.deepEqual(addOnLinesOf(last).sort(), [
                [DMS_2.id, 12],
                [SIGNING_2.id, 8],
            ]);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 69, 69, 69]);
        });

        test(`${when}: Scan ends on the day where Archive holds the version taken, and nothing stays scheduled`, async (t) => {
            const tenant = await untilTheRun(t, SCAN_TAKEN, moment);
            const scan = tenant.bookingOn(SCAN);

            assert.deepEqual(await runs(tenant, moment), NOTHING_SWITCHED);

            assert.equal(scan.bundleVersionId, SCAN.id);
            assert.deepEqual(cancellationOf(scan), [DECEMBER, DECEMBER]);
            assert.deepEqual(scheduledOn(scan), NOTHING_SCHEDULED);
            assert.deepEqual(ends(tenant.account), [[scan.id, DECEMBER.toISOString()]]);
            assert.deepEqual(tenant.account.told.at(-1).content.by, {
                kind: 'add-on-version-switch',
                toBundleVersionId: SCAN_2.id,
            });
            assert.deepEqual(recorded(tenant), [['SWITCH_ENDED_INCLUDED', null]]);
            const { coveredBy, endedAt } = tenant.audited[0].changes;
            assert.deepEqual([coveredBy, endedAt], ['Archive', DECEMBER.toISOString()]);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 61, 61, 61]);
        });

        test(`${when}: Archive cancelled for January before the lock holds nothing: Scan is switched in the same run`, async (t) => {
            const tenant = await untilTheRun(t, SCAN_TAKEN, moment);
            tenant.beforeAnAddOnSwitchLocks((attempt) => {
                if (attempt === 1) cancelled(tenant.bookingOn(ARCHIVE), JANUARY);
            });

            assert.deepEqual(await runs(tenant, moment), SWITCHED);

            assert.equal(tenant.addOnSwitchAttempts(), 2);
            assert.deepEqual(ends(tenant.account), []);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 75, 63, 63]);
        });

        test(`${when}: Archive cancelled once the run has ended Scan leaves it ended`, async (t) => {
            const tenant = await untilTheRun(t, SCAN_TAKEN, moment);

            await runs(tenant, moment);
            cancelled(tenant.bookingOn(ARCHIVE), JANUARY);
            const again = new Date(moment.getTime() + 900_000);
            assert.deepEqual(await runs(tenant, again), NOTHING_SWITCHED);

            assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 61, 49, 49]);
        });
    }

    test('an add-on that ended before the run came is in no contract, and pays the version it ran on', async (t) => {
        const tenant = await untilTheRun(t, SCAN_TAKEN, NINE_NIGHTS_LATE);
        cancelled(tenant.bookingOn(ARCHIVE), utc('2026-12-05'));

        assert.deepEqual(await runs(tenant, NINE_NIGHTS_LATE), SWITCHED);

        assert.deepEqual(addOnLinesOf(contractsOf(tenant).at(-1)), [[SCAN_2.id, 14]]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 75, 63, 63]);
    });

    test('Signing booked in another tab as the run decides: switched in the same run, beside it', async (t) => {
        const tenant = await aTenantWhoTook(t, DMS_TAKEN);
        tenant.beforeAnAddOnSwitchLocks((attempt) =>
            attempt === 1 ? tenant.booksPastWhatIsDue(SIGNING) : null,
        );

        assert.deepEqual(await runs(tenant, ON_TIME), SWITCHED);

        assert.equal(tenant.addOnSwitchAttempts(), 2);
        assert.deepEqual(recorded(tenant), [['SWITCH', null]]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 73, 73, 73]);
    });
});

// @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
// @requirement SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read
describe('what the tenant does to the booking around its switch', () => {
    test('cancelled for January before the lock, it is switched and keeps its cancellation', async (t) => {
        const tenant = await aTenantWhoTook(t, DMS_TAKEN);
        const dms = tenant.bookingOn(DMS);
        tenant.beforeAnAddOnSwitchLocks((attempt) => {
            if (attempt === 1) cancelled(dms, JANUARY);
        });

        assert.deepEqual(await runs(tenant, ON_TIME), SWITCHED);

        assert.equal(dms.bundleVersionId, DMS_2.id);
        assert.deepEqual(cancellationOf(dms), [ON_TIME, JANUARY]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 61, 49, 49]);
    });

    for (const [what, moves] of [
        ['for another day', (dms) => scheduled(dms, DMS_2, FEBRUARY)],
        ['to another version', (dms) => scheduled(dms, DMS_AT_10, DECEMBER)],
        ['no more', (dms) => scheduled(dms, { id: null }, null)],
        [
            'no more, the booking on the version taken',
            (dms) => {
                Object.assign(scheduled(dms, { id: null }, null), { bundleVersionId: DMS_2.id });
            },
        ],
    ]) {
        test(`scheduled ${what} before the lock: the booking stands as it was left`, async (t) => {
            const tenant = await aTenantWhoTook(t, DMS_TAKEN);
            const dms = tenant.bookingOn(DMS);
            tenant.beforeAnAddOnSwitchLocks((attempt) => (attempt === 1 ? moves(dms) : null));
            const left = structuredClone(dms);
            moves(left);

            assert.deepEqual(await runs(tenant, ON_TIME), NOTHING_SWITCHED);

            assert.deepEqual(dms, left);
            assert.equal(contractsOf(tenant).length, 1);
            assert.deepEqual(recorded(tenant), []);
        });
    }

    for (const [when, endedOn, december] of [
        ['by the day of its switch', DECEMBER, 49],
        ['between that day and the run', utc('2026-12-05'), 64],
    ]) {
        test(`ended ${when}, it is not switched, pays the version it ran on, and nothing stays scheduled`, async (t) => {
            const tenant = await untilTheRun(t, DMS_TAKEN, NINE_NIGHTS_LATE);
            const dms = tenant.bookingOn(DMS);
            cancelled(dms, endedOn);
            const written = contractsOf(tenant).length;

            assert.deepEqual(await runs(tenant, NINE_NIGHTS_LATE), NOTHING_SWITCHED);

            assert.equal(dms.bundleVersionId, DMS.id);
            assert.deepEqual(scheduledOn(dms), NOTHING_SCHEDULED);
            assert.deepEqual(recorded(tenant), [['SWITCH_LAPSED', null]]);
            assert.equal(contractsOf(tenant).length, written);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [64, december, 49, 49]);
        });
    }

    test('ended as the run decides, it is left to the next run, which clears its switch', async (t) => {
        const tenant = await untilTheRun(t, DMS_TAKEN, NINE_NIGHTS_LATE);
        const dms = tenant.bookingOn(DMS);
        tenant.beforeAnAddOnSwitchLocks((attempt) => {
            if (attempt === 1) cancelled(dms, new Date());
        });

        assert.deepEqual(await runs(tenant, NINE_NIGHTS_LATE), NOTHING_SWITCHED);
        assert.deepEqual([dms.bundleVersionId, recorded(tenant)], [DMS.id, []]);
        await runs(tenant, at('2026-12-10T00:30'));

        assert.deepEqual(scheduledOn(dms), NOTHING_SCHEDULED);
        assert.deepEqual(recorded(tenant), [['SWITCH_LAPSED', null]]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 64, 49, 49]);
    });

    test('ended after the day and booked again, only the booking that runs is in the contract', async (t) => {
        const both = { addOns: [DMS, SIGNING], taken: [[SIGNING, SIGNING_2]] };
        const tenant = await untilTheRun(t, both, NINE_NIGHTS_LATE);
        cancelled(tenant.bookingOn(DMS), utc('2026-12-05'));
        tenant.at(at('2026-12-06T09:00'));
        await tenant.booksPastWhatIsDue(DMS);

        assert.deepEqual(await runs(tenant, NINE_NIGHTS_LATE), SWITCHED);

        assert.deepEqual(addOnLinesOf(contractsOf(tenant).at(-1)).sort(), [
            [DMS.id, 15],
            [SIGNING_2.id, 8],
        ]);
    });
});

// @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
// @requirement SC-BUN-113 — An add-on booking ends on its date where the plan already holds its next version
describe('a switch that cannot be written leaves nothing of it, and the next run makes it', () => {
    for (const [taken, place, reason, months, made] of [
        [DMS_TAKEN, 'change', 'failed', [64, 61, 61, 61], SWITCHED],
        [DMS_TAKEN, 'clear', 'failed', [64, 61, 61, 61], SWITCHED],
        [DMS_TAKEN, 'contract', 'contract-not-written', [64, 61, 61, 61], SWITCHED],
        [DMS_TAKEN, 'commit', 'failed', [64, 61, 61, 61], SWITCHED],
        [SCAN_TAKEN, 'end', 'add-on-not-ended', [76, 61, 61, 61], NOTHING_SWITCHED],
        [SCAN_TAKEN, 'record', 'add-on-not-ended', [76, 61, 61, 61], NOTHING_SWITCHED],
        [SCAN_TAKEN, 'clear', 'failed', [76, 61, 61, 61], NOTHING_SWITCHED],
        [SCAN_TAKEN, 'contract', 'contract-not-written', [76, 61, 61, 61], NOTHING_SWITCHED],
    ]) {
        const what = taken === DMS_TAKEN ? 'a switch' : 'an end';
        test(`${what}: the store fails at the ${place}`, async (t) => {
            const tenant = await aTenantWhoTook(t, { ...taken, agreement: agreedTo(14) });
            tenant.at(ON_TIME);
            const before = await tenant.stands();
            tenant.failAt(place, new Error('the store is down'));

            assert.deepEqual(await runs(tenant, ON_TIME), FAILED);

            assert.deepEqual(await tenant.stands(), before);
            assert.deepEqual(recorded(tenant), [['SWITCH_FAILED', reason]]);
            assert.equal(tenant.audited[0].changes.error, 'Error: the store is down');
            assert.deepEqual(await runs(tenant, NEXT_RUN), made);
            assert.deepEqual(await tenant.chargedBy(MONTHS), months);
        });
    }

    test('the store fails for one booking: the run switches the other', async (t) => {
        const both = {
            addOns: [DMS, SIGNING],
            taken: [
                [DMS, DMS_2],
                [SIGNING, SIGNING_2],
            ],
        };
        const tenant = await aTenantWhoTook(t, both);
        tenant.failAt('change', new Error('the store is down'));

        assert.deepEqual(await runs(tenant, ON_TIME), { switched: 1, failed: 1 });
        assert.deepEqual(await runs(tenant, NEXT_RUN), SWITCHED);

        assert.deepEqual(await tenant.chargedBy(MONTHS), [76, 69, 69, 69]);
    });

    test('the store fails to clear the switch of a booking that ended: the next run clears it', async (t) => {
        const tenant = await aTenantWhoTook(t, DMS_TAKEN);
        const dms = tenant.bookingOn(DMS);
        cancelled(dms, DECEMBER);
        tenant.failAt('clear', new Error('the store is down'));

        assert.deepEqual(await runs(tenant, ON_TIME), FAILED);
        assert.deepEqual(await runs(tenant, NEXT_RUN), NOTHING_SWITCHED);

        assert.deepEqual(scheduledOn(dms), NOTHING_SCHEDULED);
        assert.deepEqual(recorded(tenant), [
            ['SWITCH_FAILED', 'failed'],
            ['SWITCH_LAPSED', null],
        ]);
    });

    test('something booked before every attempt: recorded as moved, and made by the next run', async (t) => {
        const tenant = await aTenantWhoTook(t, DMS_TAKEN);
        const booked = [SIGNING, STORAGE, CALENDAR];
        tenant.beforeAnAddOnSwitchLocks((attempt) =>
            attempt <= booked.length ? tenant.booksPastWhatIsDue(booked[attempt - 1]) : null,
        );

        assert.deepEqual(await runs(tenant, ON_TIME), FAILED);

        assert.equal(tenant.bookingOn(DMS).bundleVersionId, DMS.id);
        assert.deepEqual(recorded(tenant), [['SWITCH_FAILED', 'subscription-moved']]);
        assert.deepEqual(await runs(tenant, NEXT_RUN), SWITCHED);
    });

    test('a version without a price beside the plan: it stays due, recorded once with what it was refused for', async (t) => {
        const beside = { pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '5.00' }] };
        const UNPRICED = nextOf(DMS, ['DMS', 'OCR'], 12, { monthlyNet: null, ...beside });
        const tenant = await aTenantWhoTook(t, { addOns: [DMS], taken: [[DMS, UNPRICED]] });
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
                params?.bundleName,
            ]),
            [['contract-refused', 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN', DMS.label]],
        );
    });
});

// @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
describe('what the contract of the switch agrees to', () => {
    // [what was scheduled with, the notice of the contract, that of the file, what the new contract names]
    for (const [what, agreement, contract, file, days, endsOn] of [
        ['what was agreed to by scheduling it', agreedTo(14), 30, 30, 14, JANUARY],
        ['the contract’s own, scheduled without', null, 14, 30, 14, JANUARY],
        ['the contract’s own, the longer, scheduled without', null, 30, 14, 30, FEBRUARY],
    ]) {
        for (const [step, taken] of [
            ['a switch', DMS_TAKEN],
            ['an end', SCAN_TAKEN],
        ]) {
            test(`${step}: ${what}, so a cancellation lands on that notice`, async (t) => {
                const tenant = await aTenantWhoTook(t, {
                    ...taken,
                    agreement,
                    timeZone: 'UTC',
                    noticeDays: contract,
                    agreedNotice: { monthly: file, yearly: file },
                    noticeInTheFile: { monthly: file, yearly: file },
                });

                await runs(tenant, ON_TIME);

                assert.equal(contractsOf(tenant).at(-1).cancellationNoticeDays, days);
                await renews(tenant, at('2026-12-01T03:00'));
                tenant.at(at('2026-12-10T09:00'));
                const { canceledEffectiveAt } = await tenant.cancels();
                assert.deepEqual(canceledEffectiveAt, endsOn);
            });
        }
    }

    const CODE = {
        code: 'WELCOME',
        valueType: 'ABSOLUTE',
        value: 5,
        durationType: 'MONTHS',
        durationValue: 2,
        redeemedAt: CHANGE,
    };
    test('a code redeemed as the run decides', async (t) => {
        const tenant = await aTenantWhoTook(t, DMS_TAKEN);
        tenant.beforeAnAddOnSwitchLocks((attempt) => (attempt === 1 ? tenant.redeems(CODE) : null));

        assert.deepEqual(await runs(tenant, ON_TIME), SWITCHED);

        assert.equal(tenant.addOnSwitchAttempts(), 2);
        // 5 with the tax of 19 % in it, for the periods that begin under it.
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 61, 56.8, 56.8]);
    });
});

// @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
describe('a switch beside the retirement of the version it leaves', () => {
    /** DMS retired for one at 20 in December, its tenant's own switch to one at 10 taken for January. */
    const RETIRED_FIRST = { addOns: [DMS], taken: [[DMS, DMS_AT_10, JANUARY]] };
    const retiredFirst = async (t) => {
        const tenant = await aTenantWhoTook(t, RETIRED_FIRST);
        tenant.tellsOfTheAddOns(DMS, DMS_AT_20, DECEMBER);
        return tenant;
    };
    const FIRST_OF_JANUARY = at('2027-01-01T00:15');
    const TENTH_OF_JANUARY = at('2027-01-10T00:15');
    const COSTS = [64, 69, 59, 59];

    test('each made on its day', async (t) => {
        const tenant = await retiredFirst(t);
        tenant.at(ON_TIME);
        await tenant.runsTheMovesOfAddOns(ON_TIME);

        assert.deepEqual(await runs(tenant, FIRST_OF_JANUARY), SWITCHED);

        assert.deepEqual(await tenant.chargedBy(MONTHS), COSTS);
    });

    for (const [when, moment, movesToo] of [
        ['the move did not come, the switch did', FIRST_OF_JANUARY, false],
        ['neither came until the tenth', TENTH_OF_JANUARY, true],
        ['the run of the moves came never', TENTH_OF_JANUARY, false],
    ]) {
        test(`${when}: December costs the replacement, January the version taken`, async (t) => {
            const tenant = await retiredFirst(t);
            await renews(tenant, at('2026-12-01T03:00'));
            if (moment === TENTH_OF_JANUARY) await renews(tenant, at('2027-01-01T03:00'));
            tenant.at(moment);
            if (movesToo) await tenant.runsTheMovesOfAddOns(moment);

            assert.deepEqual(await runs(tenant, moment), SWITCHED);

            assert.deepEqual(recorded(tenant), [
                ['RETIREMENT_MOVE', null],
                ['SWITCH', null],
            ]);
            const { fromBundleVersionId } = tenant.audited.at(-1).changes;
            assert.equal(fromBundleVersionId, DMS_AT_20.id);
            assert.deepEqual(await tenant.chargedBy(MONTHS), COSTS);
        });
    }

    test('a move that cannot be made keeps the switch due, and the next run makes both', async (t) => {
        const tenant = await retiredFirst(t);
        await renews(tenant, at('2026-12-01T03:00'));
        const dms = tenant.bookingOn(DMS);
        tenant.failAt('contract', new Error('the store is down'));

        assert.deepEqual(await runs(tenant, FIRST_OF_JANUARY), FAILED);

        assert.equal(dms.bundleVersionId, DMS.id);
        assert.deepEqual(scheduledOn(dms), [DMS_AT_10.id, JANUARY, null]);
        assert.deepEqual(recorded(tenant), [
            ['RETIREMENT_MOVE_FAILED', 'contract-not-written'],
            ['SWITCH_FAILED', 'retirement-move-not-made'],
        ]);
        assert.deepEqual(await runs(tenant, at('2027-01-01T00:30')), SWITCHED);
        assert.deepEqual(await tenant.chargedBy(MONTHS), COSTS);
    });

    test('retired for a later day than its switch, it is switched first, however late both runs', async (t) => {
        const tenant = await aTenantWhoTook(t, RETIRED_FIRST);
        tenant.tellsOfTheAddOns(DMS, DMS_AT_20, FEBRUARY);
        for (const month of ['2026-12', '2027-01', '2027-02']) {
            await renews(tenant, at(`${month}-01T03:00`));
        }

        const late = at('2027-02-05T00:15');
        tenant.at(late);
        assert.deepEqual(await tenant.runsTheMovesOfAddOns(late), { moved: 0, failed: 0 });

        assert.deepEqual(await runs(tenant, late), SWITCHED);

        assert.deepEqual(recorded(tenant), [['SWITCH', null]]);
        assert.deepEqual(
            await tenant.chargedBy([...MONTHS, utc('2027-03-01')]),
            [64, 64, 59, 59, 59],
        );
    });

    // @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
    test('switched for a day before its retirement and neither run came: a version its tenant asks for has the switch made, and nothing is left to move', async (t) => {
        const tenant = await aTenantWhoTook(t, { addOns: [DMS], taken: [[DMS, DMS_AT_10]] });
        tenant.tellsOfTheAddOns(DMS, DMS_AT_20, JANUARY);
        await renews(tenant, at('2026-12-01T03:00'));
        await renews(tenant, at('2027-01-01T03:00'));
        tenant.at(at('2027-01-02T09:00'));

        await assert.rejects(tenant.takes(DMS, DMS_AT_10), (error) => {
            const { code, offer } = error.getResponse();
            assert.deepEqual([code, offer], ['BUNDLE_VERSION_OFFER_CHANGED', null]);
            return true;
        });

        assert.deepEqual(recorded(tenant), [['SWITCH', null]]);
        const later = at('2027-01-02T09:15');
        tenant.at(later);
        assert.deepEqual(await tenant.runsTheMovesOfAddOns(later), { moved: 0, failed: 0 });
        assert.deepEqual(await runs(tenant, later), NOTHING_SWITCHED);
        assert.deepEqual(recorded(tenant), [['SWITCH', null]]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 59, 59, 59]);
    });
});

/** Two more versions of Scan, both with the feature Archive lacks, so it holds neither whole. */
const SCAN_AT_18 = { ...nextOf(SCAN, ['SCAN', 'FAX', 'OCR'], 18), id: 'bv-scan-at-18' };
const SCAN_AT_11 = { ...nextOf(SCAN, ['SCAN', 'FAX'], 11, { version: 3 }), id: 'bv-scan-at-11' };

/** `addOns` whose first moves onto `replacement` on `told`, and is switched to `onto` on `on`. */
async function aTenantOwedBoth(t, { addOns, replacement, told, onto, on, ...options }) {
    const [version] = addOns;
    const tenant = await aTenantWhoTook(t, { addOns, taken: [[version, onto, on]], ...options });
    tenant.tellsOfTheAddOns(version, replacement, told);
    return tenant;
}
/** The run of the moves and that of the switches, one after the other, as the job makes them. */
async function bothRuns(tenant, moment) {
    tenant.at(moment);
    await tenant.runsTheMovesOfAddOns(moment);
    return runs(tenant, moment);
}
const FIRST_OF_FEBRUARY = (year) => utc(`${year}-02-01`);
const renewsIn = (tenant, month) => renews(tenant, at(`${month}-01T03:00`));

// @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
// @requirement SC-BUN-113 — An add-on booking ends on its date where the plan already holds its next version
describe('a retirement and the tenant’s own switch both due, made late as on time', () => {
    const SCAN_AND_ARCHIVE = [SCAN, ARCHIVE];
    for (const { what, owed, audit, stands, months } of [
        {
            what: 'the replacement is included on its day: the booking ends then, and its switch lapses',
            owed: {
                addOns: SCAN_AND_ARCHIVE,
                replacement: SCAN_2,
                told: DECEMBER,
                onto: SCAN_AT_11,
                on: JANUARY,
                alsoSold: [SCAN_AT_11],
            },
            audit: ['RETIREMENT_ENDED_INCLUDED', 'SWITCH_LAPSED'],
            stands: [SCAN.id, DECEMBER],
            months: [76, 61, 61, 61],
        },
        {
            what: 'the version taken is included on its day: the booking moves first, and ends then',
            owed: {
                addOns: SCAN_AND_ARCHIVE,
                replacement: SCAN_AT_18,
                told: DECEMBER,
                onto: SCAN_2,
                on: JANUARY,
                alsoSold: [SCAN_AT_18],
            },
            audit: ['RETIREMENT_MOVE', 'SWITCH_ENDED_INCLUDED'],
            stands: [SCAN_AT_18.id, JANUARY],
            months: [76, 79, 61, 61],
        },
        {
            what: 'on one day: the switch comes last, and the day costs what was taken',
            owed: {
                addOns: [DMS],
                replacement: DMS_AT_20,
                told: DECEMBER,
                onto: DMS_AT_10,
                on: DECEMBER,
            },
            audit: ['RETIREMENT_MOVE', 'SWITCH'],
            stands: [DMS_AT_10.id, null],
            months: [64, 59, 59, 59],
        },
    ]) {
        for (const [when, make] of [
            [
                'each run on time',
                async (tenant) => {
                    await bothRuns(tenant, ON_TIME);
                    await renewsIn(tenant, '2026-12');
                    await bothRuns(tenant, at('2027-01-01T00:15'));
                },
            ],
            [
                'only the run of the switches, in January',
                async (tenant) => {
                    await renewsIn(tenant, '2026-12');
                    await runs(tenant, at('2027-01-01T00:15'));
                },
            ],
            [
                'both runs on 10 January',
                async (tenant) => {
                    await renewsIn(tenant, '2026-12');
                    await renewsIn(tenant, '2027-01');
                    await bothRuns(tenant, at('2027-01-10T00:15'));
                },
            ],
        ]) {
            test(`${what} (${when})`, async (t) => {
                const tenant = await aTenantOwedBoth(t, owed);
                const [booking] = tenant.account.bookings;

                await make(tenant);

                assert.deepEqual(
                    recorded(tenant),
                    audit.map((action) => [action, null]),
                );
                assert.deepEqual([booking.bundleVersionId, booking.canceledEffectiveAt], stands);
                assert.deepEqual(scheduledOn(booking), NOTHING_SCHEDULED);
                assert.deepEqual(await tenant.chargedBy(MONTHS), months);
            });
        }
    }

    test('a switch that cannot be made keeps the later move waiting, recorded once, and every month is charged once it can', async (t) => {
        const beside = { pricingOverrides: [{ planId: 'BUSINESS', monthlyNet: '5.00' }] };
        const UNPRICED = { ...DMS_AT_10, id: 'bv-dms-unpriced', monthlyNet: null, ...beside };
        const tenant = await aTenantOwedBoth(t, {
            addOns: [DMS],
            replacement: DMS_AT_20,
            told: JANUARY,
            onto: UNPRICED,
            on: DECEMBER,
            alsoSold: [UNPRICED],
        });
        const dms = tenant.bookingOn(DMS);

        assert.deepEqual(await bothRuns(tenant, ON_TIME), FAILED);
        await renewsIn(tenant, '2026-12');
        await renewsIn(tenant, '2027-01');
        assert.deepEqual(await bothRuns(tenant, at('2027-01-02T00:15')), FAILED);

        assert.equal(dms.bundleVersionId, DMS.id);
        assert.deepEqual(recorded(tenant), [['SWITCH_FAILED', 'contract-refused']]);
        assert.deepEqual(
            tenant.account.ledger.rows
                .filter(({ source }) => source === 'bundle')
                .map(({ periodStart }) => periodStart),
            [utc('2026-11-01')],
        );
        tenant.sells({ ...UNPRICED, monthlyNet: '10.00' });
        assert.deepEqual(await bothRuns(tenant, at('2027-01-10T00:15')), SWITCHED);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [64, 59, 59, 59]);
    });

    // STANDARD costs 490 a year, and DMS 150, then 200 as it is replaced, then 100 as it is switched.
    const YEARLY = (id, version, yearlyNet, features = ['DMS']) =>
        addOn(id, 'DMS', features, yearlyNet / 10, {
            bundleId: 'b-dms-by-the-year',
            version,
            yearlyNet: `${yearlyNet}.00`,
        });
    const BY_THE_YEAR = YEARLY('bv-dms-year', 1, 150);
    const YEARLY_AT_200 = YEARLY('bv-dms-year-2', 2, 200, ['DMS', 'OCR']);
    const YEARLY_AT_100 = YEARLY('bv-dms-year-3', 3, 100);
    for (const [when, make] of [
        [
            'each run on time',
            async (tenant) => {
                await bothRuns(tenant, at('2027-02-01T00:15'));
                await renewsIn(tenant, '2027-02');
                await bothRuns(tenant, at('2028-02-01T00:15'));
            },
        ],
        [
            'the move nine nights late',
            async (tenant) => {
                await renewsIn(tenant, '2027-02');
                await bothRuns(tenant, at('2027-02-10T00:15'));
                await bothRuns(tenant, at('2028-02-01T00:15'));
            },
        ],
        [
            'neither before the second year began',
            async (tenant) => {
                await renewsIn(tenant, '2027-02');
                await renewsIn(tenant, '2028-02');
                await bothRuns(tenant, at('2028-02-10T00:15'));
            },
        ],
    ]) {
        test(`an add-on paid by the year costs each year what it ran on (${when})`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, {
                cycle: 'YEARLY',
                startedAt: FIRST_OF_FEBRUARY(2026),
                heals: true,
                alsoSold: [BY_THE_YEAR],
            });
            tenant.at(at('2026-02-01T00:01'));
            await tenant.booksPastWhatIsDue(BY_THE_YEAR, 'YEARLY');
            tenant.sells(YEARLY_AT_200);
            tenant.sells(YEARLY_AT_100);
            tenant.at(CHANGE);
            scheduled(tenant.bookingOn(BY_THE_YEAR), YEARLY_AT_100, FIRST_OF_FEBRUARY(2028));
            tenant.tellsOfTheAddOns(BY_THE_YEAR, YEARLY_AT_200, FIRST_OF_FEBRUARY(2027));

            await make(tenant);

            assert.deepEqual(recorded(tenant), [
                ['RETIREMENT_MOVE', null],
                ['SWITCH', null],
            ]);
            assert.deepEqual(await tenant.chargedBy([2026, 2027, 2028].map(FIRST_OF_FEBRUARY)), [
                490 + 150,
                490 + 200,
                490 + 100,
            ]);
        });
    }
});
