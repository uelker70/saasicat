// A tenant in its trial books an add-on and uses it at once. A trial writes no
// contract, so no contract freeze drops the tenant's cached limits; the lock
// the booking is written under drops them once it commits, or the feature
// guard would refuse the add-on just paid for until the cache expired. So for
// the add-ons chosen at onboarding, booked under the same lock; and the
// cancellation of one drops them too, or one cancelled at once would stay
// usable until they expired.
//
// Runs through the real entitlement service and the real lock over one set of
// bookings; the bookings are kept in memory (`helpers/charge-journal.js`).

// @requirement SC-ENTL-027 — An add-on booked or cancelled counts in the tenant's limits at once

import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import {
    AddOnsBesideAChangeService,
    BookingLock,
    OnboardingAddOnsService,
    SubscriptionBundlesService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { EntitlementService } from '../dist/entitlement/index.js';
import {
    FakePlanVersionRepository,
    FakeSubscriptionRepository,
    FakeTransactionRunner,
} from '../dist/testing/index.js';
import { anAccount, utc } from './helpers/charge-journal.js';
import { ADD_ONS, bookingStore } from './helpers/covered-add-ons.js';
import { subscriptionBundleRoutes } from './helpers/subscription-bundle-routes.js';

const TRIAL = utc('2026-11-01');
const TRIAL_ENDS = utc('2026-12-01');
const NOW = utc('2026-11-16');

const BASIC = {
    id: 'BASIC',
    name: 'Basic',
    marketed: true,
    monthlyNet: 29,
    yearlyNet: 290,
    quotas: {},
    features: ['CORE'],
};
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Demo App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [BASIC],
};
const PLAN_VERSION = { id: 'pv-basic', planId: 'BASIC', quotas: {}, features: BASIC.features };

/**
 * A tenant in its trial on BASIC, with nothing booked and no contract.
 * `windowless` gives its trial no window, as one started without a date to
 * end: an add-on booked there has no period either, and a cancellation of it
 * takes effect at once.
 */
function aTenantInItsTrial(t, { windowless = false } = {}) {
    t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
    const account = anAccount({
        subscription: {
            status: 'TRIAL',
            plan: 'BASIC',
            planVersion: { id: PLAN_VERSION.id, planId: 'BASIC' },
            startedAt: TRIAL,
            trialEndsAt: TRIAL_ENDS,
            currentPeriodStart: windowless ? null : TRIAL,
            currentPeriodEnd: windowless ? null : TRIAL_ENDS,
        },
    });
    const store = bookingStore(account);
    const versions = {
        findVersionById: async (id) => (ADD_ONS.calendar.id === id ? ADD_ONS.calendar : null),
    };
    const subscriptions = new FakeSubscriptionRepository();
    subscriptions.set({
        id: 'sub-1',
        tenantId: 't1',
        plan: 'BASIC',
        status: 'TRIAL',
        isPilot: false,
        trialEntitlementPlan: null,
        pendingPlan: null,
        pendingEffectiveAt: null,
        customLimits: null,
        planVersionId: PLAN_VERSION.id,
        planVersion: PLAN_VERSION,
        canceledAt: null,
        canceledEffectiveAt: null,
    });
    const planVersions = new FakePlanVersionRepository();
    planVersions.set(PLAN_VERSION);
    const transactions = new FakeTransactionRunner();
    const entitlements = new EntitlementService(
        givenPlanCatalogSource(CATALOG),
        subscriptions,
        planVersions,
        transactions,
        null,
        store,
        versions,
    );
    const reading = async () => ({ ...account.subscription, planVersion: PLAN_VERSION });
    const catalogue = { ...versions, findById: async () => ({ deletedAt: null }) };
    const service = new SubscriptionBundlesService(
        store,
        catalogue,
        {},
        null,
        null,
        null,
        entitlements,
    );
    const lock = new BookingLock(
        transactions,
        { findByTenantId: reading, findByTenantIdLocked: reading },
        store,
        entitlements,
    );
    const route = subscriptionBundleRoutes({
        service,
        previewService: {},
        subscriptionUsage: { findForTenant: reading },
        tenantIdResolver: () => 't1',
        contractFreeze: {
            writeContractDue: async () => false,
            hasContractInForce: async () => false,
            assertPartyFor: async () => {},
            freezeOnPlanChange: async () => assert.fail('a trial writes no contract'),
        },
        plansAhead: { of: async () => [] },
        bookingLock: lock,
    });
    const onboarding = new OnboardingAddOnsService(
        lock,
        { findForTenant: reading },
        new AddOnsBesideAChangeService(store, catalogue),
        service,
    );
    const request = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };
    return {
        features: async () => [...(await entitlements.computeLimits('t1')).features].sort(),
        book: (version) => route.add(request, { bundleVersionId: version.id }),
        cancel: (booked) => route.cancel(request, booked.id, {}),
        /** Books `version` as chosen with the plan an activation kept in the trial. */
        onboard: async (version) =>
            onboarding.book(
                {
                    tenantId: 't1',
                    before: await reading(),
                    plan: 'BASIC',
                    billingCycle: 'MONTHLY',
                    period: null,
                    at: NOW,
                    zone: 'UTC',
                },
                [version.id],
            ),
    };
}

test('in a trial, an add-on booked is in the limits at once, though no contract is written', async (t) => {
    const tenant = aTenantInItsTrial(t);
    assert.deepEqual(await tenant.features(), ['CORE'], 'the limits were not cached before');

    await tenant.book(ADD_ONS.calendar);

    assert.deepEqual(await tenant.features(), ['CALENDAR', 'CORE']);
});

test('in a trial, an add-on cancelled at once is out of the limits at once', async (t) => {
    const tenant = aTenantInItsTrial(t, { windowless: true });
    const booked = await tenant.book(ADD_ONS.calendar);
    assert.deepEqual(await tenant.features(), ['CALENDAR', 'CORE'], 'cached with the add-on');

    const cancelled = await tenant.cancel(booked);

    assert.equal(cancelled.canceledEffectiveAt.getTime(), NOW.getTime(), 'it did not end at once');
    assert.deepEqual(await tenant.features(), ['CORE']);
});

test('in a trial, an add-on chosen at onboarding is in the limits at once', async (t) => {
    const tenant = aTenantInItsTrial(t);
    assert.deepEqual(await tenant.features(), ['CORE'], 'the limits were not cached before');

    assert.deepEqual(await tenant.onboard(ADD_ONS.calendar), { bundlesAdded: 1, warnings: [] });

    assert.deepEqual(await tenant.features(), ['CALENDAR', 'CORE']);
});
