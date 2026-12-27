// The admin manifest the platform contributes about itself.
//
// Split out of the module because it is the largest thing in it that is not
// composition: 120 lines deriving which standard pages exist from which
// options are on, plus the minimal config an app gets when it declares none.
//
// It belongs to the manifest rather than to the assembler — the assembler only
// needs to know that there is one.

import type { FactoryProvider } from '@nestjs/common';
import {
    CHANGES_NOT_MADE_CAPABILITY,
    INVOICE_CANCEL_CAPABILITY,
    INVOICE_PAYMENT_LINK_CAPABILITY,
    INVOICE_WRITE_OFF_CAPABILITY,
    CONTRACT_CONFIRMATIONS_CAPABILITY,
    INVOICE_DOCUMENT_CAPABILITY,
    RECONCILIATION_CLOSE_CAPABILITY,
    RECONCILIATION_READ_CAPABILITY,
    SUBSCRIBER_CREDIT_CAPABILITY,
    SUBSCRIBER_PAYMENTS_CAPABILITY,
    SUBSCRIBER_PAYOUT_CAPABILITY,
    SUBSCRIBER_ACCOUNT_CAPABILITY,
    SUBSCRIBER_ATTENTION_CAPABILITY,
    SUBSCRIBER_CORRECTION_CAPABILITY,
    SUBSCRIBER_JOIN_CAPABILITY,
    SUBSCRIBER_STANDING_CAPABILITY,
    TENANT_DELETE_NOW_CAPABILITY,
    TENANT_DELETION_CAPABILITY,
    BUNDLE_VERSION_RETIREMENT_CAPABILITY,
    SUBSCRIPTIONS_WITHOUT_CONTRACT_CAPABILITY,
    FEATURE_WITHDRAWAL_CAPABILITY,
    VERSION_RETIREMENT_CAPABILITY,
    type ManifestContribution,
    type PlanCatalogSettings,
} from '@saasicat/core';

import type { AdminManifestConfig } from '../../admin/admin-manifest.config.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../../billing/plan-catalog.module.js';
import type {
    SaaSiCatAdminResourcesOptions,
    SaaSiCatCatalogOptions,
    SaaSiCatPromoCodesOptions,
} from '../module-options.js';

/**
 * The subscription repository the platform's own plan resolver injects.
 *
 * `Symbol.for`, like every token that can be reached from more than one entry
 * point: the package is bundled into twelve of them, and a plain `Symbol()`
 * would be a different symbol per copy.
 */
export const PLATFORM_SUBSCRIPTION_REPOSITORY_TOKEN = Symbol.for(
    'saasicat/nest/PlatformSubscriptionRepository',
);
/** Marks the provider that registers the platform's own contribution. */
export const STANDARD_MANIFEST_REGISTRATION_TOKEN = Symbol.for(
    'saasicat/nest/StandardManifestRegistration',
);

export function buildStandardManifestContribution(
    catalog: SaaSiCatCatalogOptions | null,
    adminResources: SaaSiCatAdminResourcesOptions | true | null,
    promoCodes: SaaSiCatPromoCodesOptions | true | null,
    served: {
        subscriberAccounts: boolean;
        invoiceDocuments?: boolean;
        /** The write-off of what an invoice still owes, beside its cancellation. */
        invoiceWriteOffs?: boolean;
        /** Mailing a link to pay an invoice by, beside its write-off. */
        invoicePaymentLinks?: boolean;
        contractConfirmations?: boolean;
        subscriberCredits?: boolean;
        subscriberStanding?: boolean;
        subscriberAttention?: boolean;
        /** Which subscriptions of a list run without a contract. */
        subscriptionsWithoutContract?: boolean;
        /** Joining a returning customer's subscriber into the one it had, beside the record. */
        subscriberJoins?: boolean;
        /** Where a tenant's deletion stands, on its page and in its subscriber's record. */
        tenantDeletions?: boolean;
        versionRetirements: boolean;
        bundleVersionRetirements?: boolean;
        featureWithdrawals?: boolean;
    },
): ManifestContribution {
    // `settings.read` does not follow `includeSettingsController`: that flag
    // says who answers `GET /admin/settings`, not whether the page exists. An
    // app that passes `false` serves the route itself and keeps the entry.
    const capabilities: NonNullable<ManifestContribution['capabilities']> = {
        'discovery.read': true,
        'settings.read': true,
    };

    if (catalog && catalog.adminControllers !== false) {
        Object.assign(capabilities, {
            'plans.read': true,
            'plans.publish': true,
            'bundles.read': true,
            'bundles.write': true,
            'bundles.publish': true,
            'marketingProjections.read': true,
            'marketingProjections.write': true,
        });
    }

    const navigation: ManifestContribution['navigation'] = {};
    if (adminResources) {
        Object.assign(capabilities, {
            'tenants.read': true,
            'tenants.suspend': true,
            'tenants.reactivate': true,
            'users.read': true,
            'audit.read': true,
            'subscriptions.read': true,
        });
        navigation.standardPages = {
            subscriptions: {
                enabled: true,
                requiredCapability: 'subscriptions.read',
            },
        };
    }
    if (served.subscriberAccounts) capabilities[SUBSCRIBER_ACCOUNT_CAPABILITY] = true;
    if (served.invoiceDocuments) {
        // One composition serves the document's download and the invoice's
        // cancellation beside it.
        capabilities[INVOICE_DOCUMENT_CAPABILITY] = true;
        capabilities[INVOICE_CANCEL_CAPABILITY] = true;
    }
    if (served.invoiceWriteOffs) capabilities[INVOICE_WRITE_OFF_CAPABILITY] = true;
    if (served.invoicePaymentLinks) capabilities[INVOICE_PAYMENT_LINK_CAPABILITY] = true;
    // Beside them, the tenant's contracts with their confirmations.
    if (served.contractConfirmations) capabilities[CONTRACT_CONFIRMATIONS_CAPABILITY] = true;
    if (served.subscriberCredits) {
        // The same composition serves the credits with the payout beside
        // them, and the cases to reconcile with a tenant's invoices.
        capabilities[SUBSCRIBER_CREDIT_CAPABILITY] = true;
        capabilities[SUBSCRIBER_PAYOUT_CAPABILITY] = true;
        capabilities[SUBSCRIBER_PAYMENTS_CAPABILITY] = true;
        capabilities[RECONCILIATION_READ_CAPABILITY] = true;
        capabilities[RECONCILIATION_CLOSE_CAPABILITY] = true;
    }
    if (served.subscriberStanding) {
        // One module serves the view and the corrections beside it.
        capabilities[SUBSCRIBER_STANDING_CAPABILITY] = true;
        capabilities[SUBSCRIBER_CORRECTION_CAPABILITY] = true;
    }
    if (served.subscriberAttention) capabilities[SUBSCRIBER_ATTENTION_CAPABILITY] = true;
    if (served.subscriptionsWithoutContract) {
        capabilities[SUBSCRIPTIONS_WITHOUT_CONTRACT_CAPABILITY] = true;
    }
    if (served.subscriberJoins) capabilities[SUBSCRIBER_JOIN_CAPABILITY] = true;
    if (served.tenantDeletions) {
        // One module serves the view, the operator's own deletion beside it, and
        // which changes of the tenant's plan are due and not made.
        capabilities[TENANT_DELETION_CAPABILITY] = true;
        capabilities[TENANT_DELETE_NOW_CAPABILITY] = true;
        capabilities[CHANGES_NOT_MADE_CAPABILITY] = true;
    }
    if (served.versionRetirements) capabilities[VERSION_RETIREMENT_CAPABILITY] = true;
    if (served.bundleVersionRetirements) {
        capabilities[BUNDLE_VERSION_RETIREMENT_CAPABILITY] = true;
    }
    if (served.featureWithdrawals) capabilities[FEATURE_WITHDRAWAL_CAPABILITY] = true;
    if (promoCodes) {
        Object.assign(capabilities, {
            'promoCodes.read': true,
            'promoCodes.write': true,
            'promoCodes.delete': true,
        });
        navigation.standardPages = {
            ...navigation.standardPages,
            promoCodes: {
                enabled: true,
                requiredCapability: 'promoCodes.read',
            },
        };
    }

    return {
        capabilities,
        navigation: navigation.standardPages ? navigation : undefined,
    };
}

/** The state provider `EnforcementChainCheck` reads at bootstrap. */

export function buildMinimalManifestConfig(): Pick<FactoryProvider, 'useFactory' | 'inject'> {
    return {
        useFactory: (settings: PlanCatalogSettings): AdminManifestConfig => ({
            project: {
                // One name, from the one place an installation carries it.
                key: settings.app.name,
                displayName: settings.app.name,
                label: settings.app.label,
                icon: settings.app.icon,
                logoUrl: settings.app.logoUrl,
                environment: (process.env.NODE_ENV === 'production'
                    ? 'production'
                    : 'development') as 'production' | 'development',
                availableLocales: settings.marketing?.availableLocales,
                defaultLocale: settings.marketing?.availableLocales?.[0],
            },
            build: {
                platformPackageVersion: '0.0.0',
                appVersion: '0.0.0',
            },
        }),
        inject: [PLAN_CATALOG_SETTINGS_TOKEN],
    };
}
