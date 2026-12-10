import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    PlansAheadService,
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
} from '../dist/billing/index.js';
import { FakeBundleRepository, FakeSubscriptionBundleRepository } from '../dist/testing/index.js';
import { subscriptionBundleRoutes } from './helpers/subscription-bundle-routes.js';
import { usageRecord } from './helpers/subscription-fixtures.js';

// What an add-on would add is read against the plan version the subscription
// is bound to — what the tenant booked —, by the booking route and its preview
// alike: not the version on sale, which a newer version of the plan may have
// changed since, and not a plan a trial or a wait on sales grants over it for
// the time being.
//
// The tenant is on Pro. The version it is bound to and the version on sale
// differ, both ways round; the version on sale is where the platform reads
// one, in the plan versions.

const REQ = { user: { tenantId: 't1' } };

/** Calendar and DMS: the add-on asked about. */
const ORGANISER = {
    id: 'bv-organiser',
    bundleId: 'b-organiser',
    bundleKey: 'ORGANISER',
    label: 'Organiser',
    version: 1,
    baseVersionId: null,
    features: ['CALENDAR', 'DMS'],
    quotas: {},
    compatibility: {},
    pricingOverrides: [],
    monthlyNet: '9.90',
    yearlyNet: '99.00',
    marketed: true,
    publishedAt: '2026-01-01T00:00:00.000Z',
    supersededAt: null,
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: null,
    publishedChanges: [],
    changeNote: '',
    nonRegressive: true,
    createdByUserId: null,
    publishedByUserId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
};

/** Pro holding `features`, at the version with `id`. */
const pro = (id, features) => ({ id, planId: 'PRO', version: Number(id.at(-1)), features });

/**
 * The add-on routes of a tenant on Pro bound to `bound`, with `onSale` the
 * version of Pro on sale now, in `status`: the real booking and preview over
 * in-memory stores.
 */
function routesFor({ bound, onSale, status = 'ACTIVE' }) {
    const bundles = new FakeBundleRepository();
    bundles.seedBundle({
        id: ORGANISER.bundleId,
        bundleKey: ORGANISER.bundleKey,
        label: ORGANISER.label,
        description: null,
        icon: null,
        sortOrder: 0,
        i18n: {},
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        deletedAt: null,
    });
    bundles.seedVersion(ORGANISER);
    const bookings = new FakeSubscriptionBundleRepository();
    const plans = {
        findActivePlanVersion: async (planKey) => (planKey === 'PRO' ? onSale : null),
        findVersionById: async (id) => [bound, onSale].find((version) => version.id === id) ?? null,
    };
    const subscription = usageRecord({
        id: 'sub-1',
        plan: 'PRO',
        billingCycle: 'MONTHLY',
        status,
        currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
        currentPeriodEnd: new Date('2099-01-01T00:00:00.000Z'),
        planVersion: { publishedAt: null, supersededAt: null, changeNote: null, ...bound },
    });
    const routes = subscriptionBundleRoutes({
        service: new SubscriptionBundlesService(bookings, bundles, { defaultMinimumTermMonths: 0 }),
        previewService: new SubscriptionBundlePreviewService(bookings, bundles),
        subscriptionUsage: { findForTenant: async () => subscription },
        tenantIdResolver: (req) => req.user?.tenantId ?? null,
        plansAhead: new PlansAheadService(null, plans, null),
        bookings,
    });
    return {
        preview: () => routes.preview(REQ, { bundleVersionId: ORGANISER.id }),
        /** What the store is told of the add-on, beside its price. */
        told: async () =>
            (await routes.prices(REQ, { bundleVersionIds: [ORGANISER.id] }))[ORGANISER.id].standing,
        book: () => routes.add(REQ, { bundleVersionId: ORGANISER.id }),
        /** Books the add-on behind the routes' back, cancels it, and undoes that through them. */
        async reinstate() {
            const { id } = await bookings.add({
                subscriptionId: 'sub-1',
                bundleVersionId: ORGANISER.id,
                startedAt: new Date('2026-05-02T00:00:00.000Z'),
                minimumTermEndsAt: null,
            });
            await bookings.cancel(id, {
                canceledAt: new Date('2026-05-03T00:00:00.000Z'),
                canceledEffectiveAt: new Date('2099-01-01T00:00:00.000Z'),
            });
            return routes.reactivate(REQ, id);
        },
        booked: async () => (await bookings.listBySubscription('sub-1')).length,
    };
}

/** The add-on refused for what Pro holds. */
const COVERED_BY_PRO = {
    code: 'BUNDLE_ALREADY_COVERED',
    message:
        'Every feature of Organiser is already included in PRO. ' +
        'Booking it would mean paying for them twice.',
    params: { bundleName: 'Organiser', coveredBy: 'PRO' },
};

/** The response of a refused booking, or a failure where it went through. */
const refusalOf = (attempt) =>
    attempt.then(
        () => assert.fail('it was not refused'),
        (error) => error.getResponse(),
    );

// @requirement SC-PLAN-030 — The catalogue, every price and every plan booking name the same version at once
// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('what an add-on would add to the plan', () => {
    test('is read against the version bound where it holds the add-on and the version on sale does not', async () => {
        const routes = routesFor({
            bound: pro('pv-pro-1', ['CORE', 'CALENDAR', 'DMS']),
            onSale: pro('pv-pro-2', ['CORE']),
        });

        assert.deepEqual(await routes.told(), { state: 'covered', coveredBy: 'PRO' });
        assert.deepEqual((await routes.preview()).blockers, [COVERED_BY_PRO]);
        assert.deepEqual(await refusalOf(routes.book()), COVERED_BY_PRO);
        assert.equal(await routes.booked(), 0);
        assert.deepEqual(await refusalOf(routes.reinstate()), COVERED_BY_PRO);
    });

    test('is read against the version bound where the version on sale holds the add-on and it does not', async () => {
        const routes = routesFor({
            bound: pro('pv-pro-1', ['CORE']),
            onSale: pro('pv-pro-2', ['CORE', 'CALENDAR', 'DMS']),
        });

        assert.deepEqual(await routes.told(), { state: 'bookable' });
        const preview = await routes.preview();
        assert.deepEqual(preview.blockers, []);
        assert.deepEqual(preview.warnings, []);
        assert.deepEqual(preview.redundantFeatures, []);
        await routes.book();
        assert.equal(await routes.booked(), 1);
    });

    test('is read against the version bound when a cancellation is undone', async () => {
        const routes = routesFor({
            bound: pro('pv-pro-1', ['CORE']),
            onSale: pro('pv-pro-2', ['CORE', 'CALENDAR', 'DMS']),
        });

        const reinstated = await routes.reinstate();
        assert.equal(reinstated.canceledAt, null);
    });

    test('names what the version bound holds of it where that is part', async () => {
        const routes = routesFor({
            bound: pro('pv-pro-1', ['CORE', 'DMS']),
            onSale: pro('pv-pro-2', ['CORE', 'CALENDAR', 'DMS']),
        });

        assert.deepEqual(await routes.told(), {
            state: 'overlaps',
            coveredBy: 'PRO',
            features: ['DMS'],
        });
        const preview = await routes.preview();
        assert.deepEqual(preview.blockers, []);
        assert.deepEqual(
            preview.warnings.map((warning) => warning.code),
            ['REDUNDANT_FEATURES'],
        );
        assert.deepEqual(preview.redundantFeatures, [
            { featureKey: 'DMS', coveredBy: 'PLAN', coveredByKey: 'PRO' },
        ]);
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('what an add-on would add while an arrangement grants another plan', () => {
    test('in a trial, is read against the plan booked: an add-on needed once it ends can be booked', async () => {
        // The trial may grant a larger plan that holds Calendar and DMS; the
        // routes never read it.
        const routes = routesFor({
            bound: pro('pv-pro-1', ['CORE']),
            onSale: pro('pv-pro-1', ['CORE']),
            status: 'TRIAL',
        });

        assert.deepEqual(await routes.told(), { state: 'bookable' });
        assert.deepEqual((await routes.preview()).blockers, []);
        await routes.book();
        assert.equal(await routes.booked(), 1);
    });

    test('waiting on sales, is read against the plan booked: what it holds is refused', async () => {
        // The interim plan granted holds less than Pro.
        const routes = routesFor({
            bound: pro('pv-pro-1', ['CORE', 'CALENDAR', 'DMS']),
            onSale: pro('pv-pro-1', ['CORE', 'CALENDAR', 'DMS']),
            status: 'PENDING_SALES',
        });

        assert.deepEqual(await routes.told(), { state: 'covered', coveredBy: 'PRO' });
        assert.deepEqual((await routes.preview()).blockers, [COVERED_BY_PRO]);
        assert.deepEqual(await refusalOf(routes.book()), COVERED_BY_PRO);
    });
});
