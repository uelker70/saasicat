// AUTO-GENERATED — do not edit manually.
//
// Source: @saasicat/spec/schemas/subscriber-ledger.schema.json
// Regenerate: `pnpm --filter @saasicat/core gen:types`
// Drift gate: tests/codegen-drift.test.js fails the PR when the schema and
// the generated output diverge.

/**
 * What made the charge arise. activation: the first period of a subscription. renewal: a later period. planChange: what an immediate plan change adds. bundleBooking: the first, short period of an add-on. bundleChange: what an add-on's switch to a dearer version adds for the rest of its period. credit: a decision that reduces what is owed. correction: a counter-entry by which what an earlier charge asks falls, in whole or in part, which is how the append-only journal answers a mistake; only the cancellation of the invoice the charge stood on writes one, and only that cancellation's replacement invoices it. reductionTakenBack: a reduction granted in advance, taken back for the days it no longer covers — the feature it was granted for came back, or what it reduced ended at once — or for what the period no longer costs once a cancellation lowered it; a discount on another invoice than the charge a cancellation lowered is taken back so too, in the share the charge fell. restTakenBack: what a cancellation takes back of the unused rest of a period it left costing less, where that rest was credited on another invoice or set off against the period that replaced it; the invoice run invoices it.
 */
export type SubscriberChargeOrigin =
    | 'activation'
    | 'renewal'
    | 'planChange'
    | 'bundleBooking'
    | 'bundleChange'
    | 'credit'
    | 'correction'
    | 'reductionTakenBack'
    | 'restTakenBack';
/**
 * Which kind of contract line the charge realises.
 */
export type SubscriberChargeSource = 'plan' | 'bundle' | 'discount';

/**
 * One charge in a subscriber's account: an amount that became due for a period, derived from a line of the contract in force. The journal is append-only — a charge is never updated, and a mistake is answered with a counter-entry rather than an edit, so the account says what happened rather than what somebody thinks today. A charge is net: the tax is decided by the tax adapter when the charge is invoiced, from the subscriber's origin on that day, and computed once per rate on the invoice.
 */
export interface SubscriberCharge {
    /**
     * The charge's own identifier. Never shown to a customer as an invoice number: invoice numbering is sequential, gapless and legally constrained per country, and an identifier somebody has already seen on a screen cannot become one later without confusion.
     */
    id: string;
    /**
     * The party the contract is concluded with, whose account this is. It outlives the tenant.
     */
    subscriberId: string;
    /**
     * The tenant the subscription belonged to when the charge arose.
     */
    tenantId: string;
    /**
     * The subscription the charge arose on. Part of the natural key.
     */
    subscriptionId: string;
    /**
     * The contract whose line the charge realises.
     */
    contractId: string;
    /**
     * The contract line the charge came from, so that every invoice line can be traced back to what was agreed.
     */
    contractLineItemId: string;
    origin: SubscriberChargeOrigin;
    source: SubscriberChargeSource;
    /**
     * Which thing of its source the charge is for, stable across contracts: the subscription id for the plan, the booking id for an add-on, the discount's key for a discount, `<key>@<bookingId>` for what a promotion in it takes off an add-on, and `<key>#<n>` for the n-th further move of a withdrawal's reduction from the same moment and of the same origin, where what its period costs changed more than once — and for a correction, the invoice it was corrected on and the charge it corrects, `<invoiceId>/<chargeId>`, so that each correction is an entry of its own; what a cancellation moves of a rest, or of a discount on another invoice, names the cancelled invoice and the entry it moves the same way. Part of the natural key (subscriptionId, source, sourceRef, periodStart, origin), which is unique — a charge derived twice is written once.
     */
    sourceRef: string;
    /**
     * The start of the period the charge belongs to — the grouping key for an invoice.
     */
    periodStart: string;
    periodEnd: string;
    /**
     * ISO 4217, as the contract line records it — recorded per charge so that a charge written in 2026 still means what it meant after the configured currency changes.
     */
    currency: string;
    /**
     * Net, rounded to the currency's decimal places once, when the charge is written; the written figure is the truth from then on. Negative for a discount and a credit; a correction has the sign that moves its charge towards nothing — negative for a charge that asks, positive for a discount.
     */
    amountNet: number;
    /**
     * When the amount became due. The account is ordered by this, not by when the row was written.
     */
    bookedAt: string;
    /**
     * On a correction, what it corrects and why; null on every other charge.
     */
    correction: SubscriberChargeCorrection | null;
    createdAt: string;
}
/**
 * What a counter-entry corrects: a charge that stood on an invoice cancelled because the charge was not owed, or not in full. The counter-entry carries the corrected charge's contract line, source and period, and the amount by which what is owed falls.
 */
export interface SubscriberChargeCorrection {
    /**
     * The charge it corrects. Never a correction: a counter-entry is not corrected in turn, the charge it corrects is.
     */
    chargeId: string;
    /**
     * The invoice the charge stood on when it was corrected, the one cancelled.
     */
    invoiceId: string;
    /**
     * Why, as the cancellation gave it; something besides blanks.
     */
    reason: string;
}
