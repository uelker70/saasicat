// Smoke tests for TenantBillingController.completeOnboardingSubscription.
// Instantiated directly without NestJS bootstrap; SubscriptionWritePort,
// SubscriptionUsagePort, EntitlementService, PlanChangePreviewService,
// PromoCodesService are minimally stubbed.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { UnprocessableEntityException } from '@nestjs/common';
import { SUBSCRIBER_ERROR_CODES } from '@saasicat/core';
import { PlanChangePreviewService, givenPlanCatalogSource } from '../dist/billing/index.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';

function buildEntitlement() {
    return {
        invalidations: [],
        computeLimits: async () => ({ plan: 'SPORT', quotas: {}, features: new Set() }),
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
        async versionOnSaleOf() {
            return ON_SALE;
        },
        async preview() {
            return { blockers, addOnsEnding: [] };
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

function buildPromoStub({ shouldFail = false } = {}) {
    return {
        redeemCalls: [],
        async redeem(input) {
            this.redeemCalls.push(input);
            if (shouldFail) throw new Error('Code cannot be redeemed: EXPIRED');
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
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /PromoCodesModule is not loaded/);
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
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /SubscriptionUsageRecord\.id/);
});

test('onboarding on a failed promo redeem persists plan + warning', async () => {
    const write = buildWritePort();
    const promo = buildPromoStub({ shouldFail: true });
    const ctrl = buildController({ subscriptionWrite: write, promoCodes: promo });

    const result = await ctrl.completeOnboardingSubscription(
        { user: { tenantId: 't1', sub: 'u1' } },
        { plan: 'SPORT', billingCycle: 'YEARLY', promoCode: 'EXPIREDCODE' },
    );

    assert.equal(write.changePlanCalls.length, 1, 'plan was changed');
    assert.equal(result.promoRedemption, null);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /EXPIRED/);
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
        'ENTERPRISE is only activated via a special contract. Please contact the contract manager.',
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
        /Plan change during onboarding is blocked/,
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

// @requirement SC-BUN-089 — A tenant's bookings, plan changes, conclusion and runs on a date are made in turn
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
                charged.push([tenantId, events.at(-1)]);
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
    assert.deepEqual(
        charged,
        [
            ['t1', 'asked'],
            ['t1', 'freeze'],
        ],
        'the journal is asked before and after, and waits for the contract',
    );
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
        /Onboarding creation failed/,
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

function buildSubscriptionBundlesStub({ failOn = null } = {}) {
    return {
        addCalls: [],
        // No add-on chosen covers another: that judgement has its own suite.
        async refusedInSelection() {
            return new Map();
        },
        async addBundleToSubscription(input) {
            this.addCalls.push(input);
            if (failOn && input.bundleVersionId === failOn) {
                throw new UnprocessableEntityException({
                    code: 'BUNDLE_INCOMPATIBLE_WITH_PLAN',
                    message: `Bundle '${failOn}' inkompatibel`,
                });
            }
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
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /inkompatibel/);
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
    assert.match(result.warnings[0], /SubscriptionBundleModule is not/);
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
    assert.match(result.warnings[0], /tenant billing reads no add-on bookings/);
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

// @requirement SC-PRIC-054 — Every period of a subscription is charged, at the price in force when it starts
describe('onboarding brings the account up to date', () => {
    function recordingCharges({ fails = false, write = buildWritePort() } = {}) {
        return {
            calls: [],
            async recordDueCharges(tenantId) {
                this.calls.push([tenantId, write.changePlanCalls.length]);
                if (fails) throw new Error('the journal is down');
                return [];
            },
        };
    }

    test('for the tenant, before the plan is written and once it is', async () => {
        const write = buildWritePort();
        const charges = recordingCharges({ write });
        const ctrl = buildController({
            charges,
            subscriptionWrite: write,
            subscriptionUsage: { findForTenant: async () => buildSub({ status: 'ACTIVE' }) },
        });

        await ctrl.completeOnboardingSubscription(
            { user: { tenantId: 't1', sub: 'u1' } },
            { plan: 'SPORT', billingCycle: 'YEARLY' },
        );

        assert.deepEqual(charges.calls, [
            ['t1', 0],
            ['t1', 1],
        ]);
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
