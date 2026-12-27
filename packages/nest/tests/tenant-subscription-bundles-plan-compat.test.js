// Regression guard for bundle-plan compatibility: the
// TenantSubscriptionBundlesController must pass the plan KEY (`sub.plan`) as
// `currentPlanKey` — NOT the `planVersion.planId` UUID.
// `compatibility.planIds` is key-based (STARTER/STANDARD/…); a UUID never
// matches there and leads to the wrong "bundle not compatible with plan".
// @requirement SC-BUN-025 — An add-on may be restricted to particular plans
// @requirement SC-BUN-029 — A move to a shorter plan rhythm is refused while a longer add-on is running

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';
import { subscriptionBundleRoutes } from './helpers/subscription-bundle-routes.js';

const REQ = { user: { tenantId: 't1' } };

/** A subscription set to move nowhere. */
const NOTHING_AHEAD = { of: async () => [] };

// Production-like: planVersion.planId is a UUID and differs from the plan key.
function buildSub() {
    return {
        id: 'sub-1',
        plan: 'STANDARD',
        billingCycle: 'MONTHLY',
        status: 'ACTIVE',
        startedAt: new Date('2026-01-01'),
        currentPeriodStart: new Date('2026-06-01'),
        currentPeriodEnd: new Date('2026-07-01'),
        planVersion: { id: 'pv-1', planId: 'e4350ef9-07e5-4536-88f9-d92a61a8b30b', version: 1 },
    };
}

function buildController() {
    const captured = {};
    const service = {
        ...NAMES_AS_WRITTEN,
        featureNeedsOf: async () => null,
        addBundleToSubscription: async (input) => {
            captured.add = input;
            return { id: 'sb-1', ...input };
        },
        cancelBundleFromSubscription: async (input) => ({ id: input.subscriptionBundleId }),
    };
    const previewService = {
        previewAdd: async (ctx) => {
            captured.previewCtx = ctx;
            return { ok: true };
        },
        previewCancel: async (ctx) => {
            captured.previewCtx = ctx;
            return { ok: true };
        },
    };
    const ctrl = subscriptionBundleRoutes({
        service,
        previewService,
        subscriptionUsage: { findForTenant: async () => buildSub() },
        tenantIdResolver: (req) => req.user?.tenantId ?? null,
        plansAhead: NOTHING_AHEAD,
    });
    return { ctrl, captured };
}

test('add passes the plan KEY (sub.plan) as currentPlanKey, not the planVersion UUID', async () => {
    const { ctrl, captured } = buildController();
    await ctrl.add(REQ, { bundleVersionId: 'bv-1' });
    assert.equal(captured.add.currentPlanKey, 'STANDARD');
});

test('preview passes the plan KEY (sub.plan) as currentPlanKey, not the planVersion UUID', async () => {
    const { ctrl, captured } = buildController();
    await ctrl.preview(REQ, { bundleVersionId: 'bv-1' });
    assert.equal(captured.previewCtx.currentPlanKey, 'STANDARD');
});
