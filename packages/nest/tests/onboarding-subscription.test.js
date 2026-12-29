// Smoke tests for TenantBillingController.completeOnboardingSubscription.
// Instantiated directly without NestJS bootstrap; SubscriptionWritePort,
// SubscriptionUsagePort, EntitlementService, PlanChangePreviewService,
// PromoCodesService are minimally stubbed.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    BadRequestException,
    Logger,
    NotFoundException,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    SUBSCRIBER_ERROR_CODES,
    resolveErrorMessage,
} from '@saasicat/core';
import { PlanChangePreviewService, givenPlanCatalogSource } from '../dist/billing/index.js';
import { entitlementsGranting } from './helpers/subscription-fixtures.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

function buildEntitlement() {
    return {
        ...entitlementsGranting({ plan: 'SPORT', quotas: {} }),
        invalidations: [],
        ...NAMES_AS_WRITTEN,
        invalidateTenant(t) {
            this.invalidations.push(t);
        },
    };
}

function buildSub({ plan = 'STARTER', status = 'TRIAL', id = 'sub-1' } = {}) {
    return {
        id,
        plan,
        billingCycle: 'MONTHLY',
        status,
        isPilot: false,
        pilotEndsAt: null,
        trialEndsAt: new Date('2026-06-01'),
        startedAt: new Date('2026-05-01'),
        currentPeriodStart: null,
        currentPeriodEnd: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        planVersion: {
            id: 'pv-1',
            planId: plan,
            version: 1,
            publishedAt: new Date('2025-01-01'),
            supersededAt: null,
            changeNote: null,
        },
    };
}

/** The version of a plan on sale, which an activation binds. */
const ON_SALE = 'pv-sport-2';

function buildPlanPreview({ blockers = [] } = {}) {
    return {
        async preview() {
            return { blockers, target: { planVersionId: ON_SALE }, addOnsEnding: [] };
        },
    };
}

function buildWritePort() {
    return {
        changePlanCalls: [],
        async changePlanImmediate(tenantId, input) {
            this.changePlanCalls.push({ tenantId, input });
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
        async schedulePlanChange() {},
        async cancelSubscription() {
            return { canceledAt: null, status: 'ACTIVE' };
        },
    };
}

/** Redeems a code, or throws `fails`. */
function buildPromoStub({ fails = null } = {}) {
    return {
        redeemCalls: [],
        async redeem(input) {
            this.redeemCalls.push(input);
            if (fails) throw fails;
            return {
                id: 'red-1',
                promoCodeId: 'p1',
                subscriptionId: input.subscriptionId,
                tenantId: input.tenantId,
                appliedValueType: 'PERCENT',
                appliedValue: '20',
                appliedDurationType: 'ONCE',
                appliedDurationValue: null,
                startsAt: new Date('2026-05-10T00:00:00Z'),
                endsAt: null,
                status: 'ACTIVE',
                redeemedAt: new Date('2026-05-10T00:00:00Z'),
                reversedAt: null,
            };
        },
    };
}

/**
 * The subscription as a store reads it: `before`, with what the sequential
 * write port last wrote over it — the plan, the rhythm, the status and the
 * window it opened, and no change scheduled.
 */
function writtenBy(write, before) {
    return {
        async findForTenant() {
            const written = write.changePlanCalls?.at(-1)?.input;
            if (!written) return before;
            const read = {
                ...before,
                plan: written.planId,
                billingCycle: written.cycle,
                pendingPlan: null,
            };
            if (written.nextStatus) read.status = written.nextStatus;
            if (written.periodStart) {
                read.currentPeriodStart = written.periodStart;
                read.currentPeriodEnd = written.periodEnd;
            }
            return read;
        },
    };
}

function buildController(overrides = {}) {
    const subscriptionWrite = overrides.subscriptionWrite ?? buildWritePort();
    return tenantBillingRoutes({
        entitlements: overrides.entitlements ?? buildEntitlement(),
        planPreview: overrides.planPreview ?? buildPlanPreview(),
        subscriptionUsage:
            overrides.subscriptionUsage ??
            writtenBy(subscriptionWrite, overrides.before ?? buildSub()),
        usageSnapshot: overrides.usageSnapshot ?? { snapshot: async () => ({}) },
        subscriptionWrite,
        tenantIdResolver: overrides.tenantIdResolver ?? (() => 't1'),
        userIdResolver: overrides.userIdResolver ?? (() => 'u1'),
        blockedPlans: overrides.blockedPlans ?? null,
        promoCodes: overrides.promoCodes ?? null,
        auditService: overrides.auditService ?? null,
        userEmailResolver: overrides.userEmailResolver ?? null,
        auditContextResolver: overrides.auditContextResolver ?? null,
        subscriptionBundles: overrides.subscriptionBundles ?? null,
        onboardingAddOns: overrides.onboardingAddOns,
        contractFreeze: overrides.contractFreeze ?? null,
        trialProjection: overrides.trialProjection ?? null,
        charges: overrides.charges ?? null,
        transactions: overrides.transactions,
    });
}

/** The refusal a promo code out of its time is redeemed with. */
const codeExpired = () =>
    new BadRequestException({
        code: 'PROMO_CODE_NOT_REDEEMABLE',
        message: 'Code cannot be redeemed: EXPIRED',
        params: { reason: 'EXPIRED' },
    });

/** The refusal of a promo code there is none of. */
const codeUnknown = () =>
    new BadRequestException({
        code: 'PROMO_CODE_NOT_FOUND',
        message: 'Code not found',
        params: { promoCodeId: null, promoCode: 'EINS' },
    });

/** The warning `code` with `params`, its English the shipped catalogue's. */
const warned = (code, params) => ({
    code,
    message: resolveErrorMessage({ code, params }, {}, ERROR_MESSAGES_EN),
    params,
});

function buildAudit() {
    return {
        calls: [],
        async log(input) {
            this.calls.push(input);
        },
    };
}

test('onboarding sets the plan; on TRIAL the trial window is kept', async () => {
    const write = buildWritePort();
    const ent = buildEntitlement();
    const ctrl = buildController({ subscriptionWrite: write, entitlements: ent });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(result.plan, 'SPORT');
    assert.equal(result.billingCycle, 'YEARLY');
    assert.equal(result.promoRedemption, null);
    assert.deepEqual(result.warnings, []);

    // changePlanImmediate on TRIAL: periodStart/periodEnd null, nextStatus null
    assert.equal(write.changePlanCalls.length, 1);
    assert.equal(write.changePlanCalls[0].input.periodStart, null);
    assert.equal(write.changePlanCalls[0].input.periodEnd, null);
    assert.equal(write.changePlanCalls[0].input.nextStatus, null);

    // EntitlementCache was invalidated
    assert.deepEqual(ent.invalidations, ['t1']);
});

test('onboarding from ACTIVE status sets a new period window + ACTIVE status', async () => {
    const write = buildWritePort();
    const ctrl = buildController({
        subscriptionWrite: write,
        subscriptionUsage: {
            findForTenant: async () => buildSub({ status: 'ACTIVE' }),
        },
    });

    await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    const call = write.changePlanCalls[0].input;
    assert.ok(call.periodStart instanceof Date, 'periodStart must be a Date');
    assert.ok(call.periodEnd instanceof Date, 'periodEnd must be a Date');
    assert.equal(call.nextStatus, 'ACTIVE');
});

// @requirement SC-REG-015 — A promotional code is re-checked every time the price is shown
// @requirement SC-PROMO-009 — A plan may be marked as not discountable
test('onboarding with promoCode + PromoCodesService redeems atomically', async () => {
    const write = buildWritePort();
    const promo = buildPromoStub();
    const ctrl = buildController({ subscriptionWrite: write, promoCodes: promo });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY', promoCode: 'einsteiger20' },
    );

    assert.equal(promo.redeemCalls.length, 1);
    assert.equal(promo.redeemCalls[0].subscriptionId, 'sub-1');
    assert.equal(promo.redeemCalls[0].tenantId, 't1');
    assert.equal(result.promoRedemption?.code, 'EINSTEIGER20');
    assert.equal(result.promoRedemption?.discount.valueType, 'PERCENT');
    assert.deepEqual(result.warnings, []);
});

test('onboarding without PromoCodesService reports promoCode as a warning, persists the plan anyway', async () => {
    const write = buildWritePort();
    const ctrl = buildController({ subscriptionWrite: write, promoCodes: null });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY', promoCode: 'EINSTEIGER20' },
    );

    assert.equal(write.changePlanCalls.length, 1);
    assert.equal(result.promoRedemption, null);
    assert.deepEqual(result.warnings, [
        warned('ONBOARDING_PROMO_NOT_AVAILABLE', { promoCode: 'EINSTEIGER20' }),
    ]);
});

test('onboarding without SubscriptionUsageRecord.id reports promoCode as a warning', async () => {
    const write = buildWritePort();
    const promo = buildPromoStub();
    const ctrl = buildController({
        subscriptionWrite: write,
        promoCodes: promo,
        subscriptionUsage: {
            findForTenant: async () => {
                const sub = buildSub();
                delete sub.id;
                return sub;
            },
        },
    });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY', promoCode: 'EINSTEIGER20' },
    );

    assert.equal(promo.redeemCalls.length, 0);
    assert.equal(result.promoRedemption, null);
    assert.deepEqual(result.warnings, [
        warned('ONBOARDING_PROMO_NOT_AVAILABLE', { promoCode: 'EINSTEIGER20' }),
    ]);
});

test('onboarding on a failed promo redeem persists plan + warning', async () => {
    const write = buildWritePort();
    const promo = buildPromoStub({ fails: codeExpired() });
    const ctrl = buildController({ subscriptionWrite: write, promoCodes: promo });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY', promoCode: 'EXPIREDCODE' },
    );

    assert.equal(write.changePlanCalls.length, 1, 'plan was changed');
    assert.equal(result.promoRedemption, null);
    assert.deepEqual(result.warnings, [warned('PROMO_CODE_NOT_REDEEMABLE', { reason: 'EXPIRED' })]);
});

// @requirement SC-PLAN-021 — A plan that is not sold self-service says so and says who to ask
// @requirement SC-REG-013 — A plan that does not exist and one that is not on offer answer the same
test('onboarding throws ForbiddenException for blocked self-service plans', async () => {
    const ctrl = buildController({
        blockedPlans: { asTarget: ['ENTERPRISE'], asSource: [] },
    });

    const err = await ctrl
        .completeOnboardingSubscription(
            { user: { tenantId: 't1', sub: 'u1' } },
            { plan: 'ENTERPRISE', billingCycle: 'YEARLY' },
        )
        .then(
            () => null,
            (e) => e,
        );
    assert.ok(err, 'expected the blocked plan to be refused');

    // The refusal says what the shipped catalogue says, and carries the value
    // that catalogue names. Without `planName` the template renders the brace.
    const body = err.getResponse();
    assert.equal(body.code, 'PLAN_NOT_SELF_SERVICE');
    assert.equal(
        body.message,
        'ENTERPRISE is only available under a special contract. Please contact your provider.',
    );
    assert.equal(body.params.planName, 'ENTERPRISE');
    assert.equal(body.params.planKey, 'ENTERPRISE');
});

// @requirement SC-REG-017 — Add-ons chosen during sign-up never cost somebody their plan
test('onboarding throws BadRequestException when plan-change blockers are active', async () => {
    const ctrl = buildController({
        planPreview: buildPlanPreview({ blockers: ['QUOTA_EXCEEDED:members'] }),
    });

    await assert.rejects(
        () =>
            ctrl.completeOnboardingSubscription(
                { user: { tenantId: 't1', sub: 'u1' } },
                { plan: 'STARTER', billingCycle: 'MONTHLY' },
            ),
        /The plan change is blocked/,
    );
});

test('onboarding throws NotFoundException without a subscription', async () => {
    const ctrl = buildController({
        subscriptionUsage: { findForTenant: async () => null },
    });

    await assert.rejects(
        () =>
            ctrl.completeOnboardingSubscription(
                { user: { tenantId: 't404', sub: 'u1' } },
                { plan: 'SPORT', billingCycle: 'YEARLY' },
            ),
        /No subscription/,
    );
});

// @requirement SC-AUD-001 — Every administrative action records who did it, from where, and when
test('onboarding writes an audit log with COMPLETE_ONBOARDING_SUBSCRIPTION', async () => {
    const audit = buildAudit();
    const ctrl = buildController({ auditService: audit });

    await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1', email: 'admin@verein.de' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(audit.calls.length, 1);
    const [call] = audit.calls;
    assert.equal(call.action, 'COMPLETE_ONBOARDING_SUBSCRIPTION');
    assert.equal(call.entity, 'Subscription');
    assert.equal(call.entityId, 't1');
    assert.equal(call.actor.userId, 'u1');
    assert.equal(call.actor.email, 'admin@verein.de');
    assert.equal(call.actor.source, 'web');
    assert.equal(call.changes.plan, 'SPORT');
    assert.equal(call.changes.promoRedeemed, false);
});

test('onboarding without AdminAuditService writes no audit log (silent)', async () => {
    const ctrl = buildController({ auditService: null });

    // Must not throw — audit log is optional
    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(result.plan, 'SPORT');
});

test('onboarding falls back to email "unknown" when req.user.email is missing', async () => {
    const audit = buildAudit();
    const ctrl = buildController({ auditService: audit });

    await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } }, // NO email
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(audit.calls.length, 1);
    assert.equal(audit.calls[0].actor.email, 'unknown');
});

test('onboarding uses customEmailResolver when injected', async () => {
    const audit = buildAudit();
    const ctrl = buildController({
        auditService: audit,
        userEmailResolver: (req) => `${req.user?.sub}@override.test`,
    });

    await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1', email: 'real@verein.de' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    // Custom resolver takes precedence over req.user.email
    assert.equal(audit.calls[0].actor.email, 'u1@override.test');
});

test('onboarding uses the x-session-id header as audit context', async () => {
    const audit = buildAudit();
    const ctrl = buildController({ auditService: audit });

    await ctrl.completeOnboardingSubscription(
        {
            user: { tenantId: 't1', sub: 'u1' },
            headers: { 'x-session-id': 'sess-42' },
        },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(audit.calls[0].actor.context, 'sess-42');
});

test('atomic path: applyOnboardingSelection is used, sequential calls are avoided', async () => {
    let appliedCalls = 0;
    let changePlanCalls = 0;
    const atomicWrite = {
        async applyOnboardingSelection(tenantId, input, redeemCb) {
            appliedCalls++;
            // In the atomic path the adapter MUST call the promo callback itself
            const promoRedemption = redeemCb ? await redeemCb({/* stub-tx */}, 'sub-1') : null;
            return {
                plan: input.planId,
                billingCycle: input.cycle,
                subscriptionId: 'sub-1',
                promoRedemption,
                claimed: true,
            };
        },
        async changePlanImmediate() {
            changePlanCalls++;
            return { plan: 'unused', billingCycle: 'unused' };
        },
        async schedulePlanChange() {},
        async cancelSubscription() {
            return { canceledAt: null, status: 'ACTIVE' };
        },
    };
    const ctrl = buildController({ subscriptionWrite: atomicWrite });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(appliedCalls, 1, 'the atomic path must be called');
    assert.equal(changePlanCalls, 0, 'sequential changePlanImmediate must NOT run additionally');
    assert.equal(result.plan, 'SPORT');
});

// @requirement SC-BUN-118 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
test('atomic path: the plan and the code are written on the transaction that holds the lock', async () => {
    const lockHeldOn = { held: 'the lock' };
    const writtenOn = [];
    const redeemedOn = [];
    const atomicWrite = {
        async applyOnboardingSelection(tenantId, input, redeemCb, tx) {
            writtenOn.push(tx);
            const promoRedemption = await redeemCb(tx, 'sub-1');
            return {
                plan: input.planId,
                billingCycle: input.cycle,
                promoRedemption,
                claimed: true,
            };
        },
    };
    const promo = {
        async redeemInTransaction(input, tx) {
            redeemedOn.push(tx);
            return buildPromoStub().redeem(input);
        },
    };
    const ctrl = buildController({
        subscriptionWrite: atomicWrite,
        promoCodes: promo,
        transactions: { run: (work) => work(lockHeldOn) },
    });

    await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY', promoCode: 'SAVE20' },
    );

    assert.deepEqual(writtenOn, [lockHeldOn], 'the activation went on another connection');
    assert.deepEqual(redeemedOn, [lockHeldOn], 'the code was redeemed on another connection');
});

/** An atomic onboarding write that records when it ran among `events`. */
function atomicWriteRecording(events) {
    return {
        async applyOnboardingSelection(tenantId, input) {
            events.push('write');
            return {
                plan: input.planId,
                billingCycle: input.cycle,
                subscriptionId: 'sub-1',
                promoRedemption: null,
                claimed: true,
            };
        },
        async changePlanImmediate() {
            throw new Error('legacy path must NOT be hit');
        },
        async schedulePlanChange() {},
        async cancelSubscription() {
            return { canceledAt: null, status: 'ACTIVE' };
        },
    };
}

/**
 * A freeze port that records what it is asked, and what it freezes; `check`
 * is what asking does, `freeze` what writing the contract does.
 */
function freezeRecording(
    events,
    asked,
    freezeCalls,
    { check = async () => {}, freeze = async () => {} } = {},
) {
    return {
        writeContractDue: async () => false,
        async assertPartyFor() {
            throw new Error('an activation is asked of its whole contract');
        },
        async assertContractFor(...args) {
            events.push('asked');
            asked.push(args);
            await check(...args);
        },
        async freezeOnPlanChange(tenantId, plan, cycle, now, endsAt) {
            events.push('freeze');
            freezeCalls.push({ tenantId, plan, cycle, now, endsAt });
            await freeze();
        },
    };
}

// @requirement SC-CHG-027 — An activation asks its contract first, and stands where only writing it fails
test('atomic path: successful non-trial plan change freezes the subscription contract', async () => {
    const freezeCalls = [];
    const asked = [];
    const events = [];
    const ctrl = buildController({
        subscriptionWrite: atomicWriteRecording(events),
        subscriptionUsage: {
            findForTenant: async () => buildSub({ status: 'ACTIVE' }),
        },
        contractFreeze: freezeRecording(events, asked, freezeCalls),
    });

    await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(freezeCalls.length, 1);
    assert.deepEqual(
        {
            tenantId: freezeCalls[0].tenantId,
            plan: freezeCalls[0].plan,
            cycle: freezeCalls[0].cycle,
        },
        { tenantId: 't1', plan: 'SPORT', cycle: 'YEARLY' },
    );
    assert.ok(freezeCalls[0].now instanceof Date);
    // Asked before the write, of the contract the freeze then writes: the plan
    // at the version on sale, which the activation binds.
    assert.deepEqual(events, ['asked', 'write', 'freeze']);
    const [[tenantId, target, intended]] = asked;
    assert.equal(tenantId, 't1');
    assert.deepEqual(target, { plan: 'SPORT', planVersionId: ON_SALE });
    assert.deepEqual([intended.cycle, intended.endsAt], ['YEARLY', freezeCalls[0].endsAt ?? null]);
    assert.ok(freezeCalls[0].now - intended.effectiveFrom < 1000);
});

// @requirement SC-CHG-027 — An activation asks its contract first, and stands where only writing it fails
test('an activation whose contract is refused before it is written writes nothing, with the contract’s reason', async () => {
    const events = [];
    const bundles = buildSubscriptionBundlesStub();
    const ctrl = buildController({
        subscriptionWrite: atomicWriteRecording(events),
        subscriptionBundles: bundles,
        subscriptionUsage: { findForTenant: async () => buildSub({ status: 'ACTIVE' }) },
        contractFreeze: freezeRecording(events, [], [], {
            check: () => {
                throw new UnprocessableEntityException({
                    code: SUBSCRIBER_ERROR_CODES.SUBSCRIBER_IDENTITY_INCOMPLETE,
                    message: 'The subscriber’s address is incomplete.',
                    params: { missing: ['street'] },
                });
            },
        }),
    });

    await assert.rejects(
        ctrl.completeOnboardingSubscription(
            { user: { tenantId: 't1', sub: 'u1' } },
            {
                plan: 'SPORT',
                billingCycle: 'YEARLY',
                bundleVersionIds: ['11111111-2222-3333-4444-555555555555'],
            },
        ),
        (error) =>
            error.getResponse().code === SUBSCRIBER_ERROR_CODES.SUBSCRIBER_IDENTITY_INCOMPLETE,
    );
    assert.deepEqual(events, ['asked'], 'nothing written, nothing frozen');
    assert.equal(bundles.addCalls.length, 0, 'no add-on booked');
});

// @requirement SC-CHG-027 — An activation asks its contract first, and stands where only writing it fails
test('an activation whose contract the store fails to write after it stands, and nothing is taken back', async () => {
    const events = [];
    const charged = [];
    const ctrl = buildController({
        subscriptionWrite: atomicWriteRecording(events),
        subscriptionUsage: { findForTenant: async () => buildSub({ status: 'ACTIVE' }) },
        contractFreeze: freezeRecording(events, [], [], {
            freeze: () => {
                throw new Error('connection reset');
            },
        }),
        charges: {
            async recordDueCharges(tenantId) {
                charged.push(tenantId);
                return [];
            },
        },
    });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(result.plan, 'SPORT');
    assert.deepEqual(events, ['asked', 'write', 'freeze'], 'written once, never put back');
    assert.deepEqual(charged, ['t1'], 'the journal is asked, and waits for the contract');
});

test('a trial is not asked: it commits to no period, and its contract is frozen when it converts', async () => {
    const asked = [];
    const freezeCalls = [];
    const ctrl = buildController({
        subscriptionWrite: atomicWriteRecording([]),
        subscriptionUsage: {
            findForTenant: async () => buildSub({ status: 'TRIAL' }),
        },
        contractFreeze: freezeRecording([], asked, freezeCalls),
    });

    await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.deepEqual(asked, []);
    assert.deepEqual(freezeCalls, []);
});

test('atomic path: adapter error throws BadRequestException (no half-state)', async () => {
    const failingAtomic = {
        async applyOnboardingSelection() {
            throw new Error('plan-update collision in tx');
        },
        async changePlanImmediate() {
            throw new Error('legacy path must NOT be hit');
        },
        async schedulePlanChange() {},
        async cancelSubscription() {
            return { canceledAt: null, status: 'ACTIVE' };
        },
    };
    const ctrl = buildController({ subscriptionWrite: failingAtomic });

    await assert.rejects(
        () =>
            ctrl.completeOnboardingSubscription(
                { user: { tenantId: 't1', sub: 'u1' } },
                { plan: 'SPORT', billingCycle: 'YEARLY' },
            ),
        /The account could not be created/,
    );
});

test('atomic path: promo-redeem callback is called with subscriptionId', async () => {
    let calledWithSubId = null;
    const atomicWrite = {
        async applyOnboardingSelection(tenantId, input, redeemCb) {
            const promoRedemption = redeemCb ? await redeemCb({}, 'sub-from-tx-42') : null;
            return {
                plan: input.planId,
                billingCycle: input.cycle,
                subscriptionId: 'sub-from-tx-42',
                promoRedemption,
                claimed: true,
            };
        },
        async changePlanImmediate() {
            return { plan: '', billingCycle: '' };
        },
        async schedulePlanChange() {},
        async cancelSubscription() {
            return { canceledAt: null, status: 'ACTIVE' };
        },
    };
    const promo = {
        async redeemInTransaction(input, _tx) {
            calledWithSubId = input.subscriptionId;
            return {
                id: 'red-1',
                promoCodeId: 'p1',
                subscriptionId: input.subscriptionId,
                tenantId: input.tenantId,
                appliedValueType: 'PERCENT',
                appliedValue: '20',
                appliedDurationType: 'ONCE',
                appliedDurationValue: null,
                startsAt: new Date('2026-05-10T00:00:00Z'),
                endsAt: null,
                status: 'ACTIVE',
                redeemedAt: new Date(),
                reversedAt: null,
            };
        },
        async redeem() {
            throw new Error('atomic path must use redeemInTransaction, not redeem');
        },
    };
    const ctrl = buildController({ subscriptionWrite: atomicWrite, promoCodes: promo });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY', promoCode: 'EINSTEIGER20' },
    );

    assert.equal(calledWithSubId, 'sub-from-tx-42');
    assert.equal(result.promoRedemption?.code, 'EINSTEIGER20');
});

test('fallback path kicks in when the adapter does NOT implement applyOnboardingSelection', async () => {
    // buildWritePort() provides NO applyOnboardingSelection — the fallback path must become active
    const write = buildWritePort();
    const ctrl = buildController({ subscriptionWrite: write });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(write.changePlanCalls.length, 1, 'sequential changePlanImmediate must run');
    assert.equal(result.plan, 'SPORT');
    // A sale at the version in effect, as the atomic path binds it.
    assert.equal(write.changePlanCalls[0].input.keepsBoundVersion, false);
});

test('onboarding catches audit failures (write path stays green)', async () => {
    const failingAudit = {
        async log() {
            throw new Error('audit-port unreachable');
        },
    };
    const ctrl = buildController({ auditService: failingAudit });

    // Must not throw — audit failure is swallowed
    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY' },
    );

    assert.equal(result.plan, 'SPORT');
});

// ─── P11.7.3: Bundle booking in onboarding ──────────────────────────────

function buildSubscriptionBundlesStub({
    failOn = null,
    failsWith = (id) =>
        new UnprocessableEntityException({
            code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
            message: `Bundle '${id}' inkompatibel`,
            params: { bundleVersionId: id, planKey: 'SPORT', allowedPlanKeys: 'PRO' },
        }),
    namesOf = async (ids) => new Map(ids.map((id) => [id, `Add-on ${id.slice(0, 4)}`])),
} = {}) {
    return {
        addCalls: [],
        namesOf,
        // No add-on chosen covers another: that judgement has its own suite.
        async refusedInSelection() {
            return new Map();
        },
        ...NAMES_AS_WRITTEN,
        featureNeedsOf: async () => null,
        async addBundleToSubscription(input) {
            this.addCalls.push(input);
            if (failOn && input.bundleVersionId === failOn) throw failsWith(failOn);
            return {
                id: `sub-bundle-${this.addCalls.length}`,
                subscriptionId: input.subscriptionId,
                bundleVersionId: input.bundleVersionId,
                startedAt: new Date(),
                minimumTermEndsAt: null,
                canceledAt: null,
                canceledEffectiveAt: null,
                createdAt: new Date(),
                updatedAt: new Date(),
            };
        },
    };
}

test('onboarding: bundleVersionIds are booked best-effort (bundlesAdded counts)', async () => {
    const bundles = buildSubscriptionBundlesStub();
    const ctrl = buildController({ subscriptionBundles: bundles });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        {
            plan: 'SPORT',
            billingCycle: 'YEARLY',
            bundleVersionIds: ['11111111-2222-3333-4444-555555555555'],
        },
    );
    assert.equal(result.bundlesAdded, 1);
    assert.equal(result.warnings.length, 0);
    assert.equal(bundles.addCalls[0].currentPlanKey, 'SPORT');
});

test('onboarding: a failed bundle booking lands as a warning, plan stays persisted', async () => {
    const FAIL_ID = '00000000-bad0-0000-0000-000000000000';
    const OK_ID = '99999999-aaaa-bbbb-cccc-dddddddddddd';
    const bundles = buildSubscriptionBundlesStub({ failOn: FAIL_ID });
    const ctrl = buildController({ subscriptionBundles: bundles });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        {
            plan: 'SPORT',
            billingCycle: 'YEARLY',
            bundleVersionIds: [OK_ID, FAIL_ID],
        },
    );
    assert.equal(result.bundlesAdded, 1);
    assert.deepEqual(result.warnings, [
        {
            code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
            message: `Bundle '${FAIL_ID}' inkompatibel`,
            params: {
                bundleVersionId: FAIL_ID,
                planKey: 'SPORT',
                allowedPlanKeys: 'PRO',
                bundleName: 'Add-on 0000',
            },
        },
    ]);
    // Plan set anyway
    assert.equal(result.plan, 'SPORT');
});

test('onboarding: bundleVersionIds without a registered module → warning, no crash', async () => {
    // No subscriptionBundles service injected
    const ctrl = buildController();
    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        {
            plan: 'SPORT',
            billingCycle: 'YEARLY',
            bundleVersionIds: ['11111111-2222-3333-4444-555555555555'],
        },
    );
    assert.equal(result.bundlesAdded, 0);
    assert.deepEqual(result.warnings, [warned('ONBOARDING_ADD_ONS_NOT_AVAILABLE', {})]);
});

test('onboarding: bundleVersionIds where tenant billing reads no bookings → warning, no crash', async () => {
    // Provided only where tenant billing is given its `subscriptionBundleRepository`.
    const ctrl = buildController({ onboardingAddOns: null });
    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        {
            plan: 'SPORT',
            billingCycle: 'YEARLY',
            bundleVersionIds: ['11111111-2222-3333-4444-555555555555'],
        },
    );
    assert.equal(result.bundlesAdded, 0);
    assert.equal(result.plan, 'SPORT');
    assert.deepEqual(result.warnings, [warned('ONBOARDING_ADD_ONS_NOT_AVAILABLE', {})]);
});

// @requirement SC-REG-024 — What a sign-up could not do beside the plan is said by code, and recorded
describe('what onboarding answers of what it did not do', () => {
    const REQUEST = { user: { tenantId: 't1', sub: 'u1' } };
    const CHOSEN = '11111111-2222-3333-4444-555555555555';
    const OTHER = '99999999-aaaa-bbbb-cccc-dddddddddddd';
    /** What a store says when it fails: for the log, never for the tenant. */
    const RAW = 'connect ECONNREFUSED 10.0.0.7:5432';
    const down = () => new Error(RAW);

    /** Onboards on SPORT with `dto` over `ports`, and answers it with what the log was told. */
    async function onboard(t, dto, ports = {}) {
        const log = [];
        for (const level of ['warn', 'error']) {
            t.mock.method(Logger.prototype, level, (...said) => log.push(said.join(' ')));
        }
        const answer = await buildController(ports)
            .completeOnboardingSubscription(REQUEST, {
                plan: 'SPORT',
                billingCycle: 'YEARLY',
                ...dto,
            })
            .then(
                (result) => result,
                (error) => ({ status: error.getStatus?.(), body: error.getResponse?.() }),
            );
        return { answer, log: log.join('\n') };
    }

    /** A store that writes the plan and the code at once, and answers `redemption`. */
    const atomically = (apply) => ({ ...buildWritePort(), applyOnboardingSelection: apply });
    const applied = (redemption = null) =>
        atomically(async (_tenantId, input) => ({
            plan: input.planId,
            billingCycle: input.cycle,
            subscriptionId: 'sub-1',
            promoRedemption: redemption,
            claimed: true,
        }));
    const withoutId = () => ({
        findForTenant: async () => {
            const { id: _id, ...sub } = buildSub();
            return sub;
        },
    });

    for (const [store, subscriptionWrite] of [
        ['a store that writes the plan alone', buildWritePort],
        ['a store that writes the plan and the code at once', applied],
    ]) {
        test(`${store}: nothing out of the ordinary, nothing said`, async (t) => {
            const { answer, log } = await onboard(
                t,
                { bundleVersionIds: [CHOSEN] },
                {
                    subscriptionWrite: subscriptionWrite(),
                    // As the store reads it once the plan is written.
                    before: { ...buildSub(), plan: 'SPORT', billingCycle: 'YEARLY' },
                    subscriptionBundles: buildSubscriptionBundlesStub(),
                },
            );
            assert.deepEqual([answer.bundlesAdded, answer.warnings, log], [1, [], '']);
        });

        test(`${store}: a code, and no promo module: said once, the reason in the log alone`, async (t) => {
            const { answer, log } = await onboard(
                t,
                { promoCode: 'EINS' },
                { subscriptionWrite: subscriptionWrite() },
            );
            assert.deepEqual(answer.warnings, [
                warned('ONBOARDING_PROMO_NOT_AVAILABLE', { promoCode: 'EINS' }),
            ]);
            assert.match(log, /PromoCodesModule/);
        });

        test(`${store}: a code and add-ons, and no subscription id: neither is done, and both are said`, async (t) => {
            const { answer, log } = await onboard(
                t,
                { promoCode: 'EINS', bundleVersionIds: [CHOSEN] },
                {
                    subscriptionWrite: subscriptionWrite(),
                    subscriptionUsage: withoutId(),
                    promoCodes: buildPromoStub(),
                    subscriptionBundles: buildSubscriptionBundlesStub(),
                },
            );
            assert.equal(answer.bundlesAdded, 0);
            assert.deepEqual(answer.warnings, [
                warned('ONBOARDING_PROMO_NOT_AVAILABLE', { promoCode: 'EINS' }),
                warned('ONBOARDING_ADD_ONS_NOT_AVAILABLE', {}),
            ]);
            assert.match(log, /SubscriptionUsageRecord\.id/);
        });
    }

    test('a code whose redeeming fails: said without what the store said, which the log has', async (t) => {
        const { answer, log } = await onboard(
            t,
            { promoCode: 'EINS' },
            { promoCodes: buildPromoStub({ fails: down() }) },
        );
        assert.deepEqual(answer.warnings, [
            warned('ONBOARDING_PROMO_NOT_REDEEMED', { promoCode: 'EINS' }),
        ]);
        assert.ok(!JSON.stringify(answer).includes(RAW));
        assert.ok(log.includes(RAW));
    });

    test('a store that takes the code and answers no redemption: said, rather than nothing', async (t) => {
        const promoCodes = buildPromoStub();
        const { answer } = await onboard(
            t,
            { promoCode: 'EINS' },
            { subscriptionWrite: applied(), promoCodes },
        );
        assert.deepEqual(answer.warnings, [
            warned('ONBOARDING_PROMO_NOT_REDEEMED', { promoCode: 'EINS' }),
        ]);
        assert.deepEqual(promoCodes.redeemCalls, [], 'the code was tried a second time');
    });

    test('a store that fails while it writes plan and code: refused without what it said', async (t) => {
        const { answer, log } = await onboard(
            t,
            {},
            {
                subscriptionWrite: atomically(async () => {
                    throw down();
                }),
            },
        );
        assert.equal(answer.status, 400);
        assert.deepEqual(answer.body, {
            code: 'ONBOARDING_CREATE_FAILED',
            message: 'The account could not be created. Please try again.',
            params: {},
        });
        assert.ok(log.includes(RAW));
    });

    for (const [what, refusal] of [
        ['out of its time', codeExpired],
        ['nobody issued', codeUnknown],
    ]) {
        test(`a code ${what}, refused while plan and code are written at once: refused for the code’s own reason`, async (t) => {
            const { answer } = await onboard(
                t,
                { promoCode: 'EINS' },
                {
                    promoCodes: buildPromoStub(),
                    subscriptionWrite: atomically(async () => {
                        throw refusal();
                    }),
                },
            );
            assert.equal(answer.status, 400);
            assert.deepEqual(answer.body, refusal().getResponse());
        });
    }

    // Redeeming a code reads the subscription, and refuses one it cannot find
    // or that is another tenant's: a fault of the installation, not of the code.
    for (const [what, fault] of [
        [
            'the subscription is not found',
            () =>
                new NotFoundException({
                    code: 'SUBSCRIPTION_NOT_FOUND',
                    message: 'No subscription for tenant t1',
                    params: { tenantId: 't1' },
                }),
        ],
        [
            'the subscription is another tenant’s',
            () =>
                new BadRequestException({
                    code: 'SUBSCRIPTION_TENANT_MISMATCH',
                    message: 'Subscription sub-1 does not belong to tenant t1',
                    params: { subscriptionId: 'sub-1', tenantId: 't1' },
                }),
        ],
    ]) {
        test(`${what} as the code is redeemed beside the plan: a failure for the log, not a refusal of the code`, async (t) => {
            const { answer, log } = await onboard(
                t,
                { promoCode: 'EINS' },
                { promoCodes: buildPromoStub({ fails: fault() }) },
            );
            assert.deepEqual(answer.warnings, [
                warned('ONBOARDING_PROMO_NOT_REDEEMED', { promoCode: 'EINS' }),
            ]);
            assert.ok(log.includes(fault().message));
        });

        test(`${what} as plan and code are written at once: a failure for the log, not a refusal of the code`, async (t) => {
            const { answer, log } = await onboard(
                t,
                { promoCode: 'EINS' },
                {
                    promoCodes: buildPromoStub(),
                    subscriptionWrite: atomically(async () => {
                        throw fault();
                    }),
                },
            );
            assert.equal(answer.status, 400);
            assert.equal(answer.body.code, 'ONBOARDING_CREATE_FAILED');
            assert.ok(!JSON.stringify(answer.body).includes('t1'));
            assert.ok(log.includes(fault().message));
        });
    }

    test('add-ons a failing store could not book: each named, without what the store said', async (t) => {
        const { answer, log } = await onboard(
            t,
            { bundleVersionIds: [CHOSEN, OTHER] },
            {
                subscriptionBundles: buildSubscriptionBundlesStub({
                    failOn: OTHER,
                    failsWith: down,
                }),
            },
        );
        assert.deepEqual(answer.warnings, [
            warned('ONBOARDING_ADD_ON_NOT_WRITTEN', {
                bundleVersionId: CHOSEN,
                bundleName: 'Add-on 1111',
            }),
            warned('ONBOARDING_ADD_ON_NOT_WRITTEN', {
                bundleVersionId: OTHER,
                bundleName: 'Add-on 9999',
            }),
        ]);
        assert.ok(!JSON.stringify(answer).includes(RAW));
        assert.ok(log.includes(RAW));
    });

    for (const [what, namesOf] of [
        ['the catalogue does not hold', async () => new Map()],
        ['whose name cannot be read', async () => Promise.reject(down())],
    ]) {
        test(`an add-on not booked, ${what}, is named by its version, and the plan stands`, async (t) => {
            const { answer } = await onboard(
                t,
                { bundleVersionIds: [CHOSEN] },
                { subscriptionBundles: buildSubscriptionBundlesStub({ failOn: CHOSEN, namesOf }) },
            );
            assert.equal(answer.plan, 'SPORT');
            assert.deepEqual(
                answer.warnings.map((warning) => [warning.code, warning.params.bundleName]),
                [['BUNDLE_INCOMPATIBLE_WITH_PLAN', CHOSEN]],
            );
            assert.ok(!JSON.stringify(answer).includes(RAW));
        });
    }

    test('an add-on whose name cannot be read keeps the name its refusal gives it', async (t) => {
        const { answer } = await onboard(
            t,
            { bundleVersionIds: [CHOSEN] },
            {
                subscriptionBundles: buildSubscriptionBundlesStub({
                    failOn: CHOSEN,
                    failsWith: () =>
                        new UnprocessableEntityException({
                            code: 'BUNDLE_ALREADY_COVERED',
                            message: 'Every feature of Archive is already included in Sport.',
                            params: { bundleName: 'Archive', coveredBy: 'Sport' },
                        }),
                    namesOf: async () => Promise.reject(down()),
                }),
            },
        );
        assert.deepEqual(
            answer.warnings.map((warning) => [warning.code, warning.params]),
            [
                [
                    'BUNDLE_ALREADY_COVERED',
                    { bundleName: 'Archive', coveredBy: 'Sport', bundleVersionId: CHOSEN },
                ],
            ],
        );
    });

    test('a refusal that brings values no sentence names: only text, numbers and lists of text travel', async (t) => {
        const refusal = new BadRequestException({
            code: 'PROMO_CODE_NOT_FOUND',
            params: { promoCodeId: null, promoCode: 'EINS', left: 0, tried: ['A'], of: { a: 1 } },
            dayParams: ['promoCode', 7],
        });
        const { answer } = await onboard(
            t,
            { promoCode: 'EINS' },
            { promoCodes: buildPromoStub({ fails: refusal }) },
        );
        assert.deepEqual(answer.warnings, [
            {
                ...warned('PROMO_CODE_NOT_FOUND', { promoCode: 'EINS', left: 0, tried: ['A'] }),
                dayParams: ['promoCode'],
            },
        ]);
    });

    test('an exception with a text and no code is a failure, not a refusal', async (t) => {
        const { answer } = await onboard(
            t,
            { promoCode: 'EINS' },
            { promoCodes: buildPromoStub({ fails: new BadRequestException(RAW) }) },
        );
        assert.deepEqual(answer.warnings, [
            warned('ONBOARDING_PROMO_NOT_REDEEMED', { promoCode: 'EINS' }),
        ]);
    });

    test('the audit log names the add-ons not booked beside the code not redeemed', async (t) => {
        const auditService = buildAudit();
        const { answer } = await onboard(
            t,
            { promoCode: 'EINS', bundleVersionIds: [CHOSEN] },
            { auditService, subscriptionBundles: buildSubscriptionBundlesStub({ failOn: CHOSEN }) },
        );
        assert.equal(auditService.calls.length, 1);
        assert.deepEqual(
            answer.warnings.map((warning) => warning.code),
            ['ONBOARDING_PROMO_NOT_AVAILABLE', 'BUNDLE_INCOMPATIBLE_WITH_PLAN'],
        );
        assert.deepEqual(auditService.calls[0].changes.warnings, answer.warnings);
    });

    test('each reads as a whole sentence in both shipped catalogues', () => {
        const named = { bundleVersionId: CHOSEN, bundleName: 'DMS' };
        for (const [code, params] of [
            ['ONBOARDING_PROMO_NOT_AVAILABLE', { promoCode: 'EINS' }],
            ['ONBOARDING_PROMO_NOT_REDEEMED', { promoCode: 'EINS' }],
            ['ONBOARDING_ADD_ON_RUNS_ON', { subscriptionBundleId: 'b-1', bundleName: 'DMS' }],
            ['ONBOARDING_ADD_ONS_NOT_AVAILABLE', {}],
            ['ONBOARDING_ADD_ON_MOVED_MEANWHILE', named],
            ['ONBOARDING_ADD_ON_NOT_WRITTEN', named],
        ]) {
            const [en, de] = [ERROR_MESSAGES_EN, ERROR_MESSAGES_DE].map((catalogue) =>
                resolveErrorMessage({ code, params }, {}, catalogue),
            );
            assert.notEqual(en, de);
            for (const sentence of [en, de]) {
                assert.ok(sentence.endsWith('.'), `${code}: ${sentence}`);
                assert.ok(!sentence.includes('{'), `${code}: ${sentence}`);
                assert.ok(!sentence.includes(CHOSEN), `${code} says an internal identifier`);
            }
        }
    });
});

test('onboarding: the contract is written after the add-ons it books, so it names them', async () => {
    const events = [];
    const bundles = buildSubscriptionBundlesStub();
    const book = bundles.addBundleToSubscription.bind(bundles);
    bundles.addBundleToSubscription = async (input) => {
        events.push('book');
        return book(input);
    };
    const ctrl = buildController({
        subscriptionBundles: bundles,
        before: buildSub({ status: 'ACTIVE' }),
        contractFreeze: {
            async assertContractFor() {},
            writeContractDue: async () => false,
            async freezeOnPlanChange() {
                events.push('freeze');
            },
        },
    });

    await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        {
            plan: 'SPORT',
            billingCycle: 'YEARLY',
            bundleVersionIds: ['11111111-2222-3333-4444-555555555555'],
        },
    );

    assert.deepEqual(events, ['book', 'freeze']);
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('onboarding brings the account up to date', () => {
    function recordingCharges({ fails = false } = {}) {
        return {
            calls: [],
            async recordDueCharges(tenantId) {
                this.calls.push(tenantId);
                if (fails) throw new Error('the journal is down');
                return [];
            },
        };
    }

    test('once, for the tenant, after the plan is written', async () => {
        const charges = recordingCharges();
        const write = buildWritePort();
        const ctrl = buildController({
            charges,
            subscriptionWrite: write,
            subscriptionUsage: { findForTenant: async () => buildSub({ status: 'ACTIVE' }) },
        });

        await ctrl.completeOnboardingSubscription(
            { user: { tenantId: 't1', sub: 'u1' } },
            { plan: 'SPORT', billingCycle: 'YEARLY' },
        );

        assert.deepEqual(charges.calls, ['t1']);
        assert.equal(write.changePlanCalls.length, 1);
    });

    test('a journal that fails does not undo the onboarding', async () => {
        // The plan is written, and the charge is derived again from records
        // that stay — by the application's renewal job at the latest.
        const ctrl = buildController({
            charges: recordingCharges({ fails: true }),
            subscriptionUsage: { findForTenant: async () => buildSub({ status: 'ACTIVE' }) },
        });

        const result = await ctrl.completeOnboardingSubscription(
            { user: { tenantId: 't1', sub: 'u1' } },
            { plan: 'SPORT', billingCycle: 'YEARLY' },
        );

        assert.equal(result.plan, 'SPORT');
    });
});

// @requirement SC-CHG-024 — A plan change is refused while a booked add-on cannot run on the target plan
describe('onboarding, and an add-on still running today', () => {
    // A trial on Pro choosing Basic: as a change, a move down, which the
    // preview would land at the end of the trial. Onboarding sets the plan at
    // once, so what runs today is what has to fit.
    const DAY = 24 * 60 * 60 * 1000;
    const plan = (id, name, monthlyNet) => ({
        id,
        name,
        tagline: '',
        marketed: true,
        monthlyNet,
        yearlyNet: monthlyNet * 10,
        quotas: {},
        features: [],
    });
    const CATALOG = {
        schemaVersion: 1,
        app: { name: 'Test App' },
        currency: 'EUR',
        vatRate: 19,
        // Basic first: the catalogue's order ranks the plans.
        plans: [plan('BASIC', 'Basic', 19), plan('PRO', 'Pro', 49)],
    };
    /** Reports, sold for Pro only. */
    const REPORTS = {
        async findVersionById(id) {
            return {
                id,
                label: 'Reports',
                features: [],
                quotas: {},
                compatibility: { planIds: ['PRO'] },
                pricingOverrides: [],
                monthlyNet: '5.00',
                yearlyNet: '50.00',
            };
        },
    };

    /** A trial on Pro ending in ten days, holding Reports until `endsAt`. */
    function onboardingWithReportsUntil(endsAt) {
        const trial = {
            ...buildSub({ plan: 'PRO' }),
            trialEndsAt: new Date(Date.now() + 10 * DAY),
            canceledAt: null,
            canceledEffectiveAt: null,
        };
        const booking = {
            id: 'sb-1',
            subscriptionId: trial.id,
            bundleVersionId: 'bv-reports',
            billingCycle: 'MONTHLY',
            currentPeriodEnd: endsAt,
            minimumTermEndsAt: null,
            canceledAt: new Date(Date.now() - DAY),
            canceledEffectiveAt: endsAt,
        };
        const subscriptionUsage = { findForTenant: async () => trial };
        const planPreview = new PlanChangePreviewService(
            givenPlanCatalogSource(CATALOG),
            buildEntitlement(),
            subscriptionUsage,
            { snapshot: async () => ({}) },
            null,
            null,
            {
                listActiveBySubscription: async (_id, asOf) =>
                    booking.canceledEffectiveAt > asOf ? [booking] : [],
            },
            null,
            null,
            REPORTS,
        );
        const subscriptionWrite = buildWritePort();
        const ctrl = buildController({ planPreview, subscriptionUsage, subscriptionWrite });
        const onboard = () =>
            ctrl.completeOnboardingSubscription(
                { user: { tenantId: 't1', sub: 'u1' } },
                { plan: 'BASIC', billingCycle: 'MONTHLY' },
            );
        return { onboard, subscriptionWrite };
    }

    test('is refused where the add-on ends before the trial does, but after today', async () => {
        const { onboard, subscriptionWrite } = onboardingWithReportsUntil(
            new Date(Date.now() + 2 * DAY),
        );

        await assert.rejects(onboard, (error) => {
            assert.equal(error.getResponse().code, 'PLAN_CHANGE_BLOCKED');
            assert.deepEqual(
                error.getResponse().blockers.map((blocker) => blocker.code),
                ['BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN'],
            );
            return true;
        });
        assert.deepEqual(subscriptionWrite.changePlanCalls, []);
    });

    test('goes through once the add-on has ended', async () => {
        const { onboard, subscriptionWrite } = onboardingWithReportsUntil(
            new Date(Date.now() - 60_000),
        );

        await onboard();

        assert.equal(subscriptionWrite.changePlanCalls.length, 1);
    });
});
