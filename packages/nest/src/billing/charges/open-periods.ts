// What a change or a return still charges for the time before it, as its page
// names it. Pure: the account says which entries are not written yet, and this
// sums them.

import {
    sumToCents,
    withDays,
    type NewSubscriberCharge,
    type OpenPeriodsView,
    type OpenPeriodsWithDays,
} from '@saasicat/core';

/**
 * `notWritten`, every entry a change still writes of the time before it, as one
 * amount and the days it is charged for. Null where they come to nothing or to
 * a credit: neither leaves anything to pay for that time, and a credit is
 * `creditBeyondOpenPeriods`.
 *
 * A change that opens a period of its own charges whatever the subscription
 * owes, its add-ons with it, so the amount is no single add-on's. `addOns` names
 * those it is charged for where a change charges what the add-ons it ends owe,
 * and nothing else.
 *
 * The days are read off what is charged alone. A credit not written yet can be
 * for a period charged long ago, whose days nobody has still to pay.
 */
export function openPeriodsOf(
    notWritten: readonly NewSubscriberCharge[],
    addOns: readonly string[] | null = null,
): OpenPeriodsView<Date> | null {
    const net = sumToCents(...notWritten.map((charge) => charge.amountNet));
    if (net <= 0) return null;
    const charged = notWritten.filter((charge) => charge.amountNet > 0);
    const starts = charged.map((charge) => charge.periodStart.getTime());
    const ends = charged.map((charge) => charge.periodEnd.getTime());
    return {
        net,
        from: new Date(Math.min(...starts)),
        until: new Date(Math.max(...ends)),
        addOns,
    };
}

/**
 * What `notWritten` credits where it comes to a credit, net and below zero: what
 * `openPeriodsOf` leaves out. Null where it comes to nothing or to a charge.
 */
export function creditBeyondOpenPeriods(notWritten: readonly NewSubscriberCharge[]): number | null {
    const net = sumToCents(...notWritten.map((charge) => charge.amountNet));
    return net < 0 ? net : null;
}

/** `open` as an answer states it, the days of both moments in `timeZone` beside them. */
export function openPeriodsWithDays(
    open: OpenPeriodsView<Date> | null,
    timeZone: string,
): OpenPeriodsWithDays | null {
    if (!open) return null;
    const { net, from, until, addOns } = open;
    return withDays(
        { net, from: from.toISOString(), until: until.toISOString(), addOns },
        ['from', 'until'],
        timeZone,
    );
}
