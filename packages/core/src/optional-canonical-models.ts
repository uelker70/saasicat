/**
 * The canonical models a schema may leave out, each with the persistence
 * bundle members that need it.
 *
 * `saasicat schema check` lists every canonical model it does not find as not
 * adopted, apart from the ones a start serving tenants needs
 * (`TENANT_SERVING_MEMBERS`). Naming one of these in a bundle's `notAdopted`
 * leaves its members out of the bundle, so the platform decides at start what
 * it can do without them — and says so where it cannot — instead of the first
 * request failing against a table that is not there. Any other model the
 * bundle needs: an application that leaves it out brings its own adapter for
 * it.
 */
export const OPTIONAL_CANONICAL_MODELS = {
    SuperAdminUser: ['core.superAdminProvisioning'],
    SuperAdminMfa: ['core.mfa'],
    AppliedSettings: ['core.appliedSettings'],
    SettingsChange: ['core.appliedSettings'],
    MaintenanceWindow: ['core.maintenanceWindows'],
    // Optional only where tenants are not served: with `tenantBilling` on, a
    // start whose bundle leaves it out is refused unless
    // `tenantBilling.notices.record` names another place for the notices.
    // `TENANT_SERVING_MEMBERS` names it for that, and the schema check reads it
    // from there.
    SubscriptionNotice: ['tenantBilling.subscriptionNotices', 'core.subscriberShrinks'],
    VersionRetirement: ['tenantBilling.versionRetirements'],
    BundleVersionRetirement: ['tenantBilling.bundleVersionRetirements'],
    FeatureWithdrawal: ['tenantBilling.featureWithdrawals'],
    SubscriberLedgerEntry: ['entitlement.subscriberLedgerRepository'],
    SubscriptionInvoice: ['entitlement.subscriptionInvoiceRepository'],
    SubscriptionInvoiceLine: ['entitlement.subscriptionInvoiceRepository'],
    SubscriptionInvoiceNumber: ['entitlement.subscriptionInvoiceRepository'],
    SubscriptionInvoiceDocument: ['entitlement.subscriptionInvoiceRepository'],
    // What a cancelled invoice owes, and whether it is collected, is read off
    // its cancellation by the payments and the collections as well.
    SubscriptionInvoiceCancellation: [
        'entitlement.subscriptionInvoiceRepository',
        'entitlement.invoiceCollectionRepository',
        'entitlement.subscriberPaymentRepository',
    ],
    SubscriptionInvoiceArchive: ['entitlement.subscriptionInvoiceArchive'],
    ContractConfirmation: ['entitlement.contractConfirmationRepository'],
    ContractConfirmationArchive: ['entitlement.contractConfirmationArchive'],
    SubscriptionInvoiceCollection: [
        'entitlement.invoiceCollectionRepository',
        'entitlement.subscriberPaymentRepository',
    ],
    // What is paid on a page is recorded as a payment, so without the payments
    // no page is opened either.
    SubscriberPayment: [
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
        'entitlement.invoicePaymentLinkRepository',
    ],
    // A payment names the page it was made on.
    SubscriptionInvoicePaymentPage: [
        'entitlement.invoicePaymentLinkRepository',
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
    ],
    SubscriptionInvoicePaymentLink: ['entitlement.invoicePaymentLinkRepository'],
    SubscriptionInvoiceSettlement: [
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
    ],
    SubscriberCredit: [
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
    ],
    SubscriberCreditEntry: [
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
    ],
    SubscriberRefund: [
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
    ],
    SubscriberReversal: [
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
    ],
    SubscriberReconciliationCase: [
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
    ],
    SubscriptionInvoiceWriteOff: [
        'entitlement.subscriberPaymentRepository',
        'entitlement.invoiceCollectionRepository',
    ],
    SubscriberJoin: ['entitlement.subscriberJoinRepository'],
    PromoCodeHold: ['promo.holdRepository'],
    TermsVersion: ['core.termsArchive'],
} as const;

export type OptionalCanonicalModel = keyof typeof OPTIONAL_CANONICAL_MODELS;

/** A bundle member one of the optional models is needed by. */
export type OptionalBundleMember =
    (typeof OPTIONAL_CANONICAL_MODELS)[OptionalCanonicalModel][number];

/**
 * The bundle members a `notAdopted` list leaves out.
 *
 * A name that is not one of the optional models is refused rather than
 * ignored: a typo would otherwise leave a member in that fails at its first
 * request, and a model the bundle cannot run without needs the application's
 * own adapter, which only the application can supply.
 */
export function membersLeftOut(
    notAdopted: readonly string[] = [],
): ReadonlySet<OptionalBundleMember> {
    const unknown = notAdopted.filter((model) => !Object.hasOwn(OPTIONAL_CANONICAL_MODELS, model));
    if (unknown.length > 0) {
        throw new Error(
            `notAdopted names ${unknown.join(', ')}, which the persistence bundle cannot leave ` +
                `out. It can leave out ${Object.keys(OPTIONAL_CANONICAL_MODELS).join(', ')}; ` +
                'for any other model it needs, pass your own adapter for the port that model ' +
                'serves.',
        );
    }
    return new Set(
        notAdopted.flatMap((model) => OPTIONAL_CANONICAL_MODELS[model as OptionalCanonicalModel]),
    );
}
