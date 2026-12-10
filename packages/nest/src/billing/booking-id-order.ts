// The one order the bookings of a subscription are taken in, wherever several
// are read or ended together. Two transactions that each end the same bookings
// in one call lock their rows in this order, so neither waits for the other in
// a circle — which holds only where every instance of the application sorts
// alike. Compared by UTF-16 code units, not by `localeCompare`: a collation
// follows the locale of the process it runs in, and two instances started with
// different locales would order `a…` and `B…` differently and lock the same
// rows in opposite orders.
//
// The order is kept within one call, not across the calls of one transaction.
// The add-ons chosen at onboarding are booked in turn, each ending what it
// holds whole before the next is weighed beside what then runs, so their ends
// follow the turns. Beside the run that makes a change on its date, which takes
// no lock on the subscription, the two can wait in a circle; PostgreSQL ends
// one of them, and that one writes nothing.

/** Orders two booking ids by their UTF-16 code units, the same on every instance. */
export function compareBookingIds(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}
