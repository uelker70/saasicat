// What a change made at once, or a return after an end, still charges of the
// time before it: whatever is owed for periods begun before it and nobody has
// charged yet. That can be a whole period, or a part missing beside what is
// charged for the same days. It is named beside what the change or the return
// itself costs and never inside it, since it is invoiced separately, on one
// invoice or several.

import type { WithDays } from './days-beside-moments.js';

/** What is still charged for the time before a change or a return: `Moment` is a date on the server, its ISO text in an answer. */
export interface OpenPeriodsView<Moment extends Date | string = string> {
    /** What is still charged, net, its discounts taken off. Always above 0. */
    readonly net: number;
    /** Where the first days it is charged for begin. */
    readonly from: Moment;
    /** Where the last of them end: the first moment that is no longer part of them. */
    readonly until: Moment;
    /**
     * The add-ons the amount stands for, by name, where it is theirs alone;
     * null where it is the whole subscription's, its add-ons included.
     */
    readonly addOns: readonly string[] | null;
}

/** The same as a tenant reads it: with the days of both moments. */
export type OpenPeriodsWithDays<Moment extends Date | string = string> = WithDays<
    OpenPeriodsView<Moment>,
    'from' | 'until'
>;
