// The tax a tenant is told before confirming a change reaches every answer
// that quotes one as the platform composes it: `SaaSiCatModule.forRoot` with
// contracts gives each of them the subscriber service, bound to the tax
// adapter the file names, or to the file's rate without one — and the list of
// add-ons, which states it through `AddOnListTaxService`, is given that.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import {
    AddOnListTaxService,
    BundleVersionOfferService,
    BundleVersionRetirementService,
    PlanChangePreviewService,
    RetirementSwitchService,
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
    SubscriptionReturnService,
    VersionOfferService,
} from '../dist/billing/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { FakeSubscriberRepository } from '../dist/testing/index.js';
import { PATH, bootable, withoutInvoicing } from './helpers/operator-routes.js';

/** June 2026, a month the test adapter charges 19 % in. */
const JUNE = {
    from: new Date('2026-06-01T00:00:00.000+02:00'),
    until: new Date('2026-07-01T00:00:00.000+02:00'),
};

/** Every answer that states the tax of what a tenant confirms. */
const QUOTING = [
    PlanChangePreviewService,
    SubscriptionBundlePreviewService,
    VersionOfferService,
    RetirementSwitchService,
    SubscriptionReturnService,
    AddOnListTaxService,
];

/**
 * The platform as `SaaSiCatModule.forRoot` composes it with contracts, the
 * subscriber of `t1` in Germany and of `t2` in France in its store — with the
 * test tax adapter the fixture binds, or, `withoutAdapter`, with the file's
 * rate of 19 % instead; `subscriptionUsagePort` reads the subscriptions where
 * given. Not yet compiled, for a test to replace what it does not ask about.
 */
async function composing({ withoutAdapter = false, subscriptionUsagePort } = {}) {
    // Add-ons on, as an application that sells them composes them; without an
    // adapter no invoices, which need one.
    const fixture = bootable();
    const options = {
        ...(withoutAdapter ? withoutInvoicing(fixture) : fixture),
        subscriptionBundles: { extraProviders: fixture.tenantBilling.extraProviders },
    };
    const subscriberRepository = new FakeSubscriberRepository();
    const writer = new SubscriberService(subscriberRepository, options.planCatalog);
    for (const [tenantId, country] of [
        ['t1', 'DE'],
        ['t2', 'FR'],
    ]) {
        await writer.createForTenant(tenantId, {
            legalName: `Customer of ${tenantId}`,
            addressLine1: 'Main Street 1',
            postalCode: '10115',
            city: 'Berlin',
            country,
        });
    }
    const { tax: _fileTax, ...file } = options.planCatalog;
    const planCatalog = withoutAdapter ? { ...file, vatRate: 19 } : options.planCatalog;
    const { tax: _adapter, ...withoutTax } = options;
    const { tenantBilling: usage } = options.persistence;
    return Test.createTestingModule({
        imports: [
            SaaSiCatModule.forRoot({
                ...(withoutAdapter ? withoutTax : options),
                planCatalog,
                persistence: {
                    ...options.persistence,
                    entitlement: { ...options.persistence.entitlement, subscriberRepository },
                    tenantBilling: {
                        ...usage,
                        subscriptionUsagePort: subscriptionUsagePort ?? usage.subscriptionUsagePort,
                    },
                },
                tenantBilling: {
                    ...options.tenantBilling,
                    contractFreeze: {
                        ...options.tenantBilling.contractFreeze,
                        subscriberRepository,
                    },
                },
            }),
        ],
    });
}

/** The platform as `composing` composes it, compiled. */
const composed = async (options) => (await composing(options)).compile();

/** The subscriber service `service` states the tax through, as the container injected it. */
const subscribersOf = (service) => service.subscribers;

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the tax of a confirmation, as the platform composes it', () => {
    test('with contracts, every answer that quotes an amount is given the subscriber service', async () => {
        const moduleRef = await composed();

        for (const service of QUOTING) {
            const injected = subscribersOf(moduleRef.get(service, { strict: false }));
            assert.ok(injected instanceof SubscriberService, `${service.name} states no tax`);
        }
    });

    test('with the tax adapter the file names, the kind and the rate it decides for the tenant’s own subscriber', async () => {
        const moduleRef = await composed();

        for (const service of QUOTING) {
            const subscribers = subscribersOf(moduleRef.get(service, { strict: false }));
            assert.deepEqual(
                await subscribers.quotedTaxFor({ tenantId: 't1' }, JUNE),
                { basis: 'decided', kind: 'standard', rate: 19 },
                service.name,
            );
            assert.deepEqual(
                await subscribers.quotedTaxFor({ tenantId: 't2' }, JUNE),
                {
                    basis: 'undecided',
                    missing: [],
                    refusal: 'A consumer outside Germany is not supported.',
                },
                service.name,
            );
        }
    });

    test('without a tax adapter, the file’s rate', async () => {
        const moduleRef = await composed({ withoutAdapter: true });

        for (const service of QUOTING) {
            const subscribers = subscribersOf(moduleRef.get(service, { strict: false }));
            assert.deepEqual(
                await subscribers.quotedTaxFor({ tenantId: 't1' }, JUNE),
                { basis: 'file', rate: 19 },
                service.name,
            );
        }
    });
});

/** 16 June 2026, in a month the test adapter charges 19 % for. */
const NOW = new Date('2026-06-16T09:00:00.000Z');
const JULY = new Date('2026-07-01T00:00:00.000+02:00');

/** t1's subscription, running to 1 July. */
const SUBSCRIPTION = {
    id: 'sub-t1',
    plan: 'STANDARD',
    planVersion: { id: 'pv-standard', planId: 'STANDARD', features: [] },
    billingCycle: 'MONTHLY',
    status: 'ACTIVE',
    trialEndsAt: null,
    currentPeriodStart: new Date('2026-06-01T00:00:00.000+02:00'),
    currentPeriodEnd: JULY,
    canceledAt: null,
    canceledEffectiveAt: null,
};

/** t1's monthly booking of Reports v1, in its period to 1 July. */
const BOOKING = {
    id: 'sb-t1',
    subscriptionId: 'sub-t1',
    bundleId: 'b-reports',
    bundleVersionId: 'bv-1',
    bundleKey: 'REPORTS',
    label: 'Reports',
    billingCycle: 'MONTHLY',
    startedAt: new Date('2026-06-01T00:00:00.000+02:00'),
    currentPeriodStart: new Date('2026-06-01T00:00:00.000+02:00'),
    currentPeriodEnd: JULY,
    minimumTermEndsAt: null,
    canceledAt: null,
    canceledEffectiveAt: null,
    pendingBundleVersionId: null,
    pendingVersionEffectiveAt: null,
};

/** Reports v2 offered beside the booking, taken now. */
const OFFER = {
    subscriptionBundleId: 'sb-t1',
    planKey: 'STANDARD',
    billingCycle: 'MONTHLY',
    bound: { bundleVersionId: 'bv-1', version: 1 },
    offered: { bundleVersionId: 'bv-2', version: 2 },
    class: 'more-for-more',
    changes: [],
    takesEffectAt: NOW.toISOString(),
};

/** The controller the composed platform mounts at `path`, as the container built it. */
function controllerAt(moduleRef, path) {
    for (const module of moduleRef.container.getModules().values()) {
        for (const wrapper of module.controllers.values()) {
            if (Reflect.getMetadata(PATH, wrapper.metatype) === path) return wrapper.instance;
        }
    }
    throw new Error(`nothing is mounted at ${path}`);
}

// @requirement SC-PRIC-110 — A tenant confirming an amount is told the tax it is charged at
describe('the list of add-ons, as the platform composes it', () => {
    test('GET billing/subscription-bundles states the tax of an offer beside a booking', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
        // What the list reads besides the tax is the application's data: a
        // booking and an offer beside it. The tax is stated as composed.
        const moduleRef = await (
            await composing({
                subscriptionUsagePort: {
                    findForTenant: async (tenantId) => (tenantId === 't1' ? SUBSCRIPTION : null),
                },
            })
        )
            .overrideProvider(SubscriptionBundlesService)
            .useValue({ listForSubscription: async () => [BOOKING] })
            .overrideProvider(BundleVersionRetirementService)
            .useValue({ toldForSubscription: async () => [] })
            .overrideProvider(BundleVersionOfferService)
            .useValue({ offerFor: async () => OFFER })
            .compile();

        const route = controllerAt(moduleRef, 'billing/subscription-bundles');
        const [row] = await route.list({ user: { tenantId: 't1', sub: 'u1' } });

        assert.deepEqual(row.offer.tax, { basis: 'decided', kind: 'standard', rate: 19 });
        assert.deepEqual(row.offer.blockers, []);
        assert.equal(row.offer.dueGross, null);
    });
});
