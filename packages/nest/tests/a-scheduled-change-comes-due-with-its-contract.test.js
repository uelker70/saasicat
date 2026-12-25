// @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due

// A plan change scheduled for the end of the term is applied by a run. It ends
// in the contract that records it, or the subscription stays as it was and the
// change stays due for the next run. Applied without its contract, the
// subscription would name the new plan while the contract in force — what the
// entitlements read first and the journal charges from — names the old one: a
// downgrade charged at the old price, an upgrade granted nothing it paid for.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { UnprocessableEntityException } from '@nestjs/common';
import { SUBSCRIBER_ERROR_CODES } from '@saasicat/core';

import { PLATFORM_CORE_MANIFEST_CONTRIBUTION } from '../dist/admin/index.js';
import { freezeOfAChange } from './helpers/freeze-of-a-change.js';
import { usageRecord } from './helpers/subscription-fixtures.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';

const NOW = new Date('2026-06-09T00:00:00.000Z');
const AGREED = {
    termsVersion: '2026-04',
    cancellationNoticeDays: 30,
    agreedAt: new Date('2026-04-02T08:00:00.000Z'),
};

/** STANDARD, yearly, with a downgrade to STARTER at the version it was quoted at now due. */
function standardDowngrading(overrides = {}) {
    return usageRecord({
        id: 'sub-1',
        plan: 'STANDARD',
        billingCycle: 'YEARLY',
        status: 'ACTIVE',
        currentPeriodStart: new Date('2025-06-09T00:00:00.000Z'),
        currentPeriodEnd: NOW,
        billingAnchorDay: 9,
        billingTimeZone: null,
        pendingPlan: 'STARTER',
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: NOW,
        pendingChangeVersionId: 'pv-starter-2',
        pendingAgreement: AGREED,
        planVersion: { id: 'pv-standard-1', planId: 'STANDARD', version: 1 },
        ...overrides,
    });
}

function dueOf(sub, tenantId = 't1') {
    return {
        tenantId,
        pendingPlan: sub.pendingPlan,
        pendingBillingCycle: sub.pendingBillingCycle,
        pendingEffectiveAt: sub.pendingEffectiveAt,
        pendingChangeVersionId: sub.pendingChangeVersionId,
        canceledAt: sub.canceledAt,
        canceledEffectiveAt: sub.canceledEffectiveAt,
    };
}

const identityIncomplete = () => {
    throw new UnprocessableEntityException({
        code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_IDENTITY_INCOMPLETE,
        message: 'The subscriber’s address is incomplete.',
        params: { missing: ['street'] },
    });
};

const noSubscriber = () => {
    throw new UnprocessableEntityException({
        code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_REQUIRED,
        message: 'The tenant has no subscriber.',
        params: {},
    });
};

/** A store that fails, as a database does. */
const storeDown = () => {
    throw new Error('connection reset');
};

/**
 * The run over the subscriptions in `byTenant`, every port it writes to
 * recorded. `check` is what composing a contract does and `freeze` what
 * writing it does; `rolledBack` counts the transactions undone.
 */
function theRun(byTenant, { check, freeze, audit, usage, inForceAt, lines, charges } = {}) {
    const contractFreeze = freezeOfAChange({ check, write: freeze, inForceAt, lines });
    const calls = {
        composed: contractFreeze.calls.composed,
        frozen: contractFreeze.calls.written,
        written: [],
        rolledBack: 0,
        audited: [],
        errors: [],
        invalidated: [],
    };
    const run = scheduledChangeRun({
        query: {
            findDuePendingPlanChanges: async () =>
                Object.keys(byTenant).map((t) => dueOf(byTenant[t], t)),
        },
        writes: {
            async changePlanImmediate(tenantId, input) {
                calls.written.push({ tenantId, input });
                return { plan: input.planId, billingCycle: input.cycle, claimed: true };
            },
        },
        entitlements: { invalidateTenant: (tenantId) => calls.invalidated.push(tenantId) },
        contractFreeze: contractFreeze.port,
        usage: { findForTenant: usage ?? (async (tenantId) => byTenant[tenantId] ?? null) },
        audit: audit ?? { log: async (entry) => calls.audited.push(entry) },
        charges,
        transactions: {
            async run(work) {
                try {
                    return await work({ of: 'the lock' });
                } catch (error) {
                    calls.rolledBack += 1;
                    throw error;
                }
            },
        },
    });
    run.logger = { error: (line) => calls.errors.push(line), log() {} };
    return { calls, run };
}

describe('a scheduled change whose contract is written', () => {
    test('is applied, and its contract records what was agreed when it was scheduled', async () => {
        const { calls, run } = theRun({ t1: standardDowngrading() });

        const result = await run.materializeDuePlanChanges(NOW);

        assert.equal(result.applied, 1);
        assert.equal(calls.written.length, 1);
        assert.deepEqual(calls.frozen, [['t1', 'STARTER', 'MONTHLY', NOW, null, AGREED]]);
        assert.deepEqual(calls.audited, []);
    });

    test('is composed whole first: the plan, the version quoted, the rhythm, from the moment it was scheduled for', async () => {
        const { calls, run } = theRun({ t1: standardDowngrading() });

        // A day late: the contract still begins when the change was scheduled for.
        await run.materializeDuePlanChanges(new Date('2026-06-10T00:00:00.000Z'));

        assert.deepEqual(calls.composed[0], [
            't1',
            { plan: 'STARTER', planVersionId: 'pv-starter-2', boundAt: NOW, addOnsEnding: [] },
            { effectiveFrom: NOW, cycle: 'MONTHLY', endsAt: null },
        ]);
    });
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('from when the contract of a change prices', () => {
    const LATER = new Date('2026-06-12T00:00:00.000Z');
    const LINES = [
        { kind: 'bundle', metadata: { storage: 'kept' } },
        { kind: 'plan', metadata: { note: 'of the port' } },
    ];
    /** The lines written by a port that says nothing of it, a contract in force where `inForceAt` answers. */
    async function linesWritten(inForceAt) {
        let written = null;
        const { calls, run } = theRun(
            { t1: standardDowngrading() },
            { inForceAt, lines: LINES, freeze: async ({ next }) => (written = next.lineItems) },
        );
        await run.materializeDuePlanChanges(LATER);
        return { from: calls.frozen[0][3], written };
    }

    test('one that has to begin later says on its plan line that it prices from the date, whatever the freeze port says', async () => {
        const { from, written } = await linesWritten((moment) => moment > NOW);

        assert.ok(from >= LATER, 'the contract begins when the run writes it');
        assert.deepEqual(written, [
            LINES[0],
            { kind: 'plan', metadata: { note: 'of the port', pricedFrom: NOW.toISOString() } },
        ]);
    });

    test('one that begins on the date is written as the port composed it', async () => {
        const { from, written } = await linesWritten(() => true);

        assert.deepEqual(from, NOW);
        assert.deepEqual(written, LINES);
    });
});

describe('a scheduled change whose subscription cannot be read', () => {
    for (const [what, usage, error] of [
        ['none is found', async () => null, /could not be read/],
        ['the store fails', async () => storeDown(), /connection reset/],
    ]) {
        test(`${what}: nothing is written, it stays due, and is audited once in the runs that find it so`, async () => {
            const { calls, run } = theRun({ t1: standardDowngrading() }, { usage });

            assert.deepEqual(await run.materializeDuePlanChanges(NOW), { applied: 0 });
            await run.materializeDuePlanChanges(new Date(NOW.getTime() + 15 * 60_000));

            assert.deepEqual(calls.written, []);
            assert.equal(calls.errors.length, 2, 'each run says it once');
            assert.equal(calls.audited.length, 1);
            const [{ action, tenantId, entityId, changes }] = calls.audited;
            assert.deepEqual(
                [action, tenantId, entityId, changes.reason, changes.fromPlan, changes.toPlan],
                ['SCHEDULED_PLAN_CHANGE_FAILED', 't1', 't1', 'failed', null, 'STARTER'],
            );
            assert.match(changes.error, error);
        });
    }
});

// @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
describe('a scheduled change that cannot be decided', () => {
    const OF_ITS_SUBSCRIPTION = ['sub-1', 'STANDARD'];
    for (const [what, options, error, subscription, recordedOf] of [
        [
            'the contracts in force cannot be read',
            { inForceAt: storeDown },
            /connection reset/,
            {},
            OF_ITS_SUBSCRIPTION,
        ],
        [
            'the account cannot be charged up to its date',
            { charges: { recordChargesBefore: async () => storeDown() } },
            /connection reset/,
            {},
            OF_ITS_SUBSCRIPTION,
        ],
        [
            'the query leaves out the moment it was scheduled for',
            {},
            /came without the moment it was scheduled for/,
            { pendingEffectiveAt: undefined },
            ['t1', null],
        ],
    ]) {
        test(`${what}: it stays due, and is audited once in the runs that find it so`, async () => {
            const { calls, run } = theRun({ t1: standardDowngrading(subscription) }, options);

            assert.deepEqual(await run.materializeDuePlanChanges(NOW), { applied: 0 });
            await run.materializeDuePlanChanges(new Date(NOW.getTime() + 15 * 60_000));

            assert.deepEqual(calls.written, []);
            assert.equal(calls.errors.length, 2, 'each run says it once');
            assert.deepEqual(
                calls.audited.map(({ action, tenantId, entityId, changes }) => [
                    action,
                    tenantId,
                    changes.reason,
                    entityId,
                    changes.fromPlan,
                ]),
                [['SCHEDULED_PLAN_CHANGE_FAILED', 't1', 'failed', ...recordedOf]],
            );
            assert.match(calls.audited[0].changes.error, error);
        });
    }
});

describe('a scheduled change whose contract is refused before it is written', () => {
    test('is not written, stays due, and is audited with the contract’s reason', async () => {
        const { calls, run } = theRun({ t1: standardDowngrading() }, { check: identityIncomplete });

        const result = await run.materializeDuePlanChanges(NOW);

        assert.equal(result.applied, 0);
        assert.deepEqual(calls.written, [], 'nothing was written, so the change is still due');
        assert.deepEqual(calls.frozen, []);
        assert.equal(calls.audited.length, 1);
        const [entry] = calls.audited;
        assert.equal(entry.action, 'SCHEDULED_PLAN_CHANGE_FAILED');
        assert.deepEqual(entry.actor, {
            userId: null,
            email: 'platform',
            source: 'job',
            context: 'scheduled-plan-changes',
        });
        assert.equal(entry.entity, 'Subscription');
        assert.equal(entry.entityId, 'sub-1');
        assert.equal(entry.tenantId, 't1');
        assert.deepEqual(entry.changes, {
            tenantId: 't1',
            fromPlan: 'STANDARD',
            toPlan: 'STARTER',
            toCycle: 'MONTHLY',
            toPlanVersionId: 'pv-starter-2',
            reason: 'contract-refused',
            code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_IDENTITY_INCOMPLETE,
            params: { missing: ['street'] },
        });
        assert.equal(calls.errors.length, 1, 'said once in this run');
        assert.match(calls.errors[0], /t1/);
    });

    test('is tried again by every run, and audited once', async () => {
        const { calls, run } = theRun({ t1: standardDowngrading() }, { check: identityIncomplete });

        await run.materializeDuePlanChanges(NOW);
        await run.materializeDuePlanChanges(new Date(NOW.getTime() + 15 * 60_000));

        assert.equal(calls.composed.length, 2, 'the second run asked again');
        assert.equal(calls.audited.length, 1);
        assert.equal(calls.errors.length, 2, 'each run says it once');
    });

    test('is audited anew where the next run refuses it for another reason', async () => {
        // No subscriber yet; then one is created, and its address is incomplete.
        const { calls, run } = theRun(
            { t1: standardDowngrading() },
            { check: () => (calls.composed.length === 1 ? noSubscriber() : identityIncomplete()) },
        );

        await run.materializeDuePlanChanges(NOW);
        await run.materializeDuePlanChanges(new Date(NOW.getTime() + 15 * 60_000));

        assert.deepEqual(
            calls.audited.map(({ changes }) => changes.code),
            [
                SUBSCRIBER_ERROR_CODES.SUBSCRIBER_REQUIRED,
                SUBSCRIBER_ERROR_CODES.SUBSCRIBER_IDENTITY_INCOMPLETE,
            ],
        );
    });

    /** Audit entries of a change refused, then cancelled and scheduled again as `rescheduled`. */
    async function auditedWhenScheduledAgain(rescheduled) {
        const byTenant = { t1: standardDowngrading() };
        const { calls, run } = theRun(byTenant, { check: identityIncomplete });

        await run.materializeDuePlanChanges(NOW);
        byTenant.t1 = standardDowngrading(rescheduled);
        await run.materializeDuePlanChanges(new Date('2026-06-10T00:00:00.000Z'));
        return calls.audited;
    }

    test('is audited on its own where the plan and version are scheduled again for another day', async () => {
        const audited = await auditedWhenScheduledAgain({
            pendingEffectiveAt: new Date('2026-06-10T00:00:00.000Z'),
        });

        assert.equal(audited.length, 2);
    });

    test('is audited on its own where the plan and version are scheduled again in another rhythm', async () => {
        const audited = await auditedWhenScheduledAgain({ pendingBillingCycle: 'YEARLY' });

        assert.equal(audited.length, 2);
    });

    test('is audited again by the next run where the audit entry could not be written', async () => {
        let attempts = 0;
        const { calls, run } = theRun(
            { t1: standardDowngrading() },
            {
                check: identityIncomplete,
                audit: {
                    async log() {
                        attempts += 1;
                        if (attempts === 1) throw new Error('audit store down');
                    },
                },
            },
        );

        await run.materializeDuePlanChanges(NOW);
        await run.materializeDuePlanChanges(NOW);

        assert.equal(attempts, 2);
        assert.ok(calls.errors.some((line) => line.includes('SCHEDULED_PLAN_CHANGE_FAILED')));
    });

    test('holds no other tenant back', async () => {
        const { calls, run } = theRun(
            { t1: standardDowngrading(), t2: standardDowngrading({ id: 'sub-2' }) },
            { check: (tenantId) => (tenantId === 't1' ? identityIncomplete() : undefined) },
        );

        const result = await run.materializeDuePlanChanges(NOW);

        assert.equal(result.applied, 1);
        assert.deepEqual(
            calls.written.map(({ tenantId }) => tenantId),
            ['t2'],
        );
    });
});

describe('a scheduled change whose contract cannot be written with it', () => {
    test('rolls back, stays due, and is audited as not written with what the store said', async () => {
        const { calls, run } = theRun({ t1: standardDowngrading() }, { freeze: storeDown });

        const result = await run.materializeDuePlanChanges(NOW);

        assert.equal(result.applied, 0);
        assert.equal(calls.written.length, 1, 'nothing writes the subscription back');
        assert.equal(calls.rolledBack, 1);
        assert.equal(calls.audited.length, 1);
        const [{ action, changes }] = calls.audited;
        assert.equal(action, 'SCHEDULED_PLAN_CHANGE_FAILED');
        assert.deepEqual(changes, {
            tenantId: 't1',
            fromPlan: 'STANDARD',
            toPlan: 'STARTER',
            toCycle: 'MONTHLY',
            toPlanVersionId: 'pv-starter-2',
            reason: 'contract-not-written',
            error: 'Error: connection reset',
        });
        assert.equal(calls.errors.length, 1);
        assert.match(calls.errors[0], /connection reset/);
        assert.match(calls.errors[0], /It stays due/);
    });

    test('is refused with the contract’s own reason where it refused as it was written', async () => {
        const { calls, run } = theRun({ t1: standardDowngrading() }, { freeze: noSubscriber });

        await run.materializeDuePlanChanges(NOW);

        assert.equal(calls.rolledBack, 1);
        assert.deepEqual(
            calls.audited.map(({ changes }) => [changes.reason, changes.code]),
            [['contract-refused', SUBSCRIBER_ERROR_CODES.SUBSCRIBER_REQUIRED]],
        );
    });
});

// @requirement SC-CHG-011 — A decision taken against one state is not written into another
describe('a scheduled change whose contract was composed from what moved since', () => {
    /** A run in which the contract is found moved the first `times` it is written. */
    async function runMoved(times) {
        let writes = 0;
        const world = theRun(
            { t1: standardDowngrading() },
            { freeze: async () => ++writes > times },
        );
        const result = await world.run.materializeDuePlanChanges(NOW);
        return { calls: world.calls, result };
    }

    test('is decided again in the same run, and made', async () => {
        const { calls, result } = await runMoved(1);

        assert.equal(result.applied, 1);
        assert.equal(calls.rolledBack, 1);
        assert.equal(calls.written.length, 2);
        assert.deepEqual(calls.audited, []);
    });

    test('is made at the third decision, the last of a run', async () => {
        const { calls, result } = await runMoved(2);

        assert.equal(result.applied, 1);
        assert.deepEqual(calls.audited, []);
    });

    test('stays due where it moved before each of three, and is audited as moved', async () => {
        const { calls, result } = await runMoved(3);

        assert.equal(result.applied, 0);
        assert.equal(calls.rolledBack, 3);
        assert.deepEqual(
            calls.audited.map(({ changes }) => changes.reason),
            ['subscription-moved'],
        );
    });
});

describe('a scheduled change the run finds no subscription for', () => {
    test('writes nothing where contracts are frozen, since what they agreed to is not known', async () => {
        const { calls, run } = theRun({});
        // Due, and gone by the time the run reads it.
        run.query = { findDuePendingPlanChanges: async () => [dueOf(standardDowngrading())] };

        const result = await run.materializeDuePlanChanges(NOW);

        assert.equal(result.applied, 0);
        assert.deepEqual(calls.written, []);
        assert.equal(calls.errors.length, 1);
    });
});

describe('the audit entry of a scheduled change not made', () => {
    test('is declared, so the audit page can name it', () => {
        const declared = PLATFORM_CORE_MANIFEST_CONTRIBUTION.audit.actions.find(
            ({ key }) => key === 'SCHEDULED_PLAN_CHANGE_FAILED',
        );
        assert.ok(declared?.label);
        assert.equal(declared.severity, 'high');
    });
});
