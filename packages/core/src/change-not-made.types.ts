// What the operator is told of a change of plan that is due and was not made
// (`SC-ADM-078`): on the tenant's page, for as long as it stays due.

import { BILLING_ERROR_CODES } from './error-codes.js';

/**
 * The manifest capability that announces which changes of a tenant's plan are
 * due and not made. The platform sets it where it serves the route, and the
 * tenant's page asks only where it is set.
 */
export const CHANGES_NOT_MADE_CAPABILITY = 'subscriptions.changesNotMade';

/**
 * The codes a contract is refused with for the terms of a version that is
 * published: what an add-on or a plan is sold beside, in which rhythm and at
 * which price. The administration edits none of them any more, and an add-on ran
 * on the date of a change whenever its booking ends, so from that date on only
 * the application itself moves them.
 */
export const REFUSED_FOR_PUBLISHED_TERMS: ReadonlySet<string> = new Set([
    BILLING_ERROR_CODES.BUNDLE_INCOMPATIBLE_WITH_PLAN,
    BILLING_ERROR_CODES.BUNDLE_NOT_PRICED_FOR_THIS_PLAN,
    BILLING_ERROR_CODES.BUNDLE_CYCLE_EXCEEDS_PLAN,
    BILLING_ERROR_CODES.PLAN_NOT_SOLD_IN_CYCLE,
]);

/** Why a run could not make a change, as its entry in the audit log names it. */
export const RECORDED_CHANGE_FAILURES = [
    'contract-refused',
    'subscription-moved',
    'add-ons-not-ended',
    'contract-not-written',
    'query-disagrees',
    'failed',
    'no-party',
    'identity-incomplete',
    'tax-not-supported',
    'replacement-not-bookable',
    'no-contract',
    'retirement-move-not-made',
    'add-on-step-not-made',
] as const;

export type RecordedChangeFailure = (typeof RECORDED_CHANGE_FAILURES)[number];

/**
 * Why a change that is due was not made: what a run recorded, or, where none
 * is on record, what is known instead. A contract refused for its party is named
 * by what is wrong with that party, whichever run asked for it.
 *
 * - `not-recorded`: no run recorded an attempt.
 * - `log-not-read`: the installation hands over no way to read its audit log.
 * - `no-run`: nothing makes scheduled changes in this installation.
 */
export type ChangeNotMadeReason =
    RecordedChangeFailure | 'not-recorded' | 'log-not-read' | 'no-run';

/**
 * Which change it is: one the subscriber scheduled, or the move to the version
 * that replaces a retired one.
 */
export type ChangeNotMadeKind = 'scheduled-change' | 'retirement-move';

/**
 * What the change being due and not made means for what is charged.
 *
 * - `nothing`: nothing is charged from its date until it is made, the add-ons
 *   included — also once the subscription has ended, up to that end.
 * - `old-price`: the plan it leaves goes on being charged.
 * - `never`: the subscription was ended at once, no run makes the move any
 *   more, and the plan stays uncharged from its date to that end.
 * - `no-contract`: no contract is in force, so nothing is charged.
 * - `never-charged`: the tenant never had a contract, so nothing ever was; a
 *   run that makes the change writes the first.
 */
export type ChangeNotMadeCharging =
    'nothing' | 'old-price' | 'never' | 'no-contract' | 'never-charged';

/** One reason, and when a run recorded it. */
export interface AdminChangeNotMadeReason {
    readonly reason: ChangeNotMadeReason;
    /** ISO 8601; null for a reason no run recorded. */
    readonly recordedAt: string | null;
    /** The code the contract was refused with, where one was given. */
    readonly code: string | null;
    /** The values that refusal named, an object by their names; null where it named none. */
    readonly params: unknown;
}

/** A change of a tenant's plan that is due and was not made. */
export interface AdminChangeNotMade {
    readonly kind: ChangeNotMadeKind;
    /** The moment it was due, ISO 8601. */
    readonly since: string;
    /** Null where nothing can be said about it, or where a move due beside it says what is charged. */
    readonly charging: ChangeNotMadeCharging | null;
    /** Whether the subscription has ended, so that nobody can change its plan any more. */
    readonly subscriptionEnded: boolean;
    /** The reasons recorded since it was due, each once, the newest first. */
    readonly reasons: readonly AdminChangeNotMadeReason[];
}

/** What `GET admin/tenants/:slug/changes-not-made` answers, the change due longest first. */
export interface AdminChangesNotMade {
    readonly changesNotMade: readonly AdminChangeNotMade[];
}
