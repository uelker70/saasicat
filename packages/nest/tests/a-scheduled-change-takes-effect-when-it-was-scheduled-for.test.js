// A scheduled change takes effect at the moment it was scheduled for, however
// late the run that makes it comes.
//
// A tenant in Berlin schedules a downgrade for the end of a term that ends at
// ten to midnight on 31 January. The run that applies due changes comes at two
// in the morning on 1 February. The window the change opens begins at ten to
// midnight on 31 January, is billed on the 31st and ends at ten to midnight on
// 28 February in Berlin; the contract it ends in begins with it; and the hours
// between the old window and the run belong to the new one. Opened when the run
// came, the window would be billed on the 1st, the hours before it would
// belong to no period, and every date the tenant was shown in advance — when a
// retirement takes effect, when an add-on's period ends, when a late
// cancellation lands — would be a day off.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    NO_SCHEDULED_CHANGE,
    calendarMonthsAfterInZone,
    columnsOfPeriodOpened,
} from '@saasicat/core';

import {
    billingCalendarOf,
    bundleRetirementReach,
    decideCancellationFor,
    periodEndAfter,
    retirementReach,
} from '../dist/billing/index.js';
import { anAccount, line } from './helpers/charge-journal.js';
import { freezeOfAChange } from './helpers/freeze-of-a-change.js';
import {
    rowWritingPort,
    transactionsOverRow,
    usageRecord,
} from './helpers/subscription-fixtures.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';

const BERLIN = 'Europe/Berlin';
const NEW_YORK = 'America/New_York';
const at = (iso) => new Date(iso);
const isoOf = (d) => d.toISOString();

/** Ten to midnight on 31 December in Berlin: the old window opened then. */
const OLD_START = '2025-12-31T22:50:00.000Z';
/** Ten to midnight on 31 January in Berlin: the term ends, and the change was scheduled for it. */
const AGREED = '2026-01-31T22:50:00.000Z';
/** Ten to midnight on 28 February in Berlin: a month on, on the 31st clamped. */
const FEB28 = '2026-02-28T22:50:00.000Z';
/** Ten to midnight on 31 January 2027 in Berlin: a year on. */
const JAN31_NEXT_YEAR = '2027-01-31T22:50:00.000Z';
/** Two in the morning on 1 February in Berlin: the run, on the next day there. */
const AFTER_MIDNIGHT = '2026-02-01T01:00:00.000Z';

/** The window as the row records it. */
const windowOf = (row) => ({
    currentPeriodStart: isoOf(row.currentPeriodStart),
    currentPeriodEnd: isoOf(row.currentPeriodEnd),
    billingAnchorDay: row.billingAnchorDay,
    billingTimeZone: row.billingTimeZone,
});

const OPENED_AT_THE_AGREED_MOMENT = {
    currentPeriodStart: AGREED,
    currentPeriodEnd: FEB28,
    billingAnchorDay: 31,
    billingTimeZone: BERLIN,
};

/** STANDARD, monthly, in a window opened in Berlin, with a downgrade to STARTER due at its end. */
function rowBefore(overrides = {}) {
    return usageRecord({
        id: 'sub-1',
        plan: 'STANDARD',
        billingCycle: 'MONTHLY',
        status: 'ACTIVE',
        startedAt: at(OLD_START),
        currentPeriodStart: at(OLD_START),
        currentPeriodEnd: at(AGREED),
        billingAnchorDay: 31,
        billingTimeZone: BERLIN,
        pendingPlan: 'STARTER',
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: at(AGREED),
        pendingChangeVersionId: 'pv-starter-1',
        pendingAgreement: null,
        planVersion: { id: 'pv-standard-1', planId: 'STANDARD', version: 1 },
        ...overrides,
    });
}

/** What the application's query returns for the change scheduled on `row`. */
function dueOf(row) {
    return {
        tenantId: 't1',
        pendingPlan: row.pendingPlan,
        pendingBillingCycle: row.pendingBillingCycle,
        pendingEffectiveAt: row.pendingEffectiveAt,
        pendingChangeVersionId: row.pendingChangeVersionId,
        canceledAt: row.canceledAt,
        canceledEffectiveAt: row.canceledEffectiveAt,
    };
}

/**
 * The run over one subscription, in an installation that names `settings`,
 * its row written as an adapter writes it. `inForceAt` answers whether a
 * contract of the tenant is in force at a moment, which began at `beganAt`;
 * `freeze` is what writing the contract does.
 */
function theRun({
    row = rowBefore(),
    settings = { timeZone: BERLIN },
    inForceAt = () => true,
    beganAt,
    freeze,
    query = (state, now) =>
        state.row.pendingPlan && state.row.pendingEffectiveAt <= now ? [dueOf(state.row)] : [],
    usage = (state) => ({ ...state.row }),
} = {}) {
    const contractFreeze = freezeOfAChange({ write: freeze, inForceAt, beganAt });
    const { composed, written: frozen } = contractFreeze.calls;
    const state = { row, written: [], composed, frozen, logged: [], errors: [] };
    const service = scheduledChangeRun({
        query: { findDuePendingPlanChanges: async (now) => query(state, now) },
        writes: rowWritingPort(state.row, state.written),
        entitlements: { invalidateTenant() {} },
        contractFreeze: contractFreeze.port,
        transactions: transactionsOverRow(state.row),
        usage: { findForTenant: async (tenantId) => usage(state, tenantId) },
        audit: { log: async () => {} },
        settings,
    });
    service.logger = {
        error: (entry) => state.errors.push(entry),
        log: (entry) => state.logged.push(entry),
    };
    return { state, service };
}

/** The moment the contract was composed for, and the moment it was written from. */
const contractFrom = (state) => [
    isoOf(state.composed[0][2].effectiveFrom),
    isoOf(state.frozen[0][3]),
];

describe('a scheduled change, whenever the run comes', () => {
    const runs = [
        { when: 'at the moment it was scheduled for', now: AGREED },
        { when: 'minutes later', now: '2026-01-31T22:57:00.000Z' },
        { when: 'after midnight, on the next day in Berlin', now: AFTER_MIDNIGHT },
        { when: 'days later', now: '2026-02-04T03:20:00.000Z' },
    ];
    for (const { when, now } of runs) {
        // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
        test(`opens its window and its contract at the moment it was scheduled for — run ${when}`, async () => {
            const { state, service } = theRun();

            const { applied } = await service.materializeDuePlanChanges(at(now));

            assert.equal(applied, 1);
            assert.deepEqual(windowOf(state.row), OPENED_AT_THE_AGREED_MOMENT);
            assert.deepEqual(contractFrom(state), [AGREED, AGREED]);
        });
    }

    // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
    test('more than a period later, leaves the row in the period that runs, counted from that moment as its contract is', async () => {
        const { state, service } = theRun();

        await service.materializeDuePlanChanges(at('2026-03-10T03:20:00.000Z'));

        // Ten to midnight on 28 February and on 31 March in Berlin, the second in summer time.
        assert.deepEqual(windowOf(state.row), {
            ...OPENED_AT_THE_AGREED_MOMENT,
            currentPeriodStart: '2026-02-28T22:50:00.000Z',
            currentPeriodEnd: '2026-03-31T21:50:00.000Z',
        });
        assert.deepEqual(contractFrom(state), [AGREED, AGREED]);
    });

    // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
    test('keeps the time of day it was scheduled for when the clocks change before the run', async () => {
        // Half past eleven on 28 March in Berlin, in winter time; the run comes
        // at twenty past four on 29 March, in summer time.
        const agreed = '2026-03-28T22:30:00.000Z';
        const { state, service } = theRun({
            row: rowBefore({
                currentPeriodStart: at('2026-02-28T22:30:00.000Z'),
                currentPeriodEnd: at(agreed),
                billingAnchorDay: 28,
                pendingEffectiveAt: at(agreed),
            }),
        });

        await service.materializeDuePlanChanges(at('2026-03-29T02:20:00.000Z'));

        // Half past eleven on 28 April in Berlin, in summer time.
        assert.deepEqual(windowOf(state.row), {
            currentPeriodStart: agreed,
            currentPeriodEnd: '2026-04-28T21:30:00.000Z',
            billingAnchorDay: 28,
            billingTimeZone: BERLIN,
        });
    });

    // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
    test('in an installation that names no zone, opens it in UTC at that moment', async () => {
        // Half past eleven on 30 January in UTC, half past midnight on the 31st
        // in Berlin; the run comes the next morning.
        const agreed = '2026-01-30T23:30:00.000Z';
        const { state, service } = theRun({
            settings: null,
            row: rowBefore({
                currentPeriodEnd: at(agreed),
                billingTimeZone: null,
                billingAnchorDay: 30,
                pendingEffectiveAt: at(agreed),
            }),
        });

        await service.materializeDuePlanChanges(at('2026-01-31T03:20:00.000Z'));

        assert.deepEqual(windowOf(state.row), {
            currentPeriodStart: agreed,
            currentPeriodEnd: '2026-02-28T23:30:00.000Z',
            billingAnchorDay: 30,
            billingTimeZone: 'UTC',
        });
    });

    // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
    test('opens it in the installation’s zone, whatever zone the window it ends recorded', async () => {
        for (const recorded of [NEW_YORK, null]) {
            const { state, service } = theRun({ row: rowBefore({ billingTimeZone: recorded }) });

            await service.materializeDuePlanChanges(at(AFTER_MIDNIGHT));

            assert.deepEqual(windowOf(state.row), OPENED_AT_THE_AGREED_MOMENT, String(recorded));
        }
    });

    const rhythms = [
        { from: 'MONTHLY', to: 'YEARLY', ends: JAN31_NEXT_YEAR },
        { from: 'YEARLY', to: 'MONTHLY', ends: FEB28 },
        { from: 'YEARLY', to: 'YEARLY', ends: JAN31_NEXT_YEAR },
    ];
    for (const { from, to, ends } of rhythms) {
        // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
        test(`counts the window it opens in the rhythm it lands in — ${from} to ${to}`, async () => {
            const { state, service } = theRun({
                row: rowBefore({ billingCycle: from, pendingBillingCycle: to }),
            });

            await service.materializeDuePlanChanges(at(AFTER_MIDNIGHT));

            assert.deepEqual(windowOf(state.row), {
                ...OPENED_AT_THE_AGREED_MOMENT,
                currentPeriodEnd: ends,
            });
        });
    }

    // @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
    test('is made once: the next run finds nothing due and writes nothing', async () => {
        const { state, service } = theRun();

        await service.materializeDuePlanChanges(at(AFTER_MIDNIGHT));
        const second = await service.materializeDuePlanChanges(at('2026-02-02T01:00:00.000Z'));

        assert.equal(second.applied, 0);
        assert.equal(state.written.length, 1);
        assert.deepEqual(windowOf(state.row), OPENED_AT_THE_AGREED_MOMENT);
    });

    test('is refused by a query that does not say when it was scheduled for, and nothing is written', async () => {
        const { state, service } = theRun({
            query: (run) => {
                const due = dueOf(run.row);
                delete due.pendingEffectiveAt;
                return [due];
            },
        });

        const { applied } = await service.materializeDuePlanChanges(at(AFTER_MIDNIGHT));

        assert.equal(applied, 0);
        assert.deepEqual(state.written, []);
        assert.equal(state.errors.length, 1);
        assert.match(state.errors[0], /pendingEffectiveAt/);
    });

    /** A query that hands over every scheduled change, due or not. */
    const unfiltered = (run) => [dueOf(run.row)];
    const oneMsFrom = (iso, ms) => new Date(at(iso).getTime() + ms);

    const boundary = [
        {
            when: 'a millisecond before the moment it was scheduled for',
            now: oneMsFrom(AGREED, -1),
            applied: 0,
        },
        { when: 'at the moment it was scheduled for', now: at(AGREED), applied: 1 },
        { when: 'a millisecond after it', now: oneMsFrom(AGREED, 1), applied: 1 },
    ];
    for (const { when, now, applied: expected } of boundary) {
        test(`is made only once it is due, whatever the query hands over — run ${when}`, async () => {
            const { state, service } = theRun({ query: unfiltered });

            const { applied } = await service.materializeDuePlanChanges(now);

            assert.equal(applied, expected);
            assert.equal(state.written.length, expected);
        });
    }

    test('stays due when the query hands it over early, and the first run at its moment makes it', async () => {
        const { state, service } = theRun({ query: unfiltered });

        await service.materializeDuePlanChanges(oneMsFrom(AGREED, -1));
        assert.equal(state.row.pendingPlan, 'STARTER');
        assert.equal(isoOf(state.row.pendingEffectiveAt), AGREED);

        const { applied } = await service.materializeDuePlanChanges(at(AGREED));

        assert.equal(applied, 1);
        assert.deepEqual(windowOf(state.row), OPENED_AT_THE_AGREED_MOMENT);
    });

    test('is refused when the query hands it over before it is due, stays due, and the others are made', async () => {
        const run = '2026-01-31T22:00:00.000Z';
        const { state, service } = theRun({
            // Another tenant's change, due at the run, as its subscription schedules it.
            row: rowBefore({ pendingEffectiveAt: at(run) }),
            usage: (current, tenantId) => ({
                ...current.row,
                ...(tenantId === 't-early' && { pendingEffectiveAt: at(AGREED) }),
            }),
            query: (current) => [
                { ...dueOf(current.row), tenantId: 't-early', pendingEffectiveAt: at(AGREED) },
                { ...dueOf(current.row), tenantId: 't2' },
            ],
        });

        const { applied } = await service.materializeDuePlanChanges(at(run));

        assert.equal(applied, 1);
        assert.deepEqual(
            state.written.map((write) => isoOf(write.periodStart)),
            [run],
        );
        assert.equal(state.errors.length, 1);
        assert.equal(
            state.errors[0],
            'The scheduled change ' +
                `of tenant t-early is scheduled for ${AGREED}, after this run at ${run}: ` +
                '`PendingPlanQueryPort.findDuePendingPlanChanges` returns only changes that are ' +
                'due, scheduled for the moment of the run or before it.',
        );
    });
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a scheduled change whose contract cannot be written', () => {
    test('leaves the subscription as it was read, and the next run opens the same window', async () => {
        let attempts = 0;
        const before = rowBefore({ billingTimeZone: null });
        const { state, service } = theRun({
            row: before,
            freeze: async () => {
                attempts += 1;
                if (attempts === 1) throw new Error('connection reset');
            },
        });
        const asRead = windowOf({ ...before });

        await service.materializeDuePlanChanges(at(AFTER_MIDNIGHT));

        assert.deepEqual(windowOf(state.row), asRead, 'as it was read');
        assert.equal(isoOf(state.row.pendingEffectiveAt), AGREED, 'still due');

        const next = await service.materializeDuePlanChanges(at('2026-02-02T03:20:00.000Z'));

        assert.equal(next.applied, 1);
        assert.deepEqual(
            state.written.map((write) => [isoOf(write.periodStart), isoOf(write.periodEnd)]),
            [
                [AGREED, FEB28],
                [AGREED, FEB28],
            ],
        );
        assert.deepEqual(windowOf(state.row), OPENED_AT_THE_AGREED_MOMENT);
        assert.deepEqual(
            state.frozen.map((frozen) => isoOf(frozen[3])),
            [AGREED, AGREED],
        );
    });
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a scheduled change and a contract written after the moment it was scheduled for', () => {
    // An add-on booked at half past one on 1 February in Berlin, before the run
    // made the change, wrote the contract in force since then. A contract cannot
    // be superseded before it began.
    const BOOKED = at('2026-02-01T00:30:00.000Z');

    test('opens its window at the moment it was scheduled for, and its contract begins when the run makes it', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: at(AFTER_MIDNIGHT).getTime() });
        const { state, service } = theRun({ beganAt: BOOKED });

        const { applied } = await service.materializeDuePlanChanges(at(AFTER_MIDNIGHT));

        assert.equal(applied, 1);
        assert.deepEqual(windowOf(state.row), OPENED_AT_THE_AGREED_MOMENT);
        assert.deepEqual(contractFrom(state), [AFTER_MIDNIGHT, AFTER_MIDNIGHT]);
        assert.ok(
            state.logged.some((entry) => entry.includes('t1') && entry.includes('contract')),
            'the log says why',
        );
    });

    test('but where no contract is in force at all, it takes effect at the moment it was scheduled for', async () => {
        const { state, service } = theRun({ inForceAt: () => false });

        await service.materializeDuePlanChanges(at(AFTER_MIDNIGHT));

        assert.deepEqual(windowOf(state.row), OPENED_AT_THE_AGREED_MOMENT);
        assert.deepEqual(contractFrom(state), [AGREED, AGREED]);
    });
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('what the tenant was shown before a scheduled change', () => {
    // Read from the row while the change is still scheduled, and compared with
    // the row once a run after midnight has made it.
    async function rowAfterTheRun(overrides) {
        const { state, service } = theRun({ row: rowBefore(overrides) });
        await service.materializeDuePlanChanges(at(AFTER_MIDNIGHT));
        return state.row;
    }

    test('a cancellation after the notice deadline lands where the new window ends', async () => {
        const shown = decideCancellationFor(
            rowBefore(),
            at('2026-01-25T12:00:00.000Z'),
            30,
            BERLIN,
        );

        const row = await rowAfterTheRun();

        assert.equal(isoOf(shown.effectiveAt), isoOf(row.currentPeriodEnd));
        assert.equal(isoOf(shown.effectiveAt), FEB28);
    });

    test('a retirement takes effect at a term end of the new window', async () => {
        // A change of rhythm on the plan the subscription keeps: the
        // retirement still reaches it, at the end of the yearly term it opens.
        const sameplanYearly = { pendingPlan: 'STANDARD', pendingBillingCycle: 'YEARLY' };
        const shown = retirementReach(
            rowBefore({ ...sameplanYearly, pendingChangeVersionId: null }),
            at('2026-01-15T12:00:00.000Z'),
            BERLIN,
        );

        const row = await rowAfterTheRun({ ...sameplanYearly, pendingChangeVersionId: null });

        assert.equal(shown.reached, true);
        assert.equal(isoOf(shown.effectiveAt), isoOf(row.currentPeriodEnd));
        assert.equal(isoOf(shown.effectiveAt), JAN31_NEXT_YEAR);
    });

    test('an add-on billed with the plan ends its periods on the new window’s boundaries', async () => {
        const toldAt = at('2026-01-15T12:00:00.000Z');
        const booking = {
            billingCycle: 'MONTHLY',
            currentPeriodEnd: at(AGREED),
            canceledAt: null,
            canceledEffectiveAt: null,
            pendingVersionEffectiveAt: null,
        };
        const shown = bundleRetirementReach(booking, rowBefore(), toldAt, BERLIN, []);

        const row = await rowAfterTheRun();
        const onTheRow = periodEndAfter(
            row.currentPeriodStart,
            'MONTHLY',
            calendarMonthsAfterInZone(toldAt, 3, BERLIN),
            billingCalendarOf(row),
        );

        assert.equal(shown.reached, true);
        // Ten to midnight on 30 April in Berlin, in summer time.
        assert.deepEqual(
            [isoOf(shown.effectiveAt), isoOf(onTheRow)],
            ['2026-04-30T21:50:00.000Z', '2026-04-30T21:50:00.000Z'],
        );
    });
});

// @requirement SC-PRIC-155 — From its date a scheduled change costs its own price, whichever job is first
describe('a scheduled change, its contract and the journal', () => {
    /** The account of a STANDARD subscription at 30 a month, its first period charged. */
    async function anAccountWithADowngradeDue() {
        const account = anAccount({
            subscription: {
                startedAt: at(OLD_START),
                currentPeriodStart: at(OLD_START),
                currentPeriodEnd: at(AGREED),
                billingAnchorDay: 31,
                billingTimeZone: BERLIN,
                planVersion: { id: 'pv-standard-1', planId: 'STANDARD' },
                pendingPlan: 'STARTER',
                pendingBillingCycle: 'MONTHLY',
                pendingEffectiveAt: at(AGREED),
                pendingChangeVersionId: 'pv-starter-1',
                pendingAgreement: null,
            },
        });
        await account.contract({
            effectiveFrom: at(OLD_START),
            lineItems: [line('plan', 'STANDARD', 30, { sourceVersionId: 'pv-standard-1' })],
        });
        await account.charge(at(OLD_START));
        return account;
    }

    /** The run over `account`, writing its row and its contracts as the platform does. */
    function runOver(account) {
        const sub = account.subscription;
        return scheduledChangeRun({
            query: {
                findDuePendingPlanChanges: async (now) =>
                    sub.pendingPlan && sub.pendingEffectiveAt <= now ? [dueOf(sub)] : [],
            },
            writes: {
                async changePlanImmediate(_tenantId, input) {
                    Object.assign(sub, {
                        plan: input.planId,
                        billingCycle: input.cycle,
                        planVersion: { id: input.quotedPlanVersionId, planId: input.planId },
                        ...columnsOfPeriodOpened(
                            input.periodStart,
                            input.periodEnd,
                            input.timeZone,
                            input.periodsCountFrom,
                        ),
                        ...NO_SCHEDULED_CHANGE,
                    });
                    return { plan: input.planId, billingCycle: input.cycle, claimed: true };
                },
            },
            entitlements: { invalidateTenant() {} },
            contractFreeze: freezeOfAChange({
                async write({ next }) {
                    await account.supersede(next.effectiveFrom);
                    await account.contract({
                        effectiveFrom: next.effectiveFrom,
                        lineItems: [
                            line('plan', next.change.plan, 10, { sourceVersionId: 'pv-starter-1' }),
                        ],
                    });
                },
                inForceAt: (moment) => account.hasContractInForce(moment),
            }).port,
            usage: { findForTenant: async () => ({ ...sub }) },
            audit: { log: async () => {} },
            settings: { timeZone: BERLIN },
            contracts: account.contracts,
        });
    }

    const periods = (account) =>
        [...account.ledger.rows]
            .filter((row) => row.source === 'plan')
            .sort((a, b) => a.periodStart - b.periodStart)
            .map((row) => [isoOf(row.periodStart), isoOf(row.periodEnd), row.amountNet]);

    test('charges every period once, the new one from the moment it was scheduled for at its new price', async () => {
        const account = await anAccountWithADowngradeDue();
        const run = runOver(account);

        await run.materializeDuePlanChanges(at(AFTER_MIDNIGHT));
        await account.charge(at(AFTER_MIDNIGHT));
        await run.materializeDuePlanChanges(at('2026-02-02T01:00:00.000Z'));
        await account.charge(at('2026-02-02T01:00:00.000Z'));

        assert.deepEqual(periods(account), [
            [OLD_START, AGREED, 30],
            [AGREED, FEB28, 10],
        ]);
    });
});
