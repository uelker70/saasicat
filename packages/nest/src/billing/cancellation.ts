import { noticeClosesAt, type BillingCycle, type CancellationNoticePeriods } from '@saasicat/core';

import {
    subscriptionHasEnded,
    type CancellationDates,
} from '../entitlement/landed-cancellation.js';
import {
    advanceOneCycle,
    billingCalendarOf,
    withAnchorFrom,
    type BillingCalendar,
} from './billing-period.js';
import { awaitsItsRenewal, endedEarlierToday, periodRunningNow } from './period-running-now.js';
import { windowOpenedBy, type WindowAChangeOpens } from './scheduled-change.js';

// When a cancellation lands.
//
// Declaring one is never refused — a customer may say at any time that they
// want out, and this platform records that rather than arguing with it. What
// the rules decide is the DATE, and it is not always the end of the period the
// customer is in.
//
// Three facts feed it. The minimum term is what was committed to at activation
// and again at every renewal. The notice period, if an installation configures
// one, closes the door some days before that end. And a declaration made after
// the door closed lands one period later — a hard cut, not a grace period.
//
// The default notice period is zero, which makes the third fact impossible.
// Most installations should leave it there: it is the reading a customer
// expects, and the one that generates no disputes.
//
// The notice is counted in calendar days in the installation's zone, and the
// last day it leaves is in time at any hour (`lastDayToCancelFor`): that day
// is what the tenant's page names as the deadline.

export interface CancellationInput {
    /** When the customer declared it. */
    now: Date;
    /**
     * End of the period they are in, if the subscription has one: the one that
     * runs at `now`, which is not the one the row names while its renewal is
     * still to come (`decideCancellationFor`).
     */
    currentPeriodEnd: Date | null;
    /**
     * Where the period before that one ended, while no renewal has opened the
     * one that runs and nobody has charged it; null or left out where one has,
     * or none is to come. The last day to cancel counts in full, so on the day
     * of that end a cancellation still leaves on it (`landsWhereTheTermEnded`).
     */
    endedUnrenewedAt?: Date | null;
    /** End of what was committed to. Null on a subscription with no term. */
    minimumTermUntil: Date | null;
    /** Needed only to find the following period end when notice has passed. */
    billingCycle: BillingCycle;
    /**
     * Calendar days of notice before the term end: a cancellation declared
     * after the term's last day less these days is too late.
     */
    noticePeriodDays: number;
    /**
     * The installation's zone, which the days of notice are counted in and
     * the last day to cancel is named in — the zone a tenant's page reads
     * every day in (`SC-UI-028`), whatever calendar the window is billed in.
     */
    timeZone: string;
    /**
     * The calendar the subscription is billed in: its zone and the day of the
     * month (`billingCalendarOf`).
     *
     * Only the hard cut reads it, and only then does it matter — but there it
     * matters in money. A declaration made after the notice window lands one
     * period past the term end, and computing that step from the term end alone
     * takes its day from a date that may already have been clamped: an
     * anchor-31 subscription whose term ends 28 February would be cut to
     * 28 March rather than 31 March, three days short of the period the
     * customer had just been charged for.
     */
    calendar: BillingCalendar;
    /**
     * The window a change scheduled on the subscription opens when it lands,
     * or null where none is scheduled (`decideCancellationFor` reads it off
     * the subscription).
     *
     * The hard cut counts on past the term end, and from where the change
     * lands the periods are the new window's: in the rhythm it lands in, and
     * in the calendar it is opened in, the installation's. Counted on in the
     * window running now, a yearly subscription moving to monthly would be
     * held a year past its term end where the next month would do.
     *
     * Of a change whose moment has come and that nothing made yet, this says
     * where a term that is over ended (`landsWhereTheTermEnded`). A
     * cancellation that does not land there is decided on the subscription
     * that change leaves (`onceTheDueChangeIsMade`).
     */
    windowAChangeOpens: WindowAChangeOpens | null;
}

export interface CancellationDecision {
    /** When the cancellation takes effect. */
    effectiveAt: Date;
    /** The term end it was measured against. */
    termEndsAt: Date;
    /** True when the notice window had already closed. */
    afterNoticeDeadline: boolean;
    /**
     * The moment from which a cancellation lands one period later: the start
     * of the day after the last day to cancel, in the installation's zone, so
     * the day before it (`daysAround(…).until`) is the last day to cancel.
     * Null without notice.
     */
    noticeDeadline: Date | null;
}

/**
 * Decides when a cancellation declared at `now` takes effect.
 *
 * A term that has already ended means the cancellation lands immediately, at
 * `now`, which is what a customer outside any commitment should get. The one
 * date in the past is the end of a term whose last day to cancel is today,
 * some hours back (`landsWhereTheTermEnded`).
 */
export function decideCancellation(input: CancellationInput): CancellationDecision {
    const { now, billingCycle, noticePeriodDays } = input;

    const endedToday = landsWhereTheTermEnded(input);
    if (endedToday) {
        return {
            effectiveAt: endedToday,
            termEndsAt: endedToday,
            afterNoticeDeadline: false,
            noticeDeadline: null,
        };
    }

    // The commitment outranks the period: they coincide unless a notice period
    // has already pushed one term past the other.
    const candidates = [input.minimumTermUntil, input.currentPeriodEnd].filter(
        (date): date is Date => date !== null,
    );
    const termEndsAt = candidates.length
        ? new Date(Math.max(...candidates.map((date) => date.getTime())))
        : now;

    if (termEndsAt <= now) {
        // Nothing left to run. Deferring to a period end in the past would
        // report a date the reader has to reason about backwards.
        return {
            effectiveAt: now,
            termEndsAt,
            afterNoticeDeadline: false,
            noticeDeadline: null,
        };
    }

    if (noticePeriodDays <= 0) {
        return {
            effectiveAt: termEndsAt,
            termEndsAt,
            afterNoticeDeadline: false,
            noticeDeadline: null,
        };
    }

    const noticeDeadline = noticeClosesAt(termEndsAt, noticePeriodDays, input.timeZone);
    if (now < noticeDeadline) {
        return { effectiveAt: termEndsAt, termEndsAt, afterNoticeDeadline: false, noticeDeadline };
    }

    // Far enough that the notice is actually served, not exactly one period on:
    // the first period end whose own last day to cancel is today or later.
    //
    // One step is right whenever the notice is shorter than the period, which
    // is the case an installation should configure. Where it is not — 60 days
    // of notice on a monthly cycle — one step gives the customer between 31 and
    // 60 days depending on the day they happened to declare, and the operator
    // has promised 60. Stepping until the notice is served degrades honestly
    // instead: a misconfiguration then costs the customer a longer wait rather
    // than costing the operator a promise they cannot keep.
    // Resolved once, before any stepping.
    //
    // Without an anchor each step reads its day from the step before it, and
    // the step before it has already been through a clamp — so one February
    // eats the day and never gives it back. Over a single step that was
    // invisible; over several it compounds: from a term ending 31 January with
    // 60 days of notice, the walk went 28 February, 28 March (57 days, still
    // short), 28 April, holding the customer a month longer than the notice
    // asked for. With the anchor kept it is 28 February, 31 March, and it
    // stops.
    //
    // A calendar without an anchor — or with one that cannot be a day of a
    // month, as a caller building it by hand may give — reads it from
    // `termEndsAt`, in the calendar's zone. That inherits whatever clamp the
    // date already carries — a port that omits `billingAnchorDay` cannot be
    // rescued here. What this removes is the compounding, not the original
    // loss.
    let rhythm = billingCycle;
    let stepping: BillingCalendar = withAnchorFrom(input.calendar, termEndsAt);
    // `?? null`: reached from JavaScript too, where an omitted field says
    // nothing is scheduled.
    const opens = input.windowAChangeOpens ?? null;
    let opened = false;
    let effectiveAt = termEndsAt;
    do {
        if (opens && !opened && effectiveAt >= opens.at) {
            rhythm = opens.cycle;
            stepping = opens.calendar;
            opened = true;
        }
        effectiveAt = advanceOneCycle(effectiveAt, rhythm, stepping);
    } while (now >= noticeClosesAt(effectiveAt, noticePeriodDays, input.timeZone));
    return { effectiveAt, termEndsAt, afterNoticeDeadline: true, noticeDeadline };
}

/**
 * The end of the term a cancellation declared at `now` leaves on though it is
 * some hours past, or null where none is.
 *
 * The last day to cancel counts in full (`lastDayToCancelFor`). Without notice
 * that is the last day of the term, so whoever cancels on it leaves at the end
 * the term had that day, and not into the period that would follow: the next one
 * of the plan, where no renewal has opened it yet, or the one a change scheduled
 * for that end opens. Both would cost a whole period, a year at worst. Where
 * notice is owed, that day is long past, and a commitment that runs past the end
 * is not over on it.
 */
function landsWhereTheTermEnded({
    now,
    currentPeriodEnd,
    endedUnrenewedAt = null,
    minimumTermUntil,
    noticePeriodDays,
    timeZone,
    windowAChangeOpens,
}: CancellationInput): Date | null {
    if (noticePeriodDays > 0) return null;
    const periodEndedAt = endedUnrenewedAt ?? currentPeriodEnd;
    const isTheEndOfTheTerm = (at: Date | null): at is Date =>
        at !== null &&
        (periodEndedAt === null || periodEndedAt <= at) &&
        (minimumTermUntil === null || minimumTermUntil <= at) &&
        endedEarlierToday(at, now, timeZone);
    // The change first: scheduled past the end of the period, it is the later end.
    const changesAt = windowAChangeOpens?.at ?? null;
    return [changesAt, endedUnrenewedAt].find(isTheEndOfTheTerm) ?? null;
}

/**
 * `decision`, declared at `now`, where an add-on may have been booked since the
 * end it reaches back to (`landsWhereTheTermEnded`): then it lands at `now`. The
 * booking opened a period of its own and is charged from the moment it was made,
 * so an end before it would leave the tenant paying for an add-on beside a
 * subscription that was over. The plan's next period is still never charged, an
 * end at once opens none (`momentToRollUpTo`). A change of plan or version made
 * since is charged with that next period only, so it moves nothing here.
 */
export function notBeforeABookingSince(
    decision: CancellationDecision,
    bookings: readonly { readonly startedAt: Date }[],
    now: Date,
): CancellationDecision {
    const wasBookedSince = bookings.some(
        ({ startedAt }) => startedAt > decision.effectiveAt && startedAt <= now,
    );
    return wasBookedSince ? { ...decision, effectiveAt: now } : decision;
}

export type { CancellationNoticePeriods };

/**
 * No notice at all, named so it is not a bare `{}` at a call site.
 *
 * Not a configuration default: `config/saas.yaml` requires both rhythms and an
 * application that omits them does not boot. This is what lets a class be
 * constructed directly — in a test that does not exercise a notice period —
 * without restating a term. `TenantBillingModule` always provides the real one.
 */
export const NO_NOTICE_PERIOD: CancellationNoticePeriods = { monthly: 0, yearly: 0 };

/**
 * The notice a subscription on `billingCycle` is owed — `'YEARLY'` as a
 * subscription spells its rhythm, `'yearly'` as a contract does.
 *
 * The two rhythms are read apart rather than one falling back to the other:
 * they are separate numbers because real contracts set them apart, and
 * inferring one from the other would be inventing a term.
 *
 * `config/saas.yaml` requires both, so there is nothing to default here. A
 * number that is not written down is not a zero — it is a question the operator
 * has to answer before the application starts.
 */
export function noticeDaysFor(periods: CancellationNoticePeriods, billingCycle: string): number {
    return billingCycle.toUpperCase() === 'YEARLY' ? periods.yearly : periods.monthly;
}

/**
 * The fields a cancellation is decided from. Narrow on purpose: this file
 * decides dates and knows nothing about persistence.
 */
export interface CancellableSubscription {
    status: string;
    billingCycle: BillingCycle;
    currentPeriodEnd: Date | null;
    minimumTermUntil: Date | null;
    trialEndsAt: Date | null;
    /** With `billingTimeZone`, the calendar of `CancellationInput.calendar`. */
    billingAnchorDay?: number | null;
    /** The zone the window counts its periods in, or null for UTC (`billingCalendarOf`). */
    billingTimeZone: string | null;
    /**
     * A cancellation on record already, null or left out for none. Where it has
     * landed, nothing runs that another could wait for the end of.
     */
    canceledAt?: Date | null;
    canceledEffectiveAt?: Date | null;
    /** A change scheduled on the subscription: the plan, the rhythm and when it lands. */
    pendingPlan: string | null;
    pendingBillingCycle: string | null;
    pendingEffectiveAt: Date | null;
}

/**
 * Decides a cancellation from a subscription, which is the only correct way to
 * build the input above: reading the four date fields at a call site loses the
 * fifth fact, and there is no type that notices.
 *
 * That fifth fact is whether the subscription commits to anything. A trial does
 * not. It has a period end like every other subscription — the repository's own
 * fixture sets one — and treating that as a term makes the two rules a customer
 * meets disagree: a plan change during a trial takes effect at once because
 * there is nothing to protect, while a cancellation was measured against a term
 * that does not exist.
 *
 * The consequence was not a date a few weeks out. With a notice period
 * configured, a trial ending in five days is already past its deadline, so the
 * cancellation landed one BILLING CYCLE after the trial — a customer ending a
 * yearly-cycle trial bought a year by cancelling it. The window exists so that a
 * term cannot be left at the last moment; a trial has no term to leave.
 *
 * What a trial does have is an end, and the cancellation lands there: nothing is
 * billed for the remainder and the customer keeps what they were given. Ending
 * it on the spot would take the trial away as the price of saying they do not
 * want to convert.
 *
 * Once the period its row names is over, a subscription is in the one the
 * renewal opens, whether or not the job has come (`periodRunningNow`), and the
 * cancellation is measured against that one, its notice included: the date does
 * not hang on when a job runs. On the day the period before it ended the tenant
 * still leaves with that one, where nothing has opened the next yet
 * (`landsWhereTheTermEnded`). The subscription says nothing of the add-ons
 * beside it, so whoever reads them asks `notBeforeABookingSince` as well.
 *
 * `timeZone` is the installation's: the days of notice are counted there,
 * and a change scheduled on the subscription opens its window there
 * (`CancellationInput.windowAChangeOpens`).
 *
 * `runningIsCharged` says that the account holds the period that runs though the
 * row does not name it: a plan change charged it and was then refused. It counts
 * as one a renewal opened, and the tenant leaves with it.
 */
export function decideCancellationFor(
    sub: CancellableSubscription,
    now: Date,
    noticePeriodDays: number,
    timeZone: string,
    { runningIsCharged = false }: { runningIsCharged?: boolean } = {},
): CancellationDecision {
    const isTrial = sub.status === 'TRIAL';
    const asTheRowNames: CancellationInput = {
        now,
        currentPeriodEnd: isTrial
            ? (sub.trialEndsAt ?? sub.currentPeriodEnd)
            : sub.currentPeriodEnd,
        minimumTermUntil: isTrial ? null : sub.minimumTermUntil,
        billingCycle: sub.billingCycle,
        noticePeriodDays: isTrial ? 0 : noticePeriodDays,
        timeZone,
        calendar: billingCalendarOf(sub),
        // The conversion makes a change scheduled in a trial, not its date.
        windowAChangeOpens: isTrial ? null : windowOpenedBy(sub, timeZone),
    };
    const onRecord: CancellationDates = {
        canceledAt: sub.canceledAt ?? null,
        canceledEffectiveAt: sub.canceledEffectiveAt ?? null,
    };
    if (
        isTrial ||
        !awaitsItsRenewal(sub, now) ||
        subscriptionHasEnded({ status: sub.status, ...onRecord }, now)
    ) {
        return decideCancellation(asTheRowNames);
    }
    const running = periodRunningNow(
        { ...sub, ...onRecord, currentPeriodStart: null, startedAt: null },
        now,
    );
    return decideCancellation({
        ...asTheRowNames,
        currentPeriodEnd: running?.end ?? null,
        endedUnrenewedAt: runningIsCharged ? null : (running?.start ?? null),
    });
}
