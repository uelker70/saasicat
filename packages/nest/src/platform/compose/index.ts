// The feature composers, in the order they run.
//
// Ordered, not sorted: `composeTenantBilling` resolves the auth guards and the
// usage port that `composeSubscriptionBundles` reads, so it has to run first.
// That dependency used to be three `let`s in the middle of a 600-line
// procedure; here it is a list with a comment, and `SharedTenantBinding` is
// where the values live.
//
// Everything else is independent. A new feature is a file plus a line here.

import type { DynamicModule } from '@nestjs/common';

import { composeAdminResources } from './admin-resources.js';
import { composeCatalog } from './catalog.js';
import type { CompositionContext } from './context.js';
import { composeEntitlement } from './entitlement.js';
import { composeFeatureWithdrawal } from './feature-withdrawal.js';
import { composeMaintenance } from './maintenance.js';
import { composeTenantAccess } from './tenant-access.js';
import {
    composeAdminStats,
    composeCheckoutOffer,
    composeSetup,
    composeSubscriptionContract,
} from './optional-modules.js';
import { composePayments, composeTenantBillingDetails } from './payments.js';
import { composePromoCodes } from './promo-codes.js';
import { composeSubscriberAccount } from './subscriber-account.js';
import { composeSubscriberCredits } from './subscriber-credits.js';
import { composeInvoiceDocuments } from './invoice-documents.js';
import { composeSubscriberAdmin } from './subscriber-admin.js';
import { composeSubscriberJoins } from './subscriber-join.js';
import { composeSubscriptionsWithoutContract } from './subscriptions-without-contract.js';
import { composeSubscriptionBundles, composeTenantBilling } from './tenant-billing.js';
import { composeTenantDeletions } from './tenant-deletions.js';
import { composeVersionRetirement } from './version-retirement.js';

/** One feature's contribution: the modules it adds, or none. */
export type Composer = (ctx: CompositionContext) => DynamicModule[];

export const FEATURE_COMPOSERS: readonly Composer[] = [
    composeEntitlement,
    composeCatalog,
    composeAdminResources,
    composePromoCodes,
    // Global, and read by the tenant routes every module below mounts.
    composeTenantAccess,
    // Before the bundles — see the note above.
    composeTenantBilling,
    composeSubscriptionBundles,
    // Before payments and the subscriber's routes: both import the module it builds.
    composeSubscriberJoins,
    // After tenant billing too: its tenant routes share the guards.
    composePayments,
    // After payments, which mounts the billing details where a gateway is wired.
    composeTenantBillingDetails,
    composeSetup,
    composeAdminStats,
    composeCheckoutOffer,
    composeSubscriptionContract,
    // After the admin resources and tenant billing: it imports both.
    composeSubscriberAccount,
    // After tenant billing: it imports it.
    composeSubscriptionsWithoutContract,
    // After the admin resources and tenant billing: it imports both.
    composeTenantDeletions,
    // After the admin resources and tenant billing too: it imports tenant billing.
    composeInvoiceDocuments,
    // After the admin resources and tenant billing: it imports both.
    composeSubscriberCredits,
    // After the admin resources: it imports them.
    composeSubscriberAdmin,
    // After tenant billing: it imports it.
    composeVersionRetirement,
    // After tenant billing: it imports it.
    composeFeatureWithdrawal,
    composeMaintenance,
];

/** Every module the enabled features contribute, in composer order. */
export function composeFeatures(ctx: CompositionContext): DynamicModule[] {
    return FEATURE_COMPOSERS.flatMap((compose) => compose(ctx));
}

export * from './context.js';
export { maintenanceGuardProviders } from './maintenance.js';
export * from './tenant-bindings.js';
