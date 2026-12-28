import 'reflect-metadata';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DiscoveryModule as NestDiscoveryModule } from '@nestjs/core';
import {
    AdminStatsService,
    CheckoutOfferService,
    SaaSiCatModule,
    SetupService,
    StaticEntitlementService,
    StaticFeatureGuard,
    SuperAdminGuard,
    SubscriptionContractService,
    EnforceQuotaInterceptor,
    PLAN_RESOLVER_PORT_TOKEN,
    QUOTA_PROVIDERS_TOKEN,
    StaticPlanResolver,
} from '../dist/platform/index.js';
import {
    CatalogBundleUpsellResolver,
    PUBLIC_CATALOG_BUNDLE_REPOSITORY_TOKEN,
    PublicCatalogController,
    PublicCatalogModule,
    RequireFeature,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { CatalogModule, PublicMarketingCatalogService } from '../dist/catalog/index.js';
import { CheckoutOfferPricing } from '../dist/checkout-offer/index.js';
import { ImplementsCapability } from '../dist/discovery/index.js';
import { FakeBundleRepository, FakePlanRepository } from '../dist/testing/index.js';
import { BUNDLE_VERSION, PLAN, PLAN_VERSION } from './helpers/checkout-catalogue.js';
import {
    catalogueWhere,
    discoveryWhere,
    planCatalogWhere,
} from './helpers/features-of-the-code.js';
import { storeSecretsInPlainText } from '../dist/index.js';

/** A provider that implements NEW, in place of OLD. */
function codeOfNewInPlaceOfOld() {
    class Signing {
        sign() {}
    }
    ImplementsCapability('signing.sign', { feature: 'NEW', replaces: ['OLD'] })(
        Signing.prototype,
        'sign',
        Object.getOwnPropertyDescriptor(Signing.prototype, 'sign'),
    );
    return Signing;
}

// Platform safety tests for the quickstart mega-module.

class FakeJwtGuard {
    canActivate() {
        return true;
    }
}

class FakeMfaPort {
    async getSecret() {
        return null;
    }
    async setSecret() {}
    async isEnabled() {
        return false;
    }
}

class FakeAuditPort {
    async write() {}
}

class FakeRlsBypassPort {
    async runWithBypass(fn) {
        return fn();
    }
}

const MINIMAL_CATALOG = {
    schemaVersion: 1,
    app: { name: 'TestApp', version: '0.0.1' },
    currency: 'EUR',
    vatRate: 19.0,
    plans: [],
};

const OPTIONAL_SERVICES_TOKEN = Symbol('optional-services');
class OptionalServicesConsumerModule {}
Module({
    providers: [
        {
            provide: OPTIONAL_SERVICES_TOKEN,
            useFactory: (setup, stats, checkout, contract) => ({
                setup,
                stats,
                checkout,
                contract,
            }),
            inject: [
                SetupService,
                AdminStatsService,
                CheckoutOfferService,
                SubscriptionContractService,
            ],
        },
    ],
    exports: [OPTIONAL_SERVICES_TOKEN],
})(OptionalServicesConsumerModule);

// @requirement SC-SCOPE-001 — SaaSiCat runs inside the integrator's application
// @requirement SC-SCOPE-007 — The platform is a NestJS application, and a foreign backend mounts it
describe('SaaSiCatModule.forRoot', () => {
    test('throws when neither planCatalog nor planCatalogReadSink is set', () => {
        assert.throws(
            () =>
                SaaSiCatModule.forRoot({
                    controller: { guards: [FakeJwtGuard] },
                    adapters: {
                        secretSealer: storeSecretsInPlainText(),
                        mfa: new FakeMfaPort(),
                        audit: new FakeAuditPort(),
                        rlsBypass: new FakeRlsBypassPort(),
                    },
                }),
            /planCatalog.*planCatalogReadSink.*dbCatalog/,
        );
    });

    test('quickstart path: planCatalog + 3 adapters are enough', () => {
        const dyn = SaaSiCatModule.forRoot({
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [FakeJwtGuard] },
            adapters: {
                secretSealer: storeSecretsInPlainText(),
                mfa: new FakeMfaPort(),
                audit: new FakeAuditPort(),
                rlsBypass: new FakeRlsBypassPort(),
            },
        });
        assert.equal(dyn.module.name, 'SaaSiCatModule');
        assert.ok(Array.isArray(dyn.imports), 'imports must be an array');
        // PlanCatalog + Discovery + Admin + AdminManifest + Settings + Terms = 6
        // platform sub-modules, plus Nest's own DiscoveryModule.
        //
        // The last one is in every configuration: `EnforcementChainCheck` runs
        // for all of them and walks the controllers, so it needs Nest's
        // discovery primitives. Registering it per branch — only where a
        // misconfiguration seemed possible — meant deciding in advance which
        // shapes can be wrong, in the file that produces the shapes.
        assert.equal(dyn.imports.length, 7, 'six sub-modules plus Nest DiscoveryModule');
        assert.ok(dyn.imports.includes(NestDiscoveryModule));
        assert.equal(dyn.global, true, 'mega-module is registered globally');
    });

    test('Entitlement opt-in: enabled without repos -> error', () => {
        assert.throws(
            () =>
                SaaSiCatModule.forRoot({
                    planCatalog: MINIMAL_CATALOG,
                    controller: { guards: [FakeJwtGuard] },
                    adapters: {
                        secretSealer: storeSecretsInPlainText(),
                        mfa: new FakeMfaPort(),
                        audit: new FakeAuditPort(),
                        rlsBypass: new FakeRlsBypassPort(),
                    },
                    entitlement: {},
                }),
            /entitlement active.*adapters are missing.*subscriptionRepository.*planVersionRepository.*transactionRunner/,
        );
    });

    test('Entitlement active with all repos -> 7 sub-modules', () => {
        const dyn = SaaSiCatModule.forRoot({
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [FakeJwtGuard] },
            adapters: {
                secretSealer: storeSecretsInPlainText(),
                mfa: new FakeMfaPort(),
                audit: new FakeAuditPort(),
                rlsBypass: new FakeRlsBypassPort(),
                subscriptionRepository: { findActiveByTenantId: async () => null },
                planVersionRepository: { findById: async () => null },
                transactionRunner: { run: async (fn) => fn({}) },
            },
            entitlement: {},
        });
        assert.equal(dyn.imports.length, 8, 'with Entitlement: 7 sub-modules + discovery');
    });

    test('accepts empty guards: [] as an explicit choice', () => {
        const dyn = SaaSiCatModule.forRoot({
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [] },
            adapters: {
                secretSealer: storeSecretsInPlainText(),
                mfa: new FakeMfaPort(),
                audit: new FakeAuditPort(),
                rlsBypass: new FakeRlsBypassPort(),
            },
        });
        assert.ok(dyn.imports, 'forRoot must return a DynamicModule with imports');
    });

    test('composes setup, admin stats, checkout offer and subscription contract', () => {
        const dyn = SaaSiCatModule.forRoot({
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [FakeJwtGuard] },
            adapters: {
                secretSealer: storeSecretsInPlainText(),
                mfa: new FakeMfaPort(),
                audit: new FakeAuditPort(),
                rlsBypass: new FakeRlsBypassPort(),
            },
            setup: {
                provisioningPort: {
                    hasSuperAdmin: async () => false,
                    createSuperAdmin: async () => undefined,
                },
            },
            adminStats: {
                subscriptionStatsPort: { getSubscriptionStats: async () => ({}) },
                promoCodeStatsPort: { getPromoCodeStats: async () => ({}) },
                auditStatsPort: { getAuditStats: async () => ({}) },
            },
            checkoutOffer: {
                checkoutOfferRepository: {},
                planRepository: {},
                controller: { guards: [] },
            },
            subscriptionContract: {
                subscriptionContractRepository: {},
                subscriberRepository: {},
            },
        });

        const moduleNames = dyn.imports.map((imported) => imported.module?.name);
        assert.ok(moduleNames.includes('SetupModule'));
        assert.ok(moduleNames.includes('AdminStatsModule'));
        assert.ok(moduleNames.includes('CheckoutOfferModule'));
        assert.ok(moduleNames.includes('SubscriptionContractModule'));
        assert.equal(dyn.imports.length, 11, 'six base + four optional + Nest discovery');

        const statsModule = dyn.imports.find(
            (imported) => imported?.module?.name === 'AdminStatsModule',
        );
        const guards = Reflect.getMetadata('__guards__', statsModule.controllers[0]);
        assert.deepEqual(guards, [FakeJwtGuard, SuperAdminGuard]);
    });

    test('setup and subscription contract can derive their adapters from persistence', () => {
        const provisioning = {};
        const contractRepository = {};
        const dyn = SaaSiCatModule.forRoot({
            adapters: { secretSealer: storeSecretsInPlainText() },
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [FakeJwtGuard] },
            persistence: {
                capabilities: {
                    transactions: true,
                    pessimisticLocking: true,
                    rowLevelSecurity: false,
                    advisoryLocks: false,
                },
                core: {
                    mfa: new FakeMfaPort(),
                    audit: new FakeAuditPort(),
                    rlsBypass: new FakeRlsBypassPort(),
                    transactionRunner: { run: async (fn) => fn({}) },
                    superAdminProvisioning: provisioning,
                },
                entitlement: {
                    subscriptionRepository: {},
                    planVersionRepository: {},
                    subscriptionContractRepository: contractRepository,
                    subscriberRepository: {},
                },
            },
            setup: true,
            subscriptionContract: true,
        });

        const moduleNames = dyn.imports.map((imported) => imported.module?.name);
        assert.ok(moduleNames.includes('SetupModule'));
        assert.ok(moduleNames.includes('SubscriptionContractModule'));
    });

    test('the centrally composed optional services resolve in a real Nest container', async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [
                SaaSiCatModule.forRoot({
                    planCatalog: MINIMAL_CATALOG,
                    controller: { guards: [FakeJwtGuard] },
                    discoverySnapshotPath: null,
                    adapters: {
                        secretSealer: storeSecretsInPlainText(),
                        mfa: new FakeMfaPort(),
                        audit: new FakeAuditPort(),
                        rlsBypass: new FakeRlsBypassPort(),
                    },
                    setup: { provisioningPort: {} },
                    adminStats: {
                        subscriptionStatsPort: {},
                        promoCodeStatsPort: {},
                        auditStatsPort: {},
                    },
                    checkoutOffer: {
                        checkoutOfferRepository: {},
                        planRepository: { findActivePlanVersion: async () => null },
                    },
                    subscriptionContract: {
                        subscriptionContractRepository: {},
                        subscriberRepository: {},
                    },
                }),
                OptionalServicesConsumerModule,
            ],
        }).compile();

        const services = moduleRef.get(OPTIONAL_SERVICES_TOKEN);
        assert.ok(services.setup);
        assert.ok(services.stats);
        assert.ok(services.checkout);
        assert.ok(services.contract);
        await moduleRef.close();
    });

    // @requirement SC-MKT-039 — An offer whose selection is not granted what it needs is refused
    // @requirement SC-MKT-040 — The public catalogue names a feature as it is granted today
    test('an application that only sells knows what its code replaced, with no entitlements to ask', async () => {
        const planRepository = new FakePlanRepository();
        await planRepository.create({ planKey: PLAN.planKey, label: PLAN.label });
        const sold = { ...PLAN_VERSION, features: ['OLD', 'P'] };
        planRepository.seedVersion(sold);
        const bundleRepository = new FakeBundleRepository();
        const sell = async (id, features) => {
            const { id: bundleId } = await bundleRepository.create({ bundleKey: id, label: id });
            bundleRepository.seedVersion({
                ...BUNDLE_VERSION,
                id,
                bundleId,
                bundleKey: id,
                features,
            });
        };
        await sell('SIGNING', ['SIGN']);
        await sell('PRINTING', ['PRINT']);
        const catalogEntryRepository = catalogueWhere({ SIGN: ['NEW'], PRINT: ['P'] });

        class ShopModule {}
        Module({
            providers: [
                codeOfNewInPlaceOfOld(),
                CatalogBundleUpsellResolver,
                { provide: PUBLIC_CATALOG_BUNDLE_REPOSITORY_TOKEN, useValue: bundleRepository },
            ],
        })(ShopModule);

        const moduleRef = await Test.createTestingModule({
            imports: [
                SaaSiCatModule.forRoot({
                    planCatalog: {
                        ...MINIMAL_CATALOG,
                        features: [{ key: 'P', label: 'Soon', plannedOnly: true }],
                        plans: [
                            {
                                id: 'STANDARD',
                                name: 'Standard',
                                features: sold.features,
                                quotas: {},
                            },
                        ],
                    },
                    controller: { guards: [FakeJwtGuard] },
                    discoverySnapshotPath: null,
                    adapters: {
                        secretSealer: storeSecretsInPlainText(),
                        mfa: new FakeMfaPort(),
                        audit: new FakeAuditPort(),
                        rlsBypass: new FakeRlsBypassPort(),
                    },
                    checkoutOffer: {
                        checkoutOfferRepository: {},
                        planRepository,
                        bundleRepository,
                        catalogEntryRepository,
                    },
                }),
                PublicCatalogModule.forRoot({
                    featureUiRegistry: {},
                    bundleRepository,
                    catalogEntryRepository,
                }),
                CatalogModule.forRoot({
                    bundleRepository,
                    planRepository,
                    catalogEntryRepository,
                    marketingProjectionRepository: {
                        findByTarget: async (type) =>
                            type === 'PLAN' ? { displayLabel: '' } : null,
                    },
                    promotionRepository: { list: async () => [] },
                    publicMarketingCatalog: { guards: [], currency: 'EUR', vatRate: 19 },
                }),
                ShopModule,
            ],
        }).compile();

        const priceBeside = (id) =>
            moduleRef.get(CheckoutOfferPricing, { strict: false }).price({
                planKey: 'STANDARD',
                billingCycle: 'monthly',
                bundleVersionIds: [id],
                promoCode: null,
                locale: 'de',
            });
        assert.equal((await priceBeside('SIGNING')).priceBreakdown.effectiveNet, 61);
        await assert.rejects(priceBeside('PRINTING'), (error) => {
            assert.deepEqual(error.getResponse().missingRequires, ['P']);
            return true;
        });

        const [listed] = await moduleRef
            .get(PublicCatalogController, { strict: false })
            .listPlans();
        assert.deepEqual(listed.features, ['NEW', 'P']);
        const { plans } = await moduleRef
            .get(PublicMarketingCatalogService, { strict: false })
            .getCatalog('de', 'EUR', 19);
        assert.deepEqual(plans[0].features, ['NEW', 'P']);

        await sell('ARCHIVE', ['OLD']);
        // What the plan catalogue alone marks as planned only is granted to
        // nobody, so buying it is offered nowhere either.
        await sell('ADVERTISES_P', ['P', 'PRINT']);
        const resolver = moduleRef.get(CatalogBundleUpsellResolver, { strict: false });
        for (const [missing, offered] of [
            ['NEW', ['ARCHIVE']],
            ['P', []],
        ]) {
            assert.deepEqual(
                (await resolver.resolveOffers([missing], 't1')).map((offer) => offer.bundleKey),
                offered,
            );
        }
        const { bundles } = await moduleRef
            .get(PublicMarketingCatalogService, { strict: false })
            .getCatalog('de', 'EUR', 19);
        assert.deepEqual(
            bundles.find((bundle) => bundle.bundleKey === 'ADVERTISES_P').requiresFeatures,
            ['P'],
        );
        await moduleRef.close();
    });

    test('without defaultPlanId & without planResolver: no entitlement stack', () => {
        const dyn = SaaSiCatModule.forRoot({
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [FakeJwtGuard] },
            adapters: {
                secretSealer: storeSecretsInPlainText(),
                mfa: new FakeMfaPort(),
                audit: new FakeAuditPort(),
                rlsBypass: new FakeRlsBypassPort(),
            },
        });
        const exports_ = dyn.exports ?? [];
        assert.equal(
            exports_.includes(StaticEntitlementService),
            false,
            'StaticEntitlementService must not be exported without a resolver',
        );
        const providers = dyn.providers ?? [];
        const tokens = providers.map((provider) => provider.provide ?? provider);
        assert.equal(
            tokens.includes(StaticEntitlementService),
            false,
            'no entitlement providers without a resolver',
        );
        // Standard-manifest registration, the two the inert case adds — the
        // chain check and the state that tells it which case it is in — and the
        // issuer pair, which every configuration gets.
        assert.equal(
            providers.length,
            5,
            'manifest registration + the enforcement-chain check + the issuer pair',
        );
        assert.ok(
            providers.some((p) => typeof p === 'function' && p.name === 'EnforcementChainCheck'),
            'nothing would ask whether the inert annotations exist',
        );
        assert.ok(
            providers.some((p) => typeof p === 'function' && p.name === 'IssuerIdentityCheck'),
            'nothing would notice the operator naming another legal entity',
        );
        assert.ok(
            providers.some((p) => typeof p === 'function' && p.name === 'IssuerIdentityInspector'),
            'the check could not be constructed, and doctor could not ask',
        );
    });

    test('with defaultPlanId: StaticPlanResolver + Guard + Interceptor auto-registered', () => {
        const dyn = SaaSiCatModule.forRoot({
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [FakeJwtGuard] },
            adapters: {
                secretSealer: storeSecretsInPlainText(),
                mfa: new FakeMfaPort(),
                audit: new FakeAuditPort(),
                rlsBypass: new FakeRlsBypassPort(),
            },
            defaultPlanId: 'starter',
        });
        const providers = dyn.providers ?? [];
        const tokens = providers.map((p) => p.provide ?? p);
        assert.ok(
            tokens.includes(StaticEntitlementService),
            'StaticEntitlementService must be a provider',
        );
        assert.ok(tokens.includes(StaticFeatureGuard), 'StaticFeatureGuard must be a provider');
        assert.ok(
            tokens.includes(EnforceQuotaInterceptor),
            'EnforceQuotaInterceptor must be a provider',
        );
        assert.ok(
            tokens.includes(PLAN_RESOLVER_PORT_TOKEN),
            'PLAN_RESOLVER_PORT_TOKEN must be a provider',
        );
        assert.ok(
            tokens.includes(QUOTA_PROVIDERS_TOKEN),
            'QUOTA_PROVIDERS_TOKEN must be a provider',
        );
    });

    test('with quotaProviders: classes become providers + aggregated in the registry token', () => {
        class FakeQuotaProvider {
            constructor() {
                this.key = 'notes.max';
            }
            async count() {
                return 0;
            }
        }
        const dyn = SaaSiCatModule.forRoot({
            planCatalog: MINIMAL_CATALOG,
            controller: { guards: [FakeJwtGuard] },
            adapters: {
                secretSealer: storeSecretsInPlainText(),
                mfa: new FakeMfaPort(),
                audit: new FakeAuditPort(),
                rlsBypass: new FakeRlsBypassPort(),
            },
            defaultPlanId: 'starter',
            quotaProviders: [FakeQuotaProvider],
        });
        const providers = dyn.providers ?? [];
        const tokens = providers.map((p) => p.provide ?? p);
        assert.ok(tokens.includes(FakeQuotaProvider), 'QuotaProvider class as provider');
        const registry = providers.find((p) => p.provide === QUOTA_PROVIDERS_TOKEN);
        assert.deepEqual(registry.inject, [FakeQuotaProvider]);
    });
});

// @requirement SC-ENTL-010 — A limit nothing can count does not block anybody
// @requirement SC-CFG-011 — An application that declares nothing to enforce still starts
describe('StaticEntitlementService (via StaticPlanResolver)', () => {
    test('snapshot returns features+quotas from the plan catalog', async () => {
        const catalog = {
            ...MINIMAL_CATALOG,
            plans: [
                { id: 'starter', features: ['NOTES'], quotas: { 'notes.max': 25 } },
                { id: 'pro', features: ['NOTES', 'EXPORT'], quotas: { 'notes.max': 1000 } },
            ],
        };
        const resolver = new StaticPlanResolver('pro');
        const svc = new StaticEntitlementService(givenPlanCatalogSource(catalog), resolver);
        const snap = await svc.snapshot('any-tenant');
        assert.equal(snap.planId, 'pro');
        assert.deepEqual(snap.features, ['NOTES', 'EXPORT']);
        assert.equal(snap.quotas['notes.max'], 1000);
    });

    test('hasFeature + quotaLimit as convenience methods', async () => {
        const catalog = {
            ...MINIMAL_CATALOG,
            plans: [{ id: 'starter', features: ['NOTES'], quotas: { 'notes.max': 25 } }],
        };
        const svc = new StaticEntitlementService(
            givenPlanCatalogSource(catalog),
            new StaticPlanResolver('starter'),
        );
        assert.equal(await svc.hasFeature('t', 'NOTES'), true);
        assert.equal(await svc.hasFeature('t', 'EXPORT'), false);
        assert.equal(await svc.quotaLimit('t', 'notes.max'), 25);
        assert.equal(await svc.quotaLimit('t', 'unbekannt'), null);
    });

    test('snapshot with an unresolved plan = empty set', async () => {
        const resolver = {
            async getPlanIdForTenant() {
                return null;
            },
        };
        const svc = new StaticEntitlementService(givenPlanCatalogSource(MINIMAL_CATALOG), resolver);
        const snap = await svc.snapshot('any');
        assert.equal(snap.planId, null);
        assert.deepEqual(snap.features, []);
    });
});

// @requirement SC-ENTL-003 — A feature declared as not yet rolled out is never granted
// @requirement SC-MKT-040 — The public catalogue names a feature as it is granted today
describe('what a plan grants where the plan catalogue alone decides', () => {
    for (const [what, features, granted, { planned = [], replacing = { NEW: 'OLD' } } = {}] of [
        ['a feature that was replaced, with the one that replaced it', ['OLD'], ['OLD', 'NEW']],
        ['a feature that is not built yet', ['NOTES', 'P'], ['NOTES'], { planned: ['P'] }],
        ['one whose successor is not built yet', ['OLD'], ['OLD'], { planned: ['NEW'] }],
        ['one that was renamed before it was built', ['OLD'], ['NEW'], { planned: ['OLD'] }],
        ['one nothing replaced', ['OLD'], ['OLD'], { replacing: {} }],
    ]) {
        test(`${what}: granted ${granted.join(' and ')}`, async () => {
            const entitlements = new StaticEntitlementService(
                givenPlanCatalogSource(
                    planCatalogWhere(planned, [{ id: 'STANDARD', features, quotas: {} }]),
                ),
                new StaticPlanResolver('STANDARD'),
                null,
                discoveryWhere(replacing),
            );
            assert.deepEqual((await entitlements.snapshot('t1')).features, granted);
        });
    }

    test('in a composed application the default guard opens what the public catalogue names', async () => {
        class ShopModule {}
        Module({ providers: [codeOfNewInPlaceOfOld()] })(ShopModule);
        const moduleRef = await Test.createTestingModule({
            imports: [
                SaaSiCatModule.forRoot({
                    planCatalog: {
                        ...MINIMAL_CATALOG,
                        ...planCatalogWhere(
                            ['P'],
                            [{ id: 'STANDARD', features: ['OLD', 'P'], quotas: {} }],
                        ),
                    },
                    defaultPlanId: 'STANDARD',
                    controller: { guards: [FakeJwtGuard] },
                    discoverySnapshotPath: null,
                    adapters: {
                        secretSealer: storeSecretsInPlainText(),
                        mfa: new FakeMfaPort(),
                        audit: new FakeAuditPort(),
                        rlsBypass: new FakeRlsBypassPort(),
                    },
                }),
                PublicCatalogModule.forRoot({ featureUiRegistry: {} }),
                ShopModule,
            ],
        }).compile();

        const [plan] = await moduleRef.get(PublicCatalogController, { strict: false }).listPlans();
        assert.deepEqual(plan.features, ['NEW', 'P']);

        const guard = moduleRef.get(StaticFeatureGuard, { strict: false });
        const opened = (feature) => {
            const handler = () => {};
            RequireFeature(feature)(handler);
            return guard.canActivate({
                switchToHttp: () => ({ getRequest: () => ({ user: { tenantId: 't1' } }) }),
                getHandler: () => handler,
                getClass: () => ShopModule,
            });
        };
        assert.equal(await opened('NEW'), true);
        await assert.rejects(opened('P'), (error) => {
            assert.equal(error.getResponse().code, 'FEATURE_NOT_LICENSED');
            return true;
        });
        await moduleRef.close();
    });
});
