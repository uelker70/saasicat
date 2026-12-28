// @saasicat/ui-vue/client — the framework-free core of the SuperAdmin UI
// package. No Vue, no Pinia, no Quasar: only `@saasicat/core` and the
// platform HTTP contract. Usable from any framework binding or plain
// TypeScript (Node scripts, other UI stacks).
//
// Contents:
//   - types:                HttpClient, KvStore, defaultHttpClient, defaultKvStore
//   - http:                 createFetchHttpClient, createAxiosHttpClient
//   - resources:            defineResource, bindResource, the endpoint descriptors
//   - admin-error:          AdminError, toAdminError, adminErrorMessage
//   - mfa-header:           MFA_CODE_HEADER, mfaHeader — the second factor on a request
//   - http-json:            JSON fetch helper over HttpClient
//   - tenant-access-changed: onTenantAccessChanged — a page's own readers follow the tenant
//   - boot-loader:          BootLoader + BootLoadError
//   - manifest-loader:      ManifestLoader with ETag cache + ManifestLoadError
//   - nav-builder:          buildRoutes, buildSidebar, resolveExtension
//   - nav-place:            navPlaceOf — the entry and section of the menu a path belongs to
//   - action-registry:      ActionRegistry, MissingHandlerError, ActionDefNotInManifestError
//   - batch-column-fetcher: BatchColumnFetcher + BatchColumnDriftError
//   - i18n:                 SaLocale, typed DE/EN catalogs, formatMessage
//   - value-names:          nameOfValue — a value of the platform as the interface calls it
//   - promo-discount:       promoDiscountText — what a promo code takes off, in its unit
//   - promotion-type-names: promotionTypeNames — the kinds of promotion by name
//   - price-input:          readPrice, writePrice — an amount typed in the interface's language
//   - version-draft-check:  what a version's draft is missing before it is saved or published
//   - strict-mode-hints:    what the check of a version found, in the operator's words
//   - version:              ADMIN_UI_VERSION
//   - pages-quasar-config:  what the Quasar inside the built pages is configured with
//   - version-change-fields: quotaKeyOfField — reads a diff field path back
//   - version-changes:      what a refused publish found, and features by name and key

export * from './brand-bridge.js';
export * from './pages-quasar-config.js';
export * from './version.js';
export * from './types.js';
export * from './http/index.js';
export * from './resources/index.js';
export * from './admin-error.js';
export * from './mfa-header.js';
// Named in CONTRIBUTING as the ES2021 stand-in for `new Error(msg, { cause })`,
// so it was already API in every sense except this line.
export * from './attach-cause.js';
export * from './save-file.js';
export * from './http-json.js';
export * from './boot-loader.js';
export * from './manifest-loader.js';
export * from './nav-builder.js';
export { navPlaceOf } from './nav-place.js';
export type { NavPlace, NavPlaceEntry, NavPlaceSection } from './nav-place.js';
export * from './settings-view.js';
export * from './maintenance-times.js';
export * from './promo-days.js';
export * from './installation-day.js';
export * from './actor-name.js';
export * from './pilot-subscriber-address.js';
export * from './keep-line-label.js';
export * from './maintenance-refusal.js';
export * from './tenant-access-changed.js';
export * from './feature-withdrawal.js';
export * from './contract-timeline.js';
export * from './action-registry.js';
export * from './batch-column-fetcher.js';
export * from './admin-resource-client.js';
export * from './i18n/index.js';
export * from './login-branding.js';
export * from './reorder-priorities.js';
export * from './resolve-plans.js';
export * from './version-sale.js';
export * from './version-retirement.js';
export * from './invoice-cancellation.js';
export * from './invoice-payment-link.js';
export * from './invoice-standing.js';
export * from './invoice-write-off.js';
export * from './tenant-deletion-lines.js';
export * from './change-not-made-lines.js';
export * from './tenant-deletion-by-operator.js';
export * from './deletion-hold-release.js';
export * from './subscriber-shrink-lines.js';
export * from './subscriber-join-written-off.js';
export * from './available-bundle.js';
export * from './add-on-price.js';
export * from './price-input.js';
export * from './plan-first-day.js';
export * from './plan-predecessor.js';
export * from './version-draft-check.js';
export * from './strict-mode-hints.js';
export * from './identity-accents.js';
export * from './version-change-fields.js';
export * from './version-changes.js';
export { looksLikeEmail, trimChar } from './text-shape.js';
export { asSent, nameOfValue } from './value-names.js';
export {
    amountOf,
    promoCountText,
    promoDiscountText,
    type DiscountWriting,
} from './promo-discount.js';
export { promotionTypeNames } from './promotion-type-names.js';
