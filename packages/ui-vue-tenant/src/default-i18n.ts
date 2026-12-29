// translation-catalogue: the German half of this file is German on purpose.
// Default i18n map for the tenant plan section. Consumers override individual
// keys via the `i18n` prop or pass their own map through (build a vue-i18n
// resolver on top of this shape). The map that a component falls back to is
// picked from the active SuperAdmin locale via
// `defaultTenantPlanSectionI18n()`.

import {
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    REFUSAL_VALUE_NAMES_DE,
    REFUSAL_VALUE_NAMES_EN,
} from '@saasicat/core';
import type { SaLocale } from '@saasicat/ui-vue';
import type { AddOnCreditsI18n } from './plan/add-on-credits.js';
import type { TaxNoteI18n } from './plan/tax-note.js';
import type { IssueSentenceI18n } from './refusal-of.js';

export interface TenantPlanSectionI18n extends TaxNoteI18n, IssueSentenceI18n {
    loading: string;
    /**
     * Above what the page still shows, where reading it again failed. It says
     * nothing of the change that came before, which may well have gone through.
     */
    shownMayBeOutdated: string;
    /** Instead of the next step, where the reader may not change the plan (`SC-ADM-026`). */
    wizardChangedByAdministration: string;
    /** Instead of the confirmation, where the reader may not end at once (`SC-ADM-026`). */
    endAtOnceByAdministration: string;
    noSubscription: string;
    activePlan: string;
    cycleMonthly: string;
    cycleYearly: string;
    statusActive: string;
    statusTrial: string;
    statusPastDue: string;
    statusCanceled: string;
    /** The badge of a subscription whose cancellation has taken effect. */
    statusEnded: string;
    statusPendingSales: string;
    trialEndsAt: string;
    pilotEndsAt: string;
    nextBillingDate: string;
    pendingChange: string;
    changeFromTo: string;
    changeEffectiveAt: string;
    changePlanButton: string;
    wizardDeferredLead: string;
    /** `{lastDay}` is the last day before the change takes effect on `{date}`. */
    wizardDeferredBody: string;
    wizardDeferredAlternative: string;
    wizardDeferredKeepYearly: string;
    wizardDeferredAcknowledge: string;
    wizardDowngradeLead: string;
    wizardDowngradeLeadQuotasOnly: string;
    /** `{lastDay}` is the last day before the change takes effect on `{date}`. */
    wizardDowngradeBody: string;
    wizardDowngradeAcknowledge: string;
    wizardCycleChangeLead: string;
    /** `{lastDay}` is the last day before the change takes effect on `{date}`. */
    wizardCycleChangeBody: string;
    wizardCycleChangeAcknowledge: string;
    cancelSubscriptionButton: string;
    canceledHeading: string;
    canceledUntil: string;
    canceledUnchanged: string;
    endedHeading: string;
    endedOn: string;
    cancelConfirmTitle: string;
    cancelConfirmBody: string;
    cancelConfirmLate: string;
    cancelConfirmAction: string;
    /**
     * Said in the confirmation while a retirement is on its way: no notice
     * applies until the day before it takes effect. `{version}` is the version
     * retired, `{date}` that last day.
     */
    cancelConfirmRetirement: string;
    /**
     * Wherever a subscription's end is confirmed or was confirmed — the
     * cancellation's confirmation, the plan card of a cancelled subscription
     * and ending it at once: its data can only be read, no longer changed, up
     * to and including `{readOnlyUntil}`, and is deleted on `{deletesOn}`.
     */
    deletionAnnounced: string;
    usageTitle: string;
    /** #18 — feature / scope-of-services matrix (included + locked). */
    featuresOverviewTitle: string;
    featuresLocked: string;
    /** Beside a feature withdrawn now; `{date}` is when it was taken away. */
    featureWithdrawnBadge: string;
    /** Beside a feature withdrawn from a date ahead; `{date}` is that date. */
    featureWithdrawnBadgeAhead: string;
    /** After the badge, where it is granted again from a date; `{date}` is that date. */
    featureWithdrawnBack: string;
    /** The notice beside the plan; `{feature}` has been withdrawn since `{date}`. */
    featureWithdrawnTitle: string;
    /** The same, for a withdrawal from a date ahead. */
    featureWithdrawnTitleAhead: string;
    /** `{reason}` in the provider's words. */
    featureWithdrawnReason: string;
    featureWithdrawnLoadFailed: string;
    /** `{date}` is when it is granted again. */
    featureWithdrawnLifted: string;
    /** `{line}` is reduced by `{amount}` per `{unit}`. */
    featureWithdrawnReduction: string;
    /** `{line}` is not reduced. */
    featureWithdrawnNoReduction: string;
    /** `{line}`'s reduction ended with a change of plan or rhythm the subscriber made. */
    featureWithdrawnReductionEnded: string;
    /** `{line}` is reduced by `{amount}` per `{unit}` from `{date}`, when a scheduled change brings it. */
    featureWithdrawnReductionFromChange: string;
    featureWithdrawnSpecialTerms: string;
    featureWithdrawnEndRight: string;
    featureWithdrawnEndSubscription: string;
    /** `{addOn}` is the add-on's name. */
    featureWithdrawnEndAddOn: string;
    endAtOnceTitleSubscription: string;
    /** `{addOn}` is the add-on's name. */
    endAtOnceTitleAddOn: string;
    /** `{date}` is the moment it ends. */
    endAtOnceBodySubscription: string;
    /** `{addOn}` ends at `{date}`. */
    endAtOnceBodyAddOn: string;
    /**
     * What the end still charges for the time before it: `{from}`, `{lastDay}` and
     * `{amount}`, net. Said above the credit, which it is not set off against.
     */
    endAtOnceOpenPeriods: string;
    /**
     * Beside a change of the plan of `{from}` that is not complete: once it is, the time
     * from then until the end is charged at the new price. Said of the subscription and
     * of an add-on alike, and of a scheduled change not made as of an activation whose
     * contract is not written yet.
     */
    endAtOnceStepStillDue: string;
    /** `{amount}` is credited, net. */
    endAtOnceCredit: string;
    endAtOnceNoCredit: string;
    endAtOnceConfirm: string;
    /** `{addOn}` has ended. */
    endAtOnceEndedAddOn: string;
    /** #15 — bundle store (booked + available bundles). */
    bundlesStoreTitle: string;
    bundlesBookedTitle: string;
    bundlesAvailableTitle: string;
    bundlesAvailableEmpty: string;
    bundlesPerMonth: string;
    bundlesPerYear: string;
    /** Legend for the rhythm choice above the bundle cards. */
    bundleCycleLegend: string;
    /** Badge on a bundle that carries no price in the chosen rhythm. */
    bundleNotPricedForCycle: string;
    bundleBookAction: string;
    bundleBookInProgress: string;
    bundleCancelAction: string;
    bundleReactivateAction: string;
    bundleReactivateConfirmTitle: string;
    bundleReactivateConfirmBody: string;
    bundleCanceledAt: string;
    bundleMinimumTermUntil: string;
    bundleIncludesLabel: string;
    bundleAlreadyBooked: string;
    /** Badge on a bundle every feature of which the plan booked and the bundles running hold. */
    bundleCovered: string;
    /** Why such a bundle cannot be booked; `{coveredBy}` names what holds its features. */
    bundleCoveredBy: string;
    /**
     * Beside a bookable bundle some features of which the tenant holds already:
     * `{features}` names them, `{coveredBy}` what holds them.
     */
    bundleOverlapsWith: string;
    /** #37/#61 — requires graying-out + booking/cancellation preview. */
    bundleMissingRequires: string;
    bundlePreviewAddTitle: string;
    bundlePreviewCancelTitle: string;
    bundlePreviewLoading: string;
    bundlePreviewProrationTitle: string;
    bundlePreviewProratedNow: string;
    bundlePreviewProrationDays: string;
    bundlePreviewNextPeriod: string;
    /**
     * An add-on booked while the plan version is being retired: from
     * `{from}` the subscription continues on `{plan}`, version `{version}`,
     * and `{bundleName}` costs `{price}` from `{date}`.
     */
    bundlePreviewPriceAtRetirement: string;
    bundlePreviewTrialNote: string;
    /** Where no prorated amount is due today, whatever the reason. */
    bundlePreviewNoPrice: string;
    bundlePreviewMinimumTermLabel: string;
    /** Stands behind a single month, `bundlePreviewMinimumTermMonths` behind several. */
    bundlePreviewMinimumTermMonthsOne: string;
    bundlePreviewMinimumTermMonths: string;
    bundlePreviewMinimumTermNone: string;
    bundlePreviewFirstPeriodLabel: string;
    bundlePreviewEndsWithPlanLabel: string;
    bundlePreviewEndsWithPlanNote: string;
    bundlePreviewRedundantTitle: string;
    /** After a feature the tenant has already: `{name}` is the plan that includes it. */
    bundlePreviewRedundantCoveredByPlan: string;
    /** The same, where `{name}` is the add-on that includes it. */
    bundlePreviewRedundantCoveredByBundle: string;
    bundlePreviewMissingRequiresTitle: string;
    /** Above the reasons a booking or a cancellation cannot be made. */
    bundlePreviewBlockersTitle: string;
    bundlePreviewWarningsTitle: string;
    bundlePreviewEffectiveAt: string;
    bundlePreviewSavings: string;
    bundlePreviewConfirmAdd: string;
    bundlePreviewConfirmCancel: string;
    bundlePreviewInProgress: string;
    bundlePreviewClose: string;
    /** Instead of the confirmation, where the reader may not book or cancel an add-on (`SC-ADM-026`). */
    bundlePreviewByAdministration: string;
    /** Once, where the actions that change the subscription are left out for the reader (`SC-ADM-026`). */
    subscriptionChangesByAdministration: string;
    /** The offer's heading; `{version}` is the version offered. */
    versionOfferTitle: string;
    versionOfferKindImprovement: string;
    versionOfferKindMoreForMore: string;
    versionOfferKindTakesAway: string;
    versionOfferLeadImprovement: string;
    versionOfferLeadMoreForMore: string;
    versionOfferLeadTakesAway: string;
    /** Said beside every offer: an offer has no deadline and nothing to decline. */
    versionOfferNoAction: string;
    versionOfferCaption: string;
    versionOfferColumnItem: string;
    versionOfferColumnBound: string;
    versionOfferColumnOffered: string;
    versionOfferPriceMonthly: string;
    versionOfferPriceYearly: string;
    /** A rhythm a version is not sold in. */
    versionOfferNotSold: string;
    versionOfferFeaturesAdded: string;
    versionOfferFeaturesRemoved: string;
    versionOfferEffectiveNow: string;
    versionOfferEffectiveAt: string;
    versionOfferTakeAction: string;
    versionOfferConfirmTitle: string;
    versionOfferConfirmMoreForMore: string;
    versionOfferConfirmTakesAway: string;
    versionOfferConfirmAction: string;
    versionOfferSwitchedNow: string;
    versionOfferSwitchScheduled: string;
    /** A scheduled change that keeps the plan and the rhythm: a newer version taken for the end of the term. */
    pendingVersionSwitch: string;
    /** A retirement's heading; `{version}` is the version being retired. */
    versionRetiredTitle: string;
    /** `{date}` is when it takes effect, `{plan}` and `{version}` the replacement. */
    versionRetiredLead: string;
    versionRetiredCaption: string;
    /** The replacement's column; `{date}` is when it takes effect, `{version}` its version. */
    versionRetiredColumnReplacement: string;
    /** `{date}` is the last day a cancellation needs no notice. */
    versionRetiredCancel: string;
    versionRetiredNoAction: string;
    /**
     * An add-on that costs another amount beside the replacement: `{bundleName}`
     * costs `{held}` until then, and `{price}` from `{date}`, the first day of
     * its first period at that price.
     */
    versionRetiredAddOnPrice: string;
    /** The free switch to the replacement, before the date. */
    versionRetiredSwitch: string;
    /** `{version}` is the replacement's version. */
    versionRetiredSwitchTitle: string;
    /**
     * A dearer replacement: `{plan}` and `{version}` name it, `{held}` is the
     * price paid up to and including `{day}`, `{price}` its own from `{date}`.
     */
    versionRetiredSwitchHeld: string;
    /** The same price or less: `{price}` applies from the next period, which starts on `{date}`. */
    versionRetiredSwitchNextPeriod: string;
    /**
     * An add-on that costs more beside the replacement: `{bundleName}` costs
     * `{held}` up to and including `{day}`, and `{price}` from `{date}`, the
     * first day of its first period at that price.
     */
    versionRetiredSwitchAddOnHeld: string;
    versionRetiredSwitchCancelLapses: string;
    versionRetiredSwitchConfirm: string;
    /** After the switch; `{version}` is the replacement's version. */
    versionRetiredSwitched: string;
    /** An add-on version's retirement; `{bundle}` names the add-on, `{version}` the version retired. */
    bundleRetiredTitle: string;
    /** `{date}` is when it takes effect, `{bundle}` the add-on, `{version}` the replacement's version. */
    bundleRetiredLead: string;
    /** `{bundle}` names the add-on. */
    bundleRetiredCaption: string;
    /** `{date}` is the last day the add-on may be cancelled without its minimum term; `{bundle}` names it. */
    bundleRetiredCancel: string;
    /** `{bundle}` names the add-on. */
    bundleRetiredNoAction: string;
    /** `{bundle}` names the add-on, `{version}` the replacement's version. */
    bundleRetiredSwitchTitle: string;
    /**
     * A dearer replacement: `{bundle}` and `{version}` name it, `{held}` is the
     * price paid up to and including `{day}`, `{price}` its own from `{date}`.
     */
    bundleRetiredSwitchHeld: string;
    /** The same price or less: `{price}` applies from the booking's next period, on `{date}`. */
    bundleRetiredSwitchNextPeriod: string;
    bundleRetiredSwitchCancelLapses: string;
    /** After the switch; `{bundle}` names the add-on, `{version}` the replacement's version. */
    bundleRetiredSwitched: string;
    /** A newer add-on version offered beside the booking; `{bundle}` names the add-on, `{version}` the version offered. */
    bundleOfferTitle: string;
    /** `{bundle}` names the add-on. */
    bundleOfferLeadImprovement: string;
    /** `{bundle}` names the add-on. */
    bundleOfferLeadMoreForMore: string;
    /** `{bundle}` names the add-on. */
    bundleOfferLeadTakesAway: string;
    bundleOfferConfirmMoreForMore: string;
    /** `{date}` is when it takes effect, `{bundle}` names the add-on. */
    bundleOfferConfirmTakesAway: string;
    /** A switch scheduled for the end of the booking's term; `{bundle}`, `{version}` and `{date}`. */
    bundleOfferSwitchScheduled: string;
    wizardTitle: string;
    wizardClose: string;
    wizardCurrent: string;
    wizardBadgeCurrent: string;
    wizardBadgePopular: string;
    wizardPriceUnitMonthly: string;
    wizardPriceUnitYearly: string;
    wizardPriceOnRequest: string;
    /** A plan card in a cycle the plan carries no price for. */
    wizardNotSoldInCycle: string;
    wizardStepChoose: string;
    wizardStepChooseIntro: string;
    wizardStepPreview: string;
    wizardStepConfirm: string;
    wizardNext: string;
    wizardBack: string;
    wizardPreviewLoading: string;
    wizardEffectiveAtLabel: string;
    wizardEffectiveImmediate: string;
    wizardProrationTitle: string;
    wizardProrationLine: string;
    wizardProrationDays: string;
    /** An upgrade into a longer rhythm: its period starts today, less the unused rest. */
    wizardNewPeriodLine: string;
    wizardRemainderLine: string;
    /**
     * What the change settles on the contract it leaves — what is left of a
     * discount, a price reduction that no longer applies —, on an invoice of
     * its own: where the sum is owed, `{amount}`.
     */
    wizardEarlierContractCharged: string;
    /** As `wizardEarlierContractCharged`, where the sum is in the tenant's favour. */
    wizardEarlierContractCredited: string;
    wizardLimitsTitle: string;
    wizardLimitsUsed: string;
    wizardLimitsCurrent: string;
    wizardLimitsTarget: string;
    wizardFeaturesGained: string;
    wizardFeaturesLost: string;
    wizardBlockersTitle: string;
    wizardConfirmImmediate: string;
    wizardConfirmScheduled: string;
    wizardConfirmAction: string;
    wizardConfirmInProgress: string;
    /** #17 — price overview in the confirm step. */
    wizardConfirmPriceTitle: string;
    wizardConfirmProratedNow: string;
    wizardConfirmDueNow: string;
    wizardConfirmRecurringNext: string;
    wizardConfirmRecurringFrom: string;
    wizardConfirmPerCycleMonthly: string;
    wizardConfirmPerCycleYearly: string;
    /** #17 — trial case in the confirm step (nothing due during the trial). */
    wizardConfirmTrialNote: string;
    wizardConfirmRecurringTrialEnd: string;
    wizardChangeTypeUpgrade: string;
    wizardChangeTypeDowngrade: string;
    wizardChangeTypeCycle: string;
    wizardChangeTypeNoop: string;
    /**
     * At the confirmation, where the subscription changed between the preview
     * and the click: nothing was changed, and the preview is asked again.
     */
    wizardSubscriptionChanged: string;
    /**
     * An add-on a change ends, with the credit for the rest of its period:
     * `{bundleName}`, `{coveredBy}` (what includes it) and `{amount}`.
     */
    addOnEnds: string;
    /** An add-on a change ends where nothing paid is left to credit: `{bundleName}`, `{coveredBy}`. */
    addOnEndsNothingToCredit: string;
    /**
     * An add-on a change ends as of the date its plan version was to be
     * replaced by one that includes it, where nobody made that move:
     * `{bundleName}`, `{coveredBy}`, `{date}` and `{amount}`, the credit.
     */
    addOnEndedAtRetirement: string;
    /** As `addOnEndedAtRetirement`, where nothing paid is left to credit. */
    addOnEndedAtRetirementNothingToCredit: string;
    /**
     * An add-on a change scheduled for later ends on the day it takes effect,
     * crediting nothing: `{bundleName}`, `{coveredBy}`, `{date}`.
     */
    addOnEndsWhenChangeTakesEffect: string;
    /**
     * An add-on the replacement of a retired version includes, which ends on
     * the day the subscription moves to it — by itself, unlike a switch the
     * tenant takes now: `{bundleName}`, `{coveredBy}`, `{date}`. Nothing is
     * credited, as nothing is paid for it from that day.
     */
    addOnEndsAtRetirement: string;
    /**
     * An add-on cancelled for a later day that a change cannot end sooner:
     * `{bundleName}`, `{lastDay}`, `{coveredBy}`.
     */
    addOnOverlaps: string;
    /** Beside what is left to pay once the add-ons are credited. */
    addOnDueAfterCredit: string;
    /** Where the credits exceed the change: `{amount}` goes to the account. */
    addOnCreditedToAccount: string;
    /**
     * What a change made now still charges for the time before it, beside its
     * own price: `{from}`, `{lastDay}` and `{amount}`, net. For the whole
     * subscription, as a change into a longer rhythm charges it. Other charges
     * for the same days can be invoiced already, and the amount can take more
     * than one invoice, so the sentence claims neither.
     */
    openPeriodsCharged: string;
    /** As `openPeriodsCharged`, for the add-ons the change ends alone: `{addOns}` names them. */
    openPeriodsOfAddOnsCharged: string;
    /**
     * An add-on that ends once the reader confirms a booking or the undoing of
     * a cancellation, with what of its paid period is credited: `{bundleName}`,
     * `{coveredBy}` (what includes it) and `{amount}`. Said for both, so it
     * names neither: the undoing is no booking.
     */
    addOnEndsOnConfirming: string;
    /** As `addOnEndsOnConfirming`, where nothing paid is left to credit: `{bundleName}`, `{coveredBy}`. */
    addOnEndsOnConfirmingNothingToCredit: string;
    /**
     * Where a booking or the undoing of a cancellation was refused because the
     * add-ons it ends moved since the dialog was read: nothing was done, and
     * the dialog shows what confirming does now.
     */
    subscriptionChangedBeforeConfirming: string;
    /** P11.4: read-only display of the package snapshot. */
    packageSnapshotTitle: string;
    packageSnapshotSubtitle: string;
    packageSnapshotCapturedAt: string;
    /** Beside the name of the plan concluded, which need not be the one running. */
    packageSnapshotName: string;
    packageSnapshotCycleLabel: string;
    packageSnapshotBundlesLabel: string;
    packageSnapshotBundlesEmpty: string;
    /**
     * One line for the add-ons concluded whose names the page does not have:
     * `{count}`. It does not know why: a newer version may be on sale, or the
     * catalogue could not be read.
     */
    packageSnapshotBundlesUnknown: string;
    packageSnapshotPriceMonthly: string;
    packageSnapshotPriceYearly: string;
    packageSnapshotPriceTotal: string;
    packageSnapshotNone: string;
    /** Below the plan in the price summary: how many features it includes, `{count}`. */
    priceSummaryFeatures: string;
    /** The same for a plan with exactly one. */
    priceSummaryOneFeature: string;
    /** Inline error prefix (`Fehler: …`). */
    errorLabel: string;
    /** Tenant self-service page "My add-ons" (MySubscriptionBundlesPage). */
    myBundlesTitle: string;
    myBundlesSubtitle: string;
    /** The empty list, where the reader may not book (`SC-ADM-026`). */
    myBundlesEmpty: string;
    myBundlesEmptyPrefix: string;
    myBundlesEmptySuffix: string;
    myBundlesBookedSince: string;
    myBundlesCanceledAt: string;
    myBundlesRunsUntil: string;
    myBundlesCancelInProgress: string;
    myBundlesBookInProgress: string;
    myBundlesCancelConfirm: string;
    myBundlesStatusCanceledPending: string;
    myBundlesStatusEnded: string;
    myBundlesAddBundleLabel: string;
    myBundlesAddSelectPlaceholder: string;
    /** Behind an amount, which carries its currency where the application writes one. */
    myBundlesPricePerMonthShort: string;
    /** How many add-ons do not go with the tenant's plan: `{count}` and `{plan}`. */
    myBundlesHiddenIncompatible: string;
    myBundlesMinimumTermLabel: string;
    myBundlesMinimumTermPlaceholder: string;
    /** The payment method, shown to whoever holds the billing permission. */
    paymentMethodTitle: string;
    paymentMethodNone: string;
    /** `{brand}`, `{last4}` and `{expiry}` (MM/YYYY). */
    paymentMethodCard: string;
    /** Said in place of `{brand}` when the gateway names no card network. */
    paymentMethodCardFallback: string;
    /** `{last4}` of the IBAN. */
    paymentMethodSepa: string;
    /** `{reference}` of the direct debit mandate. */
    paymentMethodMandate: string;
    paymentMethodAdd: string;
    paymentMethodChange: string;
    paymentMethodGatewayNote: string;
    /**
     * Before the payment method is replaced: a card is charged for what is
     * due at once, a direct debit no earlier than `{date}`, the lead time
     * after its announcement (`SC-PRIC-103`).
     */
    paymentMethodReplaceWait: string;
    paymentMethodLoadFailed: string;
    paymentMethodChangeFailed: string;
    /** Whom the subscription is billed to, in the billing section, to whoever holds the billing permission. */
    billingDetailsTitle: string;
    billingDetailsCustomerNumber: string;
    /** The registered name, legal form included. */
    billingDetailsLegalName: string;
    billingDetailsVatId: string;
    billingDetailsTaxNumber: string;
    /** Whether the subscriber acts as a business or as a consumer. */
    billingDetailsBusiness: string;
    billingDetailsBusinessTrue: string;
    billingDetailsBusinessFalse: string;
    /** Above the reasons a new contract cannot be concluded yet. */
    billingDetailsHeldBack: string;
    /** `{fields}` are the labels of the empty address fields. */
    billingDetailsMissing: string;
    /**
     * In place of `SUBSCRIBER_IDENTITY_INCOMPLETE` beside a confirmation:
     * `{fields}` are the labels of the empty address fields, `{section}` is
     * `billingDetailsTitle`, where they are added.
     */
    billingAddressIncomplete: string;
    /** `{reason}` is the tax adapter's own sentence. */
    billingDetailsTaxRefusal: string;
    /**
     * Around the reason another plan, or a return, is refused with while the
     * change scheduled before it is due and cannot be made: `{plan}` is the plan
     * that change leads to, `{reason}` the sentence of the refusal.
     */
    scheduledChangeNotMade: string;
    /** In place of a tax identifier the subscriber has none of. */
    billingDetailsNotStated: string;
    /** Why the name and the tax identifiers are not a form: the operator corrects them. */
    billingDetailsIdentityNote: string;
    billingDetailsAddressLine1: string;
    billingDetailsAddressLine2: string;
    billingDetailsPostalCode: string;
    billingDetailsCity: string;
    billingDetailsCountry: string;
    billingDetailsCountryHint: string;
    billingDetailsInvoiceEmail: string;
    billingDetailsSave: string;
    billingDetailsSaved: string;
    billingDetailsLoadFailed: string;
    billingDetailsSaveFailed: string;
    /** `{field}` is the label of the field the server refused. */
    billingDetailsFieldInvalid: string;
    /**
     * Below the billing details the application keeps on a page of its own,
     * saying where they are changed; the section's `changed-elsewhere` slot
     * replaces it, for a link to that page.
     */
    billingDetailsChangedElsewhere: string;
    /**
     * The heading over the invoices the operator issues the tenant, which an
     * application that invoices its own customers tells apart from those
     * (`SC-UI-022`).
     */
    invoicesTitle: string;
    /** Beneath the heading where one issuer issued them all, and on each row where several did: `{issuer}`. */
    invoicesIssuedBy: string;
    invoicesEmpty: string;
    invoicesLoadFailed: string;
    /** The account's heading, at the top of the billing section (`SC-PRIC-049`). */
    accountTitle: string;
    /** What the subscriber's invoices still owe; `{amount}` is it. */
    accountOwed: string;
    /** As `accountOwed`, where some of it is overdue; `{overdue}` is that part. */
    accountOwedOverdue: string;
    /** What the subscriber is owed, to be refunded; `{amount}` is it. A credit, never a credit note. */
    accountCredit: string;
    /** Where nothing is open and nothing is owed to the subscriber. */
    accountNothingOpen: string;
    accountLoadFailed: string;
    /** Pays every invoice still open now, with the payment method in use (`SC-PRIC-128`). */
    accountPayNow: string;
    /**
     * Beside it, before the user pays: when the account opens again, by card
     * and by direct debit; `{date}` is the day a direct debit announced now is
     * collected on.
     */
    accountPayNowHint: string;
    /** The payment could not be started at all. */
    accountPayFailed: string;
    /** Afterwards: paid. */
    accountPaidNow: string;
    /** Afterwards: charged, the answer still to come. */
    accountPayPending: string;
    /** Afterwards: a direct debit announced, collected after its notice. */
    accountPayAnnounced: string;
    /** Afterwards: refused, or the payment method cannot be charged again. */
    accountPayRefused: string;
    /** Afterwards: no payment method is in use. */
    accountPayNoMethod: string;
    /** Afterwards: the payment method is not ready to be charged, such as a mandate missing. */
    accountPayWaiting: string;
    /** Afterwards: a payment of it is on its way already. */
    accountPayOnItsWay: string;
    /** An open invoice can still be paid on a page opened from its payment link, so nothing is collected beside it. */
    accountPayPageOpen: string;
    /** Afterwards: an invoice is not with the subscriber yet, and is collected once it is. */
    accountPayNotSentYet: string;
    invoicesColumnNumber: string;
    invoicesColumnIssued: string;
    invoicesColumnPeriod: string;
    invoicesColumnDue: string;
    invoicesColumnTotal: string;
    invoicesColumnStanding: string;
    invoicesColumnDocument: string;
    /** A service period: `{from}` and `{until}`, its first and last day. */
    invoicesPeriod: string;
    invoicesDownload: string;
    /** The download's accessible name: `{number}`. */
    invoicesDownloadInvoice: string;
    /** As `invoicesDownloadInvoice`, for one issued in a test operation (`SC-UI-029`). */
    invoicesDownloadTestInvoice: string;
    /**
     * Beside an invoice or a contract confirmation issued in a test
     * operation, which is no invoice for VAT purposes and confirms no
     * contract; in words, never a colour alone (`SC-UI-029`).
     */
    invoiceTestOperation: string;
    /** Where the invoice's document is not archived yet. */
    invoicesDocumentFollows: string;
    invoicesMore: string;
    /** Where a further page could not be read; the rows already read stay. */
    invoicesMoreFailed: string;
    invoicesDownloadFailed: string;
    /** On a cancellation invoice: `{number}` of the one it cancels. */
    invoiceCancellationOf: string;
    /** On a replacement: `{number}` of the one it replaces. */
    invoiceReplacementOf: string;
    /** On an invoice cancelled: `{number}` of the cancellation invoice. */
    invoiceCancelledBy: string;
    /** On an invoice cancelled: `{number}` of the replacement. */
    invoiceReplacedBy: string;
    invoicePaymentOpen: string;
    invoicePaymentOverdue: string;
    /** Paid in part: `{owed}` of `{total}`. */
    invoicePaymentOpenPart: string;
    /** Paid in part, past its due date: `{owed}` of `{total}`. */
    invoicePaymentOverduePart: string;
    /** A payment given back by the bank: `{day}`; the invoice's open standing follows. */
    invoicePaymentReversed: string;
    /** `{day}`. */
    invoicePaymentPaid: string;
    /** An invoice whose total is negative; never called a Gutschrift (`SC-UI-024`). */
    invoicePaymentToBeRefunded: string;
    /** Refunded in part: `{open}` of `{total}`. */
    invoicePaymentToBeRefundedPart: string;
    /** `{day}`. */
    invoicePaymentRefunded: string;
    /**
     * An invoice for which there is nothing to pay (`nothing-to-pay`), as the
     * operator decided. Names no amount, no day and no reason, and does not
     * say written off: the tenant learns that nothing is to be paid, not why.
     */
    invoicePaymentNothingToPay: string;
    confirmationsTitle: string;
    confirmationsEmpty: string;
    /** One confirmation: `{plan}`, `{concluded}` and `{firstDay}`. */
    confirmationLine: string;
    /** In place of `{plan}` for a contract without a plan. */
    confirmationNoPlan: string;
    /** Where the confirmation is not archived yet. */
    confirmationBeingMade: string;
    /** The download's accessible name: `{concluded}`. */
    confirmationDownload: string;
    /** As `confirmationDownload`, for one made in a test operation, which confirms no contract (`SC-UI-029`). */
    confirmationDownloadTest: string;
    /** A window announced ahead: `{start}` and `{end}`, in the reader's zone. */
    maintenanceAnnounced: string;
    maintenanceTitle: string;
    /** While locked, with the announced end: `{end}`. */
    maintenanceUntil: string;
    /** While locked, with no end announced. */
    maintenanceNoEnd: string;
    /** Locked past the announced end. */
    maintenanceOverrun: string;
    /** A request of the page was refused on its way. */
    maintenanceRefused: string;
    maintenanceResumes: string;
    /**
     * Why the tenant is held back, one line per reason under the state
     * (`SC-ADM-054`). An invoice unpaid on its due date: `{date}`, the day
     * the tenant became read-only for it, and `{number}`, the invoice's.
     */
    accessReasonOverdue: string;
    /** As `accessReasonOverdue`, to a user not told the number: `{date}`. */
    accessReasonOverdueUnnamed: string;
    /** Suspended by the operator: `{date}`. */
    accessReasonSuspended: string;
    /** The subscription ended: `{date}`. */
    accessReasonEnded: string;
    /**
     * After it, where the tenant is suspended or being deleted and so can read
     * nothing now: the last day of its read-only period, `{readOnlyUntil}`,
     * and the day its data is deleted on, `{deletesOn}` — stated as days, not
     * as what the tenant can do today.
     */
    accessReasonEndedDays: string;
    /**
     * After it, where the tenant is still read-only although its deletion day
     * has come, since nothing has deleted its data yet: the last day of its
     * read-only period, `{readOnlyUntil}`, the day the deletion has been due
     * since, `{deletesOn}`, and that the tenant can still read until it runs.
     */
    accessReasonEndedDeletionDue: string;
    /** The deletion began: `{date}`. */
    accessReasonDeleting: string;
    /** To a user without the billing permission, under an unpaid invoice: who can pay it. */
    accessAskBilling: string;
    /**
     * To the tenant's administrator once its subscription has ended: takes the
     * tenant's full export (`SC-PRIV-020`), from the platform or from the
     * application's own download.
     */
    accessExport: string;
    /** The export did not arrive, for a reason the platform names no sentence for. */
    accessExportFailed: string;
    /**
     * Above the lines of what the tenant keeps for obligations of its own while
     * its subscription's end holds it to reading (`SC-PRIV-022`), shown to every
     * user of the tenant.
     */
    accessKeepHeading: string;
    /**
     * One line of what the tenant keeps: the application's word for it,
     * `{label}`, and how many there are, `{count}`, written as the reader
     * writes numbers.
     */
    accessKeepLine: string;
    /**
     * To the tenant's administrator once its subscription has ended and while
     * it can come back (`SC-CANC-039`): opens the dialog that takes a new
     * subscription out, and is that dialog's title.
     */
    returnAction: string;
    /** Above the plans the dialog offers: what a new subscription runs on. */
    returnIntro: string;
    /** The plans could not be read. */
    returnPlansLoadFailed: string;
    /** No plan is offered to come back on. */
    returnNoPlans: string;
    /** One period of the new contract, or of the catalogue's plan: `{net} {unit}`, `{unit}` the period's word beside a net price. */
    returnPriceNet: string;
    /**
     * Beneath it, the same period with its tax, where the contract adds a rate
     * above 0: `{gross}` as the application writes amounts, `{per}` the
     * period's word beside an amount.
     */
    returnPriceWithTax: string;
    /**
     * Above the features of the plan chosen that are withdrawn, or will be from
     * a day ahead, each with from when, until when and why.
     */
    returnWithdrawnFeatures: string;
    /**
     * The unused rest of a period charged before, set off against the price:
     * `{amount}`, of the period whose last day is `{end}`, `{days}` of its
     * `{total}` days being left.
     */
    returnSetOff: string;
    /** Instead of an amount due, where that rest covers the whole first period. */
    returnSetOffCoversAll: string;
    /** What that rest is more than the price, `{amount}`, which is not paid back. */
    returnSetOffExcessLapses: string;
    /**
     * What coming back still asks for the subscription that ended, `{amount}`,
     * on an invoice of its own: a price reduction counted for days that are
     * set off now.
     */
    returnEarlierContractCharged: string;
    /** As `returnEarlierContractCharged`, where the sum is in the tenant's favour. */
    returnEarlierContractCredited: string;
    /**
     * What coming back still charges of the subscription that ended, on an
     * invoice of its own: `{from}`, `{lastDay}` and `{amount}`, net.
     */
    returnOpenPeriodsCharged: string;
    /** The first period, from its first day, `{start}`, to and including its last, `{end}`. */
    returnPeriod: string;
    /** The days of notice a cancellation of the new subscription is owed: `{days}`. */
    returnNotice: string;
    /** As `returnNotice`, where it is a single day. */
    returnNoticeOne: string;
    /** As `returnNotice`, where none are owed. */
    returnNoNotice: string;
    /** The deletion the new subscription lifts, on `{deletesOn}`. */
    returnDeletionLifted: string;
    /** That the tenant is open again once it has come back. */
    returnOpensAtOnce: string;
    /** Instead of `returnOpensAtOnce`, where an unpaid invoice holds the tenant too. */
    returnUnpaidStays: string;
    /** Where a payment method has to be entered first and this user cannot: who can. */
    returnPaymentMethodByBilling: string;
    /** The confirmation that takes the new subscription out, which costs money. */
    returnConfirm: string;
    /** While the new subscription is being taken out. */
    returnConfirmInProgress: string;
    /**
     * Texts for the coded blockers and warnings a plan-change preview returns,
     * keyed by `BILLING_ERROR_CODES`. Sits here rather than in a prop of its
     * own so that an app translating this map translates its blockers in the
     * same breath: labels and blockers can no longer come from two different
     * languages, because they come from one object.
     *
     * A partial map is enough — `resolveErrorMessage` falls back through the
     * shipped English catalogue to the `message` the backend sent, so an
     * untranslated code renders English prose rather than a blank line.
     */
    issueMessages: Partial<Record<string, string>>;
}

/** German default strings — apps can override them selectively. */
export const DEFAULT_I18N_DE: TenantPlanSectionI18n = {
    taxNoteByKind: {
        standard: 'Alle Beträge sind Nettobeträge, zuzüglich {rate} % Umsatzsteuer.',
        reduced: 'Alle Beträge sind Nettobeträge, zuzüglich {rate} % Umsatzsteuer.',
        exempt: 'Die Leistung ist von der Umsatzsteuer befreit; es wird keine Umsatzsteuer berechnet.',
        'reverse-charge':
            'Alle Beträge sind Nettobeträge. Die Umsatzsteuer schulden Sie als Leistungsempfänger (Reverse Charge).',
        'not-taxable':
            'Alle Beträge sind Nettobeträge. Die Leistung ist im Land des Anbieters nicht steuerbar; es wird keine Umsatzsteuer berechnet.',
        'small-business':
            'Es wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung); die Beträge sind Endbeträge.',
    },
    taxNoteNet: 'Alle Beträge sind Nettobeträge.',
    taxNoteDetailsMissing:
        'Alle Beträge sind Nettobeträge. Welche Umsatzsteuer hinzukommt, steht fest, sobald Ihre Rechnungsangaben vollständig sind.',
    taxNoteDueGross: 'Heute fällig mit Umsatzsteuer: {gross}',
    loading: 'Lade …',
    wizardChangedByAdministration: 'Den Wechsel nimmt die Administration Ihres Kontos vor.',
    endAtOnceByAdministration: 'Das sofortige Ende nimmt die Administration Ihres Kontos vor.',
    noSubscription: 'Für Ihr Konto wurde kein Abonnement gefunden.',
    shownMayBeOutdated:
        'Was Sie hier sehen, ist möglicherweise nicht mehr aktuell. Bitte laden Sie die Seite neu.',
    requestFailed:
        'Das hat nicht funktioniert. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
    activePlan: 'Aktuelles Paket',
    cycleMonthly: 'Monatlich',
    cycleYearly: 'Jährlich',
    statusActive: 'Aktiv',
    statusTrial: 'Testphase',
    statusPastDue: 'Zahlung überfällig',
    statusCanceled: 'Gekündigt',
    statusEnded: 'Beendet',
    statusPendingSales: 'In Klärung mit dem Vertrieb',
    trialEndsAt: 'Testphase endet am',
    pilotEndsAt: 'Pilotphase endet am',
    nextBillingDate: 'Nächste Abrechnung',
    pendingChange: 'Vorgemerkter Paketwechsel',
    changeFromTo: 'Wechsel zu',
    changeEffectiveAt: 'wirksam ab',
    changePlanButton: 'Paket wechseln',
    wizardDeferredLead: 'Sie profitieren erst ab {date} von {plan}.',
    wizardDeferredBody:
        'Ihr laufender Jahresvertrag bleibt bis zum {lastDay} unverändert. Neue Funktionen und Kontingente stehen Ihnen bis dahin nicht zur Verfügung, denn der Wechsel wird erst nach Ablauf der Mindestlaufzeit wirksam.',
    wizardDeferredAlternative:
        'Wenn Sie sofort profitieren möchten, behalten Sie den Jahresvertrag: Der Wechsel wird dann heute wirksam und anteilig für das laufende Jahr abgerechnet.',
    wizardDeferredKeepYearly: 'Jahresvertrag behalten und sofort wechseln',
    wizardDeferredAcknowledge: 'Ich habe verstanden, dass der Wechsel erst am {date} wirksam wird.',
    wizardDowngradeLead:
        'Ab {date} stehen Ihnen die folgenden Funktionen nicht mehr zur Verfügung (Anzahl: {count}).',
    wizardDowngradeLeadQuotasOnly: 'Ab {date} gelten die geringeren Kontingente von {plan}.',
    wizardDowngradeBody:
        'Bis zum {lastDay} läuft Ihr aktueller Vertrag unverändert weiter. Der Wechsel löscht keine Daten. In einem größeren Paket können Sie sie später wieder nutzen.',
    wizardDowngradeAcknowledge: 'Ich habe verstanden, was ab {date} entfällt.',
    wizardCycleChangeLead: 'Die Umstellung auf {cycle} wird erst zum {date} wirksam.',
    wizardCycleChangeBody:
        'Bis zum {lastDay} bleibt alles unverändert: das Paket, die Kontingente und der Preis. Ab dann gilt der neue Abrechnungsrhythmus, und damit beginnt eine neue Mindestlaufzeit.',
    wizardCycleChangeAcknowledge:
        'Ich habe verstanden, dass die Umstellung erst am {date} wirksam wird.',
    cancelSubscriptionButton: 'Abonnement kündigen',
    canceledHeading: 'Gekündigt.',
    canceledUntil: 'Ihr Abonnement läuft unverändert bis zum',
    canceledUnchanged: 'Bis dahin ändert sich nichts an Ihrem Zugang.',
    endedHeading: 'Beendet.',
    endedOn: 'Ihr Abonnement ist beendet seit dem',
    cancelConfirmTitle: 'Abonnement kündigen?',
    cancelConfirmBody:
        'Ihr Abonnement läuft danach bis zum {date} unverändert weiter. Funktionen, Kontingente und Abrechnung bleiben bis dahin gleich.',
    cancelConfirmLate:
        'Die Kündigungsfrist für den laufenden Abrechnungszeitraum ist am {deadline} abgelaufen. Die Kündigung wird deshalb erst zum {date} wirksam.',
    cancelConfirmAction: 'Zum {date} kündigen',
    cancelConfirmRetirement:
        'Weil Version {version} Ihres Pakets eingestellt wird, gilt bis einschließlich {date} keine Kündigungsfrist.',
    deletionAnnounced:
        'Danach können Sie Ihre Daten bis einschließlich {readOnlyUntil} nur noch lesen, nicht mehr ändern. Am {deletesOn} werden sie gelöscht.',
    usageTitle: 'Verbrauch',
    featuresOverviewTitle: 'Leistungsumfang',
    featuresLocked: 'Nicht enthalten',
    featureWithdrawnBadge: 'Nicht verfügbar seit {date}',
    featureWithdrawnBadgeAhead: 'Ab {date} nicht verfügbar',
    featureWithdrawnBack: 'wieder ab {date}',
    featureWithdrawnTitle: '{feature} steht seit dem {date} nicht zur Verfügung',
    featureWithdrawnTitleAhead: '{feature} steht ab dem {date} nicht mehr zur Verfügung',
    featureWithdrawnReason: 'Grund: {reason}',
    featureWithdrawnLoadFailed:
        'Ob eine Funktion Ihres Abonnements zurzeit nicht verfügbar ist, konnte nicht gelesen werden.',
    featureWithdrawnLifted: 'Ab dem {date} steht die Funktion wieder zur Verfügung.',
    featureWithdrawnReduction:
        '{line}: Sie zahlen {amount} {unit} weniger, solange die Funktion fehlt.',
    featureWithdrawnNoReduction: '{line}: Der Preis bleibt unverändert.',
    featureWithdrawnReductionEnded: '{line}: Die Minderung endete mit Ihrem Wechsel.',
    featureWithdrawnReductionFromChange:
        '{line}: Ab Ihrem Wechsel am {date} zahlen Sie {amount} {unit} weniger, solange die Funktion fehlt.',
    featureWithdrawnSpecialTerms:
        'Sie haben diese Funktion über Sonderkonditionen. Eine Minderung vereinbart Ihr Anbieter direkt mit Ihnen.',
    featureWithdrawnEndRight:
        'Solange die Funktion fehlt, können Sie sofort und ohne Frist beenden. Die bereits bezahlte Zeit danach wird Ihnen gutgeschrieben.',
    featureWithdrawnEndSubscription: 'Abonnement sofort beenden',
    featureWithdrawnEndAddOn: '{addOn} sofort beenden',
    endAtOnceTitleSubscription: 'Abonnement sofort beenden?',
    endAtOnceTitleAddOn: '{addOn} sofort beenden?',
    endAtOnceBodySubscription:
        'Ihr Abonnement und alle Zusatzpakete enden sofort, am {date}. Ab dann können Sie nichts mehr davon nutzen.',
    endAtOnceBodyAddOn: '{addOn} endet sofort, am {date}. Ihr Abonnement läuft weiter.',
    endAtOnceOpenPeriods:
        'Für die Zeit vom {from} bis {lastDay} haben wir Ihnen {amount} netto noch nicht berechnet. Das holen wir mit dem Ende nach und stellen es gesondert in Rechnung.',
    endAtOnceStepStillDue:
        'Eine Änderung Ihres Pakets war am {from} fällig, ist aber noch nicht vollständig ausgeführt. Sobald das geschehen ist, berechnen wir die Zeit ab dem {from} bis zum Ende nach dem neuen Preis.',
    endAtOnceCredit:
        'Für die bereits bezahlte Zeit danach werden Ihrem Konto {amount} netto gutgeschrieben.',
    endAtOnceNoCredit: 'Für die Zeit danach wurde nichts berechnet; es gibt nichts gutzuschreiben.',
    endAtOnceConfirm: 'Sofort beenden',
    endAtOnceEndedAddOn: '{addOn} ist beendet.',
    bundlesStoreTitle: 'Zusatzpakete',
    bundlesBookedTitle: 'Gebuchte Zusatzpakete',
    bundlesAvailableTitle: 'Verfügbare Zusatzpakete',
    bundlesAvailableEmpty: 'Zurzeit sind keine weiteren Zusatzpakete verfügbar.',
    bundlesPerMonth: 'netto/Monat',
    bundlesPerYear: 'netto/Jahr',
    bundleCycleLegend: 'Abrechnung der Zusatzpakete',
    bundleNotPricedForCycle: 'In diesem Rhythmus nicht erhältlich',
    bundleBookAction: 'Zusatzpaket buchen',
    bundleBookInProgress: 'Buchung läuft …',
    bundleCancelAction: 'Kündigen',
    bundleReactivateAction: 'Reaktivieren',
    bundleReactivateConfirmTitle: 'Zusatzpaket reaktivieren',
    bundleReactivateConfirmBody:
        'Die Kündigung wird rückgängig gemacht. Das Zusatzpaket bleibt gebucht, läuft weiter und wird wieder abgerechnet.',
    bundleCanceledAt: 'Gekündigt zum',
    bundleMinimumTermUntil: 'Mindestlaufzeit bis',
    bundleIncludesLabel: 'Enthält',
    bundleAlreadyBooked: 'Bereits gebucht',
    bundleCovered: 'Schon enthalten',
    bundleCoveredBy: 'Alle Funktionen dieses Zusatzpakets sind schon in {coveredBy} enthalten.',
    bundleOverlapsWith:
        'Schon in {coveredBy} enthalten: {features}. Diese Funktionen würden Sie doppelt bezahlen.',
    bundleMissingRequires: 'Benötigt',
    bundlePreviewAddTitle: 'Zusatzpaket buchen',
    bundlePreviewCancelTitle: 'Zusatzpaket kündigen',
    bundlePreviewLoading: 'Vorschau wird berechnet …',
    bundlePreviewProrationTitle: 'Anteilige Abrechnung',
    bundlePreviewProratedNow: 'Heute anteilig fällig',
    bundlePreviewProrationDays: 'Tage',
    bundlePreviewNextPeriod: 'Regulär ab dem nächsten Abrechnungszeitraum',
    bundlePreviewPriceAtRetirement:
        'Ab dem {from} läuft Ihr Abonnement auf {plan} (Version {version}) weiter. {bundleName} kostet dann ab dem {date} {price}.',
    bundlePreviewTrialNote:
        'Während der Testphase fällt nichts an. Die Abrechnung beginnt mit dem ersten bezahlten Zeitraum.',
    bundlePreviewNoPrice: 'Heute wird nichts berechnet.',
    bundlePreviewMinimumTermLabel: 'Mindestlaufzeit',
    bundlePreviewMinimumTermMonthsOne: 'Monat, bis',
    bundlePreviewMinimumTermMonths: 'Monate, bis',
    bundlePreviewMinimumTermNone: 'Keine Mindestlaufzeit',
    bundlePreviewFirstPeriodLabel: 'Erster Abrechnungszeitraum bis',
    bundlePreviewEndsWithPlanLabel: 'Endet mit Ihrem Paket am',
    bundlePreviewEndsWithPlanNote:
        'Das Zusatzpaket endet spätestens mit Ihrem Paket, ohne dass Sie es eigens kündigen. Endet Ihr Paket vorzeitig, wird der angebrochene Abrechnungszeitraum des Zusatzpakets nicht erstattet.',
    bundlePreviewRedundantTitle: 'Schon enthaltene Funktionen, die Sie doppelt bezahlen würden',
    bundlePreviewRedundantCoveredByPlan: 'schon in Ihrem Paket „{name}“',
    bundlePreviewRedundantCoveredByBundle: 'schon im Zusatzpaket „{name}“',
    bundlePreviewMissingRequiresTitle: 'Es fehlt',
    bundlePreviewBlockersTitle: 'Das ist zurzeit nicht möglich',
    bundlePreviewWarningsTitle: 'Hinweise',
    bundlePreviewEffectiveAt: 'Kündigung wirksam zum',
    bundlePreviewSavings: 'Ersparnis im ersten Abrechnungszeitraum nach dem Ende',
    bundlePreviewConfirmAdd: 'Kostenpflichtig buchen',
    bundlePreviewConfirmCancel: 'Kündigung bestätigen',
    bundlePreviewInProgress: 'Wird ausgeführt …',
    bundlePreviewClose: 'Abbrechen',
    bundlePreviewByAdministration: 'Diese Änderung nimmt die Administration Ihres Kontos vor.',
    subscriptionChangesByAdministration:
        'Änderungen am Abonnement nimmt die Administration Ihres Kontos vor.',
    versionOfferTitle: 'Version {version} Ihres Pakets',
    versionOfferKindImprovement: 'Verbesserung',
    versionOfferKindMoreForMore: 'Mehr Leistung, höherer Preis',
    versionOfferKindTakesAway: 'Schränkt ein',
    versionOfferLeadImprovement:
        'Diese Version bietet mehr und kostet nicht mehr. Ein Wechsel gilt sofort, kostet nichts, und Ihre Laufzeit bleibt.',
    versionOfferLeadMoreForMore:
        'Diese Version bietet mehr und kostet mehr. Ein Wechsel gilt sofort; für den Rest des laufenden Abrechnungszeitraums wird die anteilige Differenz berechnet, wenn Ihr Abrechnungsrhythmus teurer wird.',
    versionOfferLeadTakesAway:
        'Diese Version enthält weniger als Ihre jetzige. Ein Wechsel gilt erst zum Ende Ihrer Laufzeit; bis dahin bleibt alles, wie es ist.',
    versionOfferNoAction:
        'Sie müssen nichts tun: Ihre jetzige Version bleibt, solange Sie nicht wechseln.',
    versionOfferCaption: 'Ihre Version und die neue im Vergleich',
    versionOfferColumnItem: 'Leistung',
    versionOfferColumnBound: 'Ihre Version ({version})',
    versionOfferColumnOffered: 'Neue Version ({version})',
    versionOfferPriceMonthly: 'Preis monatlich (netto)',
    versionOfferPriceYearly: 'Preis jährlich (netto)',
    versionOfferNotSold: 'nicht angeboten',
    versionOfferFeaturesAdded: 'Kommt hinzu',
    versionOfferFeaturesRemoved: 'Fällt weg',
    versionOfferEffectiveNow: 'Wirksam: sofort nach dem Wechsel',
    versionOfferEffectiveAt: 'Wirksam: zum {date}',
    versionOfferTakeAction: 'Zu Version {version} wechseln',
    versionOfferConfirmTitle: 'Zu Version {version} wechseln?',
    versionOfferConfirmMoreForMore:
        'Der Wechsel gilt sofort. Für den Rest des laufenden Abrechnungszeitraums wird die anteilige Differenz berechnet, wenn Ihr Abrechnungsrhythmus teurer wird; ab dem nächsten Abrechnungszeitraum gilt der neue Preis.',
    versionOfferConfirmTakesAway:
        'Der Wechsel gilt zum {date}. Ab dann enthält Ihr Paket, was in der Spalte „Neue Version“ steht. Was dort fehlt oder niedriger ist, entfällt. Bis dahin bleibt alles, wie es ist.',
    versionOfferConfirmAction: 'Wechsel bestätigen',
    versionOfferSwitchedNow: 'Sie nutzen jetzt Version {version}.',
    versionOfferSwitchScheduled: 'Der Wechsel zu Version {version} ist zum {date} vorgemerkt.',
    pendingVersionSwitch: 'Neue Version vorgemerkt',
    versionRetiredTitle: 'Version {version} Ihres Pakets wird eingestellt',
    versionRetiredLead:
        'Ab dem {date} läuft Ihr Abonnement auf {plan} (Version {version}) weiter, zu den Bedingungen dieser Version.',
    versionRetiredCaption: 'Ihre Version und die, auf der Ihr Abonnement weiterläuft',
    versionRetiredColumnReplacement: 'Ab {date} (Version {version})',
    versionRetiredCancel:
        'Bis einschließlich {date} können Sie ohne Kündigungsfrist zum Ende Ihres laufenden Abrechnungszeitraums kündigen.',
    versionRetiredNoAction:
        'Wenn Sie nichts tun, läuft Ihr Abonnement ab dann auf der neuen Version weiter.',
    versionRetiredAddOnPrice:
        'Ihr Zusatzpaket {bundleName} kostet bis dahin weiter {held}, ab dem {date} {price}.',
    versionRetiredSwitch: 'Jetzt wechseln',
    versionRetiredSwitchTitle: 'Jetzt zu Version {version} wechseln?',
    versionRetiredSwitchHeld:
        'Ihr Abonnement läuft ab sofort auf {plan} (Version {version}). Bis einschließlich {day} zahlen Sie weiter {held}, ab {date} {price}.',
    versionRetiredSwitchNextPeriod:
        'Ihr Abonnement läuft ab sofort auf {plan} (Version {version}). Ab Ihrem nächsten Abrechnungszeitraum am {date} zahlen Sie {price}.',
    versionRetiredSwitchAddOnHeld:
        'Ihr Zusatzpaket {bundleName} kostet bis einschließlich {day} weiter {held}, ab {date} {price}.',
    versionRetiredSwitchCancelLapses:
        'Mit dem Wechsel entfällt die Kündigung ohne Frist. Ihre Laufzeit bleibt, wie sie ist.',
    versionRetiredSwitchConfirm: 'Wechsel bestätigen',
    versionRetiredSwitched: 'Sie nutzen jetzt Version {version}.',
    bundleRetiredTitle: 'Version {version} von {bundle} wird eingestellt',
    bundleRetiredLead:
        'Ab dem {date} läuft {bundle} auf Version {version} weiter, zu den Bedingungen dieser Version.',
    bundleRetiredCaption: 'Ihre Version und die, auf der {bundle} weiterläuft',
    bundleRetiredCancel:
        'Bis einschließlich {date} können Sie {bundle} ohne Mindestlaufzeit zum Ende des laufenden Abrechnungszeitraums kündigen.',
    bundleRetiredNoAction:
        'Wenn Sie nichts tun, läuft {bundle} ab dann auf der neuen Version weiter.',
    bundleRetiredSwitchTitle: '{bundle} jetzt auf Version {version} umstellen?',
    bundleRetiredSwitchHeld:
        '{bundle} läuft ab sofort auf Version {version}. Bis einschließlich {day} zahlen Sie dafür weiter {held}, ab {date} {price}.',
    bundleRetiredSwitchNextPeriod:
        '{bundle} läuft ab sofort auf Version {version}. Ab dem nächsten Abrechnungszeitraum am {date} zahlen Sie dafür {price}.',
    bundleRetiredSwitchCancelLapses:
        'Mit dem Wechsel entfällt die Kündigung ohne Mindestlaufzeit. Die Laufzeit der Buchung bleibt, wie sie ist.',
    bundleRetiredSwitched: '{bundle} läuft jetzt auf Version {version}.',
    bundleOfferTitle: 'Version {version} von {bundle}',
    bundleOfferLeadImprovement:
        'Diese Version von {bundle} bietet mehr und kostet nicht mehr. Ein Wechsel gilt sofort, kostet nichts, und Abrechnungszeitraum und Laufzeit der Buchung bleiben.',
    bundleOfferLeadMoreForMore:
        'Diese Version von {bundle} bietet mehr und kostet mehr. Ein Wechsel gilt sofort; für den Rest des laufenden Abrechnungszeitraums der Buchung wird die anteilige Differenz berechnet.',
    bundleOfferLeadTakesAway:
        'Diese Version von {bundle} enthält weniger als Ihre jetzige. Ein Wechsel gilt erst zum Ende der Laufzeit der Buchung; bis dahin bleibt alles, wie es ist.',
    bundleOfferConfirmMoreForMore:
        'Der Wechsel gilt sofort. Für den Rest des laufenden Abrechnungszeitraums der Buchung wird die anteilige Differenz berechnet; ab dem nächsten gilt der neue Preis.',
    bundleOfferConfirmTakesAway:
        'Der Wechsel gilt zum {date}. Ab dann enthält {bundle}, was in der Spalte „Neue Version“ steht. Was dort fehlt oder niedriger ist, entfällt. Bis dahin bleibt alles, wie es ist.',
    bundleOfferSwitchScheduled: '{bundle} wechselt zum {date} auf Version {version}.',
    wizardTitle: 'Paket wechseln',
    wizardClose: 'Schließen',
    wizardCurrent: 'Aktuell',
    wizardBadgeCurrent: 'aktiv',
    wizardBadgePopular: 'beliebt',
    wizardPriceUnitMonthly: 'netto/Monat',
    wizardPriceUnitYearly: 'netto/Jahr',
    wizardPriceOnRequest: 'auf Anfrage',
    wizardNotSoldInCycle: 'In diesem Rhythmus nicht erhältlich',
    wizardStepChoose: 'Paket wählen',
    wizardStepChooseIntro:
        'Wählen Sie das neue Paket und den Abrechnungsrhythmus. Im nächsten Schritt sehen Sie, ob Ihr Verbrauch hineinpasst und welche Funktionen hinzukommen oder wegfallen.',
    wizardStepPreview: 'Vorschau',
    wizardStepConfirm: 'Bestätigen',
    wizardNext: 'Weiter',
    wizardBack: 'Zurück',
    wizardPreviewLoading: 'Vorschau wird berechnet …',
    wizardEffectiveAtLabel: 'Wirksam ab',
    wizardEffectiveImmediate: 'Wirksam sofort',
    wizardProrationTitle: 'Anteilige Abrechnung',
    wizardProrationLine: 'Mehrbetrag bis zum Ende des Abrechnungszeitraums:',
    wizardProrationDays: 'Tage',
    wizardNewPeriodLine: 'Neuer Abrechnungszeitraum ab heute:',
    wizardRemainderLine: 'Abzüglich des nicht genutzten Rests des laufenden Abrechnungszeitraums:',
    wizardEarlierContractCharged:
        'Rabatte und Preisminderungen aus Ihrem bisherigen Vertrag rechnen wir mit dem Wechsel ab: Wir berechnen {amount} netto nach, auf einer eigenen Rechnung.',
    wizardEarlierContractCredited:
        'Rabatte und Preisminderungen aus Ihrem bisherigen Vertrag rechnen wir mit dem Wechsel ab: Wir schreiben Ihnen {amount} netto gut, auf einer eigenen Rechnung.',
    wizardLimitsTitle: 'Kontingente im Vergleich',
    wizardLimitsUsed: 'Verbrauch',
    wizardLimitsCurrent: 'Aktuell',
    wizardLimitsTarget: 'Neu',
    wizardFeaturesGained: 'Neu freigeschaltet',
    wizardFeaturesLost: 'Wegfallende Funktionen',
    wizardBlockersTitle: 'Was dem Wechsel entgegensteht',
    wizardConfirmImmediate: 'Der Wechsel wird sofort wirksam.',
    wizardConfirmScheduled: 'Der Wechsel wird wirksam zum',
    wizardConfirmAction: 'Wechsel bestätigen',
    wizardConfirmInProgress: 'Wechsel läuft …',
    wizardConfirmPriceTitle: 'Preisübersicht',
    wizardConfirmProratedNow: 'Heute anteilig fällig',
    wizardConfirmDueNow: 'Heute fällig',
    wizardConfirmRecurringNext: 'Regulär ab dem nächsten Abrechnungszeitraum',
    wizardConfirmRecurringFrom: 'Regulär fällig ab',
    wizardConfirmPerCycleMonthly: 'pro Monat',
    wizardConfirmPerCycleYearly: 'pro Jahr',
    wizardConfirmTrialNote: 'Während der Testphase fällt nichts an.',
    wizardConfirmRecurringTrialEnd: 'Regulär ab Ende der Testphase',
    wizardChangeTypeUpgrade: 'Größeres Paket',
    wizardChangeTypeDowngrade: 'Kleineres Paket',
    wizardChangeTypeCycle: 'Anderer Abrechnungsrhythmus',
    wizardChangeTypeNoop: 'Keine Änderung',
    wizardSubscriptionChanged:
        'Ihr Abonnement hat sich inzwischen geändert, deshalb wurde nichts gewechselt. Wir haben die Vorschau neu berechnet; bitte prüfen Sie sie, bevor Sie bestätigen.',
    addOnEnds:
        '{bundleName} ist in {coveredBy} enthalten. Ihr Zusatzpaket endet mit diesem Wechsel, und für die Zeit danach rechnen wir Ihnen {amount} an.',
    addOnEndsNothingToCredit: ERROR_MESSAGES_DE.ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT,
    addOnEndedAtRetirement:
        '{bundleName} sollte ab dem {date} in {coveredBy} enthalten sein, weil Ihre bisherige Version eingestellt wird. Ihr Zusatzpaket endet deshalb rückwirkend zu diesem Tag, und für die Zeit danach rechnen wir Ihnen {amount} an. Enthält Ihre neue Auswahl es nicht, können Sie es danach neu buchen.',
    addOnEndedAtRetirementNothingToCredit:
        ERROR_MESSAGES_DE.ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT,
    addOnEndsWhenChangeTakesEffect:
        '{bundleName} ist in {coveredBy} enthalten, deshalb endet Ihr Zusatzpaket am {date}, wenn der Wechsel wirksam wird.',
    addOnEndsAtRetirement:
        '{bundleName} ist in {coveredBy} enthalten, deshalb endet Ihr Zusatzpaket am {date}, wenn Ihr Abonnement auf die neue Version übergeht.',
    addOnOverlaps: ERROR_MESSAGES_DE.ADD_ON_OVERLAPS_UNTIL,
    addOnDueAfterCredit: 'Nach der Anrechnung heute zu zahlen',
    addOnCreditedToAccount:
        'Nach der Anrechnung zahlen Sie heute nichts; {amount} werden Ihrem Konto gutgeschrieben.',
    openPeriodsCharged:
        'Für die Zeit vom {from} bis {lastDay} haben wir Ihnen {amount} netto noch nicht berechnet. Das holen wir mit dem Wechsel nach und stellen es gesondert in Rechnung.',
    openPeriodsOfAddOnsCharged:
        'Für {addOns} haben wir Ihnen {amount} netto noch nicht berechnet, für die Zeit vom {from} bis {lastDay}. Das holen wir mit dem Wechsel nach und stellen es gesondert in Rechnung.',
    addOnEndsOnConfirming:
        '{coveredBy} enthält alle Funktionen von {bundleName}. {bundleName} endet, sobald Sie bestätigen, und {amount} des schon Bezahlten rechnen wir Ihnen an.',
    addOnEndsOnConfirmingNothingToCredit:
        '{coveredBy} enthält alle Funktionen von {bundleName}, deshalb endet {bundleName}, sobald Sie bestätigen.',
    subscriptionChangedBeforeConfirming:
        'Ihr Abonnement hat sich inzwischen geändert, deshalb wurde nichts übernommen. Wir haben neu berechnet, was Ihre Bestätigung bewirkt; bitte prüfen Sie es, bevor Sie bestätigen.',
    packageSnapshotTitle: 'Ihr Paket bei Vertragsabschluss',
    packageSnapshotSubtitle:
        'So war das Paket angeboten, als Sie es abgeschlossen haben. Spätere Änderungen stehen hier nicht.',
    packageSnapshotCapturedAt: 'Festgehalten am',
    packageSnapshotName: 'Abgeschlossenes Paket',
    packageSnapshotCycleLabel: 'Abrechnungsrhythmus',
    packageSnapshotBundlesLabel: 'Enthaltene Zusatzpakete',
    packageSnapshotBundlesEmpty: 'Keine Zusatzpakete enthalten.',
    packageSnapshotBundlesUnknown: 'Name nicht verfügbar: {count}',
    packageSnapshotPriceMonthly: 'Preis monatlich',
    packageSnapshotPriceYearly: 'Preis jährlich',
    packageSnapshotPriceTotal: 'Gesamtpreis',
    packageSnapshotNone:
        'Dieses Abonnement wurde nicht über ein Angebot auf der Website abgeschlossen.',
    priceSummaryFeatures: '{count} Funktionen',
    priceSummaryOneFeature: '1 Funktion',
    errorLabel: 'Fehler',
    myBundlesTitle: 'Meine Zusatzpakete',
    myBundlesSubtitle:
        'Zusatzpakete, die Sie zu Ihrem Paket gebucht haben, mit Mindestlaufzeit und Kündigungstermin.',
    myBundlesEmpty: 'Sie haben noch kein Zusatzpaket gebucht.',
    myBundlesEmptyPrefix: 'Sie haben noch kein Zusatzpaket gebucht. Über',
    myBundlesEmptySuffix: 'können Sie Ihr Paket um Funktionen und Kontingente erweitern.',
    myBundlesBookedSince: 'Gebucht seit',
    myBundlesCanceledAt: 'Gekündigt am',
    myBundlesRunsUntil: 'läuft bis',
    myBundlesCancelInProgress: 'Wird gekündigt …',
    myBundlesBookInProgress: 'Wird gebucht …',
    myBundlesCancelConfirm:
        'Möchten Sie dieses Zusatzpaket wirklich kündigen? Die Kündigung wird zum nächstmöglichen Termin wirksam.',
    myBundlesStatusCanceledPending: 'Gekündigt',
    myBundlesStatusEnded: 'Beendet',
    myBundlesAddBundleLabel: 'Zusatzpaket',
    myBundlesAddSelectPlaceholder: 'Bitte wählen',
    myBundlesPricePerMonthShort: 'im Monat',
    myBundlesHiddenIncompatible:
        'Nicht zu Ihrem Paket {plan} buchbar und deshalb nicht angezeigt: {count}',
    myBundlesMinimumTermLabel: 'Mindestlaufzeit in Monaten (freiwillig)',
    myBundlesMinimumTermPlaceholder: 'leer: Vorgabe Ihres Anbieters',
    paymentMethodTitle: 'Zahlungsmethode',
    paymentMethodNone: 'Noch keine Zahlungsmethode hinterlegt.',
    paymentMethodCard: '{brand} mit Endziffern {last4}, gültig bis {expiry}',
    paymentMethodCardFallback: 'Karte',
    paymentMethodSepa: 'SEPA-Lastschrift vom Konto mit Endziffern {last4}',
    paymentMethodMandate: 'Mandatsreferenz {reference}',
    paymentMethodAdd: 'Zahlungsmethode hinterlegen',
    paymentMethodChange: 'Zahlungsmethode ändern',
    paymentMethodGatewayNote:
        'Karte oder IBAN geben Sie im Formular des Zahlungsanbieters ein. Hier speichern wir nie die vollständige Nummer, sondern nur einen Verweis darauf und die Angaben, an denen Sie das Zahlungsmittel wiedererkennen, zum Beispiel die letzten vier Ziffern.',
    paymentMethodReplaceWait:
        'Eine neue Karte wird für Fälliges sofort belastet, eine neue Lastschrift frühestens am {date}, nach der Vorlaufzeit ab ihrer Ankündigung.',
    paymentMethodLoadFailed: 'Die Zahlungsmethode konnte nicht geladen werden.',
    paymentMethodChangeFailed: 'Das Formular des Zahlungsanbieters konnte nicht geöffnet werden.',
    billingDetailsTitle: 'Rechnungsdaten',
    billingDetailsCustomerNumber: 'Kundennummer',
    billingDetailsLegalName: 'Firmenname',
    billingDetailsVatId: 'USt-IdNr.',
    billingDetailsTaxNumber: 'Steuernummer',
    billingDetailsBusiness: 'Kundenart',
    billingDetailsBusinessTrue: 'Unternehmen',
    billingDetailsBusinessFalse: 'Verbraucher',
    billingDetailsHeldBack:
        'So ist noch kein neuer Vertrag möglich, zum Beispiel für einen Paketwechsel.',
    billingDetailsMissing: 'Bitte ergänzen Sie: {fields}.',
    billingAddressIncomplete:
        'Ihre Rechnungsadresse ist noch nicht vollständig. Bitte ergänzen Sie unter „{section}“: {fields}.',
    billingDetailsTaxRefusal:
        'Für Ihren Fall können wir die Umsatzsteuer noch nicht berechnen ({reason}). Bitte melden Sie sich bei uns.',
    scheduledChangeNotMade:
        'Ihr vorgemerkter Wechsel zu {plan} konnte noch nicht ausgeführt werden, deshalb wurde nichts geändert. Grund: {reason}',
    billingDetailsNotStated: 'nicht angegeben',
    billingDetailsIdentityNote:
        'Firmenname und Steuernummern ändern wir auf Anfrage, denn auf sie lauten Ihre Verträge und Rechnungen.',
    billingDetailsAddressLine1: 'Straße und Hausnummer',
    billingDetailsAddressLine2: 'Adresszusatz (optional)',
    billingDetailsPostalCode: 'PLZ',
    billingDetailsCity: 'Ort',
    billingDetailsCountry: 'Land',
    billingDetailsCountryHint: 'Zwei Buchstaben, z. B. DE',
    billingDetailsInvoiceEmail: 'E-Mail für Rechnungen',
    billingDetailsSave: 'Rechnungsdaten speichern',
    billingDetailsSaved: 'Rechnungsdaten gespeichert.',
    billingDetailsLoadFailed: 'Die Rechnungsdaten konnten nicht geladen werden.',
    billingDetailsSaveFailed: 'Die Rechnungsdaten konnten nicht gespeichert werden.',
    billingDetailsFieldInvalid: '{field} ist nicht gültig.',
    billingDetailsChangedElsewhere: 'Diese Angaben ändern Sie an anderer Stelle in der Anwendung.',
    invoicesTitle: 'Rechnungen für Ihr Abonnement',
    invoicesIssuedBy: 'ausgestellt von {issuer}',
    invoicesEmpty: 'Noch keine Rechnung.',
    invoicesLoadFailed: 'Die Rechnungen konnten nicht geladen werden.',
    accountTitle: 'Ihr Konto',
    accountOwed: 'Offen: {amount}',
    accountOwedOverdue: 'Offen: {amount}, davon überfällig: {overdue}',
    accountCredit: 'Guthaben: {amount}, wird erstattet',
    accountNothingOpen: 'Es ist nichts offen.',
    accountLoadFailed: 'Ihr Konto konnte nicht geladen werden.',
    accountPayNow: 'Jetzt bezahlen',
    accountPayNowHint:
        'Mit Karte ist Ihr Konto sofort wieder frei, mit Lastschrift erst, wenn sie am {date} eingezogen und von der Bank bestätigt ist.',
    accountPayFailed: 'Die Zahlung konnte nicht gestartet werden.',
    accountPaidNow: 'Bezahlt. Vielen Dank.',
    accountPayPending: 'Die Zahlung ist unterwegs. Ihr Konto ist wieder frei, sobald sie da ist.',
    accountPayAnnounced:
        'Die Lastschrift ist angekündigt. Ihr Konto ist wieder frei, sobald die Bank sie bestätigt.',
    accountPayRefused:
        'Die Zahlung wurde abgelehnt. Bitte hinterlegen Sie ein anderes Zahlungsmittel.',
    accountPayNoMethod: 'Bitte hinterlegen Sie zuerst ein Zahlungsmittel.',
    accountPayWaiting:
        'Mit Ihrem Zahlungsmittel kann noch nicht abgebucht werden. Bitte prüfen oder ersetzen Sie es.',
    accountPayOnItsWay: 'Eine Zahlung ist bereits unterwegs.',
    accountPayPageOpen:
        'Für eine offene Rechnung ist noch eine Zahlungsseite geöffnet. Der Zahlungslink aus der E-Mail führt dorthin, und Sie können die Rechnung auf dieser Seite bezahlen. Damit nichts doppelt bezahlt wird, geht das hier erst wieder, wenn die Seite geschlossen ist. Versuchen Sie es dann bitte morgen noch einmal.',
    accountPayNotSentYet:
        'Ihre neueste Rechnung ist noch auf dem Weg zu Ihnen. Sobald sie angekommen ist, wird sie eingezogen, wie sie es angibt.',
    invoicesColumnNumber: 'Nummer',
    invoicesColumnIssued: 'Rechnungsdatum',
    invoicesColumnPeriod: 'Leistungszeitraum',
    invoicesColumnDue: 'Fällig am',
    invoicesColumnTotal: 'Betrag',
    invoicesColumnStanding: 'Stand',
    invoicesColumnDocument: 'Dokument',
    invoicesPeriod: '{from} – {until}',
    invoicesDownload: 'Herunterladen',
    invoicesDownloadInvoice: 'Rechnung {number} herunterladen',
    invoicesDownloadTestInvoice: 'Testrechnung {number} herunterladen',
    invoiceTestOperation: 'Test',
    invoicesDocumentFollows: 'Dokument folgt',
    invoicesMore: 'Weitere Rechnungen',
    invoicesMoreFailed: 'Weitere Rechnungen konnten nicht geladen werden.',
    invoicesDownloadFailed: 'Das Dokument konnte nicht geladen werden.',
    invoiceCancellationOf: 'Storniert {number}',
    invoiceReplacementOf: 'Ersetzt {number}',
    invoiceCancelledBy: 'Storniert durch {number}',
    invoiceReplacedBy: 'Ersetzt durch {number}',
    invoicePaymentOpen: 'Offen',
    invoicePaymentOverdue: 'Überfällig',
    invoicePaymentOpenPart: 'Offen: {owed} von {total}',
    invoicePaymentOverduePart: 'Überfällig: {owed} von {total}',
    invoicePaymentReversed: 'Zahlung am {day} zurückgebucht',
    invoicePaymentPaid: 'Bezahlt am {day}',
    invoicePaymentToBeRefunded: 'Wird erstattet',
    invoicePaymentToBeRefundedPart: 'Wird erstattet: {open} von {total}',
    invoicePaymentRefunded: 'Erstattet am {day}',
    invoicePaymentNothingToPay: 'Für diese Rechnung ist nichts zu zahlen',
    confirmationsTitle: 'Vertragsbestätigungen',
    confirmationsEmpty: 'Noch keine Vertragsbestätigung.',
    confirmationLine: '{plan}, abgeschlossen am {concluded}, gültig ab {firstDay}',
    confirmationNoPlan: 'Vertrag',
    confirmationBeingMade: 'Bestätigung wird erstellt',
    confirmationDownload: 'Vertragsbestätigung vom {concluded} herunterladen',
    confirmationDownloadTest: 'Test-Vertragsbestätigung vom {concluded} herunterladen',
    maintenanceAnnounced: 'Geplante Wartung von {start} bis {end}.',
    maintenanceTitle: 'Wartung',
    maintenanceUntil:
        'Die Anwendung wird gerade gewartet und ist voraussichtlich ab {end} wieder da.',
    maintenanceNoEnd: 'Die Anwendung wird gerade gewartet und ist bald wieder da.',
    maintenanceOverrun: 'Die Wartung dauert länger als angekündigt.',
    maintenanceRefused:
        'Was gerade getan wurde, ist nicht ausgeführt worden. Bitte nach der Wartung wiederholen.',
    maintenanceResumes: 'Diese Seite geht von selbst weiter, sobald die Wartung vorbei ist.',
    accessReasonOverdue:
        'Seit {date}: Die Rechnung {number} wurde bis zur Fälligkeit nicht bezahlt.',
    accessReasonOverdueUnnamed:
        'Seit {date}: Eine Rechnung wurde bis zur Fälligkeit nicht bezahlt.',
    accessReasonSuspended: 'Seit {date}: von Ihrem Anbieter gesperrt.',
    accessReasonEnded: 'Seit {date}: Das Abonnement ist beendet.',
    accessReasonEndedDays: 'Lesefrist bis einschließlich {readOnlyUntil}, Löschung am {deletesOn}.',
    accessReasonEndedDeletionDue:
        'Lesefrist bis einschließlich {readOnlyUntil}; die Löschung ist seit dem {deletesOn} fällig. Bis sie erfolgt, können Sie Ihre Daten noch lesen.',
    accessReasonDeleting: 'Seit {date}: Das Konto wird gelöscht.',
    accessAskBilling: 'Bezahlen kann sie, wer bei Ihnen die Abrechnung betreut.',
    accessExport: 'Daten des Kontos exportieren',
    accessExportFailed: 'Der Export konnte nicht heruntergeladen werden.',
    accessKeepHeading: 'Für Ihre eigenen Unterlagen aufbewahren',
    accessKeepLine: '{label}: {count}',
    returnAction: 'Wieder abonnieren',
    returnIntro:
        'Wählen Sie ein Paket und einen Abrechnungsrhythmus. Das neue Abonnement gilt zu den heutigen Preisen und Bedingungen.',
    returnPlansLoadFailed: 'Die Pakete konnten nicht geladen werden.',
    returnNoPlans: 'Hier lässt sich derzeit kein Paket abonnieren.',
    returnPriceNet: '{net} {unit}',
    returnPriceWithTax: 'Mit Umsatzsteuer: {gross} {per}',
    returnWithdrawnFeatures: 'Eingeschränkte Verfügbarkeit in diesem Paket:',
    returnSetOff:
        'Abzüglich des nicht genutzten Rests Ihres bisherigen Abonnements bis einschließlich {end} ({days} von {total} Tagen): {amount}',
    returnSetOffCoversAll:
        'Für den ersten Zeitraum zahlen Sie heute nichts: Der Rest Ihres bisherigen Abonnements deckt ihn.',
    returnSetOffExcessLapses:
        'Der Rest ist um {amount} höher als der Preis. Dieser Betrag verfällt; er wird weder erstattet noch gutgeschrieben.',
    returnEarlierContractCharged:
        'Auf einer eigenen Rechnung kommen {amount} netto für Ihr bisheriges Abonnement dazu: Eine Preisminderung dort endet heute.',
    returnEarlierContractCredited:
        'Auf einer eigenen Rechnung schreiben wir Ihnen {amount} netto aus Ihrem bisherigen Abonnement gut.',
    returnOpenPeriodsCharged:
        'Für die Zeit vom {from} bis {lastDay} haben wir Ihnen {amount} netto noch nicht berechnet. Das holen wir mit dem neuen Abonnement nach und stellen es gesondert in Rechnung.',
    returnPeriod: 'Beginnt am {start}; der erste Zeitraum läuft bis einschließlich {end}.',
    returnNotice: 'Kündbar zum Ende eines Zeitraums mit einer Frist von {days} Tagen.',
    returnNoticeOne: 'Kündbar zum Ende eines Zeitraums mit einer Frist von {days} Tag.',
    returnNoNotice: 'Kündbar zum Ende jedes Zeitraums.',
    returnDeletionLifted: 'Ihre Daten werden dann nicht mehr am {deletesOn} gelöscht.',
    returnOpensAtOnce: 'Das Konto lässt sich sofort wieder ändern.',
    returnUnpaidStays:
        'Eine noch unbezahlte Rechnung hält das Konto auf Nur-Lesen, bis sie bezahlt ist.',
    returnPaymentMethodByBilling: 'Hinterlegen kann es, wer bei Ihnen die Abrechnung betreut.',
    returnConfirm: 'Kostenpflichtig abonnieren',
    returnConfirmInProgress: 'Wird abonniert …',
    issueMessages: ERROR_MESSAGES_DE,
    issueValues: REFUSAL_VALUE_NAMES_DE,
};

/** English default strings — mirror of {@link DEFAULT_I18N_DE}. */
export const DEFAULT_I18N_EN: TenantPlanSectionI18n = {
    taxNoteByKind: {
        standard: 'All amounts are net, plus {rate} % VAT.',
        reduced: 'All amounts are net, plus {rate} % VAT.',
        exempt: 'The service is exempt from VAT; no VAT is charged.',
        'reverse-charge':
            'All amounts are net. As the recipient, you owe the VAT (reverse charge).',
        'not-taxable':
            'All amounts are net. The service is not taxable where it is provided from; no VAT is charged.',
        'small-business': 'No VAT is charged (small business scheme); the amounts are final.',
    },
    taxNoteNet: 'All amounts are net.',
    taxNoteDetailsMissing:
        'All amounts are net. Which VAT is added is settled once your billing details are complete.',
    taxNoteDueGross: 'Due today including VAT: {gross}',
    loading: 'Loading …',
    wizardChangedByAdministration: "The change is made by your account's administration.",
    endAtOnceByAdministration: "Ending at once is done by your account's administration.",
    noSubscription: 'No subscription was found for your account.',
    shownMayBeOutdated: 'What you see here may no longer be up to date. Please reload the page.',
    requestFailed: 'That did not work. Please reload the page and try again.',
    activePlan: 'Current plan',
    cycleMonthly: 'Monthly',
    cycleYearly: 'Yearly',
    statusActive: 'Active',
    statusTrial: 'Trial',
    statusPastDue: 'Payment overdue',
    statusCanceled: 'Canceled',
    statusEnded: 'Ended',
    statusPendingSales: 'Sales review',
    trialEndsAt: 'Trial ends on',
    pilotEndsAt: 'Pilot ends on',
    nextBillingDate: 'Next billing date',
    pendingChange: 'Pending plan change',
    changeFromTo: 'Change to',
    changeEffectiveAt: 'effective as of',
    changePlanButton: 'Change plan',
    wizardDeferredLead: 'You benefit from {plan} on {date}, not before.',
    wizardDeferredBody:
        'Your running yearly contract stays unchanged until {lastDay}. New features and quotas are not available to you before then — the change takes effect once the minimum term ends.',
    wizardDeferredAlternative:
        'To benefit immediately, keep the yearly cycle: the change then takes effect today and is billed pro rata for the running year.',
    wizardDeferredKeepYearly: 'Keep yearly and switch today',
    wizardDeferredAcknowledge: 'I understand that the change takes effect on {date}.',
    wizardDowngradeLead: 'From {date} you no longer have the following features (count: {count}).',
    wizardDowngradeLeadQuotasOnly: 'From {date} the smaller quotas of {plan} apply.',
    wizardDowngradeBody:
        'Your current contract runs unchanged until {lastDay}. The change deletes no data; a larger plan makes it usable again.',
    wizardDowngradeAcknowledge: 'I understand what falls away on {date}.',
    wizardCycleChangeLead: 'Switching to {cycle} takes effect on {date}, not before.',
    wizardCycleChangeBody:
        'Nothing changes until {lastDay} — same plan, same quotas, same price. From then the new billing rhythm applies, and with it a fresh minimum term.',
    wizardCycleChangeAcknowledge: 'I understand that the switch takes effect on {date}.',
    cancelSubscriptionButton: 'Cancel subscription',
    canceledHeading: 'Cancelled.',
    canceledUntil: 'Your subscription runs unchanged until',
    canceledUnchanged: 'Nothing about your access changes before then.',
    endedHeading: 'Ended.',
    endedOn: 'Your subscription has been over since',
    cancelConfirmTitle: 'Cancel subscription?',
    cancelConfirmBody:
        'Your subscription then runs unchanged until {date} — features, quotas and billing stay the same until then.',
    cancelConfirmLate:
        'The notice period for the running term ended on {deadline}, so the cancellation takes effect only at the end of {date}.',
    cancelConfirmAction: 'Cancel at the end of {date}',
    cancelConfirmRetirement:
        'Because version {version} of your plan is being retired, no notice period applies up to and including {date}.',
    deletionAnnounced:
        'After that you can still read your data until the end of {readOnlyUntil}, but no longer change it. On {deletesOn} it is deleted.',
    usageTitle: 'Usage',
    featuresOverviewTitle: 'Features',
    featuresLocked: 'Not included',
    featureWithdrawnBadge: 'Not available since {date}',
    featureWithdrawnBadgeAhead: 'Not available from {date}',
    featureWithdrawnBack: 'again from {date}',
    featureWithdrawnTitle: '{feature} has not been available since {date}',
    featureWithdrawnTitleAhead: '{feature} will not be available from {date}',
    featureWithdrawnReason: 'Reason: {reason}',
    featureWithdrawnLoadFailed:
        'Whether a feature of your subscription is withdrawn could not be read.',
    featureWithdrawnLifted: 'It is available again from {date}.',
    featureWithdrawnReduction: '{line}: you pay {amount} {unit} less for as long as it is missing.',
    featureWithdrawnNoReduction: '{line}: the price stays as it is.',
    featureWithdrawnReductionEnded: '{line}: the reduction ended with your change.',
    featureWithdrawnReductionFromChange:
        '{line}: from your change on {date}, you pay {amount} {unit} less for as long as it is missing.',
    featureWithdrawnSpecialTerms:
        'You hold this feature through special terms. Your provider agrees any reduction with you directly.',
    featureWithdrawnEndRight:
        'For as long as it is missing, you may end at once, without notice. The time already paid after that is credited to you.',
    featureWithdrawnEndSubscription: 'End subscription now',
    featureWithdrawnEndAddOn: 'End {addOn} now',
    endAtOnceTitleSubscription: 'End your subscription now?',
    endAtOnceTitleAddOn: 'End {addOn} now?',
    endAtOnceBodySubscription:
        'Your subscription and every add-on end at once, on {date}. From then on, nothing it includes can be used.',
    endAtOnceBodyAddOn: '{addOn} ends at once, on {date}. Your subscription continues.',
    endAtOnceOpenPeriods:
        'We have not yet charged you {amount} net for {from} to {lastDay}. We do so as it ends and invoice it separately.',
    endAtOnceStepStillDue:
        'A change of your plan was due on {from} and is not complete yet. Once it is, we charge the time from {from} until the end at the new price.',
    endAtOnceCredit:
        '{amount} net for the time already paid after that is credited to your account.',
    endAtOnceNoCredit:
        'Nothing was charged for the time after that, so there is nothing to credit.',
    endAtOnceConfirm: 'End now',
    endAtOnceEndedAddOn: '{addOn} has ended.',
    bundlesStoreTitle: 'Add-ons',
    bundlesBookedTitle: 'Booked add-ons',
    bundlesAvailableTitle: 'Available add-ons',
    bundlesAvailableEmpty: 'There are currently no further add-ons available.',
    bundlesPerMonth: 'net/month',
    bundlesPerYear: 'net/year',
    bundleCycleLegend: 'Billing for add-ons',
    bundleNotPricedForCycle: 'Not available in this rhythm',
    bundleBookAction: 'Book add-on',
    bundleBookInProgress: 'Booking …',
    bundleCancelAction: 'Cancel',
    bundleReactivateAction: 'Reactivate',
    bundleReactivateConfirmTitle: 'Reactivate add-on',
    bundleReactivateConfirmBody:
        'The cancellation will be reverted. The add-on stays booked, continues to run normally and will be billed again.',
    bundleCanceledAt: 'Canceled, runs until',
    bundleMinimumTermUntil: 'Minimum term until',
    bundleIncludesLabel: 'Includes',
    bundleAlreadyBooked: 'Already booked',
    bundleCovered: 'Already included',
    bundleCoveredBy: 'Every feature of this add-on is already included in {coveredBy}.',
    bundleOverlapsWith:
        'Already included in {coveredBy}: {features}. You would pay for these features twice.',
    bundleMissingRequires: 'Requires',
    bundlePreviewAddTitle: 'Book add-on',
    bundlePreviewCancelTitle: 'Cancel add-on',
    bundlePreviewLoading: 'Calculating preview …',
    bundlePreviewProrationTitle: 'Prorated billing',
    bundlePreviewProratedNow: 'Prorated amount due today',
    bundlePreviewProrationDays: 'days',
    bundlePreviewNextPeriod: 'Regular price from the next period',
    bundlePreviewPriceAtRetirement:
        'From {from} your subscription continues on {plan} (version {version}). {bundleName} then costs {price} from {date}.',
    bundlePreviewTrialNote:
        'Nothing is charged during the trial — billing starts with the first paid period.',
    bundlePreviewNoPrice: 'Nothing is charged today.',
    bundlePreviewMinimumTermLabel: 'Minimum term',
    bundlePreviewMinimumTermMonthsOne: 'month, until',
    bundlePreviewMinimumTermMonths: 'months, until',
    bundlePreviewMinimumTermNone: 'No minimum term',
    bundlePreviewFirstPeriodLabel: 'First billing period until',
    bundlePreviewEndsWithPlanLabel: 'Ends with the plan on',
    bundlePreviewEndsWithPlanNote:
        'The add-on runs in step with the plan and ends with it, without a cancellation of its own. If the plan ends early, the period the add-on is in is not refunded.',
    bundlePreviewRedundantTitle: 'Features already included (would be paid for twice)',
    bundlePreviewRedundantCoveredByPlan: 'already in the plan “{name}”',
    bundlePreviewRedundantCoveredByBundle: 'already in the add-on “{name}”',
    bundlePreviewMissingRequiresTitle: 'Missing prerequisites',
    bundlePreviewBlockersTitle: 'Not possible at the moment',
    bundlePreviewWarningsTitle: 'Notes',
    bundlePreviewEffectiveAt: 'Cancellation takes effect at the end of',
    bundlePreviewSavings: 'Savings in the first period once effective',
    bundlePreviewConfirmAdd: 'Book (chargeable)',
    bundlePreviewConfirmCancel: 'Confirm cancellation',
    bundlePreviewInProgress: 'Processing …',
    bundlePreviewClose: 'Cancel',
    bundlePreviewByAdministration: "This change is made by your account's administration.",
    subscriptionChangesByAdministration:
        "Changes to the subscription are made by your account's administration.",
    versionOfferTitle: 'Version {version} of your plan',
    versionOfferKindImprovement: 'Improvement',
    versionOfferKindMoreForMore: 'More for more',
    versionOfferKindTakesAway: 'Takes something away',
    versionOfferLeadImprovement:
        'This version offers more and costs no more. A switch applies at once, costs nothing, and keeps your term.',
    versionOfferLeadMoreForMore:
        'This version offers more and costs more. A switch applies at once; for the rest of the current period the prorated difference is charged where your billing rhythm gets dearer.',
    versionOfferLeadTakesAway:
        'This version includes less than yours. A switch applies at the end of your term; until then nothing changes.',
    versionOfferNoAction:
        'There is nothing you need to do: your current version stays as long as you do not switch.',
    versionOfferCaption: 'Your version and the new one compared',
    versionOfferColumnItem: 'Item',
    versionOfferColumnBound: 'Your version ({version})',
    versionOfferColumnOffered: 'New version ({version})',
    versionOfferPriceMonthly: 'Price per month (net)',
    versionOfferPriceYearly: 'Price per year (net)',
    versionOfferNotSold: 'not sold',
    versionOfferFeaturesAdded: 'Added',
    versionOfferFeaturesRemoved: 'Removed',
    versionOfferEffectiveNow: 'Takes effect: at once',
    versionOfferEffectiveAt: 'Takes effect: on {date}',
    versionOfferTakeAction: 'Switch to version {version}',
    versionOfferConfirmTitle: 'Switch to version {version}?',
    versionOfferConfirmMoreForMore:
        'The switch applies at once. For the rest of the current period the prorated difference is charged where your billing rhythm gets dearer; from the next period the new price applies.',
    versionOfferConfirmTakesAway:
        'The switch applies on {date}. From then your plan includes what the “New version” column shows — whatever is missing or lower there is gone. Until then nothing changes.',
    versionOfferConfirmAction: 'Confirm the switch',
    versionOfferSwitchedNow: 'You are on version {version} now.',
    versionOfferSwitchScheduled: 'The switch to version {version} is scheduled for {date}.',
    pendingVersionSwitch: 'New version scheduled',
    versionRetiredTitle: 'Version {version} of your plan is being retired',
    versionRetiredLead:
        'From {date}, your subscription continues on {plan} (version {version}), on that version’s terms.',
    versionRetiredCaption: 'Your version and the one your subscription continues on',
    versionRetiredColumnReplacement: 'From {date} (version {version})',
    versionRetiredCancel:
        'Up to and including {date}, you may cancel without notice, for the end of your current period.',
    versionRetiredNoAction:
        'If you do nothing, your subscription continues on the new version from then on.',
    versionRetiredAddOnPrice:
        'Your add-on {bundleName} keeps costing {held} until then, and {price} from {date}.',
    versionRetiredSwitch: 'Switch now',
    versionRetiredSwitchTitle: 'Switch to version {version} now?',
    versionRetiredSwitchHeld:
        'Your subscription continues on {plan} (version {version}) from now on. Up to and including {day} you keep paying {held}, from {date} {price}.',
    versionRetiredSwitchNextPeriod:
        'Your subscription continues on {plan} (version {version}) from now on. From your next period on {date}, you pay {price}.',
    versionRetiredSwitchAddOnHeld:
        'Your add-on {bundleName} keeps costing {held} up to and including {day}, and {price} from {date}.',
    versionRetiredSwitchCancelLapses:
        'With the switch, cancelling without notice is no longer available. Your term stays as it is.',
    versionRetiredSwitchConfirm: 'Confirm switch',
    versionRetiredSwitched: 'You are on version {version} now.',
    bundleRetiredTitle: 'Version {version} of {bundle} is being retired',
    bundleRetiredLead:
        'From {date}, {bundle} continues on version {version}, on that version’s terms.',
    bundleRetiredCaption: 'Your version and the one {bundle} continues on',
    bundleRetiredCancel:
        'Up to and including {date}, you may cancel {bundle} without its minimum term, for the end of the billing period running.',
    bundleRetiredNoAction: 'If you do nothing, {bundle} continues on the new version from then on.',
    bundleRetiredSwitchTitle: 'Switch {bundle} to version {version} now?',
    bundleRetiredSwitchHeld:
        '{bundle} runs on version {version} from now on. Up to and including {day} you keep paying {held} for it, from {date} {price}.',
    bundleRetiredSwitchNextPeriod:
        '{bundle} runs on version {version} from now on. From its next billing period on {date}, you pay {price} for it.',
    bundleRetiredSwitchCancelLapses:
        'With the switch, cancelling without the minimum term is no longer available. The booking’s term stays as it is.',
    bundleRetiredSwitched: '{bundle} runs on version {version} now.',
    bundleOfferTitle: 'Version {version} of {bundle}',
    bundleOfferLeadImprovement:
        'This version of {bundle} offers more and costs no more. A switch applies at once, costs nothing, and keeps the booking’s billing period and term.',
    bundleOfferLeadMoreForMore:
        'This version of {bundle} offers more and costs more. A switch applies at once; for the rest of the booking’s current billing period the prorated difference is charged.',
    bundleOfferLeadTakesAway:
        'This version of {bundle} includes less than yours. A switch applies at the end of the booking’s term; until then nothing changes.',
    bundleOfferConfirmMoreForMore:
        'The switch applies at once. For the rest of the booking’s current billing period the prorated difference is charged; from its next one the new price applies.',
    bundleOfferConfirmTakesAway:
        'The switch applies on {date}. From then {bundle} includes what the “New version” column shows — whatever is missing or lower there is gone. Until then nothing changes.',
    bundleOfferSwitchScheduled: '{bundle} switches to version {version} on {date}.',
    wizardTitle: 'Change plan',
    wizardClose: 'Close',
    wizardCurrent: 'Current',
    wizardBadgeCurrent: 'active',
    wizardBadgePopular: 'popular',
    wizardPriceUnitMonthly: 'net/month',
    wizardPriceUnitYearly: 'net/year',
    wizardPriceOnRequest: 'on request',
    wizardNotSoldInCycle: 'Not available in this rhythm',
    wizardStepChoose: 'Choose plan',
    wizardStepChooseIntro:
        'Choose the new plan and the billing cycle. The next step shows whether your usage fits and which features you gain or lose.',
    wizardStepPreview: 'Preview',
    wizardStepConfirm: 'Confirm',
    wizardNext: 'Next',
    wizardBack: 'Back',
    wizardPreviewLoading: 'Calculating preview …',
    wizardEffectiveAtLabel: 'Effective as of',
    wizardEffectiveImmediate: 'Effective immediately',
    wizardProrationTitle: 'Prorated billing',
    wizardProrationLine: 'Additional amount until the end of the period:',
    wizardProrationDays: 'days',
    wizardNewPeriodLine: 'New period from today:',
    wizardRemainderLine: 'Less the unused rest of the current period:',
    wizardEarlierContractCharged:
        'With the change we settle the discounts and price reductions of your current contract: we charge {amount} net more, on an invoice of its own.',
    wizardEarlierContractCredited:
        'With the change we settle the discounts and price reductions of your current contract: we credit you {amount} net, on an invoice of its own.',
    wizardLimitsTitle: 'Quotas compared',
    wizardLimitsUsed: 'Usage',
    wizardLimitsCurrent: 'Current',
    wizardLimitsTarget: 'New',
    wizardFeaturesGained: 'Newly unlocked',
    wizardFeaturesLost: 'Features you lose',
    wizardBlockersTitle: 'What stands in the way',
    wizardConfirmImmediate: 'The change takes effect immediately.',
    wizardConfirmScheduled: 'The change takes effect on',
    wizardConfirmAction: 'Confirm change',
    wizardConfirmInProgress: 'Changing …',
    wizardConfirmPriceTitle: 'Price overview',
    wizardConfirmProratedNow: 'Prorated amount due today',
    wizardConfirmDueNow: 'Due today',
    wizardConfirmRecurringNext: 'Regular price from the next period',
    wizardConfirmRecurringFrom: 'Regular price due from',
    wizardConfirmPerCycleMonthly: 'per month',
    wizardConfirmPerCycleYearly: 'per year',
    wizardConfirmTrialNote: 'Nothing is charged during the trial.',
    wizardConfirmRecurringTrialEnd: 'Regular price from the end of the trial',
    wizardChangeTypeUpgrade: 'Upgrade',
    wizardChangeTypeDowngrade: 'Downgrade',
    wizardChangeTypeCycle: 'Cycle change',
    wizardChangeTypeNoop: 'No change',
    wizardSubscriptionChanged:
        'Your subscription changed in the meantime, so nothing was changed. We have worked out the preview again; please check it before you confirm.',
    addOnEnds:
        '{bundleName} is included in {coveredBy}. Your add-on ends with this change, and we credit you {amount} for the time after that.',
    addOnEndsNothingToCredit: ERROR_MESSAGES_EN.ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT,
    addOnEndedAtRetirement:
        '{bundleName} was to be included in {coveredBy} from {date}, as your current version is retired. Your add-on therefore ends as of that day, and we credit you {amount} for the time after that. If your new choice does not include it, you can book it again afterwards.',
    addOnEndedAtRetirementNothingToCredit:
        ERROR_MESSAGES_EN.ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT,
    addOnEndsWhenChangeTakesEffect:
        '{bundleName} is included in {coveredBy}, so your add-on ends on {date}, when the change takes effect.',
    addOnEndsAtRetirement:
        '{bundleName} is included in {coveredBy}, so your add-on ends on {date}, when your subscription moves to the new version.',
    addOnOverlaps: ERROR_MESSAGES_EN.ADD_ON_OVERLAPS_UNTIL,
    addOnDueAfterCredit: 'Due today after the credit',
    addOnCreditedToAccount:
        'After the credit you pay nothing today; {amount} is credited to your account.',
    openPeriodsCharged:
        'We have not yet charged you {amount} net for {from} to {lastDay}. We do so with the change and invoice it separately.',
    openPeriodsOfAddOnsCharged:
        'We have not yet charged you {amount} net for {addOns} from {from} to {lastDay}. We do so with the change and invoice it separately.',
    addOnEndsOnConfirming:
        '{coveredBy} includes every feature of {bundleName}. {bundleName} ends once you confirm, and we credit you {amount} of what you paid for it.',
    addOnEndsOnConfirmingNothingToCredit:
        '{coveredBy} includes every feature of {bundleName}, so {bundleName} ends once you confirm.',
    subscriptionChangedBeforeConfirming:
        'Your subscription changed in the meantime, so nothing was done. We have worked out again what confirming does; please check it before you confirm.',
    packageSnapshotTitle: 'Your plan as you concluded it',
    packageSnapshotSubtitle:
        'The plan as it was offered when you concluded it. Later changes are not shown here.',
    packageSnapshotCapturedAt: 'Recorded on',
    packageSnapshotName: 'Plan concluded',
    packageSnapshotCycleLabel: 'Billing cycle',
    packageSnapshotBundlesLabel: 'Included add-ons',
    packageSnapshotBundlesEmpty: 'No add-ons included.',
    packageSnapshotBundlesUnknown: 'Name not available: {count}',
    packageSnapshotPriceMonthly: 'Monthly price',
    packageSnapshotPriceYearly: 'Yearly price',
    packageSnapshotPriceTotal: 'Total price',
    packageSnapshotNone: 'This subscription was not created through a website offer.',
    priceSummaryFeatures: '{count} features',
    priceSummaryOneFeature: '1 feature',
    errorLabel: 'Error',
    myBundlesTitle: 'My add-ons',
    myBundlesSubtitle:
        'Add-ons you booked on top of your plan, each with its minimum term and cancellation date.',
    myBundlesEmpty: 'You have not booked an add-on yet.',
    myBundlesEmptyPrefix: 'You have not booked an add-on yet. Use',
    myBundlesEmptySuffix: 'to extend your plan with additional features & quotas.',
    myBundlesBookedSince: 'Booked since',
    myBundlesCanceledAt: 'Canceled on',
    myBundlesRunsUntil: 'runs until',
    myBundlesCancelInProgress: 'Canceling …',
    myBundlesBookInProgress: 'Booking …',
    myBundlesCancelConfirm:
        'Really cancel this add-on? The cancellation takes effect on the next possible date.',
    myBundlesStatusCanceledPending: 'Canceled',
    myBundlesStatusEnded: 'Ended',
    myBundlesAddBundleLabel: 'Add-on',
    myBundlesAddSelectPlaceholder: '— please select —',
    myBundlesPricePerMonthShort: '/ mo',
    myBundlesHiddenIncompatible:
        'Not available with your plan {plan} and therefore not shown: {count}',
    myBundlesMinimumTermLabel: 'Minimum term (months, optional)',
    myBundlesMinimumTermPlaceholder: "empty: your provider's default",
    paymentMethodTitle: 'Payment method',
    paymentMethodNone: 'No payment method yet.',
    paymentMethodCard: '{brand} ending in {last4}, valid until {expiry}',
    paymentMethodCardFallback: 'Card',
    paymentMethodSepa: 'SEPA Direct Debit from the account ending in {last4}',
    paymentMethodMandate: 'Mandate reference {reference}',
    paymentMethodAdd: 'Add payment method',
    paymentMethodChange: 'Change payment method',
    paymentMethodGatewayNote:
        "You enter the card or IBAN in the payment provider's form. We never keep the full number here, only a reference to it and the details you recognise the payment method by, such as its last four digits.",
    paymentMethodReplaceWait:
        'A new card is charged at once for what is due; a new direct debit no earlier than {date}, the notice period after it is announced.',
    paymentMethodLoadFailed: 'The payment method could not be loaded.',
    paymentMethodChangeFailed: "The payment provider's form could not be opened.",
    billingDetailsTitle: 'Billing details',
    billingDetailsCustomerNumber: 'Customer number',
    billingDetailsLegalName: 'Company name',
    billingDetailsVatId: 'VAT ID',
    billingDetailsTaxNumber: 'Tax number',
    billingDetailsBusiness: 'Customer type',
    billingDetailsBusinessTrue: 'Business',
    billingDetailsBusinessFalse: 'Consumer',
    billingDetailsHeldBack:
        'A new contract – for a plan change, say – is not possible like this yet.',
    billingDetailsMissing: 'Please add: {fields}.',
    billingAddressIncomplete:
        'Your billing address is not complete yet. Please add under “{section}”: {fields}.',
    billingDetailsTaxRefusal:
        'We cannot work out the VAT for your case yet ({reason}). Please get in touch with us.',
    scheduledChangeNotMade:
        'Your scheduled change to {plan} could not be made yet, so nothing was changed. Reason: {reason}',
    billingDetailsNotStated: 'not stated',
    billingDetailsIdentityNote:
        'We change the company name and tax identifiers on request, because your contracts and invoices are made out to them.',
    billingDetailsAddressLine1: 'Street and number',
    billingDetailsAddressLine2: 'Address line 2 (optional)',
    billingDetailsPostalCode: 'Postal code',
    billingDetailsCity: 'City',
    billingDetailsCountry: 'Country',
    billingDetailsCountryHint: 'Two letters, such as DE',
    billingDetailsInvoiceEmail: 'Email for invoices',
    billingDetailsSave: 'Save billing details',
    billingDetailsSaved: 'Billing details saved.',
    billingDetailsLoadFailed: 'The billing details could not be loaded.',
    billingDetailsSaveFailed: 'The billing details could not be saved.',
    billingDetailsFieldInvalid: '{field} is not valid.',
    billingDetailsChangedElsewhere: 'These details are changed elsewhere in this application.',
    invoicesTitle: 'Invoices for your subscription',
    invoicesIssuedBy: 'issued by {issuer}',
    invoicesEmpty: 'No invoice yet.',
    invoicesLoadFailed: 'The invoices could not be loaded.',
    accountTitle: 'Your account',
    accountOwed: 'Open: {amount}',
    accountOwedOverdue: 'Open: {amount}, of that overdue: {overdue}',
    accountCredit: 'Credit: {amount}, to be refunded',
    accountNothingOpen: 'Nothing is open.',
    accountLoadFailed: 'Your account could not be loaded.',
    accountPayNow: 'Pay now',
    accountPayNowHint:
        'Paid by card, your account opens again at once; by direct debit, once it is collected on {date} and the bank confirms it.',
    accountPayFailed: 'The payment could not be started.',
    accountPaidNow: 'Paid. Thank you.',
    accountPayPending: 'The payment is on its way. Your account opens again once it is there.',
    accountPayAnnounced:
        'The direct debit is announced. Your account opens again once the bank confirms it.',
    accountPayRefused: 'The payment was refused. Please enter another payment method.',
    accountPayNoMethod: 'Please enter a payment method first.',
    accountPayWaiting: 'Your payment method cannot be charged yet. Please check or replace it.',
    accountPayOnItsWay: 'A payment is on its way already.',
    accountPayPageOpen:
        'A payment page for an open invoice is still open. The payment link in the email leads to it, and you can pay the invoice on that page. So that nothing is paid twice, you can pay it here again only once the page is closed. In that case, please try again tomorrow.',
    accountPayNotSentYet:
        'Your latest invoice is still on its way to you. Once it has arrived, it is collected as it says.',
    invoicesColumnNumber: 'Number',
    invoicesColumnIssued: 'Issued on',
    invoicesColumnPeriod: 'Service period',
    invoicesColumnDue: 'Due on',
    invoicesColumnTotal: 'Amount',
    invoicesColumnStanding: 'Standing',
    invoicesColumnDocument: 'Document',
    invoicesPeriod: '{from} – {until}',
    invoicesDownload: 'Download',
    invoicesDownloadInvoice: 'Download invoice {number}',
    invoicesDownloadTestInvoice: 'Download test invoice {number}',
    invoiceTestOperation: 'Test',
    invoicesDocumentFollows: 'Document follows',
    invoicesMore: 'More invoices',
    invoicesMoreFailed: 'More invoices could not be loaded.',
    invoicesDownloadFailed: 'The document could not be loaded.',
    invoiceCancellationOf: 'Cancels {number}',
    invoiceReplacementOf: 'Replaces {number}',
    invoiceCancelledBy: 'Cancelled by {number}',
    invoiceReplacedBy: 'Replaced by {number}',
    invoicePaymentOpen: 'Open',
    invoicePaymentOverdue: 'Overdue',
    invoicePaymentOpenPart: 'Open: {owed} of {total}',
    invoicePaymentOverduePart: 'Overdue: {owed} of {total}',
    invoicePaymentReversed: 'Payment reversed on {day}',
    invoicePaymentPaid: 'Paid on {day}',
    invoicePaymentToBeRefunded: 'To be refunded',
    invoicePaymentToBeRefundedPart: 'To be refunded: {open} of {total}',
    invoicePaymentRefunded: 'Refunded on {day}',
    invoicePaymentNothingToPay: 'There is nothing to pay for this invoice',
    confirmationsTitle: 'Contract confirmations',
    confirmationsEmpty: 'No contract confirmation yet.',
    confirmationLine: '{plan}, concluded on {concluded}, in force from {firstDay}',
    confirmationNoPlan: 'Contract',
    confirmationBeingMade: 'Confirmation being made',
    confirmationDownload: 'Download the contract confirmation of {concluded}',
    confirmationDownloadTest: 'Download the test contract confirmation of {concluded}',
    maintenanceAnnounced: 'Planned maintenance from {start} to {end}.',
    maintenanceTitle: 'Under maintenance',
    maintenanceUntil: 'The application is being maintained and is expected back at {end}.',
    maintenanceNoEnd: 'The application is being maintained and will be back shortly.',
    maintenanceOverrun: 'The maintenance is taking longer than announced.',
    maintenanceRefused:
        'What was just done was not carried out. Please repeat it once maintenance is over.',
    maintenanceResumes: 'This page carries on by itself once the maintenance is over.',
    accessReasonOverdue: 'Since {date}: invoice {number} was not paid by its due date.',
    accessReasonOverdueUnnamed: 'Since {date}: an invoice was not paid by its due date.',
    accessReasonSuspended: 'Since {date}: suspended by your provider.',
    accessReasonEnded: 'Since {date}: the subscription has ended.',
    accessReasonEndedDays:
        'Read-only period until the end of {readOnlyUntil}, deletion on {deletesOn}.',
    accessReasonEndedDeletionDue:
        'Read-only period until the end of {readOnlyUntil}; deletion has been due since {deletesOn}. Until it happens, you can still read your data.',
    accessReasonDeleting: 'Since {date}: the account is being deleted.',
    accessAskBilling: 'Whoever looks after billing in your organisation can pay it.',
    accessExport: "Export the account's data",
    accessExportFailed: 'The export could not be downloaded.',
    accessKeepHeading: 'Keep for your own records',
    accessKeepLine: '{label}: {count}',
    returnAction: 'Subscribe again',
    returnIntro:
        "Choose a plan and a billing rhythm. The new subscription runs on today's prices and terms.",
    returnPlansLoadFailed: 'The plans could not be loaded.',
    returnNoPlans: 'No plan can be subscribed to here at the moment.',
    returnPriceNet: '{net} {unit}',
    returnPriceWithTax: 'Including VAT: {gross} {per}',
    returnWithdrawnFeatures: 'Limited availability in this plan:',
    returnSetOff:
        'Less the unused rest of your previous subscription to the end of {end} ({days} of {total} days): {amount}',
    returnSetOffCoversAll:
        'You pay nothing today for the first period: the rest of your previous subscription covers it.',
    returnSetOffExcessLapses:
        'The rest is {amount} more than the price. That amount lapses; it is neither refunded nor credited.',
    returnEarlierContractCharged:
        'On an invoice of its own we add {amount} net for your previous subscription: a price reduction there ends today.',
    returnEarlierContractCredited:
        'On an invoice of its own we credit you {amount} net from your previous subscription.',
    returnOpenPeriodsCharged:
        'We have not yet charged you {amount} net for {from} to {lastDay}. We do so with the new subscription and invoice it separately.',
    returnPeriod: 'Starts on {start}; the first period runs to the end of {end}.',
    returnNotice: "Can be cancelled to the end of a period with {days} days' notice.",
    returnNoticeOne: "Can be cancelled to the end of a period with {days} day's notice.",
    returnNoNotice: 'Can be cancelled to the end of any period.',
    returnDeletionLifted: 'Your data is then no longer deleted on {deletesOn}.',
    returnOpensAtOnce: 'The account can be changed again at once.',
    returnUnpaidStays: 'An invoice still unpaid keeps the account read-only until it is paid.',
    returnPaymentMethodByBilling: 'Whoever looks after billing in your organisation can enter it.',
    returnConfirm: 'Subscribe and pay',
    returnConfirmInProgress: 'Subscribing …',
    issueMessages: ERROR_MESSAGES_EN,
    issueValues: REFUSAL_VALUE_NAMES_EN,
};

/** Default map for the given UI locale — fallback layer under the `i18n` prop. */
export function defaultTenantPlanSectionI18n(locale: SaLocale): TenantPlanSectionI18n {
    return locale === 'en' ? DEFAULT_I18N_EN : DEFAULT_I18N_DE;
}

/**
 * The strings `PlanChangeWizard` takes.
 *
 * A projection of `TenantPlanSectionI18n` with the `wizard` prefix dropped, so
 * the wizard's own template reads `i18n.stepChoose` rather than
 * `i18n.wizardStepChoose`.
 */
export interface PlanChangeWizardI18n extends TaxNoteI18n, IssueSentenceI18n {
    title: string;
    close: string;
    currentLabel: string;
    cycleMonthly: string;
    cycleYearly: string;
    badgeCurrent: string;
    badgePopular: string;
    priceUnitMonthly: string;
    priceUnitYearly: string;
    priceOnRequest: string;
    notSoldInCycle: string;
    stepChoose: string;
    stepChooseIntro: string;
    stepPreview: string;
    stepConfirm: string;
    next: string;
    /** Instead of the next step, where the reader may not change the plan. */
    changedByAdministration: string;
    back: string;
    previewLoading: string;
    effectiveAtLabel: string;
    effectiveImmediate: string;
    prorationTitle: string;
    prorationLine: string;
    prorationDays: string;
    newPeriodLine: string;
    remainderLine: string;
    /** See `TenantPlanSectionI18n.wizardEarlierContractCharged`. */
    earlierContractCharged: string;
    /** See `TenantPlanSectionI18n.wizardEarlierContractCredited`. */
    earlierContractCredited: string;
    limitsTitle: string;
    limitsUsed: string;
    limitsCurrent: string;
    limitsTarget: string;
    featuresGained: string;
    featuresLost: string;
    blockersTitle: string;
    confirmImmediate: string;
    confirmScheduled: string;
    deferredLead: string;
    deferredBody: string;
    deferredAlternative: string;
    deferredKeepYearly: string;
    deferredAcknowledge: string;
    downgradeLead: string;
    downgradeLeadQuotasOnly: string;
    downgradeBody: string;
    downgradeAcknowledge: string;
    cycleChangeLead: string;
    cycleChangeBody: string;
    cycleChangeAcknowledge: string;
    confirmAction: string;
    confirmInProgress: string;
    confirmPriceTitle: string;
    confirmProratedNow: string;
    confirmDueNow: string;
    confirmRecurringNext: string;
    confirmRecurringFrom: string;
    perCycleMonthly: string;
    perCycleYearly: string;
    confirmTrialNote: string;
    confirmRecurringTrialEnd: string;
    changeTypeUpgrade: string;
    changeTypeDowngrade: string;
    changeTypeCycle: string;
    changeTypeNoop: string;
    /** Refused with `SUBSCRIPTION_CHANGED` at the confirmation; the preview is asked again. */
    subscriptionChanged: string;
    addOnEnds: string;
    addOnEndsNothingToCredit: string;
    addOnEndedAtRetirement: string;
    addOnEndedAtRetirementNothingToCredit: string;
    addOnEndsWhenChangeTakesEffect: string;
    addOnOverlaps: string;
    addOnDueAfterCredit: string;
    addOnCreditedToAccount: string;
    /** See `TenantPlanSectionI18n.openPeriodsCharged`. */
    openPeriodsCharged: string;
    /** See `TenantPlanSectionI18n.openPeriodsOfAddOnsCharged`. */
    openPeriodsOfAddOnsCharged: string;
    /** See `TenantPlanSectionI18n.issueMessages`. */
    issueMessages: Partial<Record<string, string>>;
}

/**
 * The sentences a dialog says of the add-ons beside a booking or the undoing
 * of a cancellation: an add-on that ends does so once the reader confirms,
 * not "with this change" as on a plan change; the rest read the same.
 */
export function addOnCreditsOnConfirmingI18n(i18n: TenantPlanSectionI18n): AddOnCreditsI18n {
    return {
        addOnEnds: i18n.addOnEndsOnConfirming,
        addOnEndsNothingToCredit: i18n.addOnEndsOnConfirmingNothingToCredit,
        addOnEndedAtRetirement: i18n.addOnEndedAtRetirement,
        addOnEndedAtRetirementNothingToCredit: i18n.addOnEndedAtRetirementNothingToCredit,
        addOnEndsWhenChangeTakesEffect: i18n.addOnEndsWhenChangeTakesEffect,
        addOnOverlaps: i18n.addOnOverlaps,
        addOnDueAfterCredit: i18n.addOnDueAfterCredit,
        addOnCreditedToAccount: i18n.addOnCreditedToAccount,
        issueMessages: i18n.issueMessages,
    };
}

/**
 * The sentences a retirement's card says of the add-ons the move on its date
 * ends: on that day, as the move does it by itself, not as "the change" — the
 * card offers a switch of its own, which ends them now. The rest read the same.
 */
export function addOnCreditsAtRetirementI18n(i18n: TenantPlanSectionI18n): AddOnCreditsI18n {
    return { ...i18n, addOnEndsWhenChangeTakesEffect: i18n.addOnEndsAtRetirement };
}

/**
 * Builds the wizard's strings from the section's.
 *
 * Here rather than inline in `TenantPlanSection.vue`, because the wizard is an
 * exported component: a consumer who mounts it directly would otherwise have to
 * reproduce every key of this mapping by hand.
 */
export function planChangeWizardI18n(i18n: TenantPlanSectionI18n): PlanChangeWizardI18n {
    return {
        title: i18n.wizardTitle,
        close: i18n.wizardClose,
        currentLabel: i18n.wizardCurrent,
        cycleMonthly: i18n.cycleMonthly,
        cycleYearly: i18n.cycleYearly,
        badgeCurrent: i18n.wizardBadgeCurrent,
        badgePopular: i18n.wizardBadgePopular,
        priceUnitMonthly: i18n.wizardPriceUnitMonthly,
        priceUnitYearly: i18n.wizardPriceUnitYearly,
        priceOnRequest: i18n.wizardPriceOnRequest,
        notSoldInCycle: i18n.wizardNotSoldInCycle,
        stepChoose: i18n.wizardStepChoose,
        stepChooseIntro: i18n.wizardStepChooseIntro,
        stepPreview: i18n.wizardStepPreview,
        stepConfirm: i18n.wizardStepConfirm,
        next: i18n.wizardNext,
        changedByAdministration: i18n.wizardChangedByAdministration,
        back: i18n.wizardBack,
        previewLoading: i18n.wizardPreviewLoading,
        effectiveAtLabel: i18n.wizardEffectiveAtLabel,
        effectiveImmediate: i18n.wizardEffectiveImmediate,
        prorationTitle: i18n.wizardProrationTitle,
        prorationLine: i18n.wizardProrationLine,
        prorationDays: i18n.wizardProrationDays,
        newPeriodLine: i18n.wizardNewPeriodLine,
        remainderLine: i18n.wizardRemainderLine,
        earlierContractCharged: i18n.wizardEarlierContractCharged,
        earlierContractCredited: i18n.wizardEarlierContractCredited,
        limitsTitle: i18n.wizardLimitsTitle,
        limitsUsed: i18n.wizardLimitsUsed,
        limitsCurrent: i18n.wizardLimitsCurrent,
        limitsTarget: i18n.wizardLimitsTarget,
        featuresGained: i18n.wizardFeaturesGained,
        featuresLost: i18n.wizardFeaturesLost,
        blockersTitle: i18n.wizardBlockersTitle,
        confirmImmediate: i18n.wizardConfirmImmediate,
        confirmScheduled: i18n.wizardConfirmScheduled,
        deferredLead: i18n.wizardDeferredLead,
        deferredBody: i18n.wizardDeferredBody,
        deferredAlternative: i18n.wizardDeferredAlternative,
        deferredKeepYearly: i18n.wizardDeferredKeepYearly,
        deferredAcknowledge: i18n.wizardDeferredAcknowledge,
        downgradeLead: i18n.wizardDowngradeLead,
        downgradeLeadQuotasOnly: i18n.wizardDowngradeLeadQuotasOnly,
        downgradeBody: i18n.wizardDowngradeBody,
        downgradeAcknowledge: i18n.wizardDowngradeAcknowledge,
        cycleChangeLead: i18n.wizardCycleChangeLead,
        cycleChangeBody: i18n.wizardCycleChangeBody,
        cycleChangeAcknowledge: i18n.wizardCycleChangeAcknowledge,
        confirmAction: i18n.wizardConfirmAction,
        confirmInProgress: i18n.wizardConfirmInProgress,
        confirmPriceTitle: i18n.wizardConfirmPriceTitle,
        confirmProratedNow: i18n.wizardConfirmProratedNow,
        confirmDueNow: i18n.wizardConfirmDueNow,
        confirmRecurringNext: i18n.wizardConfirmRecurringNext,
        confirmRecurringFrom: i18n.wizardConfirmRecurringFrom,
        perCycleMonthly: i18n.wizardConfirmPerCycleMonthly,
        perCycleYearly: i18n.wizardConfirmPerCycleYearly,
        confirmTrialNote: i18n.wizardConfirmTrialNote,
        confirmRecurringTrialEnd: i18n.wizardConfirmRecurringTrialEnd,
        changeTypeUpgrade: i18n.wizardChangeTypeUpgrade,
        changeTypeDowngrade: i18n.wizardChangeTypeDowngrade,
        changeTypeCycle: i18n.wizardChangeTypeCycle,
        changeTypeNoop: i18n.wizardChangeTypeNoop,
        subscriptionChanged: i18n.wizardSubscriptionChanged,
        addOnEnds: i18n.addOnEnds,
        addOnEndsNothingToCredit: i18n.addOnEndsNothingToCredit,
        addOnEndedAtRetirement: i18n.addOnEndedAtRetirement,
        addOnEndedAtRetirementNothingToCredit: i18n.addOnEndedAtRetirementNothingToCredit,
        addOnEndsWhenChangeTakesEffect: i18n.addOnEndsWhenChangeTakesEffect,
        addOnOverlaps: i18n.addOnOverlaps,
        addOnDueAfterCredit: i18n.addOnDueAfterCredit,
        addOnCreditedToAccount: i18n.addOnCreditedToAccount,
        openPeriodsCharged: i18n.openPeriodsCharged,
        openPeriodsOfAddOnsCharged: i18n.openPeriodsOfAddOnsCharged,
        taxNoteByKind: i18n.taxNoteByKind,
        taxNoteNet: i18n.taxNoteNet,
        taxNoteDetailsMissing: i18n.taxNoteDetailsMissing,
        taxNoteDueGross: i18n.taxNoteDueGross,
        issueMessages: i18n.issueMessages,
        issueValues: i18n.issueValues,
        issueNames: i18n.issueNames,
        billingDetailsTitle: i18n.billingDetailsTitle,
        billingAddressIncomplete: i18n.billingAddressIncomplete,
        billingDetailsTaxRefusal: i18n.billingDetailsTaxRefusal,
        scheduledChangeNotMade: i18n.scheduledChangeNotMade,
        requestFailed: i18n.requestFailed,
        billingDetailsAddressLine1: i18n.billingDetailsAddressLine1,
        billingDetailsAddressLine2: i18n.billingDetailsAddressLine2,
        billingDetailsPostalCode: i18n.billingDetailsPostalCode,
        billingDetailsCity: i18n.billingDetailsCity,
        billingDetailsCountry: i18n.billingDetailsCountry,
        billingDetailsInvoiceEmail: i18n.billingDetailsInvoiceEmail,
    };
}
