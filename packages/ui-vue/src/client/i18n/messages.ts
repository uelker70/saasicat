// Aggregated platform catalog. `SaMessages` derives from the German reference
// structure of every namespace; the English variants are shape-checked in the
// namespace files via `defineMessages`.

import { mergeMessages, type PartialMessages } from './define.js';
import type { SaBuiltinLocale } from './locale.js';
import { auditMessages } from './messages/audit.js';
import { bundlesMessages } from './messages/bundles.js';
import { commonMessages } from './messages/common.js';
import { dashboardMessages } from './messages/dashboard.js';
import { discoveryMessages } from './messages/discovery.js';
import { emailMessages } from './messages/email.js';
import { errorsMessages } from './messages/errors.js';
import { featureWithdrawalsMessages } from './messages/feature-withdrawals.js';
import { maintenanceMessages } from './messages/maintenance.js';
import { marketingMessages } from './messages/marketing.js';
import { navMessages } from './messages/nav.js';
import { pilotsMessages } from './messages/pilots.js';
import { planDetailMessages } from './messages/plan-detail.js';
import { planEditorMessages } from './messages/plan-editor.js';
import { planVersionsMessages } from './messages/plan-versions.js';
import { plansMessages } from './messages/plans.js';
import { promosMessages } from './messages/promos.js';
import { reconciliationMessages } from './messages/reconciliation.js';
import { settingsMessages } from './messages/settings.js';
import { shellMessages } from './messages/shell.js';
import { tenantsMessages } from './messages/tenants.js';
import { subscribersMessages } from './messages/subscribers.js';
import { invoicesMessages } from './messages/invoices.js';
import { openItemsMessages } from './messages/open-items.js';
import { contractRegisterMessages } from './messages/contract-register.js';
import { usersMessages } from './messages/users.js';
import { versionDraftMessages } from './messages/version-draft.js';

/** Complete platform catalog for one locale, keyed by namespace. */
export type SaMessages = {
    readonly common: (typeof commonMessages)['de'];
    readonly errors: (typeof errorsMessages)['de'];
    readonly nav: (typeof navMessages)['de'];
    readonly shell: (typeof shellMessages)['de'];
    readonly dashboard: (typeof dashboardMessages)['de'];
    readonly tenants: (typeof tenantsMessages)['de'];
    readonly subscribers: (typeof subscribersMessages)['de'];
    readonly invoices: (typeof invoicesMessages)['de'];
    readonly openItems: (typeof openItemsMessages)['de'];
    readonly contractRegister: (typeof contractRegisterMessages)['de'];
    readonly users: (typeof usersMessages)['de'];
    readonly audit: (typeof auditMessages)['de'];
    readonly plans: (typeof plansMessages)['de'];
    readonly planDetail: (typeof planDetailMessages)['de'];
    readonly planEditor: (typeof planEditorMessages)['de'];
    readonly planVersions: (typeof planVersionsMessages)['de'];
    readonly bundles: (typeof bundlesMessages)['de'];
    readonly versionDraft: (typeof versionDraftMessages)['de'];
    readonly discovery: (typeof discoveryMessages)['de'];
    readonly marketing: (typeof marketingMessages)['de'];
    readonly promos: (typeof promosMessages)['de'];
    readonly pilots: (typeof pilotsMessages)['de'];
    readonly email: (typeof emailMessages)['de'];
    readonly settings: (typeof settingsMessages)['de'];
    readonly maintenance: (typeof maintenanceMessages)['de'];
    readonly featureWithdrawals: (typeof featureWithdrawalsMessages)['de'];
    readonly reconciliation: (typeof reconciliationMessages)['de'];
};

/** Shape of app-side string overrides (deep partial of the catalog). */
export type SaMessagesOverrides = PartialMessages<SaMessages>;

function catalogFor(locale: SaBuiltinLocale): SaMessages {
    return {
        common: commonMessages[locale],
        errors: errorsMessages[locale],
        nav: navMessages[locale],
        shell: shellMessages[locale],
        dashboard: dashboardMessages[locale],
        tenants: tenantsMessages[locale],
        subscribers: subscribersMessages[locale],
        invoices: invoicesMessages[locale],
        openItems: openItemsMessages[locale],
        contractRegister: contractRegisterMessages[locale],
        users: usersMessages[locale],
        audit: auditMessages[locale],
        plans: plansMessages[locale],
        planDetail: planDetailMessages[locale],
        planEditor: planEditorMessages[locale],
        planVersions: planVersionsMessages[locale],
        bundles: bundlesMessages[locale],
        versionDraft: versionDraftMessages[locale],
        discovery: discoveryMessages[locale],
        marketing: marketingMessages[locale],
        promos: promosMessages[locale],
        pilots: pilotsMessages[locale],
        email: emailMessages[locale],
        settings: settingsMessages[locale],
        maintenance: maintenanceMessages[locale],
        featureWithdrawals: featureWithdrawalsMessages[locale],
        reconciliation: reconciliationMessages[locale],
    };
}

/** Complete, immutable message catalogs per locale. */
export const SA_MESSAGES: Record<SaBuiltinLocale, SaMessages> = {
    de: catalogFor('de'),
    en: catalogFor('en'),
};

/**
 * Returns the platform catalog for `locale`, optionally overlaid with
 * app-side overrides.
 */
export function resolveMessages(
    locale: SaBuiltinLocale,
    overrides?: SaMessagesOverrides,
): SaMessages {
    if (!overrides) return SA_MESSAGES[locale];
    return mergeMessages(SA_MESSAGES[locale], overrides);
}
