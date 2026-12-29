// What a subscriber is told, and the record that they were.
//
// A notice goes to the administrators of the tenant a subscription belongs to,
// in the application's words and through its channels. The platform decides
// when one is due and keeps the record; the application says who it went to
// and how. A notice about collecting an invoice is kept here too, and goes to
// the subscriber's invoice email instead (`invoice-collection-notice.types.ts`).

import type { BundleVersionOfferView } from './bundle-version-offer.types.js';
import type { DeletionReminderNotice } from './deletion-reminder.types.js';
import type {
    EndedAtOnceNotice,
    FeatureWithdrawalLiftedNotice,
    FeatureWithdrawnNotice,
} from './feature-withdrawal.types.js';
import type {
    BundleVersionRetiredNotice,
    BundleVersionRetirementReminder,
} from './bundle-version-retirement.types.js';
import type { BillingCycle } from './promo-code.types.js';
import type { VersionOfferView } from './version-offer.js';
import type {
    VersionRetiredNotice,
    VersionRetirementReminder,
} from './version-retirement.types.js';

/** What a notice is about. */
export type SubscriptionNoticeKind =
    | 'version-offered'
    | 'version-retired'
    | 'version-retirement-reminder'
    | 'bundle-version-retired'
    | 'bundle-version-retirement-reminder'
    | 'bundle-version-offered'
    | 'feature-withdrawn'
    | 'feature-withdrawal-lifted'
    | 'ended-at-once'
    | 'add-on-ended-by-change'
    | 'activation-contract-due'
    | 'collection-failed'
    | 'collection-announced'
    | 'collection-reversed'
    | 'invoice-payment-link'
    | 'deletion-reminder';

/** Which notice: there is one per subscription, kind and subject. */
export interface SubscriptionNoticeKey {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly kind: SubscriptionNoticeKind;
    /**
     * What it is about. For `version-offered`, the id of the version offered;
     * for `version-retired`, the id of the version retired — so a subscription
     * is told of a version's retirement once, whichever announcement it came
     * with. The announcement is in the notice as `retirementId`. For
     * `version-retirement-reminder`, the id of the version retired as well: a
     * subscription is reminded of a version's retirement once. For
     * `bundle-version-retired`, the id of the add-on version retired: a
     * subscription holds one booking of an add-on, so that booking is told of
     * the retirement once. For `bundle-version-retirement-reminder`, the id of
     * the add-on version retired as well: that booking is reminded of it once.
     * For `bundle-version-offered`, the id of the add-on version offered: that
     * booking is told of the version once. For `feature-withdrawn` and
     * `feature-withdrawal-lifted`, the id of the withdrawal: a subscription is
     * told of each once. For `ended-at-once`, the id of what ended — the
     * subscription, or the booking — which ends once. For
     * `add-on-ended-by-change`, `addOnEndedByChangeSubjectOf`'s
     * `<booking id>@<moment>`: a booking ends once. For
     * `activation-contract-due`, the moment of the activation as ISO 8601: a
     * subscription is activated once at a moment. For `collection-failed`,
     * the key of the attempt that failed; for `collection-announced`, the key
     * of the attempt announced; for `collection-reversed`, the key of the
     * attempt whose payment was reversed, or of the page it was made on: each
     * is told once. For `invoice-payment-link`, the id of the link: each link
     * is mailed once. For `deletion-reminder`, the id of the end and the lead
     * time, `deletionReminderSubjectOf`'s `<end id>:<days>`: an end is reminded
     * once per lead time.
     */
    readonly subject: string;
}

/** Who a notice went to and how, in the application's own terms. */
export interface SubscriptionNoticeDelivery {
    /** The addresses, or user ids, it was sent to. Empty where nobody could be told. */
    readonly recipients: readonly string[];
    /** The way it went — `email`, `in-app`, whatever the application calls it. */
    readonly channel: string;
}

/** A notice as it is kept. */
export interface SubscriptionNoticeRecord extends SubscriptionNoticeKey {
    readonly id: string;
    /** The notice as it was last handed to the application: a `SubscriptionNotice`. */
    readonly content: unknown;
    readonly createdAt: Date;
    /**
     * When a run took it on to deliver it. Null where no run holds it — before
     * the first attempt, and again after an attempt that failed.
     */
    readonly claimedAt: Date | null;
    /** When the application confirmed it sent it; null until then. */
    readonly deliveredAt: Date | null;
    /**
     * Who it went to and how; set together with `deliveredAt`. Its recipients
     * are empty once they were forgotten.
     */
    readonly delivery: SubscriptionNoticeDelivery | null;
    /** How many it went to; set together with `deliveredAt`, and kept when the recipients go. */
    readonly recipientCount: number | null;
    /**
     * When its recipients were forgotten because its tenant was deleted
     * (`SC-PRIV-029`); null while they are kept.
     */
    readonly recipientsForgottenAt: Date | null;
}

/**
 * A newer version of the subscription's plan is now offered to it. Sent once
 * per version, when the offer appears beside the plan — the notice and the
 * offer say the same thing.
 */
export interface VersionOfferedNotice {
    readonly kind: 'version-offered';
    readonly tenantId: string;
    readonly subscriptionId: string;
    /** The offer as `GET billing/version-offer` answers it at the moment the notice is due. */
    readonly offer: VersionOfferView;
}

/**
 * A newer version of an add-on a booking is on is now offered to it. Sent once
 * per booking and version, when the offer appears beside the add-on — the
 * notice and the offer say the same thing.
 */
export interface BundleVersionOfferedNotice {
    readonly kind: 'bundle-version-offered';
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly subscriptionBundleId: string;
    /** The offer as the list of the tenant's bookings shows it at the moment the notice is due. */
    readonly offer: BundleVersionOfferView;
}

/** What ended a booking because something holds every feature of it now. */
export type AddOnEndedBy =
    | {
          readonly kind:
              | 'plan-change'
              | 'onboarding'
              | 'version-switch'
              | 'retirement-switch'
              | 'retirement-move'
              | 'offer';
          readonly planKey: string;
      }
    | { readonly kind: 'booking' | 'reactivation'; readonly bundleKey: string }
    | {
          /**
           * The booking's own move at its date — onto the version it took for
           * the end of its term, or onto a retirement's replacement — which
           * the plan of that day and the other add-ons hold whole: it ends
           * instead of moving.
           */
          readonly kind: 'add-on-version-switch' | 'add-on-retirement-move';
          /** The version it would have moved onto. */
          readonly toBundleVersionId: string;
      };

/**
 * A booking ended because something holds every feature of it now — a change
 * of plan, the booking of another add-on, or the plan and the other add-ons
 * holding the version it would move onto at its date — and the unused rest of the
 * period charged for it is credited. Recorded before the booking ends, where a
 * contract is in force; the account credits from this record, under the
 * contract line that names it, and only where the booking ended at `endedAt`.
 * Kept, and never handed to the application to send: the contract the change
 * writes says it, and the invoice of the change credits it.
 */
export interface AddOnEndedByChangeNotice {
    readonly kind: 'add-on-ended-by-change';
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly subscriptionBundleId: string;
    /** The version the booking was on when it ended. */
    readonly bundleVersionId: string;
    readonly bundleName: string;
    /**
     * What holds its features now, as the subscriber knows them: the plan,
     * then each add-on holding the rest, joined by commas.
     */
    readonly coveredBy: string;
    /** ISO 8601. */
    readonly endedAt: string;
    readonly by: AddOnEndedBy;
}

/**
 * The subject a booking's end by a change is recorded under: the booking and
 * the moment, so an attempt that was taken back leaves its own record and a
 * later one records its own moment.
 */
export function addOnEndedByChangeSubjectOf(subscriptionBundleId: string, at: Date): string {
    return `${subscriptionBundleId}@${at.toISOString()}`;
}

/**
 * A plan was activated and its contract is written after it. Recorded with the
 * activation, on its transaction: whatever writes the contract later writes the
 * one agreed then (`SC-CHG-057`). Settled by any contract of the tenant that
 * begins at the activation or after it, whatever became of that one. Kept, and
 * never handed to the application to send: the contract says it.
 */
export interface ActivationContractDueNotice {
    readonly kind: 'activation-contract-due';
    readonly tenantId: string;
    readonly subscriptionId: string;
    /** When the plan was activated, ISO 8601: from then on the contract counts. */
    readonly activatedAt: string;
    readonly planKey: string;
    /** The version the activation bound; null where nothing in the installation reads plan versions. */
    readonly planVersionId: string | null;
    readonly billingCycle: BillingCycle;
    /** The version of the terms and the days of notice agreed by activating. */
    readonly termsVersion: string | null;
    readonly cancellationNoticeDays: number;
    /**
     * The end the contract the tenant left had as they activated the plan, ISO
     * 8601; null where it had none, or none ran. An end it has later and did not
     * have then was written since.
     */
    readonly contractLeftEndsAt: string | null;
    /**
     * When the promo code written with the activation was redeemed, ISO 8601:
     * a moment after the activation, by the store's clock. Null where none was.
     */
    readonly codeRedeemedAt: string | null;
    /**
     * The promo code sent with the activation where its store cannot redeem one
     * on the same write: it is redeemed right after, and is the activation's all
     * the same. Null where none was sent, or it was redeemed with the activation.
     */
    readonly codeRedeemedBeside: string | null;
}

/** A notice handed to the application to send. */
export type SubscriptionNotice =
    | VersionOfferedNotice
    | VersionRetiredNotice
    | VersionRetirementReminder
    | BundleVersionRetiredNotice
    | BundleVersionRetirementReminder
    | BundleVersionOfferedNotice
    | FeatureWithdrawnNotice
    | FeatureWithdrawalLiftedNotice
    | EndedAtOnceNotice
    | DeletionReminderNotice;
