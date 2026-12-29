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

/** What the entry of a change not made names, and of the tenant on STANDARD below. */
const asRecorded = ({ action, tenantId, entity, entityId, changes }) => [
    action,
    tenantId,
    entity,
    entityId,
    changes.reason,
    changes.fromPlan,
];
const recordedAs = (reason, tenantId = 't1') => [
    'SCHEDULED_PLAN_CHANGE_FAILED',
    tenantId,
    'Subscription',
    'sub-1',
    reason,
    'STANDARD',
];

/** A store that fails, as a database does. */
const storeDown = () => {
    throw new Error('connection reset');
};

/**
 * The run over the subscriptions in `byTenant`, every port it writes to
 * recorded. `check` is what composing a contract does and `freeze` what
 * writing it does; `rolledBack` counts the transactions undone. `names(due)`
 * is what the query answers for a change, in place of what its subscription
 * schedules, and a change is written while the cancellation it names stands.
 */
function theRun(
    byTenant,
    { check, freeze, audit, usage, inForceAt, beganAt, lines, charges, names = (due) => due } = {},
) {
    const contractFreeze = freezeOfAChange({ check, write: freeze, inForceAt, beganAt, lines });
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
                Object.keys(byTenant).map((t) => names(dueOf(byTenant[t], t))),
        },
        writes: {
            async changePlanImmediate(tenantId, input) {
                const { canceledAt } = byTenant[tenantId];
                const claimed = Number(input.expectedCanceledAt) === Number(canceledAt);
                if (claimed) calls.written.push({ tenantId, input });
                return { plan: input.planId, billingCycle: input.cycle, claimed };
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
            {
                plan: 'STARTER',
                planVersionId: 'pv-starter-2',
                boundAt: NOW,
                addOnsEnding: [],
                addOnsEndAt: NOW,
                addOnsLeftOut: [],
                addOnMoved: null,
                terms: null,
                onlyAsSuccessor: false,
            },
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
    /** The lines written by a port that says nothing of it, the contract in force since `beganAt`. */
    async function linesWritten(beganAt) {
        let written = null;
        const { calls, run } = theRun(
            { t1: standardDowngrading() },
            { beganAt, lines: LINES, freeze: async ({ next }) => (written = next.lineItems) },
        );
        await run.materializeDuePlanChanges(LATER);
        return { from: calls.frozen[0][3], written };
    }

    test('one that has to begin later says on its plan line that it prices from the date, whatever the freeze port says', async () => {
        const { from, written } = await linesWritten(NOW);

        assert.ok(from >= LATER, 'the contract begins when the run writes it');
        assert.deepEqual(written, [
            LINES[0],
            { kind: 'plan', metadata: { note: 'of the port', pricedFrom: NOW.toISOString() } },
        ]);
    });

    test('one that begins on the date is written as the port composed it', async () => {
        const { from, written } = await linesWritten();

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
            const [{ action, tenantId, entity, entityId, changes }] = calls.audited;
            assert.deepEqual(
                [action, tenantId, changes.reason, changes.fromPlan, changes.toPlan],
                ['SCHEDULED_PLAN_CHANGE_FAILED', 't1', 'failed', null, 'STARTER'],
            );
            assert.deepEqual([entity, entityId], ['Tenant', 't1'], 'no subscription to name');
            assert.match(changes.error, error);
        });
    }
});

// @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
describe('a scheduled change that cannot be decided', () => {
    for (const [what, options, error, subscription] of [
        ['the contracts in force cannot be read', { inForceAt: storeDown }, /connection reset/, {}],
        [
            'the account cannot be charged up to its date',
            { charges: { recordChargesBefore: async () => storeDown() } },
            /connection reset/,
            {},
        ],
        [
            'the query leaves out the moment it was scheduled for',
            {},
            /came without the moment it was scheduled for/,
            { pendingEffectiveAt: undefined },
        ],
    ]) {
        test(`${what}: it stays due, and is audited once in the runs that find it so`, async () => {
            const { calls, run } = theRun({ t1: standardDowngrading(subscription) }, options);

            assert.deepEqual(await run.materializeDuePlanChanges(NOW), { applied: 0 });
            await run.materializeDuePlanChanges(new Date(NOW.getTime() + 15 * 60_000));

            assert.deepEqual(calls.written, []);
            assert.equal(calls.errors.length, 2, 'each run says it once');
            assert.deepEqual(calls.audited.map(asRecorded), [recordedAs('failed')]);
            assert.match(calls.audited[0].changes.error, error);
        });
    }
});

// While a change is due by the subscription, its account waits for it. A query
// that describes it otherwise keeps every run from making it, so the operator
// has to read that somewhere.
// @requirement SC-CHG-043 — A due change that the application's query describes otherwise is recorded
describe('a change the query describes otherwise than its subscription schedules it', () => {
    const DAY = 86_400_000;
    const ENDS_LATER = {
        canceledAt: new Date('2026-06-01T08:00:00.000Z'),
        canceledEffectiveAt: new Date('2026-07-09T00:00:00.000Z'),
    };
    const AT_TWO = new Date('2026-06-08T02:00:00.000Z');

    for (const [what, scheduled, named, apart] of [
        [
            'leaves out the rhythm',
            {},
            { pendingBillingCycle: null },
            'rhythm: found none, now MONTHLY',
        ],
        [
            'spells the rhythm otherwise',
            {},
            { pendingBillingCycle: 'monthly' },
            'rhythm: found monthly, now MONTHLY',
        ],
        [
            'names the day of the moment only',
            { pendingEffectiveAt: AT_TWO },
            { pendingEffectiveAt: new Date('2026-06-08T00:00:00.000Z') },
            'moment: found 2026-06-08T00:00:00.000Z, now 2026-06-08T02:00:00.000Z',
        ],
        [
            'names a day still to come',
            {},
            { pendingEffectiveAt: new Date(NOW.getTime() + DAY) },
            'moment: found 2026-06-10T00:00:00.000Z, now 2026-06-09T00:00:00.000Z',
        ],
        [
            'names an end by its date that the subscription does not have',
            {},
            { canceledAt: NOW, canceledEffectiveAt: NOW },
            'cancelled: found 2026-06-09T00:00:00.000Z, now none; ' +
                'ends: found 2026-06-09T00:00:00.000Z, now none',
        ],
        [
            'leaves out that the subscription was cancelled',
            ENDS_LATER,
            { canceledAt: null, canceledEffectiveAt: null },
            'cancelled: found none, now 2026-06-01T08:00:00.000Z; ' +
                'ends: found none, now 2026-07-09T00:00:00.000Z',
        ],
    ]) {
        test(`a query that ${what}: it stays due, and is audited once with both readings`, async () => {
            const { calls, run } = theRun(
                { t1: standardDowngrading(scheduled) },
                { names: (due) => ({ ...due, ...named }) },
            );

            assert.deepEqual(await run.materializeDuePlanChanges(NOW), { applied: 0 });
            await run.materializeDuePlanChanges(new Date(NOW.getTime() + 15 * 60_000));

            assert.deepEqual(calls.written, []);
            assert.deepEqual(calls.audited.map(asRecorded), [recordedAs('query-disagrees')]);
            assert.ok(calls.audited[0].changes.error.includes(`(${apart})`));
        });
    }

    test('a store that failed the night before hides none of it: each is audited for its own cause', async () => {
        let storeFails = true;
        let named = {};
        const { calls, run } = theRun(
            { t1: standardDowngrading() },
            {
                inForceAt: () => (storeFails ? storeDown() : false),
                names: (due) => ({ ...due, ...named }),
            },
        );
        await run.materializeDuePlanChanges(NOW);
        storeFails = false;
        named = { canceledAt: NOW, canceledEffectiveAt: NOW };

        await run.materializeDuePlanChanges(NOW);

        assert.deepEqual(calls.audited.map(asRecorded), [
            recordedAs('failed'),
            recordedAs('query-disagrees'),
        ]);
    });

    test('of three tenants: each is audited, and the query is asked once more for all of them', async () => {
        let asked = 0;
        const { calls, run } = theRun(
            { t1: standardDowngrading(), t2: standardDowngrading(), t3: standardDowngrading() },
            {
                names: (due) => {
                    if (due.tenantId === 't1') asked += 1;
                    return { ...due, pendingBillingCycle: null };
                },
            },
        );

        await run.materializeDuePlanChanges(NOW);

        assert.deepEqual(
            calls.audited.map(asRecorded),
            ['t1', 't2', 't3'].map((tenantId) => recordedAs('query-disagrees', tenantId)),
        );
        assert.equal(asked, 2);
    });

    // The run finds the change to STARTER by the month; the tenant has moved it
    // to another rhythm since, and does so again around the second question.
    for (const [when, answers] of [
        ['just before the query answers again', (due, moved) => moved(due)],
        [
            'just after the query answered again',
            (due, moved) => {
                moved(due);
                return due;
            },
        ],
    ]) {
        test(`the tenant schedules anew ${when}: nothing is recorded, and the next run makes that one`, async () => {
            const byTenant = { t1: standardDowngrading({ pendingBillingCycle: 'YEARLY' }) };
            let asked = 0;
            const { calls, run } = theRun(byTenant, {
                names: (due) => {
                    asked += 1;
                    if (asked === 1) return { ...due, pendingBillingCycle: 'MONTHLY' };
                    if (asked > 2) return due;
                    return answers(due, () => {
                        byTenant.t1 = standardDowngrading();
                        return dueOf(byTenant.t1);
                    });
                },
            });

            assert.deepEqual(await run.materializeDuePlanChanges(NOW), { applied: 0 });
            assert.deepEqual(calls.audited, []);

            assert.deepEqual(await run.materializeDuePlanChanges(NOW), { applied: 1 });
            assert.equal(calls.written[0].input.cycle, 'MONTHLY');
        });
    }

    test('a query that leaves out only when it ends: the change is made, and its contract ends with the subscription', async () => {
        const canceledAt = new Date(NOW.getTime() + DAY);
        const { calls, run } = theRun(
            { t1: standardDowngrading({ ...ENDS_LATER, canceledAt }) },
            { names: (due) => ({ ...due, canceledEffectiveAt: null }) },
        );

        const made = await run.materializeDuePlanChanges(new Date(NOW.getTime() + 3 * DAY));

        assert.deepEqual(made, { applied: 1 });
        assert.deepEqual(calls.composed.at(-1)[2], {
            effectiveFrom: NOW,
            cycle: 'MONTHLY',
            endsAt: ENDS_LATER.canceledEffectiveAt,
        });
        assert.deepEqual(calls.written[0].input.periodEnd, ENDS_LATER.canceledEffectiveAt);
        assert.deepEqual(calls.audited, []);
    });

    // What the query names is the change due at NOW, as before each of these.
    for (const [what, scheduled] of [
        [
            'the change was withdrawn',
            { pendingPlan: null, pendingBillingCycle: null, pendingEffectiveAt: null },
        ],
        [
            'it is scheduled for a millisecond later',
            { pendingEffectiveAt: new Date(NOW.getTime() + 1) },
        ],
        ['the subscription ended by its date', { canceledAt: NOW, canceledEffectiveAt: NOW }],
        ['the subscription is in its trial', { status: 'TRIAL', pendingBillingCycle: null }],
    ]) {
        test(`${what}: no account waits, and nothing is recorded`, async () => {
            const { calls, run } = theRun(
                { t1: standardDowngrading(scheduled) },
                { names: () => dueOf(standardDowngrading()) },
            );

            assert.deepEqual(await run.materializeDuePlanChanges(NOW), { applied: 0 });

            assert.deepEqual([calls.written, calls.audited], [[], []]);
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
