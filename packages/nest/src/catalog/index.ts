// @saasicat/nest/catalog — Bundle/Marketing editor
// for SuperAdmin.
//
// Included in M3.1:
//   - BundlesService (CRUD for Bundle + BundleVersion with strict-mode check)
//   - BundlesController + BundleVersionsController (REST under /admin/catalog/...)
//   - CatalogModule.forRoot()
//   - validateBundleDraft (pure-function strict check)
//
export { BundlesService, type CatalogServiceConfig } from './bundles.service.js';
export { MarketingProjectionsService } from './marketing-projections.service.js';
export { CatalogEntriesService } from './catalog-entries.service.js';
export { buildCatalogEntriesController } from './catalog-entries.controller.js';
export { PromotionsService } from './promotions.service.js';
export { buildPromotionsController } from './promotions.controller.js';
export { MarketingSettingsService } from './marketing-settings.service.js';
export { buildMarketingSettingsController } from './marketing-settings.controller.js';
export {
    PublicMarketingCatalogService,
    type NewPaymentMethodsSource,
} from './public-marketing-catalog.service.js';
export { buildPublicMarketingCatalogController } from './public-marketing-catalog.controller.js';
export { PlansService } from './plans.service.js';
export { PlanVersionsService } from './plan-versions.service.js';
export { buildBundlesController, buildBundleVersionsController } from './bundles.controller.js';
export { buildMarketingProjectionsController } from './marketing-projections.controller.js';
export { buildPlansController, buildPlanVersionsController } from './plans.controller.js';
export {
    CatalogModule,
    type CatalogControllerConfig,
    type CatalogModuleOptions,
    type PublicMarketingCatalogOptions,
} from './catalog.module.js';
export {
    BUNDLE_REPOSITORY_TOKEN,
    CATALOG_ENTRY_REPOSITORY_TOKEN,
    CATALOG_FEATURE_UI_REGISTRY_TOKEN,
    CATALOG_SERVICE_CONFIG_TOKEN,
    MARKETING_PROJECTION_REPOSITORY_TOKEN,
    MARKETING_SETTINGS_REPOSITORY_TOKEN,
    NEW_PAYMENT_METHODS_SOURCE_TOKEN,
    PLAN_REPOSITORY_TOKEN,
    PROMOTION_REPOSITORY_TOKEN,
} from './catalog.tokens.js';
export {
    ADVISORY_STRICT_MODE_CODES,
    blockingStrictModeWarnings,
    validateBundleDraft,
    validatePlanDraft,
} from './strict-mode-check.js';
export { featureApprovalSignature, quotaApprovalSignature } from './approval-signature.js';
export { loadApprovedCatalogKeys } from './approved-keys.js';
export {
    formatPreflightReport,
    preflightExitCode,
    runPreflight,
    type PreflightFinding,
    type PreflightInput,
    type PreflightReport,
} from './preflight.js';
export {
    formatSeedGateReport,
    seedGateExitCode,
    validateSeedAgainstSnapshot,
    type SeedBundleDraft,
    type SeedGateFinding,
    type SeedGateInput,
    type SeedGateReport,
    type SeedPlanDraft,
} from './seed-gate.js';
export {
    runSeedGateFromFile,
    type SeedGateMode,
    type SeedGateRunOptions,
} from './seed-gate-runner.js';
// Exported so the rules a publish is refused by can be tested where they are
// decided, rather than twice through two services that call the same function.
export {
    resolveValidityWindow,
    BUNDLE_VERSION_WINDOW_CODES,
    PLAN_VERSION_WINDOW_CODES,
    type PreviousWindow,
    type ScheduledWindowCodes,
    type ValidityWindowCodes,
    type ValidityWindowInput,
} from './validity-window.js';
export {
    CreateBundleDto,
    CreateBundleVersionDraftDto,
    PublishBundleVersionDto,
    UpdateBundleDto,
    UpdateBundleVersionDraftDto,
} from './dto/bundles.dto.js';
export {
    CreateMarketingProjectionDto,
    ListMarketingProjectionsQueryDto,
    UpdateMarketingProjectionDto,
} from './dto/marketing-projections.dto.js';
export {
    ListCatalogEntriesQueryDto,
    ReviewCatalogEntryDto,
    SyncDiscoveryDto,
    UpdateCatalogEntryI18nDto,
} from './dto/catalog-entries.dto.js';
export { CreatePromotionDto, UpdatePromotionDto } from './dto/promotions.dto.js';
export { UpdateMarketingSettingsDto } from './dto/marketing-settings.dto.js';
export { CreatePlanDto, UpdatePlanDto } from './dto/plans.dto.js';
export {
    CreatePlanVersionDraftDto,
    PublishPlanVersionDto,
    UpdatePlanVersionDraftDto,
} from './dto/plan-versions.dto.js';
