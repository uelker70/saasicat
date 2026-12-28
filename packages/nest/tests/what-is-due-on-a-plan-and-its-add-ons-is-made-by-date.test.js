// A tenant pays 49 a month for STANDARD since November, and an add-on beside it.
// On different days a step falls due on their plan and one on the add-on, and no
// job of the platform comes until long after both. Whichever then comes first,
// the months cost what they cost where every job came on its day: each step is
// made in the order of the dates, on one day the plan's before the add-on's.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { byMonth, recorded } from './helpers/a-choice-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import {
    ADD_ON_MOVE,
    BUSINESS,
    DMS,
    DMS_10,
    DMS_20,
    DMS_20_OCR,
    ECO,
    MOVE,
    ORDERS,
    PACK,
    PACK_13,
    STANDARD_3,
    STANDARD_5,
    STORE,
    STORE_6,
    accountFails,
    failing,
    healed,
    moveOf,
    planMove,
    planChange,
    runsAtOnce,
    switchOf,
    throughFebruary,
} from './helpers/steps-due-by-date.js';

Logger.overrideLogger(false);

const MONTHS = ['2026-11', '2026-12', '2027-01', '2027-02'];
const FIRST = '2026-12-01';
const SECOND = '2027-01-01';
const THIRD = '2027-02-01';

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('a step of the plan and one of an add-on, both made late', () => {
    const DUE = {
        'an add-on moved to 20, then the plan to a version with it': {
            due: [moveOf(DMS, DMS_20, FIRST), planMove(STANDARD_5, SECOND)],
            costs: [64, 69, 52, 52],
        },
        'an add-on switched to 10, then the plan changed to one with it': {
            due: [switchOf(DMS, DMS_10, FIRST), planChange(BUSINESS, SECOND)],
            costs: [64, 59, 99, 99],
        },
        'an add-on moved to 6, then the plan to one it costs 4 beside': {
            due: [moveOf(STORE, STORE_6, FIRST), planMove(BUSINESS, SECOND)],
            costs: [54, 55, 103, 103],
        },
        'both moved on one day': {
            due: [moveOf(STORE, STORE_6, FIRST), planMove(BUSINESS, FIRST)],
            costs: [54, 103, 103, 103],
        },
        'the plan moved, then the add-on': {
            due: [planMove(BUSINESS, FIRST), moveOf(STORE, STORE_6, SECOND)],
            costs: [54, 102, 103, 103],
        },
        'the plan changed, then the add-on switched': {
            due: [planChange(BUSINESS, FIRST), switchOf(STORE, STORE_6, SECOND)],
            costs: [54, 102, 103, 103],
        },
        'the plan moved, then the add-on, then the plan changed': {
            due: [
                planMove(STANDARD_3, FIRST),
                moveOf(DMS, DMS_20, SECOND),
                planChange(BUSINESS, THIRD),
            ],
            costs: [64, 67, 72, 99],
        },
        'an add-on moved to a version the plan changed to does not hold': {
            due: [moveOf(DMS, DMS_20_OCR, FIRST), planChange(BUSINESS, SECOND)],
            costs: [64, 69, 119, 119],
        },
        'an add-on switched, another to a version that includes it, then the plan changed': {
            due: [
                switchOf(PACK, PACK_13, SECOND),
                switchOf(DMS, DMS_10, FIRST),
                planChange(STANDARD_3, THIRD),
            ],
            costs: [74, 69, 72, 65],
        },
        'an add-on switched to the version it is retired for later, the plan moved between them': {
            due: [
                switchOf(STORE, STORE_6, FIRST),
                planMove(BUSINESS, SECOND),
                moveOf(STORE, STORE_6, THIRD),
            ],
            costs: [54, 55, 103, 103],
        },
    };
    for (const [what, { due, costs }] of Object.entries(DUE)) {
        test(`${what}: made on its day`, async (t) => {
            const days = [...new Set(due.map(({ on }) => on))];
            const tenant = await throughFebruary(t, { due, runsOn: days });

            assert.deepEqual(byMonth(tenant, MONTHS), costs);
        });

        const last = due
            .map(({ on }) => on)
            .sort()
            .at(-1);
        for (const [order, runs] of Object.entries(ORDERS)) {
            test(`${what}: made ten days after the last, ${order}`, async (t) => {
                const day = `${last.slice(0, 8)}10`;
                const tenant = await throughFebruary(t, { due, runsOn: [day], runs });

                assert.deepEqual(byMonth(tenant, MONTHS), costs);
            });
        }
    }
});

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('an add-on moved to 20 and a month later the plan to one with it, where the account lags behind', () => {
    const due = [moveOf(DMS, DMS_20, FIRST), planMove(STANDARD_5, SECOND)];
    const costs = [64, 69, 52, 52];
    const BOTH_MADE = [
        ['BUNDLE_VERSION_RETIREMENT_MOVE', null],
        ['PLAN_VERSION_RETIREMENT_MOVE', null],
    ];

    test('it cannot be written once, after the move of the add-on: December is charged all the same', async (t) => {
        const tenant = await throughFebruary(t, {
            due,
            runsOn: ['2027-01-10'],
            steps: [['2027-01-10T00:05', accountFails(1)]],
        });

        assert.deepEqual(recorded(tenant), BOTH_MADE);
        assert.deepEqual(byMonth(tenant, MONTHS), costs);
    });

    test('it cannot be written either as the plan is to move: the plan stays due until it can', async (t) => {
        const tenant = await throughFebruary(t, {
            due,
            runsOn: ['2027-01-10'],
            steps: [['2027-01-10T00:05', accountFails(2)]],
        });

        const [addOnMoved, planMoved] = BOTH_MADE;
        const failed = ['PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'failed'];
        assert.deepEqual(recorded(tenant), [addOnMoved, failed, planMoved]);
        assert.deepEqual(byMonth(tenant, MONTHS), costs);
    });

    test('the jobs of both begin at one moment', async (t) => {
        const tenant = await throughFebruary(t, {
            due,
            steps: [
                ['2027-01-10T00:10', runsAtOnce([MOVE, ADD_ON_MOVE])],
                ['2027-01-10T00:25', runsAtOnce([MOVE, ADD_ON_MOVE])],
            ],
        });

        assert.deepEqual(recorded(tenant), BOTH_MADE);
        assert.deepEqual(byMonth(tenant, MONTHS), costs);
    });
});

const SWITCHED = ['BUNDLE_VERSION_SWITCH', null];
const LAPSED = ['BUNDLE_VERSION_SWITCH_LAPSED', null];
const THE_TENTH = '2026-12-10';

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('a step of the add-on beside a change of the plan on the same date', () => {
    const changes = planChange(BUSINESS, FIRST);
    /** Every step ten days late, the jobs of the add-ons first. */
    const late = (t, addOn) =>
        throughFebruary(t, {
            due: [addOn, changes],
            runsOn: ['2026-12-11'],
            runs: ORDERS['the add-on first'],
        });

    test('at the same moment, the plan comes first: DMS ends with it, and is switched no more', async (t) => {
        const tenant = await late(t, switchOf(DMS, DMS_10, FIRST));

        assert.deepEqual(recorded(tenant), [LAPSED]);
        assert.deepEqual(byMonth(tenant, MONTHS), [64, 99, 99, 99]);
    });

    test('a millisecond before it, the add-on does: DMS is switched, and then ends', async (t) => {
        const step = switchOf(DMS, DMS_10, FIRST);
        const aMomentEarlier = (tenant) =>
            Object.assign(step.dueOn(tenant), {
                pendingVersionEffectiveAt: new Date(utc(FIRST).getTime() - 1),
            });
        const tenant = await late(t, { ...step, dueOn: aMomentEarlier });

        assert.deepEqual(recorded(tenant), [SWITCHED]);
        assert.deepEqual(byMonth(tenant, MONTHS), [64, 99, 99, 99]);
    });
});

const OF_THE_PLAN = {
    'the change of the plan': [planChange(BUSINESS, SECOND), 'SCHEDULED_PLAN_CHANGE_FAILED', 99],
    'the move of the plan': [
        planMove(STANDARD_5, SECOND),
        'PLAN_VERSION_RETIREMENT_MOVE_FAILED',
        52,
    ],
};
const OF_THE_ADD_ON = {
    switch: [switchOf(DMS, DMS_10, FIRST), 'add-on switch', 'BUNDLE_VERSION_SWITCH_FAILED', 59],
    move: [moveOf(DMS, DMS_20, FIRST), 'add-on move', 'BUNDLE_VERSION_RETIREMENT_MOVE_FAILED', 69],
};
// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('a step of the plan after one of the add-on that cannot be made', () => {
    for (const [what, [ofThePlan, planFailed, after]] of Object.entries(OF_THE_PLAN)) {
        for (const [kind, [step, fails, stepFailed, december]] of Object.entries(OF_THE_ADD_ON)) {
            const due = [step, ofThePlan];
            const runsOn = [FIRST, SECOND, '2027-01-02', '2027-02-10'];

            test(`${what} waits for the ${kind}, and the audit log says so once`, async (t) => {
                const tenant = await throughFebruary(t, { due, runsOn, prepare: failing(fails) });

                assert.deepEqual(
                    recorded(tenant).sort(),
                    [
                        [stepFailed, 'failed'],
                        [planFailed, 'add-on-step-not-made'],
                    ].sort(),
                );
                assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard');
                assert.deepEqual(byMonth(tenant, MONTHS), [64, 49, 0, 0]);
            });

            test(`${what} is made after the ${kind} once the store is back, each month at its price`, async (t) => {
                const tenant = await throughFebruary(t, {
                    due,
                    runsOn,
                    prepare: failing(fails),
                    steps: [['2027-02-09T12:00', healed(fails)]],
                });

                assert.deepEqual(byMonth(tenant, MONTHS), [64, december, after, after]);
            });
        }
    }
});

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
describe('what a step of an add-on waits for', () => {
    const due = [planChange(ECO, FIRST), switchOf(DMS, DMS_10, THE_TENTH)];
    const runsOn = [FIRST, THE_TENTH, SECOND];
    const whereItFails = failing('change');
    const inATrial = ({ account }) => Object.assign(account.subscription, { status: 'TRIAL' });

    test('a change of plan the application names as due, which cannot be made', async (t) => {
        const tenant = await throughFebruary(t, { due, runsOn, prepare: whereItFails });

        // Waiting is no failure of the add-on's: only the change is recorded.
        assert.deepEqual(recorded(tenant), [['SCHEDULED_PLAN_CHANGE_FAILED', 'failed']]);
        assert.equal(tenant.account.bookings[0].bundleVersionId, DMS.id);
    });

    const [, ...WITHOUT_THE_CHANGE] = ORDERS['the plan first'];
    for (const [what, given] of Object.entries({
        'no change the application does not name': { options: { names: () => [] } },
        'no change where no run makes one': {
            options: { scheduledChangesAreMade: false },
            runs: WITHOUT_THE_CHANGE,
        },
        'nothing in a trial': {
            prepare(tenant) {
                inATrial(tenant);
                whereItFails(tenant);
            },
        },
    })) {
        test(what, async (t) => {
            const tenant = await throughFebruary(t, { due, runsOn, ...given });

            assert.deepEqual(recorded(tenant), [SWITCHED]);
            assert.equal(tenant.account.bookings[0].bundleVersionId, DMS_10.id);
        });
    }

    test('one taken back as its run is about to make it is left, and nothing is recorded', async (t) => {
        const isTakenBack = (tenant) =>
            tenant.beforeAnAddOnSwitchLocks(() => {
                const none = { pendingBundleVersionId: null, pendingVersionEffectiveAt: null };
                Object.assign(tenant.bookingOn(DMS), none);
            });
        const tenant = await throughFebruary(t, {
            due: [switchOf(DMS, DMS_10, FIRST)],
            runsOn: [THE_TENTH],
            prepare: isTakenBack,
        });

        assert.deepEqual(recorded(tenant), []);
        assert.deepEqual(byMonth(tenant, MONTHS), [64, 64, 64, 64]);
    });
});

// @requirement SC-CHG-055 — What is due on the plan and on an add-on is made in the order of its dates
test('while no contract is in force, no step of an add-on holds up the change that writes the next', async (t) => {
    const withoutAContract = ({ account }) => {
        for (const contract of account.contracts.byId.values()) {
            const ended = { status: 'terminated', effectiveUntil: utc('2026-11-14') };
            Object.assign(contract, ended);
        }
    };
    const tenant = await throughFebruary(t, {
        due: [switchOf(STORE, STORE_6, FIRST), planChange(BUSINESS, SECOND)],
        runsOn: ['2027-01-05'],
        prepare: withoutAContract,
    });

    assert.deepEqual(recorded(tenant), [SWITCHED]);
    assert.deepEqual(byMonth(tenant, MONTHS), [54, 0, 103, 103]);
});
