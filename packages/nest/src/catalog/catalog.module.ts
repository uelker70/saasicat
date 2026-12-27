// CatalogModule — DI wrapper around BundlesService and the remaining catalog services.
//
// Consumers pass through their repository adapters and decide the
// class-level guards of the controllers themselves (analogous to DiscoveryModule):
//
// ```ts
// CatalogModule.forRoot({
//   bundleRepository: { useFactory: (r: PrismaBundleRepository) => r,
//                        inject: [PrismaBundleRepository] },
//   controller: { guards: [JwtAuthGuard, SuperAdminGuard] },
//   imports: [PrismaModule, AuthModule, PlatformAdminModule],
//   strictModeCheckMode: 'blocking', // default (#12)
// })
// ```
//
// Where tenants are kept apart by row-level security, `RlsBypassPort` has to be
// in scope as well — `AdminModule.forRoot({ …, global: true })` or `imports`.
// The services count the subscriptions a version binds inside that frame; with
// no port in scope they count in the request's own scope, a policy hides every
// row there, and a published version with subscribers opens for editing.
// `SaaSiCatModule` registers `AdminModule` globally, so this concerns only a
// catalogue wired by hand.

import {
    type CanActivate,
    type DynamicModule,
    type ForwardReference,
    Module,
    type Provider,
    type Type,
} from '@nestjs/common';
import type {
    BundleRepository,
    CatalogEntryRepository,
    FeatureUiRegistry,
    MarketingProjectionRepository,
    MarketingSettingsRepository,
    PlanRepository,
    PromotionRepository,
} from '@saasicat/core';

import { asProvider, type ProviderSpec } from '../core/di.js';
import { WebAuditLogger } from '../core/web-audit.js';
import { BundlesService, type CatalogServiceConfig } from './bundles.service.js';
import { buildBundlesController, buildBundleVersionsController } from './bundles.controller.js';
import { CatalogEntriesService } from './catalog-entries.service.js';
import { buildCatalogEntriesController } from './catalog-entries.controller.js';
import { PromotionsService } from './promotions.service.js';
import { buildPromotionsController } from './promotions.controller.js';
import { MarketingSettingsService } from './marketing-settings.service.js';
import { buildMarketingSettingsController } from './marketing-settings.controller.js';
import {
    PublicMarketingCatalogService,
    type NewPaymentMethodsSource,
} from './public-marketing-catalog.service.js';
import { buildPublicMarketingCatalogController } from './public-marketing-catalog.controller.js';
import { MarketingProjectionsService } from './marketing-projections.service.js';
import { buildMarketingProjectionsController } from './marketing-projections.controller.js';
import { PlansService } from './plans.service.js';
import { PlanVersionsService } from './plan-versions.service.js';
import { buildPlansController, buildPlanVersionsController } from './plans.controller.js';
import {
    BUNDLE_REPOSITORY_TOKEN,
    CATALOG_ENTRY_REPOSITORY_TOKEN,
    CATALOG_SERVICE_CONFIG_TOKEN,
    CATALOG_FEATURE_UI_REGISTRY_TOKEN,
    MARKETING_PROJECTION_REPOSITORY_TOKEN,
    MARKETING_SETTINGS_REPOSITORY_TOKEN,
    NEW_PAYMENT_METHODS_SOURCE_TOKEN,
    PLAN_REPOSITORY_TOKEN,
    PROMOTION_REPOSITORY_TOKEN,
} from './catalog.tokens.js';

/** What the auth-free pricing-page endpoint is mounted with. */
export interface PublicMarketingCatalogOptions {
    guards: Array<Type<CanActivate>>;
    currency: string;
    /**
     * The rate the pricing page shows. Leave it out where config/saas.yaml names
     * a tax adapter: the page then shows the adapter's rate for a subscriber in
     * the issuer's country, and a rate beside an adapter is refused — by the
     * start where `SaaSiCatModule` composes the catalogue, by the page where a
     * `CatalogModule` is mounted on its own.
     */
    vatRate?: number;
    /**
     * Where the catalogue reads what a new payment method is taken with —
     * `PaymentGatewayRegistry` from `@saasicat/nest/payments` where the
     * application wired payments, and `null` where nothing takes them.
     *
     * Required and nullable rather than optional, because leaving it out is not
     * silence: the endpoint would publish that no payment method is taken,
     * which is a claim, and an application whose form takes one would publish
     * the opposite of what it does. `SaaSiCatModule` fills it from `payments`.
     */
    newPaymentMethodsFrom: Type<NewPaymentMethodsSource> | null;
}

export interface CatalogControllerConfig {
    /**
     * Class-level guards for `BundlesController` and `BundleVersionsController`.
     * REQUIRED — otherwise `forRoot()` throws at boot. Pass `[]` explicitly
     * if the endpoints should intentionally be auth-free.
     *
     * Publishing a plan or bundle version, ending a plan version and purging a
     * plan require the second factor whatever this list holds: the check sits
     * on those handlers, so `MfaService` has to be resolvable — through
     * `AdminModule`, which `SaaSiCatModule.forRoot` always registers.
     */
    guards: Array<Type<CanActivate>>;
}

export interface CatalogModuleOptions {
    /** Adapter for `bundles` + `bundle_versions` persistence. */
    bundleRepository: ProviderSpec<BundleRepository>;
    /**
     * Adapter for `marketing_projections` persistence. Optional — if
     * omitted, MarketingProjectionsService + controller are not
     * registered.
     */
    marketingProjectionRepository?: ProviderSpec<MarketingProjectionRepository>;
    /**
     * Adapter for `capability_/feature_/quota_catalog_entries` persistence
     * (discovery review). Optional — if omitted,
     * CatalogEntriesService + controller are not registered.
     */
    catalogEntryRepository?: ProviderSpec<CatalogEntryRepository>;
    /**
     * Adapter for `promotions` persistence. Optional — if
     * omitted, PromotionsService + controller are not registered.
     */
    promotionRepository?: ProviderSpec<PromotionRepository>;
    /**
     * Adapter for `marketing_settings` persistence (
     * `activeLocales`). Optional.
     */
    marketingSettingsRepository?: ProviderSpec<MarketingSettingsRepository>;
    /**
     * Auth-free pricing-page endpoint `GET /public/marketing-catalog`
     *. Registered only when plan-, marketingProjection-
     * and promotionRepository are set. `guards` is usually `[]`.
     */
    publicMarketingCatalog?: PublicMarketingCatalogOptions;
    /**
     * — adapter for `plans` master-record persistence.
     * Optional; if omitted, PlansService + controller are not
     * registered (apps without a need for the plan editor stay unchanged).
     */
    planRepository?: ProviderSpec<PlanRepository>;
    /**
     * Controller mount for `/admin/catalog/bundles` + `/admin/catalog/bundle-versions`.
     * If omitted, the endpoints are not registered — but the services remain usable via DI.
     */
    controller?: CatalogControllerConfig;
    /**
     * Strict-mode mode. `blocking` (default, #12) throws HTTP 422 on
     * violations and requires a DiscoverySnapshot; `warn-only` returns them
     * only as a warning (transition until 100% discovery coverage).
     */
    strictModeCheckMode?: 'warn-only' | 'blocking';
    /**
     * Discovery→catalog auto-sync at boot (#12). Default `true` — as soon as a
     * `catalogEntryRepository` is wired and a DiscoverySnapshot is available,
     * `CatalogEntriesService` mirrors the discovery into the DB at startup. A
     * start without HTTP, which may hold only part of the application, adds new
     * entries and leaves the others as they are. `false` disables the boot sync;
     * the manual sync endpoint remains usable.
     *
     * A start with HTTP counts as the whole application. Where it holds only
     * part of the modules, a worker with a health endpoint for one, set this to
     * `false` and `discoverySnapshotPath` to `null`: this option keeps the
     * catalogue from it, and that one the snapshot file.
     */
    autoSyncDiscoveryAtBoot?: boolean;
    /**
     * Feature keys the catalog is deliberately allowed to carry without them
     * existing in the discovery snapshot (marketed non-code features such as
     * support SLAs, e.g. `['PRIORITY_SUPPORT']`). The strict-mode check excludes
     * them from BUNDLE_/PLAN_FEATURE_UNKNOWN. Use sparingly.
     */
    marketedOnlyFeatures?: string[];
    /**
     * Optional consumer-curated FeatureUiRegistry (label/description/icon
     * per feature — the same one passed to `PublicCatalogModule.forRoot`). The
     * discovery auto-sync seeds EMPTY `FeatureCatalogEntry` fields
     * (label/description/icon) from it at boot; SuperAdmin edits stay untouched. This
     * makes `FeatureCatalogEntry` the SSOT for UI metadata.
     */
    featureUiRegistry?: FeatureUiRegistry;
    /**
     * Modules whose providers must be visible in the DI scope of this
     * DynamicModule — typically: `AuthModule`/`PlatformAdminModule`, because the
     * controller guards come from there.
     */
    imports?: Array<Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference>;
    /** Additional providers registered in the DynamicModule itself. */
    extraProviders?: Provider[];
    /** Register the module globally — default `false`. */
    global?: boolean;
}

@Module({})
export class CatalogModule {
    static forRoot(options: CatalogModuleOptions): DynamicModule {
        const hasMarketing = options.marketingProjectionRepository !== undefined;
        const hasPlan = options.planRepository !== undefined;
        const hasCatalogEntry = options.catalogEntryRepository !== undefined;
        const hasPromotion = options.promotionRepository !== undefined;
        const hasMarketingSettings = options.marketingSettingsRepository !== undefined;
        const hasPublicMarketingCatalog =
            options.publicMarketingCatalog !== undefined && hasPlan && hasMarketing && hasPromotion;
        const controllers: Type[] = [];
        if (options.controller) {
            controllers.push(buildBundlesController(options.controller.guards));
            controllers.push(buildBundleVersionsController(options.controller.guards));
            if (hasMarketing) {
                controllers.push(buildMarketingProjectionsController(options.controller.guards));
            }
            if (hasPlan) {
                controllers.push(buildPlansController(options.controller.guards));
                controllers.push(buildPlanVersionsController(options.controller.guards));
            }
            if (hasCatalogEntry) {
                controllers.push(buildCatalogEntriesController(options.controller.guards));
            }
            if (hasPromotion) {
                controllers.push(buildPromotionsController(options.controller.guards));
            }
            if (hasMarketingSettings) {
                controllers.push(buildMarketingSettingsController(options.controller.guards));
            }
        }
        // Public marketing catalog runs with its own (usually empty) guards,
        // independent of the authed `controller` mount.
        if (hasPublicMarketingCatalog && options.publicMarketingCatalog) {
            controllers.push(
                buildPublicMarketingCatalogController(
                    options.publicMarketingCatalog.guards,
                    options.publicMarketingCatalog.currency,
                    options.publicMarketingCatalog.vatRate ?? null,
                ),
            );
        }

        const providers: Provider[] = [
            // Always provided, `null` included: the service asks for it without
            // `@Optional()`, so a catalogue that publishes the answer cannot be
            // wired without one. `useExisting` rather than an instance, because
            // the source is a provider of the module the application wired for
            // payments — and where that module is out of scope, Nest says so at
            // boot instead of answering "no payment method is taken".
            options.publicMarketingCatalog?.newPaymentMethodsFrom
                ? {
                      provide: NEW_PAYMENT_METHODS_SOURCE_TOKEN,
                      useExisting: options.publicMarketingCatalog.newPaymentMethodsFrom,
                  }
                : { provide: NEW_PAYMENT_METHODS_SOURCE_TOKEN, useValue: null },
            asProvider(BUNDLE_REPOSITORY_TOKEN, options.bundleRepository),
            {
                provide: CATALOG_SERVICE_CONFIG_TOKEN,
                useValue: {
                    strictModeCheckMode: options.strictModeCheckMode ?? 'blocking',
                    autoSyncDiscoveryAtBoot: options.autoSyncDiscoveryAtBoot ?? true,
                    marketedOnlyFeatures: options.marketedOnlyFeatures ?? [],
                } satisfies CatalogServiceConfig,
            },
            {
                provide: CATALOG_FEATURE_UI_REGISTRY_TOKEN,
                useValue: options.featureUiRegistry ?? null,
            },
            BundlesService,
            // Shared audit helper for the catalog-entries mutations (#13).
            // Deps are @Optional — a no-op without AdminAuditService in scope.
            WebAuditLogger,
            ...(options.extraProviders ?? []),
        ];
        const exports: Array<
            | symbol
            | typeof BundlesService
            | typeof MarketingProjectionsService
            | typeof CatalogEntriesService
            | typeof PromotionsService
            | typeof MarketingSettingsService
            | typeof PublicMarketingCatalogService
            | typeof PlansService
            | typeof PlanVersionsService
        > = [BundlesService, BUNDLE_REPOSITORY_TOKEN];
        if (hasMarketing && options.marketingProjectionRepository) {
            providers.push(
                asProvider(
                    MARKETING_PROJECTION_REPOSITORY_TOKEN,
                    options.marketingProjectionRepository,
                ),
                MarketingProjectionsService,
            );
            exports.push(MarketingProjectionsService, MARKETING_PROJECTION_REPOSITORY_TOKEN);
        }
        if (hasPlan && options.planRepository) {
            providers.push(
                asProvider(PLAN_REPOSITORY_TOKEN, options.planRepository),
                PlansService,
                PlanVersionsService,
            );
            exports.push(PlansService, PlanVersionsService, PLAN_REPOSITORY_TOKEN);
        }
        if (hasCatalogEntry && options.catalogEntryRepository) {
            providers.push(
                asProvider(CATALOG_ENTRY_REPOSITORY_TOKEN, options.catalogEntryRepository),
                CatalogEntriesService,
            );
            exports.push(CatalogEntriesService, CATALOG_ENTRY_REPOSITORY_TOKEN);
        }
        if (hasPromotion && options.promotionRepository) {
            providers.push(
                asProvider(PROMOTION_REPOSITORY_TOKEN, options.promotionRepository),
                PromotionsService,
            );
            exports.push(PromotionsService, PROMOTION_REPOSITORY_TOKEN);
        }
        if (hasMarketingSettings && options.marketingSettingsRepository) {
            providers.push(
                asProvider(
                    MARKETING_SETTINGS_REPOSITORY_TOKEN,
                    options.marketingSettingsRepository,
                ),
                MarketingSettingsService,
            );
            exports.push(MarketingSettingsService, MARKETING_SETTINGS_REPOSITORY_TOKEN);
        }
        if (hasPublicMarketingCatalog) {
            providers.push(PublicMarketingCatalogService);
            exports.push(PublicMarketingCatalogService);
        }

        return {
            module: CatalogModule,
            global: options.global ?? false,
            imports: options.imports ?? [],
            controllers,
            providers,
            exports,
        };
    }
}
