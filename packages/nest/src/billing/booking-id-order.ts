// The one order the bookings of a subscription are taken in, wherever several
// are read or ended together. Two transactions that end the same bookings lock
// their rows in this order, so neither waits for the other in a circle — which
// holds only where every instance of the application sorts alike. Compared by
// UTF-16 code units, not by `localeCompare`: a collation follows the locale of
// the process it runs in, and two instances started with different locales
// would order `a…` and `B…` differently and lock the same rows in opposite
// orders.

/** Orders two booking ids by their UTF-16 code units, the same on every instance. */
export function compareBookingIds(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}
