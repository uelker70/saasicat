import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    bundleKeyTaken,
    catalogDraftExists,
    marketingProjectionTaken,
    noActivePlanVersion,
    planKeyTaken,
    planNotInCatalog,
    subscriptionBundleAlreadyCancelled,
    subscriptionBundleGone,
    subscriptionGone,
} from '@saasicat/core';
import { SubscriptionBundlesService } from '../dist/billing/index.js';
import {
    BundlesService,
    MarketingProjectionsService,
    PlanVersionsService,
    PlansService,
} from '../dist/catalog/index.js';
import {
    FakeBundleRepository,
    FakeMarketingProjectionRepository,
    FakePlanRepository,
} from '../dist/testing/index.js';
import { usageRecord } from './helpers/subscription-fixtures.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';

// Every case here stages the moment two requests pass the platform's check
// together: the check finds nothing in the way, and the store refuses because
// the other request wrote first. The loser has to read what a request arriving
// a moment later reads from the check — its status, its code and its params —
// and not a 500 that looks like a crash in the log.

/** An `assert.rejects` validator for an answer with this status, code and params. */
function answeredWith(status, code, params) {
    return (error) => {
        assert.equal(error.getStatus?.(), status, String(error));
        const body = error.getResponse();
        assert.equal(body.code, code);
        if (params !== undefined) assert.deepEqual(body.params, params);
        return true;
    };
}

// @requirement SC-OPS-016 — A request that loses a race reads what the check says, not a server error
describe('an operator who creates in the catalogue a moment after another', () => {
    test('is told the plan key is taken, as the check says it', async () => {
        const repo = new FakePlanRepository();
        repo.findByKey = async () => null;
        repo.create = async (data) => {
            throw planKeyTaken(data.planKey);
        };

        await assert.rejects(
            new PlansService(repo).createPlan({ planKey: 'PRO', label: 'Pro' }),
            answeredWith(422, 'PLAN_ALREADY_EXISTS', { planKey: 'PRO' }),
        );
    });

    test('is told the bundle key is taken, as the check says it', async () => {
        const repo = new FakeBundleRepository();
        repo.findByKey = async () => null;
        repo.create = async (data) => {
            throw bundleKeyTaken(data.bundleKey);
        };
        const bundles = new BundlesService(repo, null, { strictModeCheckMode: 'warn-only' });

        await assert.rejects(
            bundles.createBundle({ bundleKey: 'BANKING', label: 'Banking' }),
            answeredWith(422, 'BUNDLE_ALREADY_EXISTS', { bundleKey: 'BANKING' }),
        );
    });

    test('is told the marketing projection exists, with the check’s 409', async () => {
        const repo = new FakeMarketingProjectionRepository();
        repo.findByTarget = async () => null;
        const target = { targetType: 'plan', targetVersionId: 'pv-1', locale: 'de' };
        repo.create = async () => {
            throw marketingProjectionTaken(target);
        };

        await assert.rejects(
            new MarketingProjectionsService(repo).create({
                ...target,
                displayLabel: 'Pro',
                description: '',
            }),
            answeredWith(409, 'MARKETING_PROJECTION_ALREADY_EXISTS', target),
        );
    });

    test('is told the plan has a draft, naming it', async () => {
        const repo = new FakePlanRepository();
        const plan = await new PlansService(repo).createPlan({ planKey: 'PRO', label: 'Pro' });
        repo.findCurrentDraft = async () => null;
        repo.createPlanVersionDraft = async (data) => {
            throw catalogDraftExists('PlanVersion', data.planId, 3);
        };
        const versions = new PlanVersionsService(repo, null, { strictModeCheckMode: 'warn-only' });

        await assert.rejects(
            versions.createPlanDraft({
                planId: plan.id,
                features: [],
                quotas: {},
                monthlyNet: '5.00',
                yearlyNet: '50.00',
            }),
            answeredWith(422, 'PLAN_DRAFT_ALREADY_EXISTS', { planKey: 'PRO', draftVersion: 3 }),
        );
    });

    test('is told the plan is not found where it was retired in the meantime', async () => {
        const repo = new FakePlanRepository();
        const plan = await new PlansService(repo).createPlan({ planKey: 'PRO', label: 'Pro' });
        repo.createPlanVersionDraft = async (data) => {
            throw planNotInCatalog(data.planId);
        };
        const versions = new PlanVersionsService(repo, null, { strictModeCheckMode: 'warn-only' });

        await assert.rejects(
            versions.createPlanDraft({
                planId: plan.id,
                features: [],
                quotas: {},
                monthlyNet: '5.00',
                yearlyNet: '50.00',
            }),
            answeredWith(404, 'PLAN_NOT_FOUND', { planId: plan.id }),
        );
    });

    test('is told the bundle has a draft, naming it', async () => {
        const repo = new FakeBundleRepository();
        const bundles = new BundlesService(repo, null, { strictModeCheckMode: 'warn-only' });
        const bundle = await bundles.createBundle({ bundleKey: 'BANKING', label: 'Banking' });
        repo.findCurrentDraft = async () => null;
        repo.createDraft = async () => {
            throw catalogDraftExists('BundleVersion', 'BANKING', 2);
        };

        await assert.rejects(
            bundles.createBundleDraft({ bundleId: bundle.id, features: [] }),
            answeredWith(422, 'BUNDLE_DRAFT_ALREADY_EXISTS', {
                bundleKey: 'BANKING',
                draftVersion: 2,
            }),
        );
    });

    test('meets any other failure of the store unchanged', async () => {
        const repo = new FakePlanRepository();
        repo.findByKey = async () => null;
        const outage = new Error('connection reset');
        repo.create = async () => {
            throw outage;
        };

        await assert.rejects(
            new PlansService(repo).createPlan({ planKey: 'PRO', label: 'Pro' }),
            (error) => error === outage,
        );
    });
});

// @requirement SC-OPS-016 — A request that loses a race reads what the check says, not a server error
describe('a tenant who cancels an add-on a moment after another request', () => {
    const BOOKING = {
        id: 'sb-1',
        subscriptionId: 'sub-1',
        canceledAt: null,
        currentPeriodEnd: new Date('2099-02-01T00:00:00.000Z'),
        minimumTermEndsAt: null,
    };

    function cancelWith(refusal) {
        const repo = {
            findById: async () => BOOKING,
            cancel: async () => {
                throw refusal;
            },
        };
        return new SubscriptionBundlesService(
            repo,
            new FakeBundleRepository(),
        ).cancelBundleFromSubscription({
            subscriptionId: BOOKING.subscriptionId,
            subscriptionBundleId: BOOKING.id,
            plan: usageRecord(),
            parentEndsAt: null,
        });
    }

    test('is told it is already cancelled, as the check says it', async () => {
        await assert.rejects(
            cancelWith(subscriptionBundleAlreadyCancelled(BOOKING.id)),
            answeredWith(422, 'SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED', {
                subscriptionBundleId: BOOKING.id,
            }),
        );
    });

    test('is told it is not found where it went', async () => {
        await assert.rejects(
            cancelWith(subscriptionBundleGone(BOOKING.id)),
            answeredWith(404, 'SUBSCRIPTION_BUNDLE_NOT_FOUND', {
                subscriptionBundleId: BOOKING.id,
            }),
        );
    });
});

const SUBSCRIPTION = {
    id: 'sub-1',
    plan: 'STANDARD',
    billingCycle: 'MONTHLY',
    status: 'ACTIVE',
    isPilot: false,
    pilotEndsAt: null,
    trialEndsAt: null,
    startedAt: new Date('2026-01-01'),
    currentPeriodStart: new Date('2026-01-01'),
    currentPeriodEnd: new Date('2099-01-01'),
    minimumTermUntil: null,
    canceledAt: null,
    canceledEffectiveAt: null,
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
    planVersion: null,
};

const request = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };

/**
 * The controller over a subscription the checks accept and a store that
 * refuses, in an installation `settings` describes.
 */
function billingOver(
    port,
    decision = {
        isImmediate: false,
        effectiveAt: null,
        blockers: [],
        target: { planVersionId: 'pv-quoted' },
        addOnsEnding: [],
    },
    settings = null,
) {
    return tenantBillingRoutes({
        entitlements: {
            computeLimits: async () => ({ plan: 'STANDARD', quotas: {}, features: new Set() }),
            invalidateTenant() {},
        },
        planPreview: { preview: async () => decision },
        subscriptionUsage: { findForTenant: async () => SUBSCRIPTION },
        usageSnapshot: { snapshot: async () => ({}) },
        subscriptionWrite: port,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        settings,
    });
}

const PLAN_CHANGE = { plan: 'PRO', billingCycle: 'MONTHLY', planVersionId: 'pv-quoted' };

// @requirement SC-OPS-016 — A request that loses a race reads what the check says, not a server error
describe('a tenant whose subscription moves while the request is decided', () => {
    test('cancelling a subscription gone meanwhile answers as the check does', async () => {
        const port = {
            cancelSubscription: async (tenantId) => {
                throw subscriptionGone(tenantId);
            },
        };
        await assert.rejects(
            billingOver(port).cancelSubscription(request, {}),
            answeredWith(404, 'NO_SUBSCRIPTION'),
        );
    });

    test('an onboarding whose subscription went meanwhile answers as the check does, on the atomic path too', async () => {
        const port = {
            applyOnboardingSelection: async (tenantId) => {
                throw subscriptionGone(tenantId);
            },
        };
        await assert.rejects(
            billingOver(port).completeOnboardingSubscription(request, {
                plan: 'PRO',
                billingCycle: 'MONTHLY',
            }),
            answeredWith(404, 'SUBSCRIPTION_NOT_FOUND', { tenantId: 't1' }),
        );
    });

    test('and any other failure of the atomic onboarding still reads as its own', async () => {
        const port = {
            applyOnboardingSelection: async () => {
                throw new Error('connection reset');
            },
        };
        await assert.rejects(
            billingOver(port).completeOnboardingSubscription(request, {
                plan: 'PRO',
                billingCycle: 'MONTHLY',
            }),
            answeredWith(400, 'ONBOARDING_CREATE_FAILED'),
        );
    });

    test('an immediate plan change whose target lost its version answers as not found', async () => {
        const port = {
            changePlanImmediate: async (_tenantId, input) => {
                throw noActivePlanVersion(input.planId, new Date('2026-05-01T00:00:00.000Z'));
            },
        };
        const immediate = {
            isImmediate: true,
            effectiveAt: new Date(),
            blockers: [],
            addOnsEnding: [],
            target: { planVersionId: 'pv-quoted' },
        };
        await assert.rejects(
            billingOver(port, immediate).changePlan(request, {
                plan: 'PRO',
                billingCycle: 'MONTHLY',
                planVersionId: 'pv-quoted',
            }),
            answeredWith(404, 'NO_ACTIVE_PLAN_VERSION', { planId: 'PRO', asOf: '2026-05-01' }),
        );
    });

    // @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
    test('and names the day it asked about as the installation’s day, said to be a day', async () => {
        const port = {
            changePlanImmediate: async (_tenantId, input) => {
                // Half past midnight on 1 July in Berlin: still 30 June in UTC.
                throw noActivePlanVersion(input.planId, new Date('2026-06-30T22:30:00.000Z'));
            },
        };
        const immediate = {
            isImmediate: true,
            effectiveAt: new Date(),
            blockers: [],
            addOnsEnding: [],
            target: { planVersionId: 'pv-quoted' },
        };
        const answer = billingOver(port, immediate, { timeZone: 'Europe/Berlin' });
        await assert.rejects(answer.changePlan(request, PLAN_CHANGE), (error) => {
            const body = error.getResponse();
            assert.equal(error.getStatus(), 404);
            assert.deepEqual(body.params, { planId: 'PRO', asOf: '2026-07-01' });
            assert.deepEqual(body.dayParams, ['asOf']);
            assert.equal(body.message, 'No version of plan PRO is on sale as of 2026-07-01.');
            return true;
        });
    });

    test('a plan change scheduled for a subscription gone meanwhile answers as the check does', async () => {
        const port = {
            schedulePlanChange: async () => {
                throw subscriptionGone('t1');
            },
        };
        await assert.rejects(
            billingOver(port).changePlan(request, PLAN_CHANGE),
            answeredWith(404, 'SUBSCRIPTION_NOT_FOUND'),
        );
    });
});
