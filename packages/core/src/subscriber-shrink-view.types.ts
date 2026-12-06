// What the operator reads of a subscriber once its tenants are gone: what it
// still keeps and why, and what was forgotten when, as JSON carries them. A
// claim is named by what the operator finds on the subscriber's documents —
// an invoice's number, an amount, a day in the installation's zone — never by
// an identifier of the platform's or of a gateway: the answer is read out to
// the person it is about.

import type { CalendarDay } from './zoned-day.js';
import type {
    SubscriberShrinkAbandonedBecause,
    SubscriberShrinkForgotten,
    SubscriberShrinkHalt,
    SubscriberShrinkOutcome,
} from './subscriber-shrink.types.js';

/** One thing that keeps a subscriber's contact data and payment methods (`SubscriberClaim`). */
export type AdminSubscriberClaim =
    /** Charges booked on a day that no invoice names yet. */
    | { kind: 'charge-to-invoice'; bookedOn: CalendarDay }
    /** An invoice that still owes `owed` of `currency`, as the invoice carries its amounts. */
    | { kind: 'invoice-owed'; number: string; owed: number; currency: string }
    /** An invoice whose total is negative, before its credit is recorded. */
    | { kind: 'invoice-to-refund'; number: string }
    /** A credit of which `open` of `currency` is still to be paid out. */
    | { kind: 'credit-to-refund'; open: number; currency: string }
    /** A refund of `amount` of `currency` that the gateway has not settled yet. */
    | { kind: 'refund-pending'; amount: number; currency: string }
    /** A payment that can still be reversed; the last whole day of its period. */
    | { kind: 'payment-reversible'; lastDay: CalendarDay };

/** A failure a run met while it reduced the subscriber, its moment as ISO 8601 text. */
export interface AdminSubscriberShrinkFailure {
    code: string;
    at: string;
}

/** Where a subscriber's reduction stands (`SubscriberShrinkStatus`). */
export type AdminSubscriberShrinkStatus =
    | { kind: 'live' }
    | { kind: 'nothing-held' }
    | { kind: 'held'; claims: AdminSubscriberClaim[] }
    | { kind: 'due' }
    | { kind: 'halted'; halt: SubscriberShrinkHalt }
    | {
          kind: 'running';
          /** ISO 8601. */
          startedAt: string;
          /** The customers at gateways not yet confirmed gone. */
          customersLeft: number;
          lastFailure: AdminSubscriberShrinkFailure | null;
      }
    | {
          kind: 'shrunk';
          /** ISO 8601. */
          closedAt: string;
          forgotten: SubscriberShrinkForgotten;
      };

/** One reduction of the subscriber, as its record keeps it: numbers, and no reference. */
export interface AdminSubscriberShrinkRecord {
    /** ISO 8601. */
    startedAt: string;
    /** ISO 8601; `null` while it is under way. */
    closedAt: string | null;
    outcome: SubscriberShrinkOutcome | null;
    abandonedBecause: SubscriberShrinkAbandonedBecause | null;
    /** What it forgot; `null` while it is under way. */
    forgotten: SubscriberShrinkForgotten | null;
    /** How many times a run failed at it. */
    attempts: number;
    lastFailure: AdminSubscriberShrinkFailure | null;
}

/** What a subscriber still keeps, and every reduction of it. */
export interface AdminSubscriberShrink {
    status: AdminSubscriberShrinkStatus;
    /** The latest begun first. */
    records: AdminSubscriberShrinkRecord[];
}
