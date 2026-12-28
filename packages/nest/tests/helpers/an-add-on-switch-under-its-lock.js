// What the switch of a booking onto another add-on version is written with, in
// the worlds that keep bookings and subscriptions in memory and no contracts:
// the lock, and a contract freeze that records.

import { BookingLock } from '../../dist/billing/index.js';
import { freezeOfAChange } from './freeze-of-a-change.js';
import { NOTHING_CACHED } from './subscription-bundle-routes.js';

/**
 * A `BookingLock` over the usage port `usage` and the bookings in `rows`, on a
 * transaction that puts the bookings back as they were read where its work
 * throws. `beforeTheLock(attempt)` runs once a switch is decided, before the
 * lock is taken: what another request commits in between.
 */
export function lockOverBookings({
    usage,
    store,
    rows,
    entitlements = NOTHING_CACHED,
    beforeTheLock = null,
}) {
    let attempts = 0;
    const transactions = {
        async run(work) {
            attempts += 1;
            await beforeTheLock?.(attempts);
            const read = rows.map((row) => ({ ...row }));
            try {
                return await work({ over: 'the bookings' });
            } catch (error) {
                rows.splice(0, rows.length, ...read);
                throw error;
            }
        },
    };
    const subscriptionOf = async (tenantId) => {
        const read = await usage.findForTenant(tenantId);
        return read && { ...read };
    };
    return new BookingLock(
        transactions,
        { findByTenantId: subscriptionOf, findByTenantIdLocked: subscriptionOf },
        store,
        entitlements,
    );
}

/**
 * The contract freeze of such a world. `frozen` lists each contract written, as
 * `[tenantId, plan, cycle, from, endsAt, terms]`, and `agreements` what each was
 * written as agreed to; `asked` hears of each party asked for, as
 * `asked(tenantId, intended)`, and throws what refuses it. `writes()` runs as a
 * contract is written, and what it throws, the store throws.
 */
export function recordingFreeze({
    frozen,
    agreements = [],
    asked = async () => {},
    writes = async () => {},
}) {
    const { port } = freezeOfAChange({
        // A contract is asked for with its change, the party alone without one.
        check: async (tenantId, ...more) => asked(tenantId, more.at(-1)),
        async write({ next: { tenantId, change, cycle, effectiveFrom, endsAt } }, _tx, agreed) {
            await writes();
            agreements.push(agreed);
            frozen.push([tenantId, change.plan, cycle, effectiveFrom, endsAt, change.terms]);
        },
    });
    return port;
}
