// The shapes a subscription takes on its way through the platform, in one
// place.
//
// Three ports read a subscription and each wants it slightly differently: the
// entitlement path takes a `SubscriptionRecord` with a plan version attached,
// the tenant billing routes take a `SubscriptionUsageRecord` with the dates a
// page shows, and the preview takes the latter too. Written out per file, the
// three drifted — and a fixture that is subtly wrong is worse than a missing
// one, because the test still passes.

import { NO_SCHEDULED_CHANGE, columnsOfPeriodOpened } from '@saasicat/core';

import { givenPlanCatalogSource } from '../../dist/billing/index.js';
import { aggregateLimits } from '../../dist/entitlement/index.js';
import { NAMES_AS_WRITTEN } from './features-of-the-code.js';

export const PRO = {
    id: 'PRO',
    name: 'Pro',
    tagline: '',
    marketed: true,
    monthlyNet: 49,
    yearlyNet: 490,
    quotas: { users: 50 },
    features: ['EXPORT'],
};

export const FREE = {
    id: 'FREE',
    name: 'Free',
    tagline: '',
    marketed: true,
    monthlyNet: 0,
    yearlyNet: 0,
    quotas: { users: 1 },
    features: ['READ_ONLY'],
};

export const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Demo App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [PRO, FREE],
};

/** What `SubscriptionRepository.findByTenantId` answers — the entitlement path. */
export function subscriptionRecord(overrides = {}) {
    return {
        id: 's1',
        tenantId: 't1',
        plan: 'PRO',
        status: 'ACTIVE',
        isPilot: false,
        trialEntitlementPlan: null,
        pendingPlan: null,
        pendingEffectiveAt: null,
        customLimits: null,
        planVersionId: 'pv1',
        planVersion: { planId: 'PRO', quotas: PRO.quotas, features: PRO.features },
        canceledAt: null,
        canceledEffectiveAt: null,
        ...overrides,
    };
}

/** What `SubscriptionUsagePort.findForTenant` answers — the tenant routes. */
export function usageRecord(overrides = {}) {
    return {
        plan: 'STARTER',
        billingCycle: 'YEARLY',
        status: 'ACTIVE',
        isPilot: false,
        pilotEndsAt: null,
        trialEndsAt: null,
        startedAt: new Date('2026-01-01'),
        currentPeriodStart: new Date('2026-01-01'),
        currentPeriodEnd: null,
        minimumTermUntil: null,
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        // Every subscription a port answers is bound to a version.
        planVersion: {
            id: 'pv-starter-1',
            planId: 'STARTER',
            version: 1,
            publishedAt: null,
            supersededAt: null,
            changeNote: null,
            features: [],
        },
        ...overrides,
    };
}

/** An entitlement service over one subscription, with the catalog above. */
export function entitlementServiceFor(EntitlementService, subscription, options = {}) {
    const {
        config = null,
        contract = null,
        bundles = null,
        versions = null,
        withdrawals = null,
        settings = null,
    } = options;
    return new EntitlementService(
        givenPlanCatalogSource(CATALOG),
        { findByTenantId: async () => subscription },
        {
            findActive: async (planId) => {
                const plan = CATALOG.plans.find((candidate) => candidate.id === planId);
                return plan ? { planId, quotas: plan.quotas, features: plan.features } : null;
            },
        },
        { run: async (fn) => fn(undefined) },
        config,
        bundles ? { listActiveBySubscription: async () => bundles } : null,
        bundles ? { findVersionById: async (id) => versions?.[id] ?? null } : null,
        contract ? { findActiveByTenantId: async () => contract } : null,
        null,
        // A list of withdrawals, or a repository of the test's own.
        Array.isArray(withdrawals) ? { list: async () => withdrawals } : withdrawals,
        settings,
    );
}

/**
 * A write port over `row` that writes a plan change made at once as an adapter
 * does: the version quoted, the window it opens, its scheduled change cleared.
 * Every input lands in `written`.
 */
export function rowWritingPort(row, written = []) {
    return {
        async changePlanImmediate(_tenantId, input) {
            written.push(input);
            Object.assign(row, {
                plan: input.planId,
                billingCycle: input.cycle,
                ...(input.quotedPlanVersionId && {
                    planVersion: { id: input.quotedPlanVersionId, planId: input.planId },
                }),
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
    };
}

/** A transaction runner over `row`, as a database keeps it: undone where the work throws. */
export function transactionsOverRow(row) {
    return {
        async run(work) {
            const read = { ...row };
            try {
                return await work({ over: 'the row' });
            } catch (error) {
                for (const key of Object.keys(row)) if (!(key in read)) delete row[key];
                Object.assign(row, read);
                throw error;
            }
        },
    };
}

/**
 * A write port that records what it was handed and claims every row.
 *
 * `claimed` is required of a real adapter, so a fake that omits it would send
 * every caller down the "somebody changed this underneath you" path.
 */
export function recordingWritePort() {
    return {
        immediate: [],
        scheduled: [],
        atomic: [],
        cancellations: [],
        async changePlanImmediate(tenantId, input) {
            this.immediate.push(input);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
        async schedulePlanChange(tenantId, input) {
            this.scheduled.push(input);
            return { claimed: true };
        },
        async applyOnboardingSelection(tenantId, input) {
            this.atomic.push(input);
            return {
                plan: input.planId,
                billingCycle: input.cycle,
                subscriptionId: 's1',
                promoRedemption: null,
                claimed: true,
            };
        },
        async cancelSubscription(tenantId, input) {
            this.cancellations.push(input);
            return {
                canceledAt: input.canceledAt,
                canceledEffectiveAt: input.effectiveAt,
                status: input.terminateNow ? 'CANCELED' : 'ACTIVE',
                alreadyCanceled: false,
            };
        },
    };
}

/** The request shape the routes read a tenant and a user from. */
export const REQUEST = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };

/** Entitlements that grant the STARTER plan and nothing else. */
export const FLAT_ENTITLEMENTS = {
    computeLimits: async () => ({ plan: 'STARTER', quotas: {}, features: new Set() }),
    invalidateTenant() {},
    ...NAMES_AS_WRITTEN,
};

/**
 * Entitlements that grant `limits` today, where a test hands them over
 * rather than keeping a subscription to read them from. A change is answered
 * with the platform's own sum: the version it binds, or `limits` where it
 * keeps the one bound, and the add-ons that run on beside it. `names` is what
 * features go by today (`namesWhere`).
 */
export function entitlementsGranting({ plan, quotas, features = [], names = NAMES_AS_WRITTEN }) {
    const bound = { planId: plan, quotas, features };
    return {
        computeLimits: async () => ({ plan, quotas, features: new Set(features) }),
        computeLimitsAfter: async (_tenantId, { binds, addOns }, now = new Date()) => {
            const planVersion = binds ?? bound;
            return aggregateLimits(
                { plan: planVersion.planId, planVersion, subscriptionBundles: addOns },
                { plans: [] },
                now,
            );
        },
        invalidateTenant() {},
        ...names,
    };
}

/**
 * The plan version row a subscription on `plan` is bound to, as a contract
 * freeze source hands it over. Prices travel as the decimal strings a row
 * carries; a `null` price stands for a column an installation left nullable.
 */
export function boundPlanVersion(plan, id = `pv-${plan.id.toLowerCase()}`) {
    const price = (net) => (net == null ? null : net.toFixed(2));
    return {
        id,
        planId: plan.id,
        marketed: plan.marketed ?? true,
        monthlyNet: price(plan.monthlyNet),
        yearlyNet: price(plan.yearlyNet),
        features: [...plan.features],
        quotas: { ...plan.quotas },
    };
}

/**
 * A plan repository that reads plan versions and has none, for a platform that
 * freezes contracts and is composed without a catalogue: it starts, and no test
 * over it changes a plan.
 */
export function planVersionReads() {
    return { findVersionById: async () => null, findActivePlanVersion: async () => null };
}
