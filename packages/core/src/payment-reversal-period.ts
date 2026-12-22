// How long a payment can still be reversed: a returned direct debit or a
// chargeback can take it back until the end of the period its payment method
// allows.
//
// A page names the end as a day ("reversible until 5 December 2027"), so the
// day it names is the rule: the payment can be reversed at any hour of it, and
// from the next day on it cannot. Counted in hours instead — N times 24 from
// the moment it was recorded — the end is a moment inside the day the page
// names, and a payment recorded half an hour after midnight in Berlin, still
// the day before in UTC, would end a day earlier than the calendar says.
//
// The days are calendar days in the installation's zone, the zone every day a
// subscriber's record is shown in (`SC-UI-028`), counted from the day the
// payment was recorded on there. Decision and display ask this one file, so
// the day the record names is the day the decision applies.

import type { PaymentMethodType } from './payment-gateway.types.js';
import { addDaysToDay, dayInZone, startOfDayInZone, type CalendarDay } from './zoned-day.js';

/**
 * The longest period a payment is known to stay reversible: a direct debit
 * without a valid mandate can be returned for 13 months after it was debited
 * (397 days). The period of a payment where the installation names none.
 */
export const LONGEST_KNOWN_REVERSAL_DAYS = 397;

/**
 * The reversal period of a payment by one payment method, in days, and where
 * the number comes from: `configured` for the method's own, the longest
 * configured period where the method has none, `LONGEST_KNOWN_REVERSAL_DAYS`
 * where the installation names none at all.
 */
export interface PaymentReversalDays {
    days: number;
    source: 'configured' | 'longest-configured' | 'longest-known';
}

/**
 * The days a payment by `type` can be reversed, as `reversalDays`
 * (`config/saas.yaml#payments.reversalDays`) names them. The start refuses an
 * installation whose payment methods in use or on offer lack their period, so
 * a payment of a method without one is an exception — an attempt that failed
 * and whose payment arrived after all, or a page paid on by a method SaaSiCat
 * does not know (`null`) —, and it is never given no period or a
 * shorter one than any the installation names: the subscriber's data would go
 * while the payment can still be taken back.
 */
export function reversalDaysOf(
    type: PaymentMethodType | null,
    reversalDays: Partial<Record<PaymentMethodType, number>> | undefined,
): PaymentReversalDays {
    const own = type === null ? undefined : reversalDays?.[type];
    if (own !== undefined) return { days: own, source: 'configured' };
    const named = Object.values(reversalDays ?? {}).filter(
        (days): days is number => days !== undefined,
    );
    if (named.length > 0) return { days: Math.max(...named), source: 'longest-configured' };
    return { days: LONGEST_KNOWN_REVERSAL_DAYS, source: 'longest-known' };
}

/** The end of a payment's reversal period, as a day and as the moment after it. */
export interface PaymentReversalPeriod {
    /** The last day the payment can be reversed on, in the installation's zone: what a page names. */
    lastDay: CalendarDay;
    /**
     * The first moment of the day after `lastDay` there: the payment can be
     * reversed before it, and not from it on. What a payment keeps, so a later
     * change of the period or the zone leaves its end as it was decided.
     */
    reversibleUntil: Date;
}

/**
 * The end of the reversal period of a payment recorded at `recordedAt`, whose
 * payment method allows `days` calendar days, in `timeZone`: the day it was
 * recorded on there and `days` days more. Without days it is the day it was
 * recorded on.
 */
export function reversalPeriodOf(
    recordedAt: Date,
    days: number,
    timeZone: string,
): PaymentReversalPeriod {
    if (!Number.isInteger(days) || days < 0) {
        throw new RangeError('A reversal period is counted in whole days, none or more.');
    }
    const lastDay = addDaysToDay(dayInZone(recordedAt, timeZone), days);
    return { lastDay, reversibleUntil: startOfDayInZone(addDaysToDay(lastDay, 1), timeZone) };
}
