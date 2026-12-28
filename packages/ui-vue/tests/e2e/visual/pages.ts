import type { Component } from 'vue';
import {
    CHANGES_NOT_MADE_CAPABILITY,
    INVOICE_PAYMENT_LINK_CAPABILITY,
    SUBSCRIBER_JOIN_CAPABILITY,
    TENANT_DELETE_NOW_CAPABILITY,
    TENANT_DELETION_CAPABILITY,
} from '@saasicat/core';

import type { HttpClient } from '../../../src/client/types.js';
import type {
    BillingCycleStr,
    PlanChangePreviewShape,
} from '../../../src/vue/use-tenant-billing.js';
import {
    FIXTURE_BOOKING_PREVIEW,
    FIXTURE_PLAN_CHANGE_CREDIT_OVER_THE_CHARGE,
    FIXTURE_PLAN_CHANGE_ENDING_ADD_ONS,
    FIXTURE_PLAN_CHANGE_PREVIEW,
    FIXTURE_TRIAL_ENDS_DAYS,
    TENANT_CATALOG_PLANS,
} from './fixture-data.js';
import {
    defaultTenantPlanSectionI18n,
    planChangeWizardI18n,
} from '@saasicat/ui-vue-tenant/default-i18n.js';

// The roster the baselines cover, and what each page needs to render its real
// chrome instead of an empty frame or an error banner.
//
// Data-driven on purpose: adding a page here is the only step needed to put it
// under the baseline, and the spec asserts the roster has not silently shrunk.

/** What the fixture can hand a page. */
export interface CaseContext {
    /**
     * The stubbed HttpClient from `main.ts`.
     *
     * Typed as the contract rather than as `unknown`: every page that takes an
     * `http` prop declares it as `HttpClient`, so an `unknown` here would be the
     * one value in a case that no page could ever accept.
     */
    http: HttpClient;
    adminBase: string;
}

/** A click on what a selector matches, or what is typed into the field it matches. */
export type RevealStep = string | { readonly fill: string; readonly with: string };

export interface VisualCase {
    /** URL key — `?page=<id>`. Also the snapshot file name. */
    id: string;
    load: () => Promise<{ default: Component }>;
    /**
     * Props for this page, with the component type erased.
     *
     * This is the shape the HARNESS reads — `main.ts` hands the result to `h()`
     * and knows nothing about which page it is mounting. The shape a case is
     * WRITTEN against is `TypedVisualCase` below, which checks the same function
     * against the page's own `defineProps`.
     *
     * Several composables still read `http` from an OPTION rather than from the
     * shell (`useSuperAdminHttp()`), so the fixture has to pass it explicitly or
     * the page falls back to a real `fetch()` and renders its error banner. That
     * is the prop-vs-shell split AP3 collapses; until then it is threaded here,
     * and the baseline covers the happy path rather than an error state.
     */
    props?: (ctx: CaseContext) => Record<string, unknown>;
    /**
     * What this case puts on the screen: a page, or a single overlay.
     *
     * The contrast sweep refuses a case that rendered nothing to judge, and
     * "nothing" is a different number for the two. A page is built from the
     * admin skeleton and carries a heading, a section and a table's worth of
     * strings; an overlay is a card with a title, a sentence and two buttons —
     * `mfa-prompt` has five, and the page floor rejected it as empty.
     *
     * Declared rather than derived, because the case's subject is only visible
     * inside its `load` closure. So the sweep checks the declaration instead of
     * trusting it: an `overlay` must render nothing into the app root, which is
     * what makes it an overlay. A page mislabelled here would lower its own
     * floor, and that assertion is what stops it.
     */
    kind?: 'page' | 'overlay';
    /**
     * CSS selectors to click before the styles are collected, in order, and
     * fields to type into on the way.
     *
     * Some surfaces only exist once something is opened — a bundle's version
     * controls and inline editor sit behind its row. Without a click the
     * baseline covers the collapsed card and nothing else, so a regression in
     * exactly the surfaces the case was added for leaves the snapshot
     * untouched. Some only once a form is sent: a refusal stands beside what
     * was confirmed, and its fields have to be filled for it to be sent.
     */
    revealBy?: readonly RevealStep[];
    /**
     * Selectors to hover, one at a time, each read on its own.
     *
     * A `:hover` rule is a screen nobody screenshots and no static check can
     * pair: 60 rules in this package move a background on hover, and the ones
     * that also move a foreground do it in a DIFFERENT rule. The marketing
     * chip's `<em>` sat at 2.92:1 in the dark theme for exactly that reason —
     * `:hover` moved the surface under it and its own colour stayed put.
     *
     * Only the contrast check reads this. The baselines deliberately do not: a
     * hovered snapshot would record one arbitrary pointer position as the
     * truth, which is the opposite of what a baseline is for.
     *
     * **Name the STATE, not the component.** The loop hovers `.first()` match,
     * so a selector that covers several states reads whichever the fixture
     * happens to render first and leaves the rest unhovered — the same
     * "the state exists but nothing reaches it" gap this field was added to
     * close. Write `.x.on` and `.x:not(.on)` rather than `.x`.
     */
    hoverBy?: readonly string[];
    /**
     * Capabilities this case's manifest announces beside the fixture's own.
     *
     * A capability turns on a section of a page — and a request for it — on
     * every case that renders that page. Announced here rather than in
     * `FIXTURE_MANIFEST`, a new section is measured by the case written for it
     * and leaves the baselines of every other case of the page as they were.
     */
    capabilities?: Readonly<Record<string, boolean>>;
    /**
     * The width of the window the case is measured in, where it is not the
     * project's own: for a layout that changes its form with the room it has.
     */
    width?: number;
}

/**
 * The props a component declares, read off the component itself.
 *
 * Vue puts the resolved prop set on the instance as `$props`, so the declared
 * props of an SFC are reachable from its constructor type without the component
 * having to export anything. The intersection Vue adds there — `VNodeProps`,
 * `AllowedComponentProps`, `ComponentCustomProps` — is what makes `key`, `ref`,
 * `class` and `style` legal on any case.
 *
 * Written out rather than imported: `vue-component-type-helpers` ships the same
 * one line, and it is not a dependency of this package.
 */
type PropsOf<T> = T extends new (...args: never[]) => { $props: infer P } ? NonNullable<P> : never;

/**
 * A case as it is WRITTEN — its props checked against the page it loads.
 *
 * `load()` is a dynamic import, so the component type is not knowable from the
 * `VisualCase` declaration; it only exists at the roster entry, where the import
 * is written. `visualCase()` captures it there as `T` and `PropsOf<T>` turns it
 * into the return type `props` has to satisfy.
 *
 * That is the whole point of the helper. Until it existed, `props` returned
 * `Record<string, unknown>`, which accepts anything: the `discovery` case shipped
 * for months missing six REQUIRED props (Vue warns and passes `undefined`, so
 * every review dialog and save button under that baseline was wired to nothing),
 * and handing a page an array of the wrong shape took it down at runtime while
 * `pnpm -r typecheck` stayed green.
 */
interface TypedVisualCase<T> extends Omit<VisualCase, 'load' | 'props'> {
    load: () => Promise<{ default: T }>;
    props?: (ctx: CaseContext) => PropsOf<T>;
}

/**
 * Declares one case, checked against the page it mounts.
 *
 * Inference runs in two passes, which is what makes this work: `load` takes no
 * parameters, so `T` is fixed from its return type in the first pass, and the
 * context-sensitive `props` is then checked against the `PropsOf<T>` that
 * produced.
 */
function visualCase<T extends Component>(entry: TypedVisualCase<T>): VisualCase {
    return entry;
}

/** What a page needs announced to show a tenant's deletion and to delete it by hand. */
const DELETE_NOW = {
    [TENANT_DELETION_CAPABILITY]: true,
    [TENANT_DELETE_NOW_CAPABILITY]: true,
};

/**
 * What `DiscoveryPage` gets handed on both of its cases.
 *
 * Written once: the two cases differ only in which tab they reveal, and the same
 * catalog in two places is the duplication rule's own example.
 */
/** The two locales the discovery page offers its translation panel for. */
const discoveryProps = () => ({ activeLocales: ['de', 'en'] });

/**
 * What the plan section gets on both of its cases: they differ only in the
 * prefix, which is where the fixture keeps a subscription with an offer apart
 * from one without.
 */
const tenantPlanProps = (http: HttpClient, apiPrefix: string) => ({
    http,
    apiPrefix,
    formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
    formatDate: (iso: string | Date) => String(iso).slice(0, 10),
    quotaLabel: (key: string) => key,
    featureLabel: (key: string) => key,
});

/** The rhythm the tenant of the wizard's cases is billed in. */
const MONTHLY: BillingCycleStr = 'MONTHLY';

/** The rhythm the package of the snapshot case was concluded in. */
const YEARLY: BillingCycleStr = 'YEARLY';

/**
 * What the plan-change wizard is handed on each of its cases: open, beside the
 * tenant's catalogue, with its preview answered by `preview`.
 */
function planChangeWizardProps(preview: PlanChangePreviewShape) {
    return {
        // Open from the start: the wizard is a dialog, so a closed one
        // renders nothing and the case would be a snapshot of an empty div.
        modelValue: true,
        // No `http` and no `apiPrefix`: this wizard declares neither. It
        // reaches the server through `previewPlanChange`/`changePlan`, so
        // both were landing on the root element as stray attributes.
        plans: TENANT_CATALOG_PLANS,
        // The flag that reads "your current plan" is an INVERSION of the
        // card — a foreground role painted as a surface. It needs this
        // prop to render at all, and it measured 1.48:1 in dark.
        currentPlanId: 'pl-1',
        currentPlanName: 'Pro',
        currentCycle: MONTHLY,
        currentStatus: 'TRIAL',
        trialEndsDays: FIXTURE_TRIAL_ENDS_DAYS,
        catalogQuotaKeys: ['users', 'storage', 'projects'],
        formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
        formatDate: (iso: string) => iso.slice(0, 10),
        quotaLabel: (key: string) => key,
        featureLabel: (key: string) => key,
        // The wizard is a controlled component: without these three it
        // renders, warns, and hands its buttons `undefined`. That is
        // defect L1's shape, which is why the spec now fails on a Vue
        // warning instead of snapshotting past one.
        previewPlanChange: async () => preview,
        changePlan: async () => {},
        i18n: planChangeWizardI18n(defaultTenantPlanSectionI18n('en')),
    };
}

/**
 * The wizard's preview step for an upgrade made now beside running add-ons:
 * the Enterprise tile chosen, then the step after it.
 */
const PLAN_CHANGE_PREVIEW_STEP = ['.sp-models .sp-model:nth-child(3)', '.sp-wizard__nav .sp-btn'];

export const VISUAL_CASES: readonly VisualCase[] = [
    visualCase({
        id: 'tenants',
        load: () => import('../../../src/pages/TenantsPage.vue'),
        props: () => ({
            options: {
                subtitle: 'All tenants on this installation',
                usageFields: [{ icon: 'person', field: 'users' }],
            },
        }),
    }),
    visualCase({
        id: 'audit',
        load: () => import('../../../src/pages/AuditPage.vue'),
        // `loadAudit` returns a plain array — the page owns paging itself.
    }),
    visualCase({
        id: 'subscriptions',
        load: () => import('../../../src/pages/SubscriptionsPage.vue'),
    }),
    visualCase({
        id: 'settings',
        load: () => import('../../../src/pages/SettingsPage.vue'),
        // Reads `/api/admin/settings` from the registry: the fixture answers a
        // recorded configuration with one unseen change, so the banner-free
        // state, the change card and the values table are all on the screen.
    }),
    visualCase({
        id: 'maintenance',
        load: () => import('../../../src/pages/MaintenancePage.vue'),
        // Reads `/api/admin/maintenance` from the registry: a locked window with
        // its message, and an ended and a cancelled one before it.
    }),
    visualCase({
        id: 'feature-withdrawals',
        load: () => import('./feature-withdrawals-case.js'),
        // Reads `/api/admin/feature-withdrawals` from the registry: one
        // withdrawal taking its feature away, which can be lifted, and an older
        // one lifted already.
    }),
    visualCase({
        id: 'dashboard',
        load: () => import('../../../src/pages/DashboardPage.vue'),
        // Nothing: the manifest comes from `SUPER_ADMIN_MANIFEST_KEY` and the
        // KPI reads from the registry, both installed by `main.ts`.
    }),
    visualCase({
        id: 'discovery',
        load: () => import('../../../src/pages/DiscoveryPage.vue'),
        // Fully prop-driven: this page receives data, it does not fetch.
        props: discoveryProps,
        // Opens the first feature card. `DiscoveryFeatureCard` moved to
        // `AdminAccordion` in 0.25.0 and no test had ever rendered one, open or
        // closed; the body behind this click is the master-data subtab with the
        // read-only capability list.
        revealBy: ['.sa-fc .sa-accordion__trigger'],
    }),
    visualCase({
        // The same page on its other tab, for the same reason `marketing-
        // catalog-admin` is its own case: `q-tab-panels` mounts one panel, so
        // one case can cover the feature cards or the quota cards, never both.
        // `DiscoveryQuotaCard` is the second of the two accordion migrations
        // and had no baseline at all.
        id: 'discovery-quotas',
        load: () => import('../../../src/pages/DiscoveryPage.vue'),
        props: discoveryProps,
        // Ordered: the tab mounts the quota list, the trigger opens the first
        // card. The quota card has no subtabs, so its body IS the shared
        // translation panel — the one surface the feature case cannot reach
        // without losing its capability list.
        revealBy: ['.sa-discovery__tabs .q-tab:nth-child(2)', '.sa-qc .sa-accordion__trigger'],
    }),
    visualCase({
        id: 'plans',
        load: () => import('../../../src/pages/PlansPage.vue'),
    }),
    visualCase({
        // The same page in its other mode. Nothing rendered the matrix until
        // its KPIs were moved into a section like the list's — the change was
        // to a surface no baseline covered, which is the state that makes a
        // green suite say nothing.
        id: 'plans-matrix',
        load: () => import('../../../src/pages/PlansPage.vue'),
        revealBy: ['header .q-btn[tabindex]:first-of-type'],
    }),
    // The list of plans in each of its forms, by the width of the window: a
    // table, a closer table, cards, and cards on a phone.
    ...[
        { id: 'plans-list', width: 1440 },
        { id: 'plans-list-compact', width: 1024 },
        { id: 'plans-list-cards', width: 768 },
        { id: 'plans-list-phone', width: 390 },
    ].map((form) => visualCase({ ...form, load: () => import('./plan-list-case.js') })),
    // The page of a plan: its versions in every state an operator meets, in the
    // table a wide window has room for, and as one block per version beside the
    // comparison on a laptop and on a phone.
    ...[
        { id: 'plan-versions', width: 1920 },
        { id: 'plan-versions-blocks', width: 1440 },
        { id: 'plan-versions-phone', width: 390 },
    ].map((form) => visualCase({ ...form, load: () => import('./plan-versions-case.js') })),
    // The editor of a plan's draft, with nothing open over it.
    visualCase({
        id: 'plan-draft',
        load: () => import('./plan-draft-case.js'),
    }),
    // A renamed feature, which only its long keys tell apart: on the plan's page,
    // and in the comparison the editor of the draft opens.
    visualCase({
        id: 'plan-renames',
        load: async () => ({ default: (await import('./plan-renames-case.js')).planPage }),
    }),
    visualCase({
        id: 'plan-draft-renames',
        load: async () => ({ default: (await import('./plan-renames-case.js')).draftEditor }),
        revealBy: ['.sa-page-head__actions .q-btn:first-child'],
    }),
    visualCase({
        id: 'login',
        load: () => import('../../../src/auth/SuperAdminLoginPage.vue'),
    }),
    visualCase({
        id: 'manifest-error',
        load: () => import('../../../src/pages/AdminManifestErrorPage.vue'),
        props: () => ({ errorMessage: 'Manifest endpoint responded with HTTP 500' }),
    }),
    visualCase({
        id: 'setup-wizard',
        load: () => import('../../../src/auth/SuperAdminSetupWizard.vue'),
    }),
    visualCase({
        id: 'users',
        load: () => import('../../../src/pages/UsersPage.vue'),
    }),
    visualCase({
        // The MFA prompt, which no case rendered until now. Its confirm button
        // painted Quasar's `amber-9` under black text and nothing measured it,
        // because a dialog nobody opens has no computed style to read. Every
        // reusable overlay that can be opened by a prop belongs here for the
        // same reason.
        id: 'mfa-prompt',
        kind: 'overlay',
        load: () => import('../../../src/ui/overlay/MfaPromptDialog.vue'),
        props: () => ({ modelValue: true }),
    }),
    // A password the server generated, as the pilots' and the users' pages hand
    // it over: whom it is for, the password and the button that copies it.
    visualCase({
        id: 'issued-password',
        kind: 'overlay',
        load: () => import('../../../src/internal/dialogs/IssuedPasswordDialog.vue'),
        props: () => ({
            title: 'Initial password generated',
            issued: {
                password: 'x0Ol1I-qB7_kZ9',
                tenant: 'northwind',
                email: 'owner@northwind.example',
            },
        }),
    }),
    // The form a pilot is created with. A password typed here is read off this
    // form and nowhere else, so its fields show letters as they are typed.
    visualCase({
        id: 'pilot-create',
        kind: 'overlay',
        load: () => import('../../../src/internal/dialogs/PilotCreateDialog.vue'),
        props: () => ({
            modelValue: true,
            planOptions: [{ value: 'PRO', label: 'Pro' }],
            requireMfa: false,
            submit: async () => ({ slug: 'northwind' }),
        }),
    }),
    visualCase({
        id: 'promo-codes',
        load: () => import('../../../src/pages/PromoCodesPage.vue'),
    }),
    // The same page with the form a promo code is set up in, its further
    // restrictions open.
    visualCase({
        id: 'promo-code-create',
        load: () => import('../../../src/pages/PromoCodesPage.vue'),
        props: () => ({ options: { enableCreate: true } }),
        revealBy: ['.sa-page-head button', '.sa-dialog .sa-accordion__trigger'],
    }),
    visualCase({
        id: 'pilots',
        load: () => import('../../../src/pages/PilotsPage.vue'),
    }),
    visualCase({
        id: 'tenant-detail',
        load: () => import('../../../src/pages/TenantDetailPage.vue'),
        props: () => ({ slug: 'northwind' }),
    }),
    // The same page where the operator reads where the tenant's deletion
    // stands: due, and halted for two reasons, each with what it names. A case
    // of its own, so the one above keeps rendering the page without the
    // section.
    visualCase({
        id: 'tenant-detail-deletion',
        load: () => import('../../../src/pages/TenantDetailPage.vue'),
        props: () => ({ slug: 'northwind' }),
        capabilities: { [TENANT_DELETION_CAPABILITY]: true },
    }),
    // The same page above everything else: a change of the plan that is due and
    // was not made, once with the reason its contract was refused for and once
    // without an attempt on record. The deletion below waits for either.
    ...(['adatum', 'proseware'] as const).map((slug) =>
        visualCase({
            id: `tenant-detail-change-${slug === 'adatum' ? 'refused' : 'never-tried'}`,
            load: () => import('../../../src/pages/TenantDetailPage.vue'),
            props: () => ({ slug }),
            capabilities: {
                [TENANT_DELETION_CAPABILITY]: true,
                [CHANGES_NOT_MADE_CAPABILITY]: true,
            },
        }),
    ),
    // The operator deletes a tenant by hand. Before its deletion day: every
    // fact the dialog states, with an export taken, and every kind of reason
    // but the day's own to choose from.
    visualCase({
        id: 'tenant-delete-early',
        load: () => import('../../../src/pages/TenantDetailPage.vue'),
        props: () => ({ slug: 'contoso' }),
        capabilities: DELETE_NOW,
        revealBy: ['.sa-tenant-deletion button:has-text("Delete early")'],
    }),
    // Past its day, where only the platform holds it: since when and by what,
    // and the day's own reason, the only one there is.
    visualCase({
        id: 'tenant-delete-held',
        load: () => import('../../../src/pages/TenantDetailPage.vue'),
        props: () => ({ slug: 'fabrikam' }),
        capabilities: DELETE_NOW,
        revealBy: ['.sa-tenant-deletion button:has-text("Delete now")'],
    }),
    // A tenant the operator cannot delete by hand after all: why, and no form.
    visualCase({
        id: 'tenant-delete-refused',
        load: () => import('../../../src/pages/TenantDetailPage.vue'),
        props: () => ({ slug: 'tailspin' }),
        capabilities: DELETE_NOW,
        revealBy: ['.sa-tenant-deletion button:has-text("Delete now")'],
    }),
    // The same deletion confirmed with the second factor and refused, since
    // what was shown has changed: the preview that stands now, with the
    // refusal beneath it. Every field has to be filled for it to be sent.
    visualCase({
        id: 'tenant-delete-changed',
        load: () => import('../../../src/pages/TenantDetailPage.vue'),
        props: () => ({ slug: 'fabrikam' }),
        capabilities: DELETE_NOW,
        revealBy: [
            '.sa-tenant-deletion button:has-text("Delete now")',
            { fill: '.sa-tenant-delete textarea', with: 'The pilot ended without a contract.' },
            { fill: '.sa-dialog__typed input', with: 'Fabrikam Inc' },
            '.sa-dialog__actions button:has-text("Delete the tenant")',
            { fill: '.mfa-card input', with: '123456' },
            '.mfa-card button:has-text("Confirm")',
        ],
    }),
    visualCase({
        id: 'subscribers',
        load: () => import('../../../src/pages/SubscribersPage.vue'),
    }),
    // The record with every section the fixture's capabilities serve, and an
    // earlier tenant the application no longer has — its warning renders only
    // there.
    visualCase({
        id: 'subscriber-record',
        load: () => import('../../../src/pages/SubscriberRecordPage.vue'),
        props: () => ({ subscriberId: 's-0001' }),
    }),
    // The record with the deletions of both its tenants: one halted after a
    // store took an invoice along, every empty part of its record said, and
    // one deleted, with everything a closed deletion records.
    visualCase({
        id: 'subscriber-record-deletions',
        load: () => import('../../../src/pages/SubscriberRecordPage.vue'),
        props: () => ({ subscriberId: 's-0001' }),
        capabilities: { [TENANT_DELETION_CAPABILITY]: true },
    }),
    // The record of a subscriber whose tenants' deletions were moved by hand:
    // who began each and when, what held one past its day, each resumption
    // with the loss it accepted as a column of its own, and the command that
    // resumes the deletion halted since.
    visualCase({
        id: 'subscriber-record-deletion-course',
        load: () => import('../../../src/pages/SubscriberRecordPage.vue'),
        props: () => ({ subscriberId: 's-0004' }),
        capabilities: { [TENANT_DELETION_CAPABILITY]: true },
    }),
    // What a former customer still keeps, and why: kept by an invoice that
    // owes and a payment that can still come back, with no reduction recorded;
    // and the payment links it was sent, each with what became of it.
    visualCase({
        id: 'subscriber-record-keeps',
        load: () => import('../../../src/pages/SubscriberRecordPage.vue'),
        props: () => ({ subscriberId: 's-0002' }),
        capabilities: {
            [TENANT_DELETION_CAPABILITY]: true,
            [INVOICE_PAYMENT_LINK_CAPABILITY]: true,
        },
    }),
    // A former customer reduced: what it lost, in numbers, and both kinds of
    // record — the reduction that closed and an earlier one abandoned.
    visualCase({
        id: 'subscriber-record-forgotten',
        load: () => import('../../../src/pages/SubscriberRecordPage.vue'),
        props: () => ({ subscriberId: 's-0003' }),
        capabilities: { [TENANT_DELETION_CAPABILITY]: true },
    }),
    // The cancellation's first step with an add-on owed in part and the
    // replacement's details opened: the dialog, the amount field and the
    // correction fields only exist once each is clicked.
    visualCase({
        id: 'subscriber-record-cancel-invoice',
        load: () => import('../../../src/pages/SubscriberRecordPage.vue'),
        props: () => ({ subscriberId: 's-0001' }),
        revealBy: [
            'button[aria-label="Cancel invoice AHP-2026-000124"]',
            '.sa-dialog .sa-invoice-cancel__lines > li:nth-child(2) .q-btn-toggle button:nth-child(3)',
            '.sa-dialog .sa-accordion__trigger',
        ],
    }),
    // The join opened on the earlier subscriber, with an invoice owed again
    // turned to "keep written off" so its reason field and the field's error
    // render: the dialog, the search's candidates, the preview and the field
    // only exist once each is opened.
    visualCase({
        id: 'subscriber-record-join',
        load: () => import('../../../src/pages/SubscriberRecordPage.vue'),
        props: () => ({ subscriberId: 's-0001' }),
        capabilities: { [SUBSCRIBER_JOIN_CAPABILITY]: true },
        revealBy: [
            'button:has-text("Belongs to an earlier subscriber")',
            { fill: '.sa-dialog .sa-field input', with: 'Muster' },
            '.sa-dialog button:has-text("K-10002 · Muster GmbH")',
            '.sa-dialog fieldset:first-of-type [role="radio"]:has-text("Keep written off")',
        ],
    }),
    // A contract opened, and its plan's line: the dossier, its lines and the
    // warning of a confirmation that no longer matches its checksum only exist
    // once each is clicked.
    visualCase({
        id: 'subscriber-record-contract',
        load: () => import('../../../src/pages/SubscriberRecordPage.vue'),
        props: () => ({ subscriberId: 's-0001' }),
        revealBy: [
            '.sa-subscriber-contracts__tenant .sa-accordion__trigger',
            '.sa-contract-lines .sa-accordion__trigger',
        ],
    }),
    // The register of every invoice with each kind of row it lists and sums
    // over two rates, a reverse charge and a month without invoices; a
    // further page follows, so its button renders.
    visualCase({
        id: 'invoices',
        load: () => import('../../../src/pages/InvoicesPage.vue'),
    }),
    // The open items with each kind of row they list, totals with what is
    // overdue apart, and a further page of invoices, so its button renders.
    visualCase({
        id: 'open-items',
        load: () => import('../../../src/pages/OpenItemsPage.vue'),
    }),
    // The contract register with a contract of each standing, a tenant gone and
    // one soft-deleted, and a further page, so its button renders.
    visualCase({
        id: 'contracts',
        load: () => import('../../../src/pages/ContractsPage.vue'),
    }),
    visualCase({
        id: 'promo-code-detail',
        load: () => import('../../../src/pages/PromoCodeDetailPage.vue'),
        props: () => ({ id: 'WELCOME20' }),
    }),
    visualCase({
        id: 'email-history',
        load: () => import('../../../src/pages/EmailHistoryPage.vue'),
        // Opens the detail dialog — `@row-click` on the table. Without it
        // `loadEmailDetail` never runs and the dialog, its preview frame and
        // its actions stay out of the snapshot.
        revealBy: ['tbody tr'],
    }),
    visualCase({
        id: 'platform-email',
        load: () => import('../../../src/pages/PlatformEmailPage.vue'),
    }),
    visualCase({
        id: 'marketing-catalog',
        load: () => import('../../../src/pages/MarketingCatalogPage.vue'),
        props: () => ({ availableLocales: ['en', 'de'] }),
    }),
    visualCase({
        // The same page on its other tab. Two cases rather than one with a
        // click, because the preview is what the page opens on and both halves
        // carry styles worth protecting — `MarketingCatalogAdmin` is only
        // mounted once the tab is selected, so a single case can cover one or
        // the other, never both.
        id: 'marketing-catalog-admin',
        load: () => import('../../../src/pages/MarketingCatalogPage.vue'),
        props: () => ({ availableLocales: ['en', 'de'] }),
        // Ordered: the tab mounts the admin view, the expand button mounts
        // its editors. Stopping after the tab left every editor guarded by
        // `expandedKey` unrendered — the surfaces this case exists for.
        revealBy: ['.sa-marketing-tab:nth-of-type(2)', '.sa-marketing-plan-cell'],
        // The chip whose `<em>` measured 2.92:1 in the dark theme — `:hover`
        // moved the surface to a 22 % accent tint and the `<em>` kept its own
        // colour. It is fixed; this is what stops it coming back.
        hoverBy: ['.sa-marketing-tf-chip'],
    }),
    visualCase({
        // The third tab, which has nothing to show without a promotion.
        id: 'marketing-promotions',
        load: () => import('./promotions-case.js'),
        revealBy: ['.mc-promo-list .sa-accordion__trigger'],
    }),
    visualCase({
        // 14 required props, ten of them functions — the page AP3 replaces.
        // Kept under baseline precisely because it is about to change the most.
        id: 'bundles',
        load: () => import('../../../src/pages/BundlesPage.vue'),
        // Opens the bundle so its version controls and inline editor render.
        revealBy: ['.sa-bd-card__head'],
        // The feature pill, which only exists at all since this case got a
        // discovery snapshot. `.bd-feature-pill:hover:not(:disabled)` moves its
        // background while the label and the key keep theirs.
        //
        // BOTH states, named separately, because the hover loop takes
        // `.first()` and the first pill is `notes.export` — the one the fixture
        // version selects. A bare `.bd-feature-pill` would therefore only ever
        // read the `.on` variant, and the unselected one carries a different
        // foreground and a different key colour. That is this PR's own subject
        // one level in: a state the fixture renders and the check cannot reach.
        hoverBy: ['.bd-feature-pill.on', '.bd-feature-pill:not(.on)'],
    }),
    // The two forms an add-on's prices are typed into. The case above opens a
    // version on sale, whose fields are locked; here a draft is edited, and a
    // new add-on is created, each with amounts of five digits.
    visualCase({
        id: 'add-on-draft',
        load: async () => ({ default: (await import('./add-on-forms-case.js')).draftForm }),
    }),
    visualCase({
        id: 'add-on-create',
        load: async () => ({ default: (await import('./add-on-forms-case.js')).createForm }),
    }),
    // ── Tenant-facing. These render in the CONSUMER's app, not in the admin
    // shell, and nothing in this suite reached them before. Three defects in a
    // single review round had exactly that as their root cause — a state no
    // fixture renders. Each case below is chosen for the branch that hid:
    // `currentPlanId` for the inverted "current plan" flag (1.48:1 in dark),
    // and a dialog for the teleported portal.
    visualCase({
        id: 'tenant-plan',
        load: () => import('@saasicat/ui-vue-tenant/TenantPlanSection.vue'),
        props: ({ http }) => tenantPlanProps(http, '/api/billing'),
    }),
    // The plan section with a newer version offered beside it: the comparison
    // table, the kind of offer and the switch — a card no other case renders.
    visualCase({
        id: 'tenant-plan-offer',
        load: () => import('@saasicat/ui-vue-tenant/TenantPlanSection.vue'),
        props: ({ http }) => tenantPlanProps(http, '/api/offer-billing'),
    }),
    // The offer card where taking the version ends an add-on beside the plan,
    // credited, while another, cancelled for later, runs on: the add-on lines
    // and the sum the card says before the version is taken.
    visualCase({
        id: 'tenant-plan-offer-add-ons',
        load: () => import('@saasicat/ui-vue-tenant/TenantPlanSection.vue'),
        props: ({ http }) => tenantPlanProps(http, '/api/offer-add-ons-billing'),
    }),
    // The plan section with a feature withdrawn: the notice beside the plan with
    // what each line is reduced by and the two ends at once, and the matrix
    // marking the feature rather than calling it not included.
    visualCase({
        id: 'tenant-plan-withdrawn',
        load: () => import('@saasicat/ui-vue-tenant/TenantPlanSection.vue'),
        props: ({ http }) => ({
            ...tenantPlanProps(http, '/api/withdrawn-billing'),
            showFeatureMatrix: true,
        }),
    }),
    // The banner above the application of a tenant held back: the state, each
    // reason with an ended subscription's days, and the two buttons a tenant's
    // administrator is offered. The two cases below render it with one thing more each.
    visualCase({
        id: 'tenant-access-banner',
        load: () => import('@saasicat/ui-vue-tenant/TenantAccessBanner.vue'),
        props: ({ http }) => ({
            http,
            apiPrefix: '/api/access-billing',
            formatDate: (iso: string) => String(iso).slice(0, 10),
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
        }),
    }),
    // The same banner with what the tenant keeps for obligations of its own,
    // which every user of the tenant reads.
    visualCase({
        id: 'tenant-access-banner-keep',
        load: () => import('@saasicat/ui-vue-tenant/TenantAccessBanner.vue'),
        props: ({ http }) => ({
            http,
            apiPrefix: '/api/keep-billing',
            formatDate: (iso: string) => String(iso).slice(0, 10),
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
        }),
    }),
    // The same banner where the tenant's administrator can subscribe again
    // before its deletion day, beside taking the export.
    visualCase({
        id: 'tenant-access-banner-return',
        load: () => import('@saasicat/ui-vue-tenant/TenantAccessBanner.vue'),
        props: ({ http }) => ({
            http,
            apiPrefix: '/api/return-billing',
            formatDate: (iso: string) => String(iso).slice(0, 10),
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
        }),
    }),
    // The same banner where only the platform holds the deletion: the end
    // with no day to read until or to be deleted on, and the export and
    // subscribing again still offered.
    visualCase({
        id: 'tenant-access-banner-held',
        load: () => import('@saasicat/ui-vue-tenant/TenantAccessBanner.vue'),
        props: ({ http }) => ({
            http,
            apiPrefix: '/api/held-billing',
            formatDate: (iso: string) => String(iso).slice(0, 10),
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
        }),
    }),
    // The way back opened, with a plan chosen: what it costs, from when, and
    // which deletion it lifts, above the button that agrees to it.
    visualCase({
        id: 'tenant-return',
        load: () => import('@saasicat/ui-vue-tenant/TenantAccessBanner.vue'),
        props: ({ http }) => ({
            http,
            apiPrefix: '/api/return-billing',
            formatDate: (iso: string) => String(iso).slice(0, 10),
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
        }),
        revealBy: ['.sp-access-banner__actions .sp-btn:last-child', '.sp-model:nth-child(2)'],
    }),
    // The booking of an add-on with every term it can state, open as the page
    // opens it once the preview is there.
    visualCase({
        id: 'tenant-booking-preview',
        load: () => import('@saasicat/ui-vue-tenant/tenant-plan-section/BundlePreviewDialog.vue'),
        props: () => ({
            modelValue: true,
            preview: FIXTURE_BOOKING_PREVIEW,
            loading: false,
            error: null,
            submitting: false,
            subscriptionStatus: 'ACTIVE',
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
            formatDate: (iso: string) => iso.slice(0, 10),
            featureLabel: (key: string) => key,
            planLabel: (key: string) => ({ PRO: 'Professional' })[key] ?? key,
            bundleLabel: (key: string) => ({ COMPLIANCE: 'Compliance' })[key] ?? key,
        }),
    }),
    // The package as it was concluded: named by the offer, by the application
    // and not at all, with every price it can state.
    visualCase({
        id: 'tenant-package-snapshot',
        load: () => import('@saasicat/ui-vue-tenant/PackageSnapshotPanel.vue'),
        props: () => ({
            snapshot: {
                planKey: 'PRO',
                billingCycle: YEARLY,
                lineItems: [
                    { kind: 'bundle', sourceVersionId: 'bv-1', titleSnapshot: 'Analytics' },
                ],
                bundleVersionIds: ['bv-1', 'bv-2', 'bv-3'],
                priceMonthlyNet: 49,
                priceYearlyNet: 490,
                priceTotalNet: 441,
                capturedAt: '2026-01-02T09:30:00.000Z',
            },
            capturedDays: { from: '2026-01-02', until: '2026-01-01' },
            planName: (key: string) => ({ PRO: 'Professional' })[key] ?? key,
            bundleName: (id: string) => ({ 'bv-2': 'Priority support' })[id],
            formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
            formatDate: (iso: string | Date) => String(iso).slice(0, 10),
        }),
    }),
    visualCase({
        id: 'tenant-bundles',
        load: () => import('@saasicat/ui-vue-tenant/MySubscriptionBundlesPage.vue'),
        props: ({ http }) => ({
            http,
            billingEndpoint: '/api',
            currentPlanKey: 'PRO',
            bundleLabels: {
                'bv-1': { bundleKey: 'ANALYTICS', label: 'Analytics' },
                'bv-2': { bundleKey: 'SUPPORT', label: 'Priority support' },
            },
        }),
    }),
    visualCase({
        id: 'tenant-plan-change',
        load: () => import('@saasicat/ui-vue-tenant/PlanChangeWizard.vue'),
        props: () => planChangeWizardProps(FIXTURE_PLAN_CHANGE_PREVIEW),
    }),
    // An upgrade made now that ends one add-on, credited, while another,
    // cancelled for later, runs on paid twice: the box of add-on lines and the
    // sum of what is left to pay, in the preview step.
    visualCase({
        id: 'tenant-plan-change-add-ons',
        load: () => import('@saasicat/ui-vue-tenant/PlanChangeWizard.vue'),
        props: () => ({
            ...planChangeWizardProps(FIXTURE_PLAN_CHANGE_ENDING_ADD_ONS),
            currentStatus: 'ACTIVE',
            trialEndsDays: null,
        }),
        revealBy: PLAN_CHANGE_PREVIEW_STEP,
    }),
    // A credit larger than the charge: nothing to pay today, and the rest
    // credited to the account — the other sentence the sum can say.
    visualCase({
        id: 'tenant-plan-change-credit-over',
        load: () => import('@saasicat/ui-vue-tenant/PlanChangeWizard.vue'),
        props: () => ({
            ...planChangeWizardProps(FIXTURE_PLAN_CHANGE_CREDIT_OVER_THE_CHARGE),
            currentStatus: 'ACTIVE',
            trialEndsDays: null,
        }),
        revealBy: PLAN_CHANGE_PREVIEW_STEP,
    }),
];

export const VISUAL_CASE_IDS = VISUAL_CASES.map((c) => c.id);
