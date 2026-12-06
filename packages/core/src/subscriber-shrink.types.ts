// What reducing a subscriber forgets and how each reduction is recorded.
//
// A subscriber whose tenants are all deleted and with whom no claim is left
// (`subscriberClaimsOf`) keeps only what its documents need: every contract
// and invoice carries its own copy of its details. It loses its invoice email,
// its address but the country — the country is part of its tax origin —,
// every payment method and every setup of one, and the recipients of the
// notices it was sent; at the gateway every customer it has is deleted. Its
// customer number, legal name, tax identifiers and the checks of its VAT id
// stay.
//
// A reduction runs in two steps with no gateway call inside a transaction: it
// begins, names the gateway customers to forget, forgets them one by one, and
// closes — shrunk, or abandoned where a tenant was linked or a claim arose in
// between. The record keeps no person: once closed, the gateway references in
// it are replaced by a count per account.

import type { SubscriberContactField } from './subscriber.types.js';

/** The contact fields a reduced subscriber loses, in the order every screen names them. */
export const SHRUNK_CONTACT_FIELDS = [
    'addressLine1',
    'addressLine2',
    'postalCode',
    'city',
    'invoiceEmail',
] as const satisfies readonly SubscriberContactField[];
export type ShrunkContactField = (typeof SHRUNK_CONTACT_FIELDS)[number];

/** A customer at a gateway that a begun reduction forgets. */
export interface GatewayCustomerToForget {
    /** The account in `config/saas.yaml#payments.accounts` the customer is at. */
    readonly gatewayAccount: string;
    readonly customerRef: string;
    /** The customer's payment methods, detached before it is deleted. */
    readonly paymentMethodRefs: readonly string[];
    /** When the gateway confirmed it gone; `null` while it is still to be forgotten. */
    readonly forgottenAt: Date | null;
}

/** How a reduction closed. */
export type SubscriberShrinkOutcome = 'shrunk' | 'abandoned';

/** Why a reduction was abandoned at its close: a tenant was linked, or a claim arose. */
export type SubscriberShrinkAbandonedBecause = 'tenant-linked' | 'claim-arose';

/**
 * What stops a reduction before its next step: the installation's mark
 * (`SC-PRIV-021`), or a gateway account `config/saas.yaml` no longer names,
 * whose customer could not be deleted.
 */
export type SubscriberShrinkHalt =
    'installation-unmarked' | 'installation-differs' | 'gateway-account-unconfigured';

/**
 * How a run closes a reduction: reduced — it brings the number of notices
 * whose recipients it forgot in the same transaction —, or abandoned, with why.
 */
export type SubscriberShrinkClose =
    | { readonly outcome: 'shrunk'; readonly notices: number }
    | { readonly outcome: 'abandoned'; readonly because: SubscriberShrinkAbandonedBecause };

/**
 * What a reduction forgot, in numbers. An abandoned one says what it had
 * forgotten by then: the gateway customers confirmed gone and the payment
 * methods and setups that were theirs, and no contact field.
 */
export interface SubscriberShrinkForgotten {
    readonly contact: readonly ShrunkContactField[];
    readonly paymentMethods: number;
    readonly paymentMethodSetups: number;
    /** The notices whose recipient was forgotten. */
    readonly notices: number;
    readonly gatewayCustomers: readonly {
        readonly gatewayAccount: string;
        readonly count: number;
    }[];
}

/** A failure a run met while it reduced the subscriber, as a code. */
export interface SubscriberShrinkFailure {
    readonly code: string;
    readonly at: Date;
}

/** One reduction of a subscriber, as a store reads it back. */
export interface SubscriberShrinkRecord {
    readonly id: string;
    readonly subscriberId: string;
    readonly startedAt: Date;
    /** `null` while it is under way. */
    readonly closedAt: Date | null;
    /** `null` while it is under way. */
    readonly outcome: SubscriberShrinkOutcome | null;
    /** Set where the outcome is `abandoned`. */
    readonly abandonedBecause: SubscriberShrinkAbandonedBecause | null;
    /** The customers to forget; empty once it is closed. */
    readonly customers: readonly GatewayCustomerToForget[];
    /** What it forgot; `null` while it is under way. */
    readonly forgotten: SubscriberShrinkForgotten | null;
    readonly attempts: number;
    /** When a run last claimed it; `null` where none holds it. */
    readonly claimedAt: Date | null;
    readonly lastFailure: SubscriberShrinkFailure | null;
}
