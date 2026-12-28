// What a change still charges for the time before it, as its page names it.
// Pure: the account says which entries are not written yet, and this sums them.

import { sumToCents, type NewSubscriberCharge, type OpenPeriodsView } from '@saasicat/core';

/**
 * `notWritten`, every entry a change still writes of the time before it, as one
 * amount and the days it is charged for. Null where they come to nothing or to
 * a credit: neither leaves anything to pay for that time.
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
