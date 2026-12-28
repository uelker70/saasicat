// Deterministic responses for every request the platform pages make.
//
// Small on purpose. The baselines exist to detect *style* changes, so the data
// only has to be rich enough that each page renders its real chrome — a header,
// a filter row, a table with a couple of rows, a KPI strip. More rows would
// make the snapshots larger without covering another CSS rule.
//
// Every id, date and number is fixed. Nothing here may derive from the clock.

import type {
    AdminContractChange,
    AdminInvoicePaymentPage,
    AdminManifest,
    AdminSubscriberContract,
    AdminSubscriberContractDossier,
    AdminSubscriberContracts,
    AdminSubscriberDeletions,
    AdminSubscriberShrink,
    AdminSubscriberInvoice,
    AdminSubscriberJoinPreview,
    AdminChangeNotMade,
    AdminTenantDeletion,
    AdminTenantDeletionPreview,
    BundleRow,
    BundleVersionRow,
    CapabilityCatalogEntryRow,
    DiscoverySnapshot,
    FeatureCatalogEntryRow,
    MarketingProjectionRow,
    PlanRow,
    PlanVersionRow,
    QuotaCatalogEntryRow,
    SubscriptionBundleDays,
    TenantKeepView,
    VersionOfferTerms,
    VersionOfferWithDays,
} from '@saasicat/core';
import {
    FEATURE_WITHDRAWAL_MOMENTS,
    SUBSCRIPTION_BUNDLE_MOMENTS,
    withDays,
    withUsageDays,
    withWithdrawalDays,
    type CancellationDays,
    type SubscriptionUsageDays,
    type TenantFeatureWithdrawalAsRead,
    type VersionRetiredNotice,
} from '@saasicat/core';

import type {
    SubscriptionBundleShape,
    UsageSnapshotShape,
} from '../../../src/vue/use-tenant-billing.js';
import type { CatalogPlan } from '../../../src/vue/use-tenant-billing-catalog.js';
import type {
    BundleAddPreviewShape,
    PlanChangePreviewShape,
} from '../../../src/vue/use-tenant-billing.js';
import type { SubscriptionReturnPreviewShape } from '../../../src/vue/use-tenant-return.js';

export const FIXTURE_MANIFEST: AdminManifest = {
    schemaVersion: 1,
    project: {
        key: 'fixture',
        displayName: 'Fixture App',
        availableLocales: ['en', 'de'],
        defaultLocale: 'en',
    },
    build: {
        platformPackageVersion: '0.0.0-fixture',
        appVersion: '0.0.0-fixture',
        manifestHash: 'sha256-fixture',
    },
    planCatalogSnapshot: {
        source: 'fixture',
        hash: 'sha256-fixture',
        currency: 'EUR',
        vatRate: 19,
        plans: [],
    },
    // Only what a page asks for by name: the subscriber's card on the tenant
    // detail, the subscribers' list and record with its charges, payments and
    // contracts sections, and the cancellation at an invoice, are shown where
    // the platform announces them, and a fixture that does not would leave them
    // unrendered and unmeasured.
    capabilities: {
        'subscribers.read': true,
        'charges.read': true,
        'payments.read': true,
        'contracts.read': true,
        'invoices.cancel': true,
    },
    navigation: { standardPages: {} },
    // Real KPI cards, not an empty list: `AdminStatistics` and `AdminKpi` are
    // exactly the primitives the token migration rewrites, so a dashboard that
    // renders its empty state would leave them uncovered.
    dashboard: {
        kpiCards: [
            {
                id: 'tenants',
                label: 'Tenants',
                endpoint: '/api/admin/dashboard/tenants',
                displayHint: { type: 'value', icon: 'apartment' },
                slotPriority: 90,
            },
            {
                id: 'active-subscriptions',
                label: 'Active subscriptions',
                endpoint: '/api/admin/dashboard/subscriptions',
                displayHint: { type: 'value+delta', icon: 'card_membership' },
                slotPriority: 80,
            },
            {
                id: 'last-scan',
                label: 'Last discovery scan',
                endpoint: '/api/admin/dashboard/last-scan',
                displayHint: { type: 'value+timestamp', icon: 'radar' },
                slotPriority: 70,
            },
        ],
    },
    tenants: { columns: [], actions: [] },
    audit: { actions: [] },
};

const TENANTS = {
    items: [
        {
            id: 't-0001',
            name: 'Northwind Ltd',
            slug: 'northwind',
            isActive: true,
            plan: 'PRO',
            createdAt: '2025-03-04T09:00:00.000Z',
        },
        {
            id: 't-0002',
            name: 'Acme Industries',
            slug: 'acme',
            isActive: false,
            plan: 'STARTER',
            createdAt: '2025-06-18T09:00:00.000Z',
        },
    ],
    total: 2,
    page: 1,
    pageSize: 25,
};

const BOOT = {
    project: { key: 'fixture', displayName: 'Fixture App' },
    needsSetup: false,
    availableLocales: ['en', 'de'],
};

/**
 * One bundle and one plan, shared by the routing table and by the pages that
 * take their data as props.
 *
 * They exist because several pages render only an empty-state placeholder
 * without them — a baseline of "no data" cannot detect a regression in the
 * rows, cards and version controls that make up the page.
 */
export const FIXTURE_BUNDLES: BundleRow[] = [
    {
        id: 'b-1',
        bundleKey: 'STARTER_PACK',
        label: 'Starter Pack',
        description: 'Everything a small team needs to get going.',
        icon: 'inventory_2',
        sortOrder: 1,
        i18n: {},
        createdAt: '2026-01-05T09:00:00.000Z',
        updatedAt: '2026-02-10T09:00:00.000Z',
        deletedAt: null,
    },
];

/**
 * The discovery snapshot, which is the LIBRARY every editor picks from.
 *
 * Passing `snapshot: null` was the same mistake the comment above `FIXTURE_
 * BUNDLES` names, one level further in: `BundlesPage` binds
 * `:available-features="snapshot?.features ?? []"`, so a null snapshot made
 * `BundleFeaturesEditor` render `bd-features-empty` and nothing else. Not one
 * `.bd-feature-pill` has ever existed under a baseline or a contrast reading —
 * and `.bd-feature-pill.on .bd-feature-key` was measured at 2.92:1 in the dark
 * theme by a human, on a screen no test can reach.
 *
 * `notes.export` is deliberately one of the keys `FIXTURE_BUNDLE_VERSIONS`
 * already selects, so both pill states render: one `on`, the rest off. A
 * fixture that only ever produced the resting state would leave the half that
 * was broken uncovered.
 */
export const FIXTURE_DISCOVERY: DiscoverySnapshot = {
    schemaVersion: 1,
    scannedAt: '2026-02-10T09:00:00.000Z',
    app: { key: 'fixture', version: '1.4.0' },
    capabilities: [
        {
            capabilityKey: 'notes.export.pdf',
            label: 'Export as PDF',
            feature: 'notes.export',
            status: 'active',
            kind: 'service',
            owner: null,
            replacementKey: null,
            removalPlannedAt: null,
            reason: null,
            requires: [],
            replaces: [],
            declaredAt: 'NotesExportService.toPdf',
        },
    ],
    features: [
        {
            featureKey: 'notes.export',
            capabilityKeys: ['notes.export.pdf'],
            requires: [],
            replaces: [],
        },
        { featureKey: 'notes.share', capabilityKeys: [], requires: ['notes.export'], replaces: [] },
        { featureKey: 'team.roles', capabilityKeys: [], requires: [], replaces: [] },
    ],
    quotas: [
        {
            quotaKey: 'notes',
            label: 'Notes',
            unit: 'notes',
            policy: 'continuous',
            feature: null,
            replaces: null,
            declaredAt: 'NotesService',
            enforcedBy: ['notes.export.pdf'],
        },
    ],
    hash: 'fixture-discovery-hash',
};

// ── The discovery CATALOG, which is not the discovery SNAPSHOT ───────────────
//
// `DiscoveryPage` takes both, and they are different things. The snapshot above
// is what the scan found in the code; the three lists below are the catalog
// rows the platform keeps for those findings — the approval status, the
// editable label, the translations. `DiscoveryFeatureCard` reads
// `feature.replaces.length` and `feature.i18n`, neither of which exists on a
// `DiscoveredFeature`, so handing the page `FIXTURE_DISCOVERY.features` takes it
// down before it reaches `data-visual-ready`. That is what the case did the
// first time somebody tried to give it data, and why it went back to `[]`.
//
// Chosen for the branches, not for realism:
//
//   - all four `discoveryStatus` values, so each `sa-review--*` pill and each
//     primary action of the status control renders at least once;
//   - two owners plus one ownerless feature, so the page's group rollup renders
//     three groups including the "no owner" one that sorts last;
//   - a deprecated and an experimental capability, a `replaces` list and a
//     `successorKey`, so the header flags are not all behind a false `v-if`;
//   - full, half and no English translation, so the coverage pill renders
//     `complete`, `warn` and `low`;
//   - one capability with no feature, so the orphan section exists;
//   - one quota without a `usageProvider`, which is the deploy-blocking state
//     that paints the card's warning tone.
//
// `notes.export.pdf` is deliberately the key `FIXTURE_DISCOVERY` declares, so
// the page's `declaredAtByKey` lookup resolves for one capability row and not
// for the others — both halves of that `v-if`.

const FEATURE_APPROVED_AT = '2026-01-20T09:00:00.000Z';

export const FIXTURE_CATALOG_CAPABILITIES: CapabilityCatalogEntryRow[] = [
    {
        id: 'cap-1',
        capabilityKey: 'notes.export.pdf',
        label: 'Export as PDF',
        description: null,
        featureKey: 'notes.export',
        bundleKey: null,
        codeStatus: 'active',
        owner: 'notes',
        kind: 'service',
        replacementKey: null,
        deprecatedAt: null,
        removalPlannedAt: null,
        reason: null,
        i18n: {},
        sortOrder: 1,
        // After the feature's approval, so the card's "new since approval" flag
        // and the row's own `new` flag both render.
        createdAt: '2026-02-01T09:00:00.000Z',
        updatedAt: '2026-02-01T09:00:00.000Z',
        deletedAt: null,
    },
    {
        id: 'cap-2',
        capabilityKey: 'notes.export.csv',
        label: 'Export as CSV',
        description: null,
        featureKey: 'notes.export',
        bundleKey: null,
        codeStatus: 'deprecated',
        owner: 'notes',
        kind: 'endpoint',
        replacementKey: 'notes.export.pdf',
        deprecatedAt: '2026-01-05T09:00:00.000Z',
        removalPlannedAt: '2026-06-01T00:00:00.000Z',
        reason: 'Superseded by the PDF exporter.',
        i18n: {},
        sortOrder: 2,
        createdAt: '2025-11-02T09:00:00.000Z',
        updatedAt: '2026-01-05T09:00:00.000Z',
        deletedAt: null,
    },
    {
        id: 'cap-3',
        capabilityKey: 'notes.share.link',
        label: 'Share via link',
        description: null,
        featureKey: 'notes.share',
        bundleKey: null,
        codeStatus: 'experimental',
        owner: 'notes',
        kind: 'event',
        replacementKey: null,
        deprecatedAt: null,
        removalPlannedAt: null,
        reason: null,
        i18n: {},
        sortOrder: 3,
        createdAt: '2026-01-08T09:00:00.000Z',
        updatedAt: '2026-01-08T09:00:00.000Z',
        deletedAt: null,
    },
    {
        id: 'cap-4',
        capabilityKey: 'team.roles.assign',
        label: 'Assign a role',
        description: null,
        featureKey: 'team.roles',
        bundleKey: null,
        codeStatus: 'active',
        owner: 'team',
        kind: 'endpoint',
        replacementKey: null,
        deprecatedAt: null,
        removalPlannedAt: null,
        reason: null,
        i18n: {},
        sortOrder: 4,
        createdAt: '2025-12-01T09:00:00.000Z',
        updatedAt: '2025-12-01T09:00:00.000Z',
        deletedAt: null,
    },
    {
        // No `featureKey` — the page's orphan bucket, and the only thing that
        // makes its section and its hint paragraph exist.
        id: 'cap-5',
        capabilityKey: 'legacy.import',
        label: 'Import from the legacy store',
        description: null,
        featureKey: null,
        bundleKey: null,
        codeStatus: 'active',
        owner: null,
        kind: 'job',
        replacementKey: null,
        deprecatedAt: null,
        removalPlannedAt: null,
        reason: null,
        i18n: {},
        sortOrder: 5,
        createdAt: '2025-10-01T09:00:00.000Z',
        updatedAt: '2025-10-01T09:00:00.000Z',
        deletedAt: null,
    },
];

export const FIXTURE_CATALOG_FEATURES: FeatureCatalogEntryRow[] = [
    {
        id: 'fce-1',
        featureKey: 'notes.export',
        label: 'Notizen exportieren',
        description: 'Notizen als PDF oder CSV herunterladen.',
        marketingLabel: null,
        marketingDescription: null,
        icon: 'ios_share',
        tier: 'CORE',
        discoveryStatus: 'approved',
        requires: [],
        replaces: [],
        successorKey: null,
        approvedAt: FEATURE_APPROVED_AT,
        approvedBy: 'u-1',
        approvedSignature: 'notes.export.csv@deprecated|notes.export.pdf@active',
        plannedOnly: false,
        core: true,
        // Both fields translated — the coverage pill reads `complete`.
        i18n: { en: { label: 'Export notes', description: 'Download notes as PDF or CSV.' } },
        sortOrder: 1,
        createdAt: '2025-11-02T09:00:00.000Z',
        updatedAt: '2026-02-01T09:00:00.000Z',
        deletedAt: null,
    },
    {
        id: 'fce-2',
        featureKey: 'notes.share',
        label: 'Notizen teilen',
        description: 'Notizen über einen Link freigeben.',
        marketingLabel: null,
        marketingDescription: null,
        icon: 'share',
        tier: 'ADVANCED',
        discoveryStatus: 'pending',
        requires: ['notes.export'],
        replaces: ['notes.public-link'],
        successorKey: null,
        approvedAt: null,
        approvedBy: null,
        approvedSignature: null,
        plannedOnly: false,
        core: false,
        // Label only — the coverage pill reads `warn`.
        i18n: { en: { label: 'Share notes' } },
        sortOrder: 2,
        createdAt: '2026-01-08T09:00:00.000Z',
        updatedAt: '2026-01-08T09:00:00.000Z',
        deletedAt: null,
    },
    {
        id: 'fce-3',
        featureKey: 'team.roles',
        label: 'Rollen',
        description: 'Rollen und Berechtigungen im Team.',
        marketingLabel: null,
        marketingDescription: null,
        icon: 'groups',
        tier: 'PRO',
        // Drift: approved once, and the code has moved since.
        discoveryStatus: 'outdated',
        requires: [],
        replaces: [],
        successorKey: null,
        approvedAt: '2025-12-02T09:00:00.000Z',
        approvedBy: 'u-1',
        approvedSignature: 'team.roles.assign@active',
        plannedOnly: false,
        core: false,
        // Untranslated — the coverage pill reads `low`.
        i18n: {},
        sortOrder: 3,
        createdAt: '2025-12-01T09:00:00.000Z',
        updatedAt: '2026-01-30T09:00:00.000Z',
        deletedAt: null,
    },
    {
        // No capability declares it, so it lands in the ownerless group that
        // sorts last, and its card body shows the "no capabilities" hint.
        id: 'fce-4',
        featureKey: 'notes.attachments',
        label: 'Anhänge',
        description: 'Dateien an eine Notiz hängen.',
        marketingLabel: null,
        marketingDescription: null,
        icon: 'attach_file',
        tier: null,
        discoveryStatus: 'obsolete',
        requires: [],
        replaces: [],
        successorKey: 'notes.files',
        approvedAt: null,
        approvedBy: null,
        approvedSignature: null,
        plannedOnly: false,
        core: false,
        i18n: {},
        sortOrder: 4,
        createdAt: '2025-09-01T09:00:00.000Z',
        updatedAt: '2026-01-12T09:00:00.000Z',
        deletedAt: null,
    },
];

export const FIXTURE_CATALOG_QUOTAS: QuotaCatalogEntryRow[] = [
    {
        id: 'qce-1',
        quotaKey: 'notes',
        label: 'Notizen',
        description: 'Wie viele Notizen ein Mandant anlegen darf.',
        unit: 'Notizen',
        featureKey: 'notes.export',
        usageProvider: 'NotesService',
        enforcementMode: 'hard',
        discoveryStatus: 'approved',
        replaces: [],
        successorKey: null,
        approvedAt: FEATURE_APPROVED_AT,
        approvedBy: 'u-1',
        approvedSignature: 'Notizen|hard|NotesService|notes.export',
        i18n: {
            en: {
                label: 'Notes',
                unit: 'notes',
                description: 'How many notes a tenant may create.',
            },
        },
        sortOrder: 1,
        createdAt: '2025-11-02T09:00:00.000Z',
        updatedAt: '2026-01-20T09:00:00.000Z',
        deletedAt: null,
    },
    {
        // `usageProvider: null` on a HARD quota — deploy-blocking, and the only
        // state that paints the card's negative mark and its warning line.
        id: 'qce-2',
        quotaKey: 'storageGb',
        label: 'Speicher',
        description: null,
        unit: 'GB',
        featureKey: null,
        usageProvider: null,
        enforcementMode: 'hard',
        discoveryStatus: 'pending',
        replaces: ['diskQuota'],
        successorKey: null,
        approvedAt: null,
        approvedBy: null,
        approvedSignature: null,
        i18n: {},
        sortOrder: 2,
        createdAt: '2026-01-08T09:00:00.000Z',
        updatedAt: '2026-01-08T09:00:00.000Z',
        deletedAt: null,
    },
];

export const FIXTURE_PLANS: PlanRow[] = [
    {
        id: 'pl-1',
        planKey: 'PRO',
        label: 'Pro',
        description: 'For growing teams.',
        icon: 'workspace_premium',
        sortOrder: 2,
        createdAt: '2026-01-05T09:00:00.000Z',
        updatedAt: '2026-02-10T09:00:00.000Z',
        deletedAt: null,
    },
];

/**
 * The live version behind `FIXTURE_PLANS[0]`.
 *
 * Nested routes need their own entry: `/catalog/plans/pl-1/versions` used to
 * fall through to the plans collection, so the page consumed a `PlanRow` as a
 * `PlanVersionRow`. That was harmless only while the collection was empty.
 */
export const FIXTURE_PLAN_VERSIONS: PlanVersionRow[] = [
    {
        id: 'plv-1',
        planId: 'pl-1',
        version: 3,
        baseVersionId: 'plv-0',
        features: ['notes.export', 'notes.share'],
        bundles: ['STARTER_PACK'],
        quotas: { notes: 500, storageGb: 5 },
        monthlyNet: '49.00',
        yearlyNet: '490.00',
        marketed: true,
        publishedAt: '2026-02-10T09:00:00.000Z',
        supersededAt: null,
        publishedChanges: null,
        changeNote: 'Raised the note quota.',
        nonRegressive: true,
        validFrom: '2026-03-01T00:00:00.000Z',
        validUntil: null,
        endsAt: null,
        createdByUserId: 'u-1',
        publishedByUserId: 'u-1',
        createdAt: '2026-01-05T09:00:00.000Z',
        updatedAt: '2026-02-10T09:00:00.000Z',
        isLatestInChain: true,
    },
];

/** Same story for the bundle: its version controls only render with one. */
export const FIXTURE_BUNDLE_VERSIONS: BundleVersionRow[] = [
    {
        id: 'bv-1',
        bundleId: 'b-1',
        bundleKey: 'STARTER_PACK',
        label: 'Starter Pack',
        version: 2,
        baseVersionId: 'bv-0',
        features: ['notes.export'],
        quotas: { notes: 100 },
        compatibility: {},
        pricingOverrides: [],
        marketed: true,
        monthlyNet: '9.00',
        yearlyNet: '90.00',
        publishedAt: '2026-02-10T09:00:00.000Z',
        supersededAt: null,
        publishedChanges: null,
        changeNote: 'Added export.',
        nonRegressive: true,
        validFrom: '2026-03-01T00:00:00.000Z',
        validUntil: null,
        createdByUserId: 'u-1',
        publishedByUserId: 'u-1',
        createdAt: '2026-01-05T09:00:00.000Z',
        updatedAt: '2026-02-10T09:00:00.000Z',
        isLatestInChain: true,
    },
];

/**
 * The marketing card for `FIXTURE_PLANS[0]`.
 *
 * Without it the marketing catalog snapshots its empty-plans banner, which is
 * the one part of that page the baseline does not need to protect — the
 * preview and admin cards are where its styles live.
 */
export const FIXTURE_MARKETING_PROJECTIONS: MarketingProjectionRow[] = [
    {
        id: 'mp-1',
        targetType: 'PLAN',
        targetVersionId: 'plv-1',
        locale: 'en',
        displayLabel: 'Pro',
        description: 'For growing teams that need more room.',
        visible: true,
        badge: 'Popular',
        topFeatures: [
            { key: 'notes.export', label: 'Export', strong: 'unlimited' },
            { key: 'notes.share', label: 'Sharing', strong: 'with your whole team' },
        ],
        trialEnabled: true,
        trialDays: 14,
        priceTag: null,
        ctaLabel: null,
        priority: 10,
        highlight: true,
        createdAt: '2026-01-05T09:00:00.000Z',
        updatedAt: '2026-02-10T09:00:00.000Z',
    },
];

// ── Tenant-facing surfaces ───────────────────────────────────────────────────
//
// `pages-tenant/*` renders in the CONSUMER's own app rather than in the admin
// shell, and until now no fixture rendered any of it. That gap produced three
// separate defects in one review round — the plan flag at 1.48:1, the sub-row
// indent, the unstyled portals — because every guard the package owns only ever
// looked at the nineteen admin pages.
//
// The data below is chosen to light up the states that hid: a CURRENT plan (the
// inverted flag needs `currentPlanId`), a PENDING version (the banner is behind
// a `v-if`), a booked bundle AND a cancelled one, and a trial.

/**
 * The zone the server reads the tenant's days in here. Berlin, where every
 * fixture moment at UTC midnight is the same calendar day on both sides of it.
 */
const FIXTURE_ZONE = 'Europe/Berlin';

/** The account as the server reads it, before it names the days of its moments. */
type UsageRead = Omit<
    UsageSnapshotShape,
    keyof SubscriptionUsageDays | 'packageSnapshotCapturedDays' | 'cancellation' | 'retirement'
> & {
    cancellation: Omit<UsageSnapshotShape['cancellation'], keyof CancellationDays>;
    retirement: VersionRetiredNotice | null;
};

const TENANT_USAGE_READ: UsageRead = {
    plan: 'PRO',
    effectivePlan: 'PRO',
    billingCycle: 'MONTHLY',
    status: 'TRIAL',
    isPilot: false,
    pilotEndsAt: null,
    trialEndsAt: '2026-02-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:00.000Z',
    currentPeriodStart: '2026-01-01T00:00:00.000Z',
    currentPeriodEnd: '2026-02-01T00:00:00.000Z',
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
    planVersion: {
        id: 'pv-1',
        planId: 'pl-1',
        version: 3,
        publishedAt: '2025-12-01T00:00:00.000Z',
        supersededAt: null,
        changeNote: 'More storage',
    },
    planPriceNet: null,
    limits: {
        plan: 'PRO',
        quotas: { users: 25, storage: 50, projects: 10 },
        features: ['export', 'sso'],
    },
    usage: { users: 18, storage: 31.5, projects: 4 },
    packageSnapshot: null,
    canceledAt: null,
    canceledEffectiveAt: null,
    cancellation: {
        effectiveAt: '2026-12-31T00:00:00.000Z',
        termEndsAt: '2026-12-31T00:00:00.000Z',
        noticeDeadline: null,
        afterNoticeDeadline: false,
    },
    retirement: null,
    retirementSwitch: null,
    checkoutOfferId: null,
};

const TENANT_USAGE: UsageSnapshotShape = withUsageDays(TENANT_USAGE_READ, FIXTURE_ZONE);

/** The days of the trial's end, as the account names them — what the plan section hands its wizard. */
export const FIXTURE_TRIAL_ENDS_DAYS = TENANT_USAGE.trialEndsDays;

/** The same subscription running, with nothing outstanding — an offer is made only then. */
const TENANT_USAGE_WITH_AN_OFFER: UsageSnapshotShape = withUsageDays(
    { ...TENANT_USAGE_READ, status: 'ACTIVE', trialEndsAt: null, planPriceNet: 49 },
    FIXTURE_ZONE,
);

/**
 * A newer version that takes something away — one feature and some users — so
 * the card shows its warning badge, what is removed, and the date the switch
 * would take effect, besides the comparison every offer has.
 */
const TENANT_VERSION_OFFER_AS_DECIDED: VersionOfferTerms = {
    plan: 'PRO',
    bound: {
        planVersionId: 'pv-1',
        version: 3,
        features: ['export', 'sso'],
        quotas: { users: 25, storage: 50, projects: 10 },
        monthlyNet: 49,
        yearlyNet: 490,
        validUntil: null,
        endsAt: null,
    },
    offered: {
        planVersionId: 'pv-5',
        version: 5,
        features: ['export'],
        quotas: { users: 20, storage: 100, projects: 10 },
        monthlyNet: 45,
        yearlyNet: 450,
        validUntil: null,
        endsAt: null,
    },
    class: 'takes-something-away',
    changes: [],
    takesEffectAt: '2026-12-31T00:00:00.000Z',
    // Taking it ends no add-on: none runs beside the plan.
    addOnsEnding: [],
    addOnsOverlapping: [],
    addOnsKeptForTheirQuota: [],
    creditCurrency: null,
    dueNet: 0,
    creditToAccountNet: 0,
    openPeriods: null,
    // Regular taxation at 19 %, decided for the tenant's subscriber, so the
    // card says the rate rather than that the amounts are net. Nothing is
    // charged when it is taken, so no gross is due.
    tax: { basis: 'decided', kind: 'standard', rate: 19 },
    blockers: [],
    dueGross: null,
};

/** The offer as the server answers it: with the days of when it takes effect. */
const TENANT_VERSION_OFFER: VersionOfferWithDays = withDays(
    TENANT_VERSION_OFFER_AS_DECIDED,
    ['takesEffectAt'],
    FIXTURE_ZONE,
);

/**
 * A newer version that costs more for more, taken now: DMS beside the plan
 * ends with it, credited more than the switch costs, so the rest goes to the
 * account, while Archive, cancelled for later, runs on to its day — the add-on
 * lines and the sum on the offer card.
 */
const TENANT_VERSION_OFFER_ENDING_ADD_ONS: VersionOfferWithDays = withDays(
    {
        ...TENANT_VERSION_OFFER_AS_DECIDED,
        offered: {
            ...TENANT_VERSION_OFFER_AS_DECIDED.offered,
            features: ['export', 'sso'],
            quotas: { users: 25, storage: 100, projects: 10 },
            monthlyNet: 55,
            yearlyNet: 550,
        },
        class: 'more-for-more',
        addOnsEnding: [
            {
                subscriptionBundleId: 'sb-1',
                bundleName: 'DMS',
                coveredBy: 'Pro',
                endsAt: '2026-11-16T00:00:00.000Z',
                creditNet: 7.5,
            },
        ],
        addOnsOverlapping: [
            {
                subscriptionBundleId: 'sb-2',
                bundleName: 'Archive',
                coveredBy: 'Pro',
                lastDay: '2026-11-30',
            },
        ],
        creditCurrency: 'EUR',
        dueNet: 0,
        creditToAccountNet: 4.5,
    },
    ['takesEffectAt'],
    FIXTURE_ZONE,
);

/** The bookings as the store holds them; the server adds their days (`TENANT_BUNDLES`). */
const TENANT_BOOKINGS: Omit<SubscriptionBundleShape, keyof SubscriptionBundleDays>[] = [
    {
        id: 'sb-1',
        subscriptionId: 'sub-1',
        bundleVersionId: 'bv-1',
        bundleKey: 'ANALYTICS',
        label: 'Analytics',
        // The resolved price for the rhythm this booking is in, as the server
        // now sends it. Monthly here so the baseline keeps its wording; the
        // yearly row is exercised by the component suite.
        priceNet: 19,
        billingCycle: 'MONTHLY',
        startedAt: '2026-01-02T00:00:00.000Z',
        minimumTermEndsAt: '2026-07-02T00:00:00.000Z',
        canceledAt: null,
        canceledEffectiveAt: null,
    },
    // A cancelled booking renders a different pill and a different row tone —
    // one row of each, so neither branch is the one nobody looks at.
    {
        id: 'sb-2',
        subscriptionId: 'sub-1',
        bundleVersionId: 'bv-2',
        bundleKey: 'SUPPORT',
        label: 'Priority support',
        priceNet: 49,
        billingCycle: 'MONTHLY',
        startedAt: '2025-11-02T00:00:00.000Z',
        minimumTermEndsAt: null,
        canceledAt: '2026-01-10T00:00:00.000Z',
        canceledEffectiveAt: '2026-02-01T00:00:00.000Z',
    },
];

const TENANT_BUNDLES: SubscriptionBundleShape[] = TENANT_BOOKINGS.map((booking) =>
    withDays(booking, SUBSCRIPTION_BUNDLE_MOMENTS, FIXTURE_ZONE),
);

export const TENANT_CATALOG_PLANS: CatalogPlan[] = [
    {
        id: 'pl-0',
        name: 'Starter',
        tagline: 'For trying things out',
        monthlyNet: 0,
        yearlyNet: 0,
        popular: false,
        quotas: { users: 3, storage: 5, projects: 1 },
        features: [],
    },
    {
        id: 'pl-1',
        name: 'Pro',
        tagline: 'For growing teams',
        monthlyNet: 49,
        yearlyNet: 490,
        popular: true,
        quotas: { users: 25, storage: 50, projects: 10 },
        features: ['export', 'sso'],
    },
    {
        id: 'pl-2',
        name: 'Enterprise',
        tagline: 'For the whole company',
        monthlyNet: 199,
        yearlyNet: 1990,
        popular: false,
        quotas: { users: -1, storage: 500, projects: -1 },
        features: ['export', 'sso', 'audit'],
    },
];

const TENANT_CATALOG_BUNDLES = [
    {
        bundleVersionId: 'bv-1',
        bundleKey: 'ANALYTICS',
        label: 'Analytics',
        description: 'Dashboards and scheduled reports',
        features: ['reports'],
        quotas: { dashboards: 10 },
        monthlyNet: '19.00',
        yearlyNet: '190.00',
        requiresFeatures: [],
        priceTag: null,
    },
];

const TENANT_RESOLVED_BUNDLE_PRICES = {
    'bv-1': { monthlyNet: 19, yearlyNet: 190, standing: { state: 'bookable' } },
};

/**
 * What the plan-change wizard shows in its confirm step.
 *
 * An UPGRADE with proration and one exceeded limit: the price summary, the
 * prorated delta and the blocking-limit row are three separate branches, and a
 * NOOP preview would render none of them.
 */
/** A plan change's preview as the server reads it, before it names the days of its moments. */
const PLAN_CHANGE_PREVIEW_READ: Omit<
    PlanChangePreviewShape,
    'effectiveDays' | 'projectedTrialEndsDays'
> = {
    changeType: 'UPGRADE',
    planDirection: 'UP',
    cycleDirection: 'SAME',
    current: {
        plan: {
            id: 'pl-1',
            name: 'Pro',
            monthlyNet: 49,
            yearlyNet: 490,
            quotas: { users: 25, storage: 50 },
            features: ['export'],
        },
        billingCycle: 'MONTHLY',
    },
    target: {
        plan: {
            id: 'pl-2',
            name: 'Enterprise',
            monthlyNet: 199,
            yearlyNet: 1990,
            quotas: { users: -1, storage: 500 },
            features: ['export', 'audit'],
        },
        billingCycle: 'MONTHLY',
        planVersionId: 'plv-2',
    },
    effectiveAt: '2026-02-01T00:00:00.000Z',
    isImmediate: false,
    projectedTrialEndsAt: null,
    proration: {
        basis: 'difference',
        remainderNet: 0,
        daysRemainingInPeriod: 17,
        daysInPeriod: 31,
        periodStart: '2026-01-01T00:00:00.000Z',
        periodEnd: '2026-02-01T00:00:00.000Z',
        currentPriceNet: 49,
        targetPriceNet: 199,
        prorataDeltaNet: 82.26,
    },
    limitsCheck: {
        users: { used: 18, currentMax: 25, targetMax: -1, exceeded: false },
        projects: { used: 4, currentMax: 10, targetMax: 2, exceeded: true },
    },
    featuresLost: [],
    featuresGained: ['audit'],
    blockers: [],
    warnings: [{ code: 'LIMIT_EXCEEDED', message: 'Projects over the target limit' }],
};

export const FIXTURE_PLAN_CHANGE_PREVIEW: PlanChangePreviewShape = withDays(
    PLAN_CHANGE_PREVIEW_READ,
    ['effectiveAt', 'projectedTrialEndsAt'],
    FIXTURE_ZONE,
);

/** The moment of an upgrade made now, on day 15 of a 31-day period. */
const CHANGED_NOW = '2026-01-15T00:00:00.000Z';

/** DMS, which Enterprise includes, as the hint of an upgrade that ends it names it. */
const DMS_ENDS = { bundleName: 'DMS', coveredBy: 'Enterprise' };

/**
 * An upgrade made now that ends one add-on and runs into another: DMS, which
 * Enterprise includes, ends with what is left of its period credited, and
 * Archive, cancelled for the end of the month, runs on paid twice until then.
 * The preview names both, sets the credit against the charge and says what is
 * left to pay. The hints the add-on lines repeat come too, as the server sends
 * them, so the case shows the wizard leaving them out of its list of hints.
 */
const PLAN_CHANGE_ENDING_ADD_ONS_READ: typeof PLAN_CHANGE_PREVIEW_READ = {
    ...PLAN_CHANGE_PREVIEW_READ,
    effectiveAt: CHANGED_NOW,
    isImmediate: true,
    addOnsEnding: [
        { subscriptionBundleId: 'sb-dms', ...DMS_ENDS, endsAt: CHANGED_NOW, creditNet: 7.5 },
    ],
    addOnsOverlapping: [
        {
            subscriptionBundleId: 'sb-archive',
            bundleName: 'Archive',
            coveredBy: 'Enterprise',
            lastDay: '2026-01-31',
        },
    ],
    creditCurrency: 'EUR',
    dueNet: 74.76,
    creditToAccountNet: 0,
    warnings: [
        ...PLAN_CHANGE_PREVIEW_READ.warnings,
        {
            code: 'ADD_ON_ENDS_WITH_CHANGE',
            message:
                'DMS is included in Enterprise. Your add-on ends with this change, and we credit you 7.50 EUR for the time after that.',
            params: { ...DMS_ENDS, creditNet: '7.50', currency: 'EUR' },
        },
        {
            code: 'ADD_ON_OVERLAPS_UNTIL',
            message:
                'Archive is cancelled and runs until 2026-01-31; until then you pay for its features twice, once in Enterprise.',
            params: { bundleName: 'Archive', coveredBy: 'Enterprise', lastDay: '2026-01-31' },
            dayParams: ['lastDay'],
        },
    ],
};

export const FIXTURE_PLAN_CHANGE_ENDING_ADD_ONS: PlanChangePreviewShape = withDays(
    PLAN_CHANGE_ENDING_ADD_ONS_READ,
    ['effectiveAt', 'projectedTrialEndsAt'],
    FIXTURE_ZONE,
);

/**
 * An upgrade made now whose credit is larger than its charge: DMS, billed
 * yearly, has 150.00 of its year left, and the change costs 82.26 to the end of
 * the period. Nothing is left to pay today, and the rest goes to the account.
 */
const PLAN_CHANGE_CREDIT_OVER_THE_CHARGE_READ: typeof PLAN_CHANGE_PREVIEW_READ = {
    ...PLAN_CHANGE_ENDING_ADD_ONS_READ,
    addOnsEnding: [
        { subscriptionBundleId: 'sb-dms', ...DMS_ENDS, endsAt: CHANGED_NOW, creditNet: 150 },
    ],
    addOnsOverlapping: [],
    dueNet: 0,
    creditToAccountNet: 67.74,
    warnings: [
        ...PLAN_CHANGE_PREVIEW_READ.warnings,
        {
            code: 'ADD_ON_ENDS_WITH_CHANGE',
            message:
                'DMS is included in Enterprise. Your add-on ends with this change, and we credit you 150.00 EUR for the time after that.',
            params: { ...DMS_ENDS, creditNet: '150.00', currency: 'EUR' },
        },
    ],
};

export const FIXTURE_PLAN_CHANGE_CREDIT_OVER_THE_CHARGE: PlanChangePreviewShape = withDays(
    PLAN_CHANGE_CREDIT_OVER_THE_CHARGE_READ,
    ['effectiveAt', 'projectedTrialEndsAt'],
    FIXTURE_ZONE,
);

/**
 * A booking beside a running plan that is to end: the part of the running
 * period, the regular price, the minimum term, the plan's own end and the tax,
 * below a list of what it duplicates.
 */
export const FIXTURE_BOOKING_PREVIEW: BundleAddPreviewShape = {
    action: 'add',
    bundle: {
        bundleVersionId: 'bv-1',
        bundleKey: 'ANALYTICS',
        label: 'Analytics',
        features: ['reports', 'export', 'sso', 'audit'],
        quotas: { dashboards: 10, users: 5 },
    },
    billingCycle: 'MONTHLY',
    proration: {
        daysRemainingInPeriod: 17,
        daysInPeriod: 31,
        periodStart: '2025-12-31T23:00:00.000Z',
        periodEnd: '2026-01-31T23:00:00.000Z',
        currentPriceNet: 0,
        targetPriceNet: 19,
        prorataDeltaNet: 10.42,
    },
    nextPeriodPriceNet: 19,
    minimumTermMonths: 3,
    minimumTermEndsAt: '2026-04-14T22:00:00.000Z',
    firstPeriodEnd: '2026-01-31T23:00:00.000Z',
    endsWithPlanAt: '2026-06-30T22:00:00.000Z',
    minimumTermEndsDays: { until: '2026-04-14', from: '2026-04-15' },
    firstPeriodEndDays: { until: '2026-01-31', from: '2026-02-01' },
    endsWithPlanDays: { until: '2026-06-30', from: '2026-07-01' },
    redundantFeatures: [
        { featureKey: 'export', coveredBy: 'PLAN', coveredByKey: 'PRO' },
        { featureKey: 'sso', coveredBy: 'PLAN', coveredByKey: 'PRO' },
        { featureKey: 'audit', coveredBy: 'BUNDLE', coveredByKey: 'COMPLIANCE' },
    ],
    missingRequires: [],
    blockers: [],
    warnings: [],
    tax: { basis: 'decided', kind: 'standard', rate: 19 },
};

// ─── Rows the PAGES fetch ────────────────────────────────────────────────────
//
// These used to be handed to a page as a prop by the case that rendered it.
// Since the pages read the resource registry, the fixture has to answer the
// request instead — which is closer to what a consumer's app does, and is why
// the shapes below are the server's rather than a component's.

const AUDIT_ROWS = [
    {
        id: 'a-1',
        action: 'TENANT_SUSPENDED',
        // `entity` and `actorTag`, not `entityType` and `actorEmail`. The table
        // has an Entity column and reads its Actor column from the tag, so the
        // other spellings render a blank cell and an em dash.
        entity: 'Tenant',
        entityId: 't-0001',
        userEmail: 'admin@fixture.test',
        actorTag: 'web:admin@fixture.test:session-1',
        changes: { isActive: { from: true, to: false } },
        createdAt: '2026-01-10T08:30:00.000Z',
    },
];

const SUBSCRIPTION_ROWS = [
    {
        id: 's-1',
        tenantName: 'Northwind Ltd',
        planKey: 'PRO',
        status: 'ACTIVE',
        startsAt: '2025-03-04T00:00:00.000Z',
    },
];

const USER_ROWS = [
    {
        id: 'u-1',
        email: 'admin@fixture.test',
        firstName: 'Ada',
        lastName: 'Lovelace',
        // `role`, not `platformRole` — the page reads it for both the Role
        // column and its `isSuperAdmin()` check.
        role: 'SUPER_ADMIN',
        isActive: true,
        lastLoginAt: '2026-07-30T08:15:00.000Z',
    },
    {
        // An invited user who has not accepted yet. The row exists so the
        // PENDING badge renders: it did not, and that is why nobody noticed
        // that it painted Quasar's `amber-7` at 1.9:1 for as long as it has
        // existed. A branch no fixture reaches is a branch no guard measures.
        id: 'u-2',
        email: 'grace@fixture.test',
        firstName: 'Grace',
        lastName: 'Hopper',
        role: 'TENANT_ADMIN',
        isActive: true,
        invitationStatus: 'PENDING',
        lastLoginAt: null,
    },
];

const PROMO_ROWS = [
    {
        id: 'p-1',
        code: 'WELCOME20',
        valueType: 'PERCENT',
        value: 20,
        status: 'ACTIVE',
        maxRedemptions: 100,
        // `redemptionsCount` — the table formats this field directly, so
        // the singular spelling renders "undefined / 100".
        redemptionsCount: 12,
        heldCount: 0,
        campaignTag: 'launch-2026',
        validFrom: '2026-01-01',
        validUntil: '2026-12-31',
    },
];

const PROMO_DETAIL = {
    // A tag and a link are typed without a space, and stand in tiles of a fixed width.
    promo: {
        ...PROMO_ROWS[0],
        durationType: 'MONTHS',
        durationValue: 3,
        appliesToPlans: [],
        appliesToBilling: null,
        minimumPlanAmountGross: 49,
        firstTimeCustomersOnly: true,
        allowZeroInvoice: false,
        revenueDeductionAccount: null,
        campaignTag: 'SPRING_LAUNCH_2026_NEWSLETTER_EUROPE',
        description:
            'https://docs.fixture.test/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
    },
    // What `GET promo-codes/:id` answers with; the page names these figures and no others.
    stats: {
        code: 'WELCOME20',
        validations: 31,
        redemptions: { active: 9, total: 12, reversed: 1, expired: 2 },
        held: 1,
        revenueDeductionGross: '240.00',
    },
    redemptions: [
        {
            id: 'r-1',
            tenant: { slug: 'northwind' },
            status: 'ACTIVE',
            startsAt: '2026-01-08T00:00:00.000Z',
            endsAt: null,
            redeemedAt: '2026-01-08T10:00:00.000Z',
        },
    ],
};

const PILOT_ROWS = [
    {
        id: 'pil-1',
        tenant: { id: 't-0001', slug: 'northwind', name: 'Northwind Ltd' },
        plan: 'PRO',
        pilotEndsAt: '2026-03-01T00:00:00.000Z',
        pilotNote: 'Evaluation until Q1',
        grantedBy: 'admin@fixture.test',
        grantedAt: '2026-01-01T00:00:00.000Z',
    },
];

const TENANT_DETAIL = {
    id: 't-0001',
    name: 'Northwind Ltd',
    slug: 'northwind',
    isActive: true,
    vatId: 'DE123456789',
    // Nested, not top-level: TenantMasterData reads `data.subscription?.plan`
    // and friends, so a flat `plan` renders an em dash in every one of them.
    subscription: {
        plan: 'PRO',
        status: 'ACTIVE',
        isPilot: false,
        trialEndsAt: null,
        pilotEndsAt: null,
    },
    users: [],
    // Read-only since its subscription ended: the Access section with the day
    // its data is deleted on and the downloads of its export, which only an
    // ended subscription renders.
    access: 'read-only',
    accessReasons: [
        {
            id: 'hold-0001',
            kind: 'ended',
            since: '2026-11-30T23:00:00.000Z',
            note: null,
            invoice: null,
            subscriptionId: 'sub-0001',
            deletesOn: '2026-12-31',
            exportDownloads: [
                {
                    at: '2026-12-03T09:15:00.000Z',
                    by: 'web:owner@northwind.example:app',
                    userId: 'u-owner',
                    size: 48_213,
                },
                {
                    at: '2026-12-20T16:40:00.000Z',
                    by: 'web:owner@northwind.example:app',
                    userId: 'u-owner',
                    size: 48_977,
                },
            ],
        },
    ],
};

// The tenant's deletion, due and held on a database not yet marked as the
// installation's — the operator's preview — and by a contract concluded since:
// two reasons in the order the run asks them, each with what it names.
const TENANT_DELETION_HALTED: { deletion: AdminTenantDeletion } = {
    deletion: {
        tenantId: 't-0001',
        status: {
            kind: 'halted',
            deletesOn: '2026-12-31',
            heldBy: [
                { reason: 'installation-unmarked', expected: 'prod' },
                { reason: 'contract-runs-past-end' },
            ],
        },
        record: null,
    },
};

/** The installation's days around a moment on `day`, as the server hands them out beside it. */
const daysOn = (day: string) => ({ until: day, from: day });

/** Northwind's page as that of another tenant, whose deletion a case shows apart. */
const tenantDetailOf = (id: string, slug: string, name: string) => ({
    ...TENANT_DETAIL,
    id,
    slug,
    name,
});

// The operator deletes a tenant by hand. Contoso before its deletion day, with
// every kind of reason but the day's own to choose from and its export taken.
const CONTOSO_DELETION: { deletion: AdminTenantDeletion } = {
    deletion: {
        tenantId: 't-0002',
        status: { kind: 'scheduled', deletesOn: '2026-02-15', wouldBeHeldBy: [] },
        record: null,
    },
};
const NOTHING_UNCHARGED = { due: [], awaitingRenewal: [], upToPlanChange: false };

const CONTOSO_PREVIEW: AdminTenantDeletionPreview = {
    tenant: { id: 't-0002', slug: 'contoso', name: 'Contoso Ltd' },
    deletesOn: '2026-02-15',
    dayHasCome: false,
    heldBy: [],
    heldPastDay: null,
    exportOfferedFrom: '2026-01-01T00:00:00.000Z',
    exportBlockedBySuspension: false,
    downloads: [{ at: '2026-01-03T09:15:00.000Z', size: 48_213, by: 'tenant-admin' }],
    refusal: null,
    uncharged: NOTHING_UNCHARGED,
    keep: [{ category: 'receipts', count: 412, labels: { en: 'Receipts', de: 'Belege' } }],
    categories: ['abuse', 'authority-order', 'tenant-request', 'other-legal'],
    digest: 'contoso-preview',
};

// Fabrikam past its day, held only by its pilot: the day's own reason, since
// when it is held, and an export never taken. Confirmed, it is refused because
// a suspension came to hold it too, beside the preview that stands now.
const FABRIKAM_DELETION: { deletion: AdminTenantDeletion } = {
    deletion: {
        tenantId: 't-0003',
        status: { kind: 'halted', deletesOn: '2026-01-10', heldBy: [{ reason: 'pilot' }] },
        record: null,
    },
};
const FABRIKAM_PREVIEW: AdminTenantDeletionPreview = {
    tenant: { id: 't-0003', slug: 'fabrikam', name: 'Fabrikam Inc' },
    deletesOn: '2026-01-10',
    dayHasCome: true,
    heldBy: [{ reason: 'pilot' }],
    heldPastDay: {
        from: '2026-01-10T00:15:00.000Z',
        fromDays: daysOn('2026-01-10'),
        by: ['pilot'],
    },
    exportOfferedFrom: '2025-12-11T00:00:00.000Z',
    exportBlockedBySuspension: false,
    downloads: [],
    refusal: null,
    uncharged: NOTHING_UNCHARGED,
    keep: [],
    categories: ['due'],
    digest: 'fabrikam-preview',
};
const FABRIKAM_PREVIEW_CHANGED = {
    code: 'TENANT_DELETION_PREVIEW_CHANGED',
    message:
        'What was shown of this deletion has changed since. Look at it again before confirming.',
    preview: {
        ...FABRIKAM_PREVIEW,
        heldBy: [{ reason: 'pilot' }, { reason: 'suspended' }],
        exportBlockedBySuspension: true,
        digest: 'fabrikam-preview-changed',
    },
};

// Tailspin, held by its pilot as the page last read it, which the operator
// cannot delete: a contract concluded since runs past the end.
const TAILSPIN_DELETION: { deletion: AdminTenantDeletion } = {
    deletion: { ...FABRIKAM_DELETION.deletion, tenantId: 't-0004' },
};
const TAILSPIN_PREVIEW: AdminTenantDeletionPreview = {
    tenant: { id: 't-0004', slug: 'tailspin', name: 'Tailspin Toys' },
    deletesOn: '2026-01-10',
    dayHasCome: true,
    heldBy: [{ reason: 'pilot' }],
    heldPastDay: null,
    exportOfferedFrom: '2025-12-11T00:00:00.000Z',
    exportBlockedBySuspension: false,
    downloads: [],
    refusal: {
        code: 'TENANT_DELETION_CONTRACT_STILL_RUNNING',
        message:
            'Contract c-0003 of this tenant runs past the end of its subscription. End that contract first.',
        params: { contractId: 'c-0003' },
    },
};

/** The routes of a tenant whose page says which change of its plan was not made. */
const tenantWithAChangeNotMadeRoutes = (
    [id, slug, name]: readonly [string, string, string],
    change: AdminChangeNotMade,
): [string, unknown][] => [
    [`/api/admin/tenants/${slug}`, tenantDetailOf(id, slug, name)],
    [`/api/admin/tenants/${slug}/subscriber`, TENANT_SUBSCRIBER],
    [`/api/admin/tenants/${slug}/changes-not-made`, { changesNotMade: [change] }],
    [
        `/api/admin/tenants/${slug}/deletion`,
        {
            deletion: {
                tenantId: id,
                status: {
                    kind: 'halted',
                    deletesOn: '2026-12-31',
                    heldBy: [{ reason: 'plan-change-due' }],
                },
                record: null,
            } satisfies AdminTenantDeletion,
        },
    ],
];

// A change of plan whose contract is refused at every run, and one no run ever
// recorded an attempt of. Both hold the tenant's deletion, so the notice and the
// reason of the deletion are read on one page.
const CHANGE_REFUSED: AdminChangeNotMade = {
    kind: 'scheduled-change',
    since: '2026-10-27T23:00:00.000Z',
    charging: 'nothing',
    subscriptionEnded: true,
    reasons: [
        {
            reason: 'contract-refused',
            recordedAt: '2026-10-28T05:15:00.000Z',
            code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
            params: { bundleName: 'Archive', billingCycle: 'MONTHLY', planKey: 'STARTER' },
        },
    ],
};
const CHANGE_WITHOUT_AN_ATTEMPT: AdminChangeNotMade = {
    ...CHANGE_REFUSED,
    reasons: [{ reason: 'not-recorded', recordedAt: null, code: null, params: null }],
};

/** The routes of a tenant whose page a case opens to delete it by hand. */
const tenantDeletedByHandRoutes = (
    [id, slug, name]: readonly [string, string, string],
    deletion: { deletion: AdminTenantDeletion },
    preview: AdminTenantDeletionPreview,
): [string, unknown][] => [
    [`/api/admin/tenants/${slug}`, tenantDetailOf(id, slug, name)],
    [`/api/admin/tenants/${slug}/subscriber`, TENANT_SUBSCRIBER],
    [`/api/admin/tenants/${slug}/deletion`, deletion],
    [`/api/admin/tenants/${slug}/deletion/preview`, preview],
];

// The banner above a tenant's application once its subscription has ended and
// two invoices stayed unpaid, as its administrator reads it: the days the end
// leaves, and both paying and taking the export offered.
const TENANT_ACCESS_ENDED = {
    state: 'read-only',
    reasons: [
        {
            kind: 'overdue',
            since: '2026-11-16',
            invoiceNumber: 'AHP-2026-000124',
            readOnlyUntil: null,
            deletesOn: null,
            deletionDue: null,
            deletionHeld: null,
        },
        {
            kind: 'overdue',
            since: '2026-11-23',
            invoiceNumber: 'AHP-2026-000131',
            readOnlyUntil: null,
            deletesOn: null,
            deletionDue: null,
            deletionHeld: null,
        },
        {
            kind: 'ended',
            since: '2026-12-01',
            invoiceNumber: null,
            readOnlyUntil: '2026-12-30',
            deletesOn: '2026-12-31',
            deletionDue: false,
            deletionHeld: false,
        },
    ],
    holdsBillingPermission: true,
    mayPay: true,
    mayExport: true,
    exportDeliveredBy: 'platform',
    mayReturn: false,
};

// The same tenant before its deletion day where its administrator may
// subscribe again: paying, taking the export and subscribing again offered.
const TENANT_ACCESS_RETURNABLE = { ...TENANT_ACCESS_ENDED, mayReturn: true };

// A tenant whose deletion only the platform holds, its subscription having
// been a pilot, as its administrator reads it: the end with no day to read
// until or to be deleted on, and taking the export and subscribing again offered.
const TENANT_ACCESS_HELD = {
    state: 'read-only',
    reasons: [
        {
            kind: 'ended',
            since: '2025-12-01',
            invoiceNumber: null,
            readOnlyUntil: null,
            deletesOn: null,
            deletionDue: null,
            deletionHeld: true,
        },
    ],
    holdsBillingPermission: true,
    mayPay: false,
    mayExport: true,
    exportDeliveredBy: 'platform',
    mayReturn: true,
};

// What it would come back on: every line the dialog can state beside its button.
const TENANT_RETURN_TERMS: SubscriptionReturnPreviewShape = {
    plan: 'pl-1',
    billingCycle: 'MONTHLY',
    planVersionId: 'pv-pro-3',
    periodStart: '2026-12-05T12:00:00.000Z',
    periodEnd: '2027-01-04T23:00:00.000Z',
    periodStartDays: { until: '2026-12-04', from: '2026-12-05' },
    periodEndDays: { until: '2027-01-04', from: '2027-01-05' },
    refusal: null,
    deletesOn: '2026-12-31',
    blockers: [],
    price: {
        currency: 'EUR',
        billingCycle: 'monthly',
        subtotalNet: 49,
        discountNet: 0,
        totalNet: 49,
        vatRate: 19,
        totalGross: 58.31,
    },
    tax: { basis: 'decided', kind: 'standard', rate: 19 },
    // 15 of the 30 days of the month charged before are left, at 30.00, and a
    // price reduction that counted for them too is owed again.
    dueNet: 34,
    dueGross: 40.46,
    proration: {
        basis: 'newPeriod',
        daysRemainingInPeriod: 15,
        daysInPeriod: 30,
        periodStart: '2026-11-20T12:00:00.000Z',
        periodEnd: '2026-12-20T12:00:00.000Z',
        periodStartDays: { until: '2026-11-19', from: '2026-11-20' },
        periodEndDays: { until: '2026-12-19', from: '2026-12-20' },
        currentPriceNet: 30,
        targetPriceNet: 49,
        prorataDeltaNet: 34,
        rawDeltaNet: 34,
        isFree: false,
        remainderNet: 15,
    },
    earlierContractNet: 2.5,
    cancellationNoticeDays: 30,
    paymentMethodRequired: false,
};

// What the tenant's account owes, which the banner reads to offer paying.
const TENANT_ACCESS_ACCOUNT = {
    balances: [{ currency: 'EUR', owed: 138, overdue: 138, credit: 0 }],
    directDebitCollectedOn: '2026-12-08',
};

// What the tenant keeps for obligations of its own, as the application answers
// it: one category named in German too, one in English alone.
const TENANT_KEEP: TenantKeepView = {
    keep: [
        { category: 'receipts', count: 1204, labels: { en: 'Receipts', de: 'Belege' } },
        { category: 'sales-contracts', count: 37, labels: { en: 'Sales contracts' } },
    ],
};

// The tenant's subscriber, as its master data stands — a business in Germany
// with a validated VAT number and nothing holding its next contract back.
const SUBSCRIBER_DETAILS = {
    id: 's-0001',
    customerNumber: 'K-10001',
    legalName: 'Northwind Ltd',
    addressLine1: 'Hafenstraße 1',
    addressLine2: null,
    postalCode: '20457',
    city: 'Hamburg',
    country: 'DE',
    invoiceEmail: 'invoices@northwind.example',
    business: true,
    vatId: 'DE123456789',
    vatIdValidated: true,
    taxNumber: null,
    migrated: false,
};

const TENANT_SUBSCRIBER = { subscriber: SUBSCRIBER_DETAILS, readiness: null };

// The record's head: a live link whose tenant the application no longer has —
// the warning only that state shows — and an earlier tenant it soft-deleted,
// with the way to its page.
const SUBSCRIBER_RECORD = {
    subscriber: SUBSCRIBER_DETAILS,
    readiness: null,
    tenants: [
        {
            tenantId: 't-0009',
            linkedAt: '2026-01-05T09:00:00.000Z',
            unlinkedAt: null,
            known: false,
            slug: null,
            name: null,
            deletedAt: null,
        },
        {
            tenantId: 't-0001',
            linkedAt: '2025-03-01T09:00:00.000Z',
            unlinkedAt: '2025-12-31T23:00:00.000Z',
            known: true,
            slug: 'northwind',
            name: 'Northwind Ltd',
            deletedAt: '2025-12-31T23:00:00.000Z',
        },
    ],
};

/**
 * The join of the record's subscriber into the earlier one, with each kind of
 * invoice written off: one owed again, one an earlier join kept — with what it
 * owes beside it, so both lines render —, and one this subscriber brings.
 */
const SUBSCRIBER_JOIN_PREVIEW = {
    from: { subscriber: SUBSCRIBER_DETAILS, tenants: SUBSCRIBER_RECORD.tenants.slice(0, 1) },
    into: {
        subscriber: {
            ...SUBSCRIBER_DETAILS,
            id: 's-0002',
            customerNumber: 'K-10002',
            legalName: 'Muster GmbH',
            city: 'Bremen',
        },
        tenants: SUBSCRIBER_RECORD.tenants.slice(1),
    },
    moving: { subscriber_tenants: 1, subscription_invoices: 2 },
    replaced: [{ field: 'city', previous: 'Bremen', next: 'Hamburg' }],
    corrected: null,
    vatIdCheck: 'kept',
    paymentMethodsOutOfUse: 1,
    paymentMethodsTakenOver: 1,
    writtenOff: [
        {
            invoiceId: 'inv-412',
            number: 'AHP-2026-000412',
            currency: 'EUR',
            amount: 59,
            on: '2026-12-10',
            stillOwed: 0,
            keptBefore: null,
        },
        {
            invoiceId: 'inv-413',
            number: 'AHP-2026-000413',
            currency: 'EUR',
            amount: 39,
            on: '2026-11-02',
            stillOwed: 20,
            keptBefore: {
                reason: 'Discharge granted, AG Köln',
                joinedAt: '2026-09-01T10:00:00.000Z',
            },
        },
    ],
    writtenOffMoving: [
        {
            invoiceId: 'inv-300',
            number: 'AHP-2025-000300',
            currency: 'EUR',
            amount: 12,
            on: '2025-05-01',
            stillOwed: 0,
            keptBefore: { reason: 'Waived as goodwill', joinedAt: '2026-06-01T08:00:00.000Z' },
        },
    ],
    digest: 'c'.repeat(64),
} satisfies AdminSubscriberJoinPreview;

/** The record of a subscriber whose only tenant is deleted, as a former customer's reads. */
const FORMER_CUSTOMER_RECORD = {
    ...SUBSCRIBER_RECORD,
    tenants: SUBSCRIBER_RECORD.tenants.filter((tenant) => tenant.unlinkedAt !== null),
};

/** What a reduction forgot of a subscriber with one card at one gateway account. */
const FORGOTTEN_BY_A_REDUCTION = {
    contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'],
    paymentMethods: 1,
    paymentMethodSetups: 0,
    notices: 2,
    gatewayCustomers: [{ gatewayAccount: 'main', count: 1 }],
} satisfies AdminSubscriberShrinkOf<'shrunk'>['forgotten'];

type AdminSubscriberShrinkOf<Kind extends AdminSubscriberShrink['status']['kind']> = Extract<
    AdminSubscriberShrink['status'],
    { kind: Kind }
>;

// What three subscribers still keep. The one of the record with a live tenant
// keeps everything and has no such section. A former customer kept by an
// invoice that owes and a payment that can still come back: every kind of
// claim an operator is asked about most. And one reduced, after a reduction
// that was abandoned when its tenant came back for a while: the state with
// its numbers, and both kinds of record.
const SUBSCRIBER_SHRINK_LIVE: AdminSubscriberShrink = { status: { kind: 'live' }, records: [] };
const SUBSCRIBER_SHRINK_HELD: AdminSubscriberShrink = {
    status: {
        kind: 'held',
        claims: [
            { kind: 'invoice-owed', number: 'AHP-2026-000124', owed: 119, currency: 'EUR' },
            { kind: 'payment-reversible', lastDay: '2027-01-31' },
        ],
    },
    records: [],
};
const SUBSCRIBER_SHRINK_FORGOTTEN: AdminSubscriberShrink = {
    status: {
        kind: 'shrunk',
        closedAt: '2027-02-01T00:15:00.000Z',
        forgotten: FORGOTTEN_BY_A_REDUCTION,
    },
    records: [
        {
            startedAt: '2027-02-01T00:15:00.000Z',
            closedAt: '2027-02-01T00:15:00.000Z',
            outcome: 'shrunk',
            abandonedBecause: null,
            forgotten: FORGOTTEN_BY_A_REDUCTION,
            attempts: 0,
            lastFailure: null,
        },
        {
            startedAt: '2026-06-01T00:15:00.000Z',
            closedAt: '2026-06-01T00:30:00.000Z',
            outcome: 'abandoned',
            abandonedBecause: 'tenant-linked',
            forgotten: {
                contact: [],
                paymentMethods: 0,
                paymentMethodSetups: 0,
                notices: 0,
                gatewayCustomers: [],
            },
            attempts: 1,
            lastFailure: null,
        },
    ],
};

/**
 * Every route the record of a former customer asks: its commercial record as
 * the first subscriber's with the payments given, no deletion left to show, and
 * what it still keeps.
 */
const formerCustomerRoutes = (
    id: string,
    shrink: AdminSubscriberShrink,
    payments: Pick<typeof TENANT_PAYMENTS, 'invoices'>,
): [string, unknown][] => [
    [`/api/admin/subscribers/${id}`, FORMER_CUSTOMER_RECORD],
    [`/api/admin/subscribers/${id}/charges`, TENANT_ACCOUNT],
    [`/api/admin/subscribers/${id}/payments`, payments],
    [`/api/admin/subscribers/${id}/contracts`, SUBSCRIBER_CONTRACTS],
    [`/api/admin/subscribers/${id}/deletions`, { deletions: [] }],
    [`/api/admin/subscribers/${id}/shrink`, shrink],
];

/** The subscriber's commercial record as a deletion counts it, with `invoices` as given. */
const commercialRecord = (invoices: number) => ({
    subscriber: 1,
    contracts: 2,
    charges: 26,
    invoices,
    payments: 13,
    credits: 1,
});

// The deletions of the record's two tenants, in the order the server gives
// them. The live one the application no longer has, halted after a store took
// an invoice along — the part that fell is marked — with a reminder that
// reached nobody, one not delivered, nothing to keep and no download: every
// empty part of a record. Then Northwind, deleted, with everything a closed
// deletion records.
const SUBSCRIBER_DELETIONS: AdminSubscriberDeletions = {
    deletions: [
        {
            tenantId: 't-0009',
            status: {
                kind: 'halted',
                deletesOn: '2026-01-15',
                heldBy: [
                    { reason: 'commercial-record-lost', store: 'notes-data', lost: ['invoices'] },
                ],
            },
            record: {
                exportOfferedFrom: '2025-12-15T09:00:00.000Z',
                exportBlockedBySuspension: true,
                announcedOn: null,
                keep: [],
                stores: [
                    {
                        store: 'files',
                        position: 0,
                        countedAt: '2026-01-14T23:15:00.000Z',
                        counts: [{ category: 'documents', count: 1204 }],
                        erasedAt: '2026-01-14T23:38:00.000Z',
                    },
                    {
                        store: 'notes-data',
                        position: 1,
                        countedAt: '2026-01-14T23:15:00.000Z',
                        counts: [
                            { category: 'notes', count: 3812 },
                            { category: 'users', count: 7 },
                        ],
                        erasedAt: '2026-01-14T23:41:00.000Z',
                    },
                ],
                commercialBefore: commercialRecord(14),
                commercialAfter: commercialRecord(13),
                startedAt: '2026-01-14T23:15:00.000Z',
                closedAt: null,
                attempts: 0,
                lastFailure: null,
                byOperator: null,
                heldPastDay: null,
                resumptions: [],
                reminders: [
                    {
                        daysBefore: 30,
                        createdAt: '2025-12-16T08:00:00.000Z',
                        deliveredAt: '2025-12-16T08:01:00.000Z',
                        recipientCount: 0,
                        channel: 'email',
                    },
                    {
                        daysBefore: 7,
                        createdAt: '2026-01-08T08:00:00.000Z',
                        deliveredAt: null,
                        recipientCount: null,
                        channel: null,
                    },
                ],
                downloads: [],
            },
        },
        {
            tenantId: 't-0001',
            status: {
                kind: 'deleted',
                deletesOn: '2026-01-01',
                closedAt: '2025-12-31T23:41:00.000Z',
            },
            record: {
                exportOfferedFrom: '2025-11-30T23:00:00.000Z',
                exportBlockedBySuspension: false,
                announcedOn: '2025-11-12',
                keep: [
                    {
                        category: 'receipts',
                        count: 412,
                        labels: { en: 'Receipts', de: 'Belege' },
                    },
                    {
                        category: 'sales-contracts',
                        count: 37,
                        labels: { en: 'Sales contracts', de: 'Kaufverträge' },
                    },
                ],
                stores: [
                    {
                        store: 'files',
                        position: 0,
                        countedAt: '2025-12-31T23:15:00.000Z',
                        counts: [{ category: 'documents', count: 1204 }],
                        erasedAt: '2025-12-31T23:38:00.000Z',
                    },
                    {
                        store: 'notes-data',
                        position: 1,
                        countedAt: '2025-12-31T23:15:00.000Z',
                        counts: [
                            { category: 'notes', count: 3812 },
                            { category: 'users', count: 7 },
                            { category: 'audit-entries', count: 210 },
                        ],
                        erasedAt: '2025-12-31T23:41:00.000Z',
                    },
                ],
                commercialBefore: commercialRecord(14),
                commercialAfter: commercialRecord(14),
                startedAt: '2025-12-31T23:15:00.000Z',
                closedAt: '2025-12-31T23:41:00.000Z',
                attempts: 1,
                lastFailure: {
                    step: 'erase',
                    store: 'files',
                    code: 'ECONNRESET',
                    at: '2025-12-31T23:20:00.000Z',
                },
                byOperator: null,
                heldPastDay: null,
                resumptions: [],
                reminders: [
                    {
                        daysBefore: 30,
                        createdAt: '2025-12-02T08:00:00.000Z',
                        deliveredAt: '2025-12-02T08:01:00.000Z',
                        recipientCount: 2,
                        channel: 'email',
                    },
                    {
                        daysBefore: 7,
                        createdAt: '2025-12-25T08:00:00.000Z',
                        deliveredAt: '2025-12-25T08:01:00.000Z',
                        recipientCount: 2,
                        channel: 'email',
                    },
                ],
                downloads: [
                    { at: '2025-12-03T09:15:00.000Z', size: 48_213_000, by: 'tenant-admin' },
                ],
            },
        },
    ],
};

// The deletions of a subscriber whose tenants' deletions were moved by hand.
// The one the application no longer has, deleted early by the operator on an
// authority's order, halted and resumed twice — once accepting a lost invoice,
// once whole again — and halted since by a payment that fell: the record's
// course, a column of what was accepted, and the command that resumes it. Then
// Northwind, held past its day by its pilot and a suspension and deleted by
// the operator after it.
const SUBSCRIBER_DELETION_COURSE: AdminSubscriberDeletions = {
    deletions: [
        {
            tenantId: 't-0009',
            status: {
                kind: 'halted',
                deletesOn: '2026-01-15',
                heldBy: [
                    { reason: 'commercial-record-lost', store: 'notes-data', lost: ['payments'] },
                ],
            },
            record: {
                exportOfferedFrom: '2025-12-15T09:00:00.000Z',
                exportBlockedBySuspension: false,
                announcedOn: '2025-12-16',
                keep: [],
                stores: [
                    {
                        store: 'files',
                        position: 0,
                        countedAt: '2026-01-05T10:15:00.000Z',
                        counts: [{ category: 'documents', count: 1204 }],
                        erasedAt: '2026-01-05T10:38:00.000Z',
                    },
                    {
                        store: 'notes-data',
                        position: 1,
                        countedAt: '2026-01-05T10:15:00.000Z',
                        counts: [{ category: 'notes', count: 3812 }],
                        erasedAt: '2026-01-09T10:41:00.000Z',
                    },
                ],
                commercialBefore: commercialRecord(14),
                commercialAfter: { ...commercialRecord(13), payments: 12 },
                startedAt: '2026-01-05T10:12:00.000Z',
                closedAt: null,
                attempts: 0,
                lastFailure: null,
                byOperator: {
                    category: 'authority-order',
                    reason: 'Order of the regulator, file 2026-114.',
                    confirmedAt: '2026-01-05T10:12:00.000Z',
                    confirmedDays: daysOn('2026-01-05'),
                },
                heldPastDay: null,
                resumptions: [
                    {
                        at: '2026-01-07T09:30:00.000Z',
                        atDays: daysOn('2026-01-07'),
                        lossAccepted: {
                            reason: 'The invoice was archived by hand before the deletion.',
                            counts: commercialRecord(13),
                        },
                    },
                    {
                        at: '2026-01-09T09:30:00.000Z',
                        atDays: daysOn('2026-01-09'),
                        lossAccepted: null,
                    },
                ],
                reminders: [],
                downloads: [],
            },
        },
        {
            tenantId: 't-0001',
            status: {
                kind: 'deleted',
                deletesOn: '2026-01-01',
                closedAt: '2026-01-12T10:41:00.000Z',
            },
            record: {
                exportOfferedFrom: '2025-11-30T23:00:00.000Z',
                exportBlockedBySuspension: true,
                announcedOn: '2025-11-12',
                keep: [],
                stores: [
                    {
                        store: 'files',
                        position: 0,
                        countedAt: '2026-01-12T10:15:00.000Z',
                        counts: [{ category: 'documents', count: 88 }],
                        erasedAt: '2026-01-12T10:38:00.000Z',
                    },
                ],
                commercialBefore: commercialRecord(4),
                commercialAfter: commercialRecord(4),
                startedAt: '2026-01-12T10:02:00.000Z',
                closedAt: '2026-01-12T10:41:00.000Z',
                attempts: 0,
                lastFailure: null,
                byOperator: {
                    category: 'due',
                    reason: 'The pilot ended without a contract.',
                    confirmedAt: '2026-01-12T10:02:00.000Z',
                    confirmedDays: daysOn('2026-01-12'),
                },
                heldPastDay: {
                    from: '2026-01-01T00:15:00.000Z',
                    fromDays: daysOn('2026-01-01'),
                    by: ['pilot', 'suspended'],
                },
                resumptions: [],
                reminders: [],
                downloads: [],
            },
        },
    ],
};

// One subscriber live for a tenant, one whose tenant is gone, one the
// application no longer knows the live tenant of: each way the tenant column
// reads.
const SUBSCRIBER_ROWS = {
    subscribers: [
        {
            id: 's-0003',
            customerNumber: 'K-10003',
            legalName: 'Contoso SARL',
            vatId: null,
            city: 'Lyon',
            country: 'FR',
            liveTenant: { id: 't-0003', slug: null, name: null },
        },
        {
            id: 's-0002',
            customerNumber: 'K-10002',
            legalName: 'Muster GmbH',
            vatId: 'DE987654321',
            city: 'Berlin',
            country: 'DE',
            liveTenant: null,
        },
        {
            id: 's-0001',
            customerNumber: 'K-10001',
            legalName: 'Northwind Ltd',
            vatId: 'DE123456789',
            city: 'Hamburg',
            country: 'DE',
            liveTenant: { id: 't-0001', slug: 'northwind', name: 'Northwind Ltd' },
        },
    ],
    next: 's-0001',
};

const accountCharge = (id: string, overrides: Record<string, unknown>) => ({
    id,
    subscriberId: 's-0001',
    tenantId: 't-0001',
    subscriptionId: 'sub-0001',
    contractId: 'k-0001',
    contractLineItemId: `l-${id}`,
    origin: 'renewal',
    source: 'plan',
    sourceRef: 'sub-0001',
    periodStart: '2026-02-01T00:00:00.000Z',
    periodEnd: '2026-03-01T00:00:00.000Z',
    currency: 'EUR',
    amountNet: 99,
    bookedAt: '2026-02-01T00:00:00.000Z',
    createdAt: '2026-02-01T00:00:00.000Z',
    ...overrides,
});

// A plan, an add-on and a discount in one period, and the short first period
// of the add-on before it: every kind of line the section distinguishes, and a
// negative amount.
const TENANT_ACCOUNT = {
    holder: { id: 's-0001', customerNumber: 'K-10001', legalName: 'Northwind Ltd' },
    entries: [
        { charge: accountCharge('ch-4', {}), title: 'Pro' },
        {
            charge: accountCharge('ch-3', { source: 'bundle', amountNet: 10 }),
            title: 'Archive',
        },
        {
            charge: accountCharge('ch-2', { source: 'discount', amountNet: -19.8 }),
            title: 'WELCOME20 · 20 %',
        },
        {
            charge: accountCharge('ch-1', {
                origin: 'bundleBooking',
                source: 'bundle',
                amountNet: 3.55,
                periodStart: '2026-01-21T00:00:00.000Z',
                periodEnd: '2026-02-01T00:00:00.000Z',
                bookedAt: '2026-01-21T00:00:00.000Z',
            }),
            title: 'Archive',
        },
    ],
};

const tenantInvoice = (number: string, overrides: Partial<AdminSubscriberInvoice> = {}) => ({
    id: `inv-${number.slice(-3)}`,
    number,
    issuedAt: '2026-02-01T05:15:00.000Z',
    dueDate: '2026-02-15',
    totalGross: 117.81,
    currency: 'EUR',
    owed: 0,
    writeOffs: [],
    paymentLinks: [],
    paymentPages: [],
    correction: null,
    cancelledBy: null,
    documentArchived: true,
    ...overrides,
});

const CANCELLED_INVOICE = {
    invoiceId: 'inv-123',
    number: 'AHP-2026-000123',
    issueDate: '2026-02-01',
};

// Every relation an invoice of the list can stand in — a replacement, its
// cancellation invoice, one of its own still open, and the one cancelled —, so
// the relation column and the cancel action are measured where each appears.
const TENANT_PAYMENTS = {
    invoices: [
        tenantInvoice('AHP-2026-000141', {
            issuedAt: '2026-03-20T09:00:00.000Z',
            dueDate: '2026-04-03',
            correction: { kind: 'replacement', of: CANCELLED_INVOICE },
        }),
        tenantInvoice('AHP-2026-000140', {
            issuedAt: '2026-03-20T09:00:00.000Z',
            dueDate: '2026-03-20',
            correction: { kind: 'cancellation', of: CANCELLED_INVOICE },
        }),
        tenantInvoice('AHP-2026-000124', {
            issuedAt: '2026-03-01T05:15:00.000Z',
            dueDate: '2026-03-15',
            owed: 117.81,
        }),
        tenantInvoice('AHP-2026-000123', {
            cancelledBy: { invoiceId: 'inv-140', number: 'AHP-2026-000140' },
        }),
    ],
    openCases: [],
};

const paymentLink = (id: string, sentAt: string, usableThrough: string, delivered = true) => ({
    id,
    sentAt,
    usableThrough,
    delivered,
});

const paymentPage = (
    id: string,
    openedAt: string,
    overrides: Partial<AdminInvoicePaymentPage> = {},
): AdminInvoicePaymentPage => ({
    id,
    status: 'ENDED',
    amount: 117.81,
    currency: 'EUR',
    paymentMethodType: null,
    openedAt,
    payableUntil: null,
    resolvedAt: null,
    ...overrides,
});

// The same invoices once the customer left, two of them asked for by payment
// links: one paid that way, and one still open with more links than its row
// lists, one whose mail did not go out, and pages the gateway did not open, that
// ended and that can still be paid on.
const FORMER_CUSTOMER_PAYMENTS = {
    ...TENANT_PAYMENTS,
    invoices: TENANT_PAYMENTS.invoices.map((invoice) => {
        if (invoice.id === 'inv-141') {
            return {
                ...invoice,
                paymentLinks: [paymentLink('pl-1', '2026-01-02T09:00:00.000Z', '2026-01-16')],
                paymentPages: [
                    paymentPage('pp-1', '2026-01-03T09:00:00.000Z', {
                        status: 'PAID',
                        paymentMethodType: 'card',
                        resolvedAt: '2026-01-03T09:05:00.000Z',
                    }),
                ],
            };
        }
        if (invoice.id !== 'inv-124') return invoice;
        return {
            ...invoice,
            paymentLinks: [
                paymentLink('pl-2', '2026-01-02T09:00:00.000Z', '2026-01-16'),
                paymentLink('pl-3', '2026-01-06T09:00:00.000Z', '2026-01-20'),
                paymentLink('pl-4', '2026-01-12T09:00:00.000Z', '2026-01-26', false),
                paymentLink('pl-5', '2026-01-12T09:10:00.000Z', '2026-01-26'),
            ],
            paymentPages: [
                paymentPage('pp-2', '2026-01-02T10:00:00.000Z', {
                    status: 'FAILED',
                    resolvedAt: '2026-01-02T10:00:20.000Z',
                }),
                paymentPage('pp-3', '2026-01-06T10:00:00.000Z', {
                    payableUntil: '2026-01-07T10:00:00.000Z',
                    resolvedAt: '2026-01-07T10:01:00.000Z',
                }),
                paymentPage('pp-4', '2026-01-15T10:00:00.000Z', {
                    status: 'OPEN',
                    payableUntil: '2026-01-16T10:00:00.000Z',
                }),
            ],
        };
    }),
};

// The invoice the cancellation opens on, read with its lines: a plan and an
// add-on the operator may correct, and a discount that offers no choice, so
// both kinds of line are measured.
const invoiceLine = (position: number, title: string, amountNet: number, source: string) => ({
    position,
    title,
    origin: 'renewal',
    source,
    periodFrom: '2026-03-01',
    periodUntil: '2026-03-31',
    amountNet,
    taxRate: 19,
    correctedPosition: null,
    correctsPosition: null,
    standsAt: amountNet,
    correctable: amountNet > 0,
});

const UNCHANGED_CONTRACT: AdminContractChange = {
    concluded: false,
    plan: null,
    bundlesAdded: [],
    bundlesRemoved: [],
    frozenAnew: false,
    priceChanged: false,
    cancelled: false,
};

const contractRow = (
    id: string,
    overrides: Partial<AdminSubscriberContract>,
): AdminSubscriberContract => ({
    id,
    tenantId: 't-0001',
    status: 'superseded',
    concludedAt: '2025-01-01T09:00:00.000Z',
    effectiveFrom: '2025-01-01T00:00:00.000Z',
    effectiveUntil: null,
    firstDay: '2025-01-01',
    lastDay: null,
    neverInForce: false,
    billingCycle: 'monthly',
    currency: 'EUR',
    totalGross: 58.31,
    termsVersion: '2025-01',
    cancellationNoticeDays: 14,
    plan: { key: 'BASIC', title: 'Basic' },
    bundles: [],
    minimumTermUntil: null,
    change: { ...UNCHANGED_CONTRACT, concluded: true },
    confirmation: {
        state: 'not-due',
        archivedAt: null,
        deliveredAt: null,
        deliveredTo: null,
        testOperation: null,
    },
    ...overrides,
});

// One contract per state the timeline names: the tenant the application no
// longer has with a contract running, and Northwind's two — concluded, then
// upgraded with an add-on and cancelled.
const SUBSCRIBER_CONTRACTS: AdminSubscriberContracts = {
    contracts: [
        contractRow('c-0003', {
            tenantId: 't-0009',
            status: 'active',
            concludedAt: '2026-01-01T09:00:00.000Z',
            effectiveFrom: '2026-01-01T00:00:00.000Z',
            firstDay: '2026-01-01',
            totalGross: 106.81,
            termsVersion: '2026-01',
            plan: { key: 'PRO', title: 'Pro' },
            bundles: [{ key: 'STORAGE', title: 'Storage' }],
            minimumTermUntil: '2027-01-01T00:00:00.000Z',
            confirmation: {
                state: 'sent',
                archivedAt: '2026-01-01T09:15:00.000Z',
                deliveredAt: '2026-01-01T09:30:00.000Z',
                deliveredTo: 'invoices@northwind.example',
                testOperation: false,
            },
        }),
        contractRow('c-0002', {
            status: 'terminated',
            concludedAt: '2025-07-01T09:00:00.000Z',
            effectiveFrom: '2025-07-01T00:00:00.000Z',
            effectiveUntil: '2025-12-31T23:00:00.000Z',
            firstDay: '2025-07-01',
            lastDay: '2025-12-31',
            totalGross: 106.81,
            plan: { key: 'PRO', title: 'Pro' },
            bundles: [{ key: 'STORAGE', title: 'Storage' }],
            change: {
                ...UNCHANGED_CONTRACT,
                plan: 'upgraded',
                bundlesAdded: [{ key: 'STORAGE', title: 'Storage' }],
                cancelled: true,
            },
            confirmation: {
                state: 'awaiting-mail',
                archivedAt: '2025-07-01T09:15:00.000Z',
                deliveredAt: null,
                deliveredTo: null,
                testOperation: false,
            },
        }),
        contractRow('c-0001', {
            effectiveUntil: '2025-06-30T22:00:00.000Z',
            lastDay: '2025-06-30',
        }),
    ],
};

// The running contract opened: its plan removed from the catalogue since, an
// add-on still in it, a discount, an invoice, and a confirmation that no longer
// matches its checksum — the warning renders only there.
const SUBSCRIBER_CONTRACT_DOSSIER: AdminSubscriberContractDossier = {
    contract: SUBSCRIBER_CONTRACTS.contracts[0],
    agreedAt: '2026-01-01T09:00:00.000Z',
    originalOfferId: 'offer-0007',
    originalPlanVersionId: 'pv-pro-2',
    originalBundleVersionIds: ['bv-storage-1'],
    partiesMigrated: false,
    subtotalNet: 99,
    discountNet: 9,
    totalNet: 90,
    lines: [
        {
            id: 'l-plan',
            kind: 'plan',
            key: 'PRO',
            versionId: 'pv-pro-2',
            title: 'Pro',
            description: 'For teams that export and integrate.',
            quantity: 1,
            unit: null,
            priceNet: 89,
            priceGross: 105.91,
            taxRate: 19,
            taxAmount: 16.91,
            billingCycle: 'monthly',
            currency: 'EUR',
            minimumTermUntil: '2027-01-01T00:00:00.000Z',
            pricedFrom: null,
            features: ['export', 'api-access'],
            quotas: { users: 25 },
            source: 'removed',
        },
        {
            id: 'l-storage',
            kind: 'bundle',
            key: 'STORAGE',
            versionId: 'bv-storage-1',
            title: 'Storage',
            description: null,
            quantity: 1,
            unit: null,
            priceNet: 10,
            priceGross: 11.9,
            taxRate: 19,
            taxAmount: 1.9,
            billingCycle: 'monthly',
            currency: 'EUR',
            minimumTermUntil: null,
            pricedFrom: null,
            features: [],
            quotas: { storageGb: 50 },
            source: 'in-catalog',
        },
        {
            id: 'l-welcome',
            kind: 'discount',
            key: 'WELCOME',
            versionId: null,
            title: 'Welcome',
            description: null,
            quantity: 1,
            unit: null,
            priceNet: -9,
            priceGross: -10.71,
            taxRate: 19,
            taxAmount: -1.71,
            billingCycle: 'monthly',
            currency: 'EUR',
            minimumTermUntil: null,
            pricedFrom: null,
            features: [],
            quotas: {},
            source: null,
        },
    ],
    invoices: [
        {
            id: 'inv-124',
            number: 'AHP-2026-000124',
            issueDate: '2026-02-01',
            currency: 'EUR',
            totalGross: 106.81,
            testOperation: false,
        },
    ],
    integrity: 'mismatch',
};

// The register's months: each kind of row it lists — an invoice cancelled
// later, its cancellation invoice with negative amounts and the replacement,
// one whose document is still awaited — and sums that hold two rates, an
// invoice under the reverse charge and a month without invoices.
const INVOICE_REGISTER_ROW = {
    tenantId: 't-0001',
    currency: 'EUR',
    subscriber: { id: 's-0001', customerNumber: 'K-10001', legalName: 'Northwind Ltd' },
    documentArchived: true,
    correction: null,
    cancelledBy: null,
    writeOffs: [],
};
const CANCELLED_IN_THE_REGISTER = {
    invoiceId: 'inv-124',
    number: 'AHP-2026-000124',
    issueDate: '2026-02-01',
};
const INVOICE_REGISTER = {
    from: '2026-01',
    until: '2026-02',
    invoices: [
        {
            ...INVOICE_REGISTER_ROW,
            id: 'inv-124',
            number: 'AHP-2026-000124',
            issueDate: '2026-02-01',
            totalNet: 89.75,
            totalTax: 17.06,
            totalGross: 106.81,
            cancelledBy: { invoiceId: 'inv-140', number: 'AHP-2026-000140' },
        },
        {
            ...INVOICE_REGISTER_ROW,
            id: 'inv-125',
            number: 'AHP-2026-000125',
            issueDate: '2026-02-01',
            subscriber: { id: 's-0003', customerNumber: 'K-10003', legalName: 'Contoso SARL' },
            totalNet: 49,
            totalTax: 0,
            totalGross: 49,
            documentArchived: false,
        },
        {
            ...INVOICE_REGISTER_ROW,
            id: 'inv-140',
            number: 'AHP-2026-000140',
            issueDate: '2026-02-20',
            totalNet: -89.75,
            totalTax: -17.06,
            totalGross: -106.81,
            correction: { kind: 'cancellation', of: CANCELLED_IN_THE_REGISTER },
        },
        {
            ...INVOICE_REGISTER_ROW,
            id: 'inv-141',
            number: 'AHP-2026-000141',
            issueDate: '2026-02-20',
            totalNet: 79.75,
            totalTax: 15.15,
            totalGross: 94.9,
            correction: { kind: 'replacement', of: CANCELLED_IN_THE_REGISTER },
        },
    ],
    next: 'inv-141',
};
const INVOICE_REGISTER_TOTALS = {
    from: '2026-01',
    until: '2026-02',
    months: [
        { month: '2026-01', totals: [] },
        {
            month: '2026-02',
            totals: [
                { currency: 'EUR', kind: 'standard', rate: 7, net: 10, tax: 0.7, gross: 10.7 },
                {
                    currency: 'EUR',
                    kind: 'standard',
                    rate: 19,
                    net: 69.75,
                    tax: 14.45,
                    gross: 84.2,
                },
                { currency: 'EUR', kind: 'reverse-charge', rate: 0, net: 49, tax: 0, gross: 49 },
            ],
        },
    ],
    range: [
        { currency: 'EUR', kind: 'standard', rate: 7, net: 10, tax: 0.7, gross: 10.7 },
        { currency: 'EUR', kind: 'standard', rate: 19, net: 69.75, tax: 14.45, gross: 84.2 },
        { currency: 'EUR', kind: 'reverse-charge', rate: 0, net: 49, tax: 0, gross: 49 },
    ],
};

// The open items: an invoice overdue by direct debit whose collection
// failed, one not due yet paid by transfer, a credit still owed, and totals
// per currency with what is overdue apart; a further page of invoices follows,
// so its button renders.
const OPEN_INVOICE = {
    issueDate: '2026-02-01',
    currency: 'EUR',
    tenantId: 't-0001',
    subscriber: { id: 's-0001', customerNumber: 'K-10001', legalName: 'Northwind Ltd' },
};
const OPEN_INVOICES = {
    today: '2026-02-27',
    overdueOnly: false,
    invoices: [
        {
            ...OPEN_INVOICE,
            id: 'inv-131',
            number: 'AHP-2026-000131',
            dueDate: '2026-02-15',
            daysOverdue: 12,
            totalGross: 106.81,
            owed: 96.81,
            payment: { type: 'sepa_debit', last4: '3000' },
            lastAttempt: {
                status: 'FAILED',
                submittedAt: '2026-02-15T06:00:00.000Z',
                failureReason: 'insufficient-funds',
            },
        },
        {
            ...OPEN_INVOICE,
            id: 'inv-132',
            number: 'AHP-2026-000132',
            dueDate: '2026-03-01',
            daysOverdue: 0,
            totalGross: 49,
            owed: 49,
            subscriber: { id: 's-0003', customerNumber: 'K-10003', legalName: 'Contoso SARL' },
            payment: null,
            lastAttempt: null,
        },
    ],
    next: 'inv-132',
};
const OPEN_CREDITS = {
    credits: [
        {
            id: 'cr-1',
            currency: 'EUR',
            amount: 30,
            open: 20,
            origin: 'payment',
            createdAt: '2026-02-02T09:00:00.000Z',
            subscriber: { id: 's-0002', customerNumber: 'K-10002', legalName: 'Muster GmbH' },
            tenantId: 't-0002',
        },
    ],
    next: null,
    timeZone: 'Europe/Berlin',
};
const OPEN_ITEM_TOTALS = {
    today: '2026-02-27',
    invoices: [{ currency: 'EUR', owed: 145.81, overdue: 96.81 }],
    credits: [{ currency: 'EUR', open: 20 }],
};

// The contract register with a contract of each kind it lists: one in force
// with an add-on, one ended for a tenant the application no longer has, one
// scheduled, one never in force, and one of a tenant the application
// soft-deleted; a further page follows, so its button renders.
const REGISTER_CONTRACT = {
    subscriber: { id: 's-0001', customerNumber: 'K-10001', legalName: 'Northwind Ltd' },
    tenant: { id: 't-0001', known: true, name: 'Northwind', slug: 'northwind', deletedAt: null },
    plan: { key: 'PRO', title: 'Pro' },
    bundles: [],
    lastDay: null,
    billingCycle: 'monthly',
    currency: 'EUR',
    totalGross: 117.81,
};
const CONTRACT_REGISTER = {
    today: '2026-02-27',
    state: 'all',
    day: '2026-02-27',
    contracts: [
        {
            ...REGISTER_CONTRACT,
            id: 'c-0005',
            firstDay: '2026-04-01',
            standing: 'scheduled',
        },
        {
            ...REGISTER_CONTRACT,
            id: 'c-0004',
            firstDay: '2026-03-15',
            standing: 'never-in-force',
        },
        {
            ...REGISTER_CONTRACT,
            id: 'c-0003',
            bundles: [{ key: 'PLUS', title: 'Plus' }],
            firstDay: '2026-01-01',
            standing: 'in-force',
        },
        {
            ...REGISTER_CONTRACT,
            id: 'c-0002',
            subscriber: { id: 's-0002', customerNumber: 'K-10002', legalName: 'Fabrikam Inc.' },
            tenant: {
                id: 't-0002',
                known: true,
                name: 'Fabrikam',
                slug: 'fabrikam',
                deletedAt: '2026-02-01T00:00:00.000Z',
            },
            firstDay: '2025-07-01',
            lastDay: '2026-01-31',
            standing: 'ended',
            billingCycle: 'yearly',
            totalGross: 1178.1,
        },
        {
            ...REGISTER_CONTRACT,
            id: 'c-0001',
            subscriber: { id: 's-0003', customerNumber: 'K-10003', legalName: 'Contoso GmbH' },
            tenant: { id: 't-0099', known: false, name: null, slug: null, deletedAt: null },
            plan: null,
            firstDay: '2025-01-01',
            lastDay: '2025-06-30',
            standing: 'ended',
        },
    ],
    next: 'c-0001',
};

const INVOICE_TO_CANCEL = {
    id: 'inv-124',
    number: 'AHP-2026-000124',
    issuedAt: '2026-03-01T05:15:00.000Z',
    dueDate: '2026-03-15',
    currency: 'EUR',
    totalNet: 99,
    totalTax: 18.81,
    totalGross: 117.81,
    lines: [
        invoiceLine(1, 'Pro', 99, 'plan'),
        invoiceLine(2, 'Plus', 9.9, 'bundle'),
        invoiceLine(3, 'WELCOME20', -9.9, 'discount'),
    ],
};

const EMAIL_ROW = {
    id: 'e-1',
    fromEmail: 'noreply@fixture.test',
    toEmail: 'admin@fixture.test',
    subject: 'Welcome',
    status: 'SENT',
    sentAt: '2026-01-14T10:00:00.000Z',
    createdAt: '2026-01-14T09:59:00.000Z',
};

const EMAIL_HISTORY = { rows: [EMAIL_ROW], total: 1 };
const EMAIL_DETAIL = { ...EMAIL_ROW, bodyHtml: '<p>Hello</p>' };

const EMAIL_PROVIDERS = [
    {
        id: 'prov-1',
        name: 'Fixture SMTP',
        smtpHost: 'smtp.fixture.test',
        smtpPort: 587,
        smtpUser: 'noreply@fixture.test',
        encryption: 'STARTTLS',
        fromEmail: 'noreply@fixture.test',
        fromName: 'Fixture',
        isDefault: true,
        // `active`, not `isActive` — the tenant spelling leaves the pill
        // reading "inactive" and every SMTP column empty.
        active: true,
    },
];

/** The applied configuration, recorded, with one change nobody has seen yet. */
const APPLIED_SETTINGS = {
    source: '/srv/app/config/saas.yaml',
    fingerprint: 'sha256-3f1a9c0e7b2d4e6f8a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d9e1f3a5b7c9d1e3f',
    settings: {
        app: { name: 'NotesApp', label: 'NotesApp Cockpit' },
        currency: 'EUR',
        vatRate: 19,
        tenantBilling: {
            cancellationNoticeDays: { monthly: 14, yearly: 90 },
            selfServiceBlockedPlans: { asTarget: ['ENTERPRISE'], asSource: [] },
        },
        marketing: { availableLocales: ['en', 'de'] },
    },
    recorded: true,
    appliedAt: '2026-01-15T09:00:00.000Z',
    changes: [
        {
            id: 'change-1',
            noticedAt: '2026-01-15T09:00:00.000Z',
            source: '/srv/app/config/saas.yaml',
            differences: [
                { path: 'tenantBilling.cancellationNoticeDays.monthly', before: 0, after: 14 },
                { path: 'tenantBilling.cancellationNoticeDays.yearly', before: 0, after: 90 },
            ],
            acknowledgedAt: null,
            acknowledgedBy: null,
        },
        {
            id: 'change-0',
            noticedAt: '2026-01-10T08:00:00.000Z',
            source: '/srv/app/config/saas.yaml',
            differences: [{ path: 'vatRate', before: 20, after: 19 }],
            acknowledgedAt: '2026-01-10T09:30:00.000Z',
            acknowledgedBy: 'web:ops@example.com:s-1',
        },
    ],
};

/**
 * Maintenance windows: one locked, with its message and its announced end, and
 * two before it — one that ended and one called off — so the banner, the facts,
 * the unlock action and every pill tone of the table are on the screen.
 */
const LOCKED_WINDOW = {
    id: 'window-3',
    status: 'locked',
    startsAt: '2026-01-15T21:00:00.000Z',
    endsAt: '2026-01-15T22:00:00.000Z',
    message: 'Upgrade to 2.3 — the invoice screen gains a PDF preview.',
    createdAt: '2026-01-13T09:00:00.000Z',
    createdBy: 'web:ops@example.com:s-1',
    lockedAt: '2026-01-15T21:03:00.000Z',
    lockedBy: 'cli:ops@example.com:deploy-runner',
    endedAt: null,
    endedBy: null,
    overrun: false,
    lapsed: false,
};
const MAINTENANCE_OVERVIEW = {
    open: LOCKED_WINDOW,
    recent: [
        LOCKED_WINDOW,
        {
            ...LOCKED_WINDOW,
            id: 'window-2',
            status: 'ended',
            startsAt: '2026-01-08T21:00:00.000Z',
            endsAt: '2026-01-08T21:30:00.000Z',
            lockedAt: '2026-01-08T21:01:00.000Z',
            endedAt: '2026-01-08T21:24:00.000Z',
            endedBy: 'cli:ops@example.com:deploy-runner',
        },
        {
            ...LOCKED_WINDOW,
            id: 'window-1',
            status: 'cancelled',
            startsAt: '2026-01-02T21:00:00.000Z',
            endsAt: '2026-01-02T22:00:00.000Z',
            lockedAt: null,
            lockedBy: null,
            endedAt: '2026-01-02T10:00:00.000Z',
            endedBy: 'web:ops@example.com:s-1',
        },
    ],
    takesEffectWithinSeconds: 5,
};

/**
 * A withdrawal taking its feature away, and an older one lifted, both dated far
 * enough back that where each stands does not move with the day the suite runs.
 */
const FEATURE_WITHDRAWALS = [
    {
        id: 'fw-2',
        featureKey: 'audit',
        featureLabel: 'Audit log',
        reason: 'The archive service the audit log is kept in has been switched off.',
        effectiveFrom: '2026-01-10T00:00:00.000Z',
        liftedFrom: null,
        reductions: [{ kind: 'plan', key: 'pro', billingCycle: 'MONTHLY', amountNet: 5 }],
        announcedAt: '2026-01-08T09:00:00.000Z',
        announcedBy: 'web:ops@example.com:s-1',
        liftedAt: null,
        liftedBy: null,
        progress: { reached: 12, told: 11, endedAtOnce: 2 },
    },
    {
        id: 'fw-1',
        featureKey: 'sso',
        featureLabel: 'Single sign-on',
        reason: 'The identity provider changed its terms.',
        effectiveFrom: '2025-11-01T00:00:00.000Z',
        liftedFrom: '2025-12-01T00:00:00.000Z',
        reductions: [],
        announcedAt: '2025-10-28T09:00:00.000Z',
        announcedBy: 'web:ops@example.com:s-1',
        liftedAt: '2025-11-20T09:00:00.000Z',
        liftedBy: 'web:ops@example.com:s-1',
        progress: { reached: 4, told: 4, endedAtOnce: 0 },
    },
];

/**
 * A feature taken away from the subscription for a reason outside the
 * platform: the plan reduced, the add-on that also grants it not, both ending
 * at once open — and the registry marking the feature for the matrix.
 */
const TENANT_WITHDRAWN_REASON =
    'The archive service the audit log is kept in has been switched off.';
const TENANT_WITHDRAWAL: TenantFeatureWithdrawalAsRead = {
    withdrawalId: 'fw-2',
    featureKey: 'audit',
    featureLabel: 'Audit log',
    reason: TENANT_WITHDRAWN_REASON,
    effectiveFrom: '2026-01-10T00:00:00.000Z',
    liftedFrom: null,
    inEffect: true,
    lines: [
        {
            line: 'plan',
            key: 'PRO',
            label: 'Pro',
            subscriptionBundleId: null,
            billingCycle: 'MONTHLY',
            reductionNet: 5,
            reduced: true,
            fromChange: null,
        },
        {
            line: 'bundle',
            key: 'ANALYTICS',
            label: 'Analytics',
            subscriptionBundleId: 'sb-1',
            billingCycle: 'MONTHLY',
            reductionNet: null,
            reduced: true,
            fromChange: null,
        },
    ],
    specialTerms: false,
    endable: { subscription: true, subscriptionBundleIds: ['sb-1'] },
};
const TENANT_WITHDRAWN = {
    withdrawals: [withWithdrawalDays(TENANT_WITHDRAWAL, FIXTURE_ZONE)],
    registry: {
        audit: {
            label: 'Audit log',
            description: 'Every change, who made it and when.',
            icon: 'history',
            withdrawn: [
                withDays(
                    {
                        reason: TENANT_WITHDRAWN_REASON,
                        effectiveFrom: TENANT_WITHDRAWAL.effectiveFrom,
                        liftedFrom: null,
                    },
                    FEATURE_WITHDRAWAL_MOMENTS,
                    FIXTURE_ZONE,
                ),
            ],
        },
        export: { label: 'Export', description: 'Download every note.', icon: 'download' },
    },
};

/** Routing table. Matched EXACTLY — see `respondTo` for why. */
/** The tenant billing routes under `prefix`, for one subscription and the offer it is made. */
function tenantRoutes(
    prefix: string,
    usage: UsageSnapshotShape,
    offer: VersionOfferWithDays | null,
    withdrawn: { withdrawals: readonly unknown[]; registry: unknown } = {
        withdrawals: [],
        registry: { features: {}, quotas: {} },
    },
): ReadonlyArray<readonly [string, unknown]> {
    return [
        [`${prefix}/usage`, usage],
        [`${prefix}/subscription-bundles`, TENANT_BUNDLES],
        [`${prefix}/plans`, TENANT_CATALOG_PLANS],
        [`${prefix}/feature-registry`, withdrawn.registry],
        [`${prefix}/feature-withdrawals`, withdrawn.withdrawals],
        [`${prefix}/bundles`, TENANT_CATALOG_BUNDLES],
        // Prices resolved for the tenant's plan. The public catalogue above cannot
        // answer this — it has no plan to resolve an override against — so the
        // section asks separately and overlays what comes back. Matching the
        // catalogue's own figures here keeps the baseline's wording; the case where
        // they differ is a component test, not a screenshot.
        [`${prefix}/subscription-bundles/prices`, TENANT_RESOLVED_BUNDLE_PRICES],
        // The payment method card, shown as a user holding the billing permission
        // sees it. A direct debit rather than a card, so the mandate line renders.
        [
            `${prefix}/payment-method`,
            {
                paymentMethod: {
                    type: 'sepa_debit',
                    brand: null,
                    last4: '3000',
                    expiryMonth: null,
                    expiryYear: null,
                    country: 'DE',
                    mandateReference: 'MANDATE-1001',
                    confirmedAt: '2026-01-10T09:00:00.000Z',
                },
            },
        ],
        [`${prefix}/version-offer`, { offer }],
    ];
}

const ROUTES: ReadonlyArray<readonly [string, unknown]> = [
    ['/api/admin/boot', BOOT],
    ['/api/admin/manifest', FIXTURE_MANIFEST],
    ['/api/admin/tenants', TENANTS],
    ['/api/admin/users', USER_ROWS],
    ['/api/admin/audit', AUDIT_ROWS],
    ['/api/admin/subscriptions', SUBSCRIPTION_ROWS],
    ['/api/admin/settings', APPLIED_SETTINGS],
    ['/api/admin/maintenance', MAINTENANCE_OVERVIEW],
    ['/api/admin/feature-withdrawals', FEATURE_WITHDRAWALS],
    // The full snapshot, not an empty stand-in. It used to be one, because the
    // pages that render a scan were handed `FIXTURE_DISCOVERY` as a prop and
    // nothing read this route for its contents. They fetch it now: an empty
    // snapshot leaves `BundlesPage` with no feature pills at all, and the
    // baseline recorded exactly that.
    ['/api/admin/discovery', FIXTURE_DISCOVERY],
    ['/api/admin/catalog/plans/tenant-counts', {}],
    ['/api/admin/catalog/plans/pl-1/versions', FIXTURE_PLAN_VERSIONS],
    ['/api/admin/catalog/bundles/b-1/versions', FIXTURE_BUNDLE_VERSIONS],
    // `{ bundle, versions }`, not a bare row: PlansPage reads
    // `body.bundle.bundleKey` to build its bundle cards.
    [
        '/api/admin/catalog/bundles/b-1',
        { bundle: FIXTURE_BUNDLES[0], versions: FIXTURE_BUNDLE_VERSIONS },
    ],
    ['/api/admin/catalog/features', FIXTURE_CATALOG_FEATURES],
    ['/api/admin/catalog/quotas', FIXTURE_CATALOG_QUOTAS],
    ['/api/admin/catalog/plans', FIXTURE_PLANS],
    ['/api/admin/catalog/bundles', FIXTURE_BUNDLES],
    ['/api/admin/catalog/entries', []],
    ['/api/admin/catalog/marketing-projections', FIXTURE_MARKETING_PROJECTIONS],
    ['/api/admin/catalog/marketing-settings', { activeLocales: ['en', 'de'] }],
    // Deliberately empty, and registered so that stays a decision rather than
    // an accident: it contributes no surface the token migration touches.
    ['/api/admin/catalog/promotions', []],
    ['/api/admin/catalog/capabilities', FIXTURE_CATALOG_CAPABILITIES],
    ['/api/admin/promo-codes', PROMO_ROWS],
    ['/api/admin/promo-codes/WELCOME20', PROMO_DETAIL],
    ['/api/admin/tenants/northwind', TENANT_DETAIL],
    ['/api/admin/tenants/northwind/subscriber', TENANT_SUBSCRIBER],
    ['/api/admin/tenants/northwind/deletion', TENANT_DELETION_HALTED],
    // Three tenants the operator deletes by hand, each a slug of its own so
    // that Northwind's page keeps showing its deletion without the action.
    ...tenantDeletedByHandRoutes(
        ['t-0002', 'contoso', 'Contoso Ltd'],
        CONTOSO_DELETION,
        CONTOSO_PREVIEW,
    ),
    ...tenantDeletedByHandRoutes(
        ['t-0003', 'fabrikam', 'Fabrikam Inc'],
        FABRIKAM_DELETION,
        FABRIKAM_PREVIEW,
    ),
    ...tenantDeletedByHandRoutes(
        ['t-0004', 'tailspin', 'Tailspin Toys'],
        TAILSPIN_DELETION,
        TAILSPIN_PREVIEW,
    ),
    // Two tenants with a change of plan that was not made: refused, and never tried.
    ...tenantWithAChangeNotMadeRoutes(['t-0005', 'adatum', 'Adatum Corp'], CHANGE_REFUSED),
    ...tenantWithAChangeNotMadeRoutes(
        ['t-0006', 'proseware', 'Proseware Inc'],
        CHANGE_WITHOUT_AN_ATTEMPT,
    ),
    ['/api/admin/subscribers', SUBSCRIBER_ROWS],
    ['/api/admin/subscribers/s-0001', SUBSCRIBER_RECORD],
    ['/api/admin/subscribers/s-0001/charges', TENANT_ACCOUNT],
    ['/api/admin/subscribers/s-0001/payments', TENANT_PAYMENTS],
    ['/api/admin/subscribers/s-0001/contracts', SUBSCRIBER_CONTRACTS],
    ['/api/admin/subscribers/s-0001/contracts/c-0003', SUBSCRIBER_CONTRACT_DOSSIER],
    ['/api/admin/subscribers/s-0001/deletions', SUBSCRIBER_DELETIONS],
    ['/api/admin/subscribers/s-0001/shrink', SUBSCRIBER_SHRINK_LIVE],
    // A POST, answered as any request to its path is: the preview of a join.
    ['/api/admin/subscribers/s-0001/join/preview', SUBSCRIBER_JOIN_PREVIEW],
    // The record of a subscriber whose deletions were moved by hand: an id of
    // its own, so the case above keeps rendering deletions only runs began.
    ['/api/admin/subscribers/s-0004', SUBSCRIBER_RECORD],
    ['/api/admin/subscribers/s-0004/charges', TENANT_ACCOUNT],
    ['/api/admin/subscribers/s-0004/payments', TENANT_PAYMENTS],
    ['/api/admin/subscribers/s-0004/contracts', SUBSCRIBER_CONTRACTS],
    ['/api/admin/subscribers/s-0004/deletions', SUBSCRIBER_DELETION_COURSE],
    ['/api/admin/subscribers/s-0004/shrink', SUBSCRIBER_SHRINK_LIVE],
    ...formerCustomerRoutes('s-0002', SUBSCRIBER_SHRINK_HELD, FORMER_CUSTOMER_PAYMENTS),
    ...formerCustomerRoutes('s-0003', SUBSCRIBER_SHRINK_FORGOTTEN, TENANT_PAYMENTS),
    ['/api/admin/invoices/inv-124', INVOICE_TO_CANCEL],
    ['/api/admin/invoices', INVOICE_REGISTER],
    ['/api/admin/invoice-totals', INVOICE_REGISTER_TOTALS],
    ['/api/admin/open-items', OPEN_INVOICES],
    ['/api/admin/open-credits', OPEN_CREDITS],
    ['/api/admin/open-item-totals', OPEN_ITEM_TOTALS],
    ['/api/admin/contracts', CONTRACT_REGISTER],
    ['/api/admin/pilots', PILOT_ROWS],
    // The page loads both lists. Deliberately empty and registered as such: an
    // unregistered path is a named gap, and the review strip carries no surface
    // the token migration touches.
    ['/api/admin/pilots/review', []],
    ['/api/admin/platform-email/providers', EMAIL_PROVIDERS],
    ['/api/admin/platform-email/history', EMAIL_HISTORY],
    ['/api/admin/platform-email/history/e-1', EMAIL_DETAIL],
    ['/api/admin/setup/status', { needsSetup: false }],
    ['/api/admin/dashboard/tenants', { value: 42 }],
    ['/api/admin/dashboard/subscriptions', { value: 17, delta: 3 }],
    ['/api/admin/dashboard/last-scan', { value: 128, timestamp: '2026-01-15T09:00:00.000Z' }],
    // Tenant-facing. `apiPrefix` is the sub-path under the adapter's base, so
    // the fixture's cases pass `/api/billing` and these are the full paths.
    ...tenantRoutes('/api/billing', TENANT_USAGE, null),
    // A newer version of the plan, offered: a subscription of its own, so the
    // first case keeps rendering the section with nothing on offer.
    ...tenantRoutes('/api/offer-billing', TENANT_USAGE_WITH_AN_OFFER, TENANT_VERSION_OFFER),
    // The same offer as one that ends an add-on taken now: a prefix of its own,
    // so the case above keeps rendering the card with no add-on lines.
    ...tenantRoutes(
        '/api/offer-add-ons-billing',
        TENANT_USAGE_WITH_AN_OFFER,
        TENANT_VERSION_OFFER_ENDING_ADD_ONS,
    ),
    // A feature withdrawn from the subscription: a subscription of its own, so
    // the cases above keep rendering the section with nothing withdrawn.
    ...tenantRoutes('/api/withdrawn-billing', TENANT_USAGE, null, TENANT_WITHDRAWN),
    // The access banner's: the state, what the tenant keeps itself — nothing
    // named here, so this case renders the banner without that list — and the
    // account it reads to offer paying.
    ['/api/access-billing/access', TENANT_ACCESS_ENDED],
    ['/api/access-billing/access/keep', { keep: [] }],
    ['/api/access-billing/account', TENANT_ACCESS_ACCOUNT],
    // The same banner with what the tenant keeps itself: a prefix of its own,
    // so the case above keeps rendering it without the list.
    ['/api/keep-billing/access', TENANT_ACCESS_ENDED],
    ['/api/keep-billing/access/keep', TENANT_KEEP],
    ['/api/keep-billing/account', TENANT_ACCESS_ACCOUNT],
    // The banner of a tenant that can subscribe again: a prefix of its own, so
    // the cases above keep rendering it without that button.
    ['/api/return-billing/access', TENANT_ACCESS_RETURNABLE],
    ['/api/return-billing/access/keep', { keep: [] }],
    ['/api/return-billing/account', TENANT_ACCESS_ACCOUNT],
    ['/api/return-billing/plans', TENANT_CATALOG_PLANS],
    ['/api/return-billing/bundles', []],
    ['/api/return-billing/feature-registry', { features: {}, quotas: {} }],
    ['/api/return-billing/subscription/return/preview', TENANT_RETURN_TERMS],
    // The banner of a tenant whose deletion only the platform holds, with what
    // it keeps itself: a prefix of its own, so the cases above keep rendering
    // an end with its days.
    ['/api/held-billing/access', TENANT_ACCESS_HELD],
    ['/api/held-billing/access/keep', TENANT_KEEP],
];

/**
 * The answers that are not the body of a GET: a request with its method, the
 * status it is answered with, and the body. Apart from `ROUTES`, since a POST
 * to a path a GET also reads — the confirmation of a deletion — is a different
 * question, and a refusal is not answered with 200.
 */
const ANSWERS: ReadonlyArray<readonly [string, string, number, unknown]> = [
    ['POST', '/api/admin/tenants/fabrikam/deletion', 409, FABRIKAM_PREVIEW_CHANGED],
];

/**
 * Paths the fixture was asked for and does not have.
 *
 * The visual spec reads this and fails the case. Matching used to be
 * longest-PREFIX, which meant a nested route silently inherited its
 * collection's body: `/catalog/bundles/b-1` got the bundle *list*, so
 * `body.bundle.bundleKey` threw, the page swallowed it, and the baseline
 * recorded an empty card as if that were the design. Twice. Exact matching
 * turns that into a named gap instead of a plausible-looking snapshot.
 */
export const unmatchedRequests: string[] = [];

/** What the fixture answers a request with. */
export interface FixtureAnswer {
    status: number;
    body: unknown;
}

const OK = 200;

/** Returns the fixture's answer to a request. */
export function respondTo(url: string, method: string): FixtureAnswer {
    const path = url.split('?')[0].replace(/(?<!\/)\/+$/, '');
    for (const [answeredMethod, route, status, body] of ANSWERS) {
        if (method === answeredMethod && path === route) return { status, body };
    }
    for (const [route, body] of ROUTES) {
        if (path === route) return { status: OK, body };
    }

    if (!unmatchedRequests.includes(path)) unmatchedRequests.push(path);

    // An unmapped endpoint answers with an empty ARRAY, not a 404 and not a
    // paginated envelope: a 404 would make the baseline about the error banner,
    // and `{ items: [] }` is not iterable — several callers spread the body
    // directly. `[]` satisfies both, since `useApiList` accepts a bare array.
    return { status: OK, body: [] };
}
