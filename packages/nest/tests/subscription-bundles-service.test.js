import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { SubscriptionBundlesService } from '../dist/billing/index.js';
import { FakeBundleRepository, FakeSubscriptionBundleRepository } from '../dist/testing/index.js';
import { usageRecord } from './helpers/subscription-fixtures.js';

// SubscriptionBundlesService — service tests against the in-memory adapters
// (FakeBundleRepository + FakeSubscriptionBundleRepository). Covers:
// plan compatibility check, minimum-term default, idempotency, effective-date
// computation.

const STARTER = 'STARTER';
const PRO = 'PRO';
const SUB_A = 'sub-a';

let bundleRepo;
let subBundleRepo;
let service;

beforeEach(() => {
    bundleRepo = new FakeBundleRepository();
    subBundleRepo = new FakeSubscriptionBundleRepository();
    service = new SubscriptionBundlesService(subBundleRepo, bundleRepo);
});

async function createPublishedBundle({
    key,
    planIds,
    features = ['F'],
    validFrom = new Date('2026-01-01T00:00:00Z'),
} = {}) {
    const bundle = await bundleRepo.create({
        bundleKey: key,
        label: key,
    });
    const draft = await bundleRepo.createDraft({
        bundleId: bundle.id,
        features,
        // A bundle nobody can be charged for cannot be published or booked, so
        // a fixture without a price would be testing a state the platform
        // refuses to reach.
        monthlyNet: '9.90',
        yearlyNet: '99.00',
        compatibility: planIds ? { planIds } : {},
    });
    const published = await bundleRepo.publishDraft(draft.id, {
        publishedByUserId: null,
        publishedChanges: [],
        nonRegressive: true,
        validFrom,
        validUntil: null,
    });
    return published;
}

// @requirement SC-BUN-008 — An add-on carries no commitment unless an operator configures one
// @requirement SC-BUN-013 — A commitment of none stays none
// @requirement SC-BUN-035 — An add-on is on sale by its dates, in the catalogue and at booking alike
// @requirement SC-BUN-025 — An add-on may be restricted to particular plans
// @requirement SC-BUN-027 — The same add-on cannot be booked twice on one subscription
describe('SubscriptionBundlesService — addBundleToSubscription', () => {
    test('a booking commits the tenant to nothing unless somebody says so', async () => {
        // The rule, not the number: an add-on can be cancelled at any time up
        // to the moment its next period begins, effective at the end of the
        // period it is in. A commitment written by default makes that
        // impossible, because a cancellation lands at
        // `max(currentPeriodEnd, minimumTermEndsAt)`.
        //
        // The predecessor of this test asserted "+12 months default" and could
        // not fail while the default was wrong — it described the code rather
        // than the promise.
        const bv = await createPublishedBundle({ key: 'B1', planIds: [STARTER] });
        const row = await service.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            startedAt: new Date('2026-03-15T00:00:00Z'),
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        assert.equal(row.subscriptionId, SUB_A);
        assert.equal(row.bundleVersionId, bv.id);
        assert.equal(row.canceledAt, null);
        assert.equal(row.minimumTermEndsAt, null, 'nobody asked for a commitment');
    });

    test('an operator who wants a commitment still gets one', async () => {
        const bv = await createPublishedBundle({ key: 'B1b', planIds: [STARTER] });
        const withTerm = new SubscriptionBundlesService(subBundleRepo, bundleRepo, {
            defaultMinimumTermMonths: 12,
        });
        const row = await withTerm.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            startedAt: new Date('2026-03-15T00:00:00Z'),
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        assert.equal(row.minimumTermEndsAt?.toISOString(), '2027-03-15T00:00:00.000Z');
    });

    // @requirement SC-SUB-053 — Calendar months are counted in the installation's time zone
    test('a commitment ends on its day of the month in the installation’s zone', async () => {
        // Booked at 00:30 on 31 January in Berlin, 30 January in UTC: one
        // month ends at 00:30 on 28 February there.
        const bv = await createPublishedBundle({ key: 'B1z', planIds: [STARTER] });
        const inBerlin = new SubscriptionBundlesService(
            subBundleRepo,
            bundleRepo,
            { defaultMinimumTermMonths: 1 },
            null,
            { timeZone: 'Europe/Berlin', tenantBilling: {} },
        );
        const row = await inBerlin.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            startedAt: new Date('2026-01-30T23:30:00Z'),
            parentEndsAt: null,
            planCycle: 'MONTHLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        assert.equal(row.minimumTermEndsAt?.toISOString(), '2026-02-27T23:30:00.000Z');
    });

    test('minimumTermMonths=0 → null (no minimum term)', async () => {
        const bv = await createPublishedBundle({ key: 'B1', planIds: [STARTER] });
        const row = await service.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            startedAt: new Date('2026-01-01T00:00:00Z'),
            minimumTermMonths: 0,
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        assert.equal(row.minimumTermEndsAt, null);
    });

    test('plan compatibility check: 422 BUNDLE_INCOMPATIBLE_WITH_PLAN on the wrong plan', async () => {
        const bv = await createPublishedBundle({ key: 'B1', planIds: [PRO] });
        await assert.rejects(
            () =>
                service.addBundleToSubscription({
                    subscriptionId: SUB_A,
                    bundleVersionId: bv.id,
                    currentPlanKey: STARTER,
                    planFeatures: [],
                    parentEndsAt: null,
                    planCycle: 'YEARLY',
                    planPeriodEnd: null,
                    planCalendar: { timeZone: 'UTC', anchorDay: null },
                    plansAhead: [],
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'BUNDLE_INCOMPATIBLE_WITH_PLAN');
                return true;
            },
        );
    });

    test('plan compatibility: empty planIds array = all plans allowed', async () => {
        const bv = await createPublishedBundle({ key: 'B1' });
        const row = await service.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: 'IRGENDWAS',
            planFeatures: [],
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        assert.equal(row.bundleVersionId, bv.id);
    });

    test('idempotency: second booking of the same bundle version → 422 BUNDLE_ALREADY_SUBSCRIBED', async () => {
        const bv = await createPublishedBundle({ key: 'B1', planIds: [STARTER] });
        await service.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        await assert.rejects(
            () =>
                service.addBundleToSubscription({
                    subscriptionId: SUB_A,
                    bundleVersionId: bv.id,
                    currentPlanKey: STARTER,
                    planFeatures: [],
                    parentEndsAt: null,
                    planCycle: 'YEARLY',
                    planPeriodEnd: null,
                    planCalendar: { timeZone: 'UTC', anchorDay: null },
                    plansAhead: [],
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'BUNDLE_ALREADY_SUBSCRIBED');
                return true;
            },
        );
    });

    test('draft (publishedAt=null) → 422 BUNDLE_VERSION_NOT_PUBLISHED', async () => {
        const bundle = await bundleRepo.create({
            bundleKey: 'B1',
            label: 'X',
        });
        const draft = await bundleRepo.createDraft({
            bundleId: bundle.id,
            features: ['F'],
            monthlyNet: '9.90',
            yearlyNet: '99.00',
        });
        await assert.rejects(
            () =>
                service.addBundleToSubscription({
                    subscriptionId: SUB_A,
                    bundleVersionId: draft.id,
                    currentPlanKey: STARTER,
                    planFeatures: [],
                    parentEndsAt: null,
                    planCycle: 'YEARLY',
                    planPeriodEnd: null,
                    planCalendar: { timeZone: 'UTC', anchorDay: null },
                    plansAhead: [],
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'BUNDLE_VERSION_NOT_PUBLISHED');
                return true;
            },
        );
    });

    test('custom defaultMinimumTermMonths from the config token takes effect', async () => {
        const svc = new SubscriptionBundlesService(subBundleRepo, bundleRepo, {
            defaultMinimumTermMonths: 24,
        });
        const bv = await createPublishedBundle({ key: 'B1', planIds: [STARTER] });
        const row = await svc.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            startedAt: new Date('2026-03-15T00:00:00Z'),
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        assert.equal(row.minimumTermEndsAt?.toISOString(), '2028-03-15T00:00:00.000Z');
    });
});

// @requirement SC-BUN-103 — An add-on can be cancelled at any time and ends with the period it is in
// @requirement SC-BUN-010 — The period an add-on ends at is its own, not the plan's
// @requirement SC-BUN-028 — A cancelled booking can be reinstated only before its cancellation takes effect
describe('SubscriptionBundlesService — cancelBundleFromSubscription', () => {
    test('canceledEffectiveAt = currentPeriodEnd when the minimum term has already elapsed', async () => {
        // Booked in 2025, so at a version on sale then.
        const bv = await createPublishedBundle({
            key: 'B1',
            planIds: [STARTER],
            validFrom: new Date('2025-01-01T00:00:00Z'),
        });
        const row = await service.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            startedAt: new Date('2025-01-01T00:00:00Z'),
            minimumTermMonths: 6,
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        // Minimum term ended on 2025-07-01; now cancel with periodEnd 2026-04-30
        const periodEnd = new Date('2026-04-30T00:00:00Z');
        const canceled = await service.cancelBundleFromSubscription({
            subscriptionId: SUB_A,
            subscriptionBundleId: row.id,
            canceledAt: new Date('2026-04-10T00:00:00Z'),
            plan: usageRecord({ currentPeriodEnd: periodEnd }),
            parentEndsAt: null,
        });
        assert.equal(canceled.canceledEffectiveAt?.toISOString(), periodEnd.toISOString());
    });

    test('canceledEffectiveAt = minimumTermEndsAt when the minimum term is longer than the period', async () => {
        const bv = await createPublishedBundle({ key: 'B1', planIds: [STARTER] });
        const row = await service.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            startedAt: new Date('2026-01-01T00:00:00Z'),
            minimumTermMonths: 12, // → 2027-01-01
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        const periodEnd = new Date('2026-04-30T00:00:00Z');
        const canceled = await service.cancelBundleFromSubscription({
            subscriptionId: SUB_A,
            subscriptionBundleId: row.id,
            canceledAt: new Date('2026-04-10T00:00:00Z'),
            plan: usageRecord({ currentPeriodEnd: periodEnd }),
            parentEndsAt: null,
        });
        assert.equal(canceled.canceledEffectiveAt?.toISOString(), '2027-01-01T00:00:00.000Z');
    });

    const APRIL = new Date('2026-04-30T00:00:00Z');
    const NOW = new Date('2026-04-10T00:00:00Z');
    const besideTheShown = (shown, ms) => new Date(shown.getTime() + ms);
    for (const [what, currentPeriodEnd, expectedEffectiveAt, cancelled] of [
        ['the day it ends', APRIL, APRIL, true],
        ['an earlier one', APRIL, besideTheShown(APRIL, -1), false],
        ['a later one', APRIL, besideTheShown(APRIL, 1), false],
        ['at once, a minute ago', null, besideTheShown(NOW, -60_000), true],
        ['at once, this moment', null, NOW, true],
        ['a day still to come, where it ends at once', null, besideTheShown(NOW, 1), false],
    ]) {
        // @requirement SC-BUN-105 — An add-on ends on the day its page showed, or the tenant is asked again
        test(`the page showed ${what}: ${cancelled ? 'cancelled' : 'refused as changed'}`, async () => {
            const bv = await createPublishedBundle({ key: 'B1', planIds: [STARTER] });
            const row = await service.addBundleToSubscription({
                subscriptionId: SUB_A,
                bundleVersionId: bv.id,
                currentPlanKey: STARTER,
                planFeatures: [],
                startedAt: new Date('2026-04-01T00:00:00Z'),
                minimumTermMonths: 0,
                parentEndsAt: null,
                planCycle: 'YEARLY',
                planPeriodEnd: null,
                planCalendar: { timeZone: 'UTC', anchorDay: null },
                plansAhead: [],
            });
            const cancelling = service.cancelBundleFromSubscription({
                subscriptionId: SUB_A,
                subscriptionBundleId: row.id,
                canceledAt: NOW,
                plan: usageRecord({ currentPeriodEnd }),
                parentEndsAt: null,
                expectedEffectiveAt,
            });
            if (cancelled) {
                assert.deepEqual((await cancelling).canceledEffectiveAt, currentPeriodEnd ?? NOW);
                return;
            }
            await assert.rejects(cancelling, (error) => {
                assert.deepEqual(
                    [error.getStatus(), error.getResponse().code],
                    [409, 'SUBSCRIPTION_CHANGED'],
                );
                return true;
            });
        });
    }

    test('second cancellation → 422 SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED', async () => {
        const bv = await createPublishedBundle({ key: 'B1', planIds: [STARTER] });
        const row = await service.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        await service.cancelBundleFromSubscription({
            subscriptionId: SUB_A,
            subscriptionBundleId: row.id,
            canceledAt: new Date(),
            plan: usageRecord({ currentPeriodEnd: new Date('2099-01-01') }),
            parentEndsAt: null,
        });
        await assert.rejects(
            () =>
                service.cancelBundleFromSubscription({
                    subscriptionId: SUB_A,
                    subscriptionBundleId: row.id,
                    canceledAt: new Date(),
                    plan: usageRecord(),
                    parentEndsAt: null,
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED');
                return true;
            },
        );
    });

    test('unknown ID → 404', async () => {
        await assert.rejects(
            () =>
                service.cancelBundleFromSubscription({
                    subscriptionId: SUB_A,
                    subscriptionBundleId: 'does-not-exist',
                    canceledAt: new Date(),
                    plan: usageRecord(),
                    parentEndsAt: null,
                }),
            (err) => {
                assert.equal(err.status, 404);
                return true;
            },
        );
    });
});

// @requirement SC-BUN-026 — An add-on that is not sold self-service says so and says who to ask
describe('SubscriptionBundlesService — Self-Service-Policy (#37)', () => {
    test('sales-only bundle throws 422 BUNDLE_NOT_SELF_SERVICE', async () => {
        const bv = await createPublishedBundle({ key: 'ENTERPRISE_PACK' });
        const blocked = new SubscriptionBundlesService(
            subBundleRepo,
            bundleRepo,
            {},
            { bundleKeys: ['ENTERPRISE_PACK'] },
        );
        await assert.rejects(
            () =>
                blocked.addBundleToSubscription({
                    subscriptionId: SUB_A,
                    bundleVersionId: bv.id,
                    currentPlanKey: STARTER,
                    planFeatures: [],
                    parentEndsAt: null,
                    planCycle: 'YEARLY',
                    planPeriodEnd: null,
                    planCalendar: { timeZone: 'UTC', anchorDay: null },
                    plansAhead: [],
                }),
            (err) => {
                assert.equal(err.status, 422);
                assert.equal(err.response?.code, 'BUNDLE_NOT_SELF_SERVICE');
                return true;
            },
        );
    });

    test('without a policy the bundle stays bookable', async () => {
        const bv = await createPublishedBundle({ key: 'ENTERPRISE_PACK' });
        const row = await service.addBundleToSubscription({
            subscriptionId: SUB_A,
            bundleVersionId: bv.id,
            currentPlanKey: STARTER,
            planFeatures: [],
            parentEndsAt: null,
            planCycle: 'YEARLY',
            planPeriodEnd: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        });
        assert.equal(row.canceledAt, null);
    });
});
