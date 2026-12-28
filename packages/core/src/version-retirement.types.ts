// An orderly retirement: the operator ends a plan version for the subscriptions
// already on it, naming the version they continue on.
//
// It is the one exception to a subscription keeping its version, and it reaches
// contracts customers have made, so it comes with notice. Every subscription
// it reaches keeps its version until an effective date at least three calendar
// months away, may leave without notice until then, and continues on the named
// replacement, at that version's price, from then on. A price increase is a
// retirement whose replacement costs more.

import type { AddOnOverlappingView } from './add-ons-a-change-ends.js';
import type { CalendarDay } from './zoned-day.js';
import type { WithDays } from './days-beside-moments.js';
import type { RetirementSwitchTerms } from './retirement-switch.js';
import type { VersionChange } from './subscription.types.js';
import type { VersionOfferSide } from './version-offer.js';

/** A version, as an announcement names it. */
export interface RetiredVersionRef {
    readonly planVersionId: string;
    readonly planKey: string;
    readonly version: number;
}

/** An announcement as it is kept: one per retirement, whoever it reaches. */
export interface VersionRetirementRecord {
    readonly id: string;
    /** The version retired. */
    readonly retired: RetiredVersionRef;
    /** The version its subscriptions continue on, named by the operator. */
    readonly replacement: RetiredVersionRef;
    readonly announcedAt: Date;
    /** Who announced it — an actor tag, as the audit log writes it. */
    readonly announcedBy: string;
}

export type NewVersionRetirement = Omit<VersionRetirementRecord, 'id'>;

/**
 * The manifest capability that announces retiring a version. The platform sets
 * it where it serves the routes, and the admin UI offers the action only where
 * it is set. Whether the operator's terms allow it is a blocker the preview
 * reports, so an operator who has not confirmed them learns what is missing.
 */
export const VERSION_RETIREMENT_CAPABILITY = 'planVersions.retire';

/**
 * One of the two versions of a retirement, as the subscriber compares them:
 * price in each rhythm, quotas and features, with the plan it belongs to — the
 * replacement may be a version of another plan.
 */
export interface RetirementSide extends VersionOfferSide {
    readonly planKey: string;
}

/** An add-on the replacement includes whole, which the move ends on the date. */
export interface AddOnEndingAtRetirement {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    /** What includes every feature of it then, by name: the plan, then each add-on that stays. */
    readonly coveredBy: string;
}

/**
 * An add-on that costs another amount beside the replacement than beside the
 * version retired, dearer or cheaper (`SC-SUB-062`).
 */
export interface AddOnPriceAtRetirement {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    /** The rhythm both prices are paid in: the add-on's own, which need not be the plan's. */
    readonly billingCycle: string;
    /** What a period costs until then, net. */
    readonly heldNet: number;
    /** What a period costs from `fromDay`, net. */
    readonly priceNet: number;
    /**
     * The first day of the add-on's first period that begins on the date or
     * after it, in the installation's zone: a period begun before is charged at
     * `heldNet` to its end.
     */
    readonly fromDay: CalendarDay;
}

/**
 * What the preview of an add-on booking says where a retirement the subscriber
 * was told of moves the subscription to a plan the add-on costs another amount
 * beside (`SC-SUB-062`).
 */
export interface BookingPriceAtRetirement {
    /** The day the subscription continues on the replacement. */
    readonly planDay: CalendarDay;
    /** The replacement: its plan, by key, and its version. */
    readonly planKey: string;
    readonly planVersion: number;
    /** The day the add-on's first period at the new price begins. */
    readonly fromDay: CalendarDay;
    /** Its price from then, net, a cycle of the rhythm it is booked in. */
    readonly priceNet: number;
}

/**
 * What the move at the date does to the add-ons running beside the plan, as
 * it stands when this is said: those the replacement includes whole end on the
 * date, one cancelled for a later day that the application's booking store
 * cannot end sooner runs to that day, paid twice, and one priced otherwise
 * beside the replacement's plan costs that from then. It is an announcement,
 * not a promise: the move decides again on the date, from the add-ons running
 * then — one cancelled meanwhile is not ended, one booked meanwhile may be.
 */
export interface AddOnsAtRetirement {
    readonly addOnsEnding: readonly AddOnEndingAtRetirement[];
    readonly addOnsOverlapping: readonly AddOnOverlappingView[];
    /** Those that run on and cost another amount; one that costs the same is not among them. */
    readonly addOnsRepriced: readonly AddOnPriceAtRetirement[];
}

/**
 * A plan version a subscription is on is being retired, and the subscription
 * continues on the named replacement from its effective date. Sent once per
 * subscription and retirement, when the retirement is announced, and kept as
 * it was sent: the record shows what the subscriber was told, prices and the
 * add-ons that end on the date included.
 */
export interface VersionRetiredNotice extends AddOnsAtRetirement {
    readonly kind: 'version-retired';
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly retirementId: string;
    readonly retired: RetirementSide;
    readonly replacement: RetirementSide;
    /** Every difference, retired to replacement, as the catalogue's diff states it. */
    readonly changes: readonly VersionChange[];
    /**
     * The rhythm the subscription is billed in when the retirement takes
     * effect — a change of rhythm scheduled by then included — which says
     * which of the two prices applies.
     */
    readonly billingCycle: string;
    /** ISO 8601. */
    readonly effectiveAt: string;
    /**
     * The last day it may be cancelled without notice, `YYYY-MM-DD`: the last
     * whole day before `effectiveAt` in the installation's zone, as the notice
     * named it.
     */
    readonly lastDayToCancel: string;
}

/** A retirement notice as the tenant reads it: with the days of when it takes effect. */
export type VersionRetiredNoticeWithDays = WithDays<VersionRetiredNotice, 'effectiveAt'>;

/**
 * The one reminder of a retirement, where staying put costs the subscription
 * something (`SC-SUB-034`), an add-on that gets dearer included
 * (`SC-SUB-062`): sent 14 days before the retirement takes effect, once per
 * subscription and retired version. It says again what the retirement notice
 * said, and what a switch taken now would cost. Its `billingCycle` is still the
 * rhythm billed at the date, read again from the subscription as it stands when
 * the reminder is sent, and so are the add-ons: a change of rhythm scheduled
 * since the announcement, and an add-on booked or cancelled since, is in it.
 */
export interface VersionRetirementReminder extends Omit<VersionRetiredNotice, 'kind'> {
    readonly kind: 'version-retirement-reminder';
    /**
     * What switching to the replacement now costs in the subscription's rhythm
     * (`SC-SUB-059`), or null where it cannot switch now: in a trial, with a
     * change scheduled, or where either plan is held for a special contract.
     */
    readonly switchTerms: RetirementSwitchTerms | null;
}

/**
 * Why a retirement does not reach a subscription on the version:
 *
 * - `ended` — the subscription is over.
 * - `cancelled-before` — its cancellation lands by the effective date.
 * - `changes-before` — a scheduled change moves it to another plan, or to
 *   another version of this one, by then.
 * - `no-term` — it carries no date a term can be counted from.
 * - `already-told` — an earlier announcement of this version reached it, and
 *   stands.
 * - `no-contract` — it runs without a contract, in force or beginning later,
 *   and is not in its trial: it agreed to no price, so there is none to tell
 *   it of or to move (`SC-SUB-055`). Only where the platform writes contracts.
 */
export type RetirementSkipReason =
    'ended' | 'cancelled-before' | 'changes-before' | 'no-term' | 'already-told' | 'no-contract';

/** A refusal as the preview reports it and the announcement throws it. */
export interface RetirementBlocker {
    readonly code: string;
    readonly message: string;
    readonly params: Record<string, string | number>;
    /** The names in `params` whose values are days (`writeDayParams`). */
    readonly dayParams?: readonly string[];
}

/** Something the operator should know before announcing, which refuses nothing: shaped as a blocker. */
export type RetirementWarning = RetirementBlocker;

/**
 * A subscription a retirement reaches, with what it means there — the add-ons
 * the move would end on its date among it, as they stand now.
 */
export interface RetirementReachedRow extends AddOnsAtRetirement {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly status: string;
    /** The rhythm it is billed in when the retirement takes effect. */
    readonly billingCycle: string;
    /** ISO 8601. */
    readonly effectiveAt: string;
    /**
     * The last day it may be cancelled without notice, `YYYY-MM-DD`: the last
     * whole day before `effectiveAt` in the installation's zone.
     */
    readonly lastDayToCancel: string;
    /** Reached by another retirement within the last twelve months: the announcement waits. */
    readonly reachedRecently: boolean;
}

/** A subscription on the version a retirement does not reach, and why. */
export interface RetirementSkippedRow {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly reason: RetirementSkipReason;
}

/** What announcing a retirement now would do. */
export interface RetirementPreview {
    readonly retired: RetirementSide;
    readonly replacement: RetirementSide;
    /** Every difference, retired to replacement, as the subscribers will be told it. */
    readonly changes: readonly VersionChange[];
    /** ISO 8601: the moment it is computed for. */
    readonly asOf: string;
    readonly reached: readonly RetirementReachedRow[];
    readonly skipped: readonly RetirementSkippedRow[];
    /** Empty where it may be announced as it stands. */
    readonly blockers: readonly RetirementBlocker[];
    /** What the announcement brings about that the operator should know; refuses nothing. */
    readonly warnings: readonly RetirementWarning[];
}

/** What an announcement did. */
export interface RetirementAnnounced {
    readonly retirement: VersionRetirementRecord;
    /** Notices sent now; the rest are sent by the next run. */
    readonly told: number;
    readonly failed: number;
}

/**
 * Why a notice not told yet waits — for a subscription a plan version's
 * retirement reached, or a booking an add-on version's did. The run that sends
 * the notices asks the same questions in the same order.
 */
export interface NotToldReasons {
    /**
     * What the notice announces would not fit at its date: the replacement's
     * plan could not carry the add-ons held then, or the replacement add-on
     * could not run beside a plan the booking meets. It waits until it would.
     */
    readonly doesNotFit: number;
    /**
     * An add-on's only: the plan the booking runs beside at its date, together
     * with the other add-ons running that no cancellation is declared for,
     * holds every feature of the replacement already, so moved onto it the
     * booking would pay for them twice. It waits until they no longer do.
     * Always 0 for a plan version's retirement.
     */
    readonly covered: number;
    /** Told of another retirement within the last twelve months: it waits until those are over. */
    readonly twelveMonths: number;
    /**
     * No longer reached: something of the subscriber's own — a change taking
     * it off the version, a cancellation landing first — came before the date,
     * or the subscription runs without a contract by now. It is not sent while
     * that is so.
     */
    readonly noLongerReached: number;
    /**
     * Nothing holds it back: it has reached nobody yet, and the next run tries
     * again. An add-on's notice whose plan at its date cannot be read, so that
     * whether it is `covered` is not known, is counted here too: the run logs
     * it and asks again.
     */
    readonly nobodyYet: number;
}

/**
 * How far a retirement has come, counted over the subscriptions — or, for an
 * add-on version, the bookings — it reached (`SC-SUB-033`, `SC-BUN-053`).
 */
export interface RetirementProgress {
    /** Off the retired version: moved at their date, switched early, or changed on their own. */
    readonly moved: number;
    /** Still on the retired version, before their date. */
    readonly waiting: number;
    /** Still on the retired version after their date: the run has not moved them yet, or cannot. */
    readonly overdue: number;
    /**
     * Still on the retired version, and ended by their date: there is nothing
     * to move. A booking that ended after its date, before a move came, counts
     * here too: nothing moves a booking that has ended.
     */
    readonly ended: number;
    /**
     * Still on the retired version, and not told yet: their notice has reached
     * nobody, so their date is not set and nothing moves them (`SC-SUB-038`).
     */
    readonly notTold: number;
    /**
     * Why those counted `notTold` are not told yet, each counted once. Absent
     * from a server that does not count them.
     */
    readonly notToldReasons?: NotToldReasons;
    /**
     * Reminded 14 days before their date (`SC-SUB-034`) — counted beside the
     * four above, not instead of one: a subscription reminded moves later.
     */
    readonly reminded: number;
}

/** An announcement as the administration lists it, with how far it has come. */
export interface VersionRetirementView extends VersionRetirementRecord {
    readonly progress: RetirementProgress;
}

/** What one run of the moves at the date did. */
export interface RetirementMoveRun {
    /**
     * Subscriptions, or bookings, moved onto their replacement, with the
     * contract the move writes.
     */
    readonly moved: number;
    /**
     * Moves that could not be made, and are tried again by the next run. One
     * that waits for a change its subscriber scheduled before it is not among
     * them (`SC-CHG-052`).
     */
    readonly failed: number;
}

/** What switching to the replacement before the date did (`SC-SUB-059`). */
export interface RetirementSwitchResult {
    readonly fromPlanVersionId: string;
    readonly planVersionId: string;
    /** ISO date of the last day the price is held, or null where none is. */
    readonly heldUntilDay: string | null;
}
