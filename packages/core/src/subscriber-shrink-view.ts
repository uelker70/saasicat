// A subscriber's reduction as the operator reads it: the status the run
// decides by (`subscriberShrinkStatusOf`) and the records kept of it, with
// every moment as text and every claim reduced to what the subscriber's
// documents name. A day is the installation's, and a day named counts in
// full: of a payment's reversal period it is the last whole day, the one the
// operator tells the subscriber.

import type { SubscriberClaim } from './subscriber-claims.js';
import type { SubscriberShrinkStatus } from './subscriber-shrink-status.js';
import type { SubscriberShrinkFailure, SubscriberShrinkRecord } from './subscriber-shrink.types.js';
import type {
    AdminSubscriberClaim,
    AdminSubscriberShrink,
    AdminSubscriberShrinkFailure,
    AdminSubscriberShrinkRecord,
    AdminSubscriberShrinkStatus,
} from './subscriber-shrink-view.types.js';
import { addDaysToDay, dayInZone, type CalendarDay } from './zoned-day.js';

/**
 * The last day in `timeZone` that lies whole before `end`. A reversal period
 * ends at midnight after its last day, so naming the day `end` falls on would
 * name one on which the data may be gone from the first minute.
 */
function lastWholeDayBefore(end: Date, timeZone: string): CalendarDay {
    return addDaysToDay(dayInZone(end, timeZone), -1);
}

function claimOf(claim: SubscriberClaim, timeZone: string): AdminSubscriberClaim {
    switch (claim.kind) {
        case 'charge-to-invoice':
            return { kind: claim.kind, bookedOn: dayInZone(claim.bookedAt, timeZone) };
        case 'invoice-owed':
            return {
                kind: claim.kind,
                number: claim.number,
                owed: claim.owed,
                currency: claim.currency,
            };
        case 'invoice-to-refund':
            return { kind: claim.kind, number: claim.number };
        case 'credit-to-refund':
            return { kind: claim.kind, open: claim.open, currency: claim.currency };
        case 'refund-pending':
            return { kind: claim.kind, amount: claim.amount, currency: claim.currency };
        case 'payment-reversible':
            return { kind: claim.kind, lastDay: lastWholeDayBefore(claim.until, timeZone) };
    }
}

function failureOf(failure: SubscriberShrinkFailure | null): AdminSubscriberShrinkFailure | null {
    return failure ? { code: failure.code, at: failure.at.toISOString() } : null;
}

function statusOf(status: SubscriberShrinkStatus, timeZone: string): AdminSubscriberShrinkStatus {
    switch (status.kind) {
        case 'held':
            return {
                kind: status.kind,
                claims: status.claims.map((claim) => claimOf(claim, timeZone)),
            };
        case 'running':
            return {
                kind: status.kind,
                startedAt: status.startedAt.toISOString(),
                customersLeft: status.customersLeft,
                lastFailure: failureOf(status.lastFailure),
            };
        case 'shrunk':
            return {
                kind: status.kind,
                closedAt: status.closedAt.toISOString(),
                forgotten: status.forgotten,
            };
        case 'halted':
            return { kind: status.kind, halt: status.halt };
        default:
            return { kind: status.kind };
    }
}

function recordOf(record: SubscriberShrinkRecord): AdminSubscriberShrinkRecord {
    return {
        startedAt: record.startedAt.toISOString(),
        closedAt: record.closedAt?.toISOString() ?? null,
        outcome: record.outcome,
        abandonedBecause: record.abandonedBecause,
        forgotten: record.forgotten,
        attempts: record.attempts,
        lastFailure: failureOf(record.lastFailure),
    };
}

/**
 * What the operator reads of a subscriber's reduction: where it stands, and
 * `records` in the order they are given. `timeZone` is the installation's.
 */
export function adminSubscriberShrinkOf(
    status: SubscriberShrinkStatus,
    records: readonly SubscriberShrinkRecord[],
    timeZone: string,
): AdminSubscriberShrink {
    return { status: statusOf(status, timeZone), records: records.map(recordOf) };
}
