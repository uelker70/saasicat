// @requirement SC-CHG-026 — A scheduled plan change takes effect with its contract, or stays due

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
import { NO_SCHEDULED_CHANGE, SUBSCRIBER_ERROR_CODES } from '@saasicat/core';

import { PLATFORM_CORE_MANIFEST_CONTRIBUTION } from '../dist/admin/index.js';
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
 * recorded. `check` is what asking the contract first does, `freeze` what
 * writing it does, `takeBack` whether a write that puts a row back claims it,
 * given that write's input.
 */
function theRun(
    byTenant,
    { check = async () => {}, freeze = async () => {}, takeBack = () => true, audit } = {},
) {
    const calls = {
        checked: [],
        written: [],
        frozen: [],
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
                const claimed = input.putsBack ? takeBack(input) : true;
                return { plan: input.planId, billingCycle: input.cycle, claimed };
            },
        },
        entitlements: { invalidateTenant: (tenantId) => calls.invalidated.push(tenantId) },
        contractFreeze: {
            async assertContractFor(...args) {
                calls.checked.push(args);
                await check(...args);
            },
            async freezeOnPlanChange(...args) {
                calls.frozen.push(args);
                await freeze(...args);
            },
            // The contract in force when the change was scheduled for is the
            // one in force now: nothing was written in between.
            async hasContractInForce() {
                return true;
            },
        },
        usage: { findForTenant: async (tenantId) => byTenant[tenantId] ?? null },
        audit: audit ?? { log: async (entry) => calls.audited.push(entry) },
    });
    run.logger = { error: (line) => calls.errors.push(line), log() {} };
    return { calls, run };
}

describe('a scheduled change whose contract is written', () => {
    test('is applied, and its contract records what was agreed when it was scheduled', async () => {
        const { calls, run } = theRun({ t1: standardDowngrading() });

        const result = await run.materializeDuePlanChanges(NOW);

        assert.equal(result.applied, 1);
        assert.equal(calls.written.length, 1, 'the change alone was written');
        assert.equal(calls.written[0].input.putsBack, undefined);
        const [[tenantId, plan, cycle, from, endsAt, terms]] = calls.frozen;
        assert.deepEqual(
            [tenantId, plan, cycle, from, endsAt],
            ['t1', 'STARTER', 'MONTHLY', NOW, null],
        );
        assert.deepEqual(terms, { agreed: AGREED });
        assert.deepEqual(calls.audited, []);
    });

    test('is asked of its whole contract first: the plan, the version quoted, the rhythm, from the moment it was scheduled for', async () => {
        const { calls, run } = theRun({ t1: standardDowngrading() });

        // A day late: the contract still begins when the change was scheduled for.
        await run.materializeDuePlanChanges(new Date('2026-06-10T00:00:00.000Z'));

        assert.deepEqual(calls.checked, [
            [
                't1',
                { plan: 'STARTER', planVersionId: 'pv-starter-2' },
                { effectiveFrom: NOW, cycle: 'MONTHLY', endsAt: null },
                { endsAddOns: [] },
            ],
        ]);
    });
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

        assert.equal(calls.checked.length, 2, 'the second run asked again');
        assert.equal(calls.audited.length, 1);
        assert.equal(calls.errors.length, 2, 'each run says it once');
    });

    test('is audited anew where the next run refuses it for another reason', async () => {
        // No subscriber yet; then one is created, and its address is incomplete.
        const { calls, run } = theRun(
            { t1: standardDowngrading() },
            { check: () => (calls.checked.length === 1 ? noSubscriber() : identityIncomplete()) },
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

describe('a scheduled change whose contract cannot be written after it', () => {
    test('is put back as it was read, still due, and audited as not written', async () => {
        const read = standardDowngrading();
        const { calls, run } = theRun({ t1: read }, { freeze: storeDown });

        const result = await run.materializeDuePlanChanges(NOW);

        assert.equal(result.applied, 0);
        assert.equal(calls.written.length, 2, 'the change, then the take-back');
        const { input: back } = calls.written[1];
        assert.equal(back.planId, 'STANDARD');
        assert.equal(back.cycle, 'YEARLY');
        assert.equal(back.quotedPlanVersionId, 'pv-standard-1');
        assert.equal(
            back.expectedPlanVersionId,
            'pv-starter-2',
            'claimed on what the change bound',
        );
        const [{ input: made }] = calls.written;
        assert.deepEqual(back.putsBack, {
            status: 'ACTIVE',
            currentPeriodStart: read.currentPeriodStart,
            currentPeriodEnd: read.currentPeriodEnd,
            billingAnchorDay: 9,
            billingTimeZone: null,
            scheduledChange: {
                pendingPlan: 'STARTER',
                pendingBillingCycle: 'MONTHLY',
                pendingEffectiveAt: NOW,
                pendingChangeVersionId: 'pv-starter-2',
                pendingTermsVersion: AGREED.termsVersion,
                pendingCancellationNoticeDays: AGREED.cancellationNoticeDays,
                pendingAgreedAt: AGREED.agreedAt,
            },
            // Claimed over the row only as the change left it.
            asChanged: {
                plan: 'STARTER',
                billingCycle: 'MONTHLY',
                status: 'ACTIVE',
                currentPeriodStart: made.periodStart,
                currentPeriodEnd: made.periodEnd,
                billingAnchorDay: 9,
                // Opened by the run of an installation that names no zone.
                billingTimeZone: 'UTC',
                scheduledChange: NO_SCHEDULED_CHANGE,
            },
        });
        assert.notEqual(made.periodStart, read.currentPeriodStart, 'the change opened a window');
        assert.deepEqual(
            calls.audited.map(({ action, changes }) => [action, changes.reason, changes.putBack]),
            [['SCHEDULED_PLAN_CHANGE_FAILED', 'contract-not-written', true]],
        );
        assert.ok(calls.invalidated.includes('t1'));
        assert.ok(calls.errors.some((line) => line.includes('It stays due')));
    });

    test('a change to another plan that names no version is claimed back on no binding, and stays due', async () => {
        // Scheduled where no repository read versions: the write binds the
        // version of STARTER on sale, which the run does not know.
        const boundOnSale = 'pv-starter-3';
        const read = standardDowngrading({ pendingChangeVersionId: null });
        const { calls, run } = theRun(
            { t1: read },
            {
                freeze: storeDown,
                takeBack: ({ expectedPlanVersionId }) =>
                    expectedPlanVersionId === undefined || expectedPlanVersionId === boundOnSale,
            },
        );

        await run.materializeDuePlanChanges(NOW);

        const { input: back } = calls.written[1];
        assert.equal(back.expectedPlanVersionId, undefined, 'no binding claimed');
        assert.equal(back.putsBack.scheduledChange.pendingPlan, 'STARTER', 'still scheduled');
        assert.deepEqual(
            calls.audited.map(({ changes }) => [changes.reason, changes.putBack]),
            [['contract-not-written', true]],
        );
    });

    test('a change that keeps its version is claimed back on the version it kept', async () => {
        const { calls, run } = theRun(
            { t1: standardDowngrading({ pendingPlan: 'STANDARD', pendingChangeVersionId: null }) },
            { freeze: storeDown },
        );

        await run.materializeDuePlanChanges(NOW);

        assert.equal(calls.written[1].input.expectedPlanVersionId, 'pv-standard-1');
    });

    test('where it cannot be put back either, the audit says so', async () => {
        const { calls, run } = theRun(
            { t1: standardDowngrading() },
            { freeze: storeDown, takeBack: () => false },
        );

        const result = await run.materializeDuePlanChanges(NOW);

        assert.equal(result.applied, 0);
        assert.deepEqual(
            calls.audited.map(({ changes }) => [changes.reason, changes.putBack]),
            [['contract-not-written', false]],
        );
        assert.ok(calls.errors.some((line) => line.includes('could not be taken back')));
        assert.ok(
            calls.errors.some((line) => line.includes('it is no longer due')),
            'the log does not promise a next run',
        );
        assert.ok(!calls.errors.some((line) => line.includes('stays due')));
    });
});

describe('a scheduled change the run finds no subscription for', () => {
    test('writes nothing where contracts are frozen, since nothing could be put back', async () => {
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
