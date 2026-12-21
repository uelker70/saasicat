// The lock on a tenant's subscription row, as the tests that race two writers
// of one tenant hold it: one holder per tenant, let go when its transaction
// ends, as `SELECT … FOR NO KEY UPDATE` holds a row. A race holds the first
// party inside the lock, checks that the second asked for it before the first
// let go, and then what the second read and answered.

import assert from 'node:assert/strict';

import { BookingLock } from '../../dist/billing/index.js';
import { NOTHING_CACHED } from './subscription-bundle-routes.js';

/**
 * A lock on each tenant's subscription row: one holder at a time, let go when
 * the holder's transaction ends. `events` names who asked, who holds and who
 * let go, in order; `pauseInside(who)` holds `who` the next time it gets the
 * lock, until the pause is let go.
 */
export function rowLocks() {
    const holders = new Map();
    const pauses = new Map();
    const events = [];
    return {
        events,
        pauseInside(who) {
            let reached;
            let resume;
            const pause = {
                reached: new Promise((resolve) => (reached = resolve)),
                resumed: new Promise((resolve) => (resume = resolve)),
            };
            pause.arrive = reached;
            pause.letGo = resume;
            pauses.set(who, pause);
            return pause;
        },
        async take(tenantId, tx) {
            events.push(['asks', tx.who, tenantId]);
            // A transaction that holds the row writes it without waiting, and
            // keeps the one lock others wait for.
            if (holders.get(tenantId)?.tx === tx) return;
            while (holders.has(tenantId)) await holders.get(tenantId).gone;
            let free;
            const gone = new Promise((resolve) => (free = resolve));
            holders.set(tenantId, { tx, gone, free });
            events.push(['holds', tx.who, tenantId]);
            const pause = pauses.get(tx.who);
            if (pause) {
                pauses.delete(tx.who);
                pause.arrive();
                await pause.resumed;
            }
        },
        letGo(tx) {
            for (const [tenantId, holder] of holders) {
                if (holder.tx !== tx) continue;
                holders.delete(tenantId);
                events.push(['lets go', tx.who, tenantId]);
                holder.free();
            }
        },
    };
}

/**
 * A runner whose transactions are `who`'s, and let go of the locks they took
 * when they end. `onThrow` runs where the work throws, before the locks are
 * let go. Over `transactions` — a runner of its own, such as one that takes
 * back what a rolled-back transaction wrote — the work runs in its
 * transactions instead.
 */
export const runnerOf = (locks, who, onThrow = () => {}, transactions = null) => ({
    async run(work) {
        const inside = async (over = {}) => {
            const tx = { ...over, who };
            try {
                return await work(tx);
            } catch (error) {
                onThrow();
                throw error;
            } finally {
                locks.letGo(tx);
            }
        };
        return transactions ? transactions.run(inside) : inside();
    },
});

/** The position of the first event `[what, who]`, or -1. */
export const when = (events, what, who) => events.findIndex(([w, by]) => w === what && by === who);

/** Waits until `who` has asked for the lock, or `settled` has settled — whichever comes first. */
export async function untilAsked(locks, who, settled) {
    let done = false;
    settled.then(
        () => (done = true),
        () => (done = true),
    );
    for (let turn = 0; turn < 1000 && !done && when(locks.events, 'asks', who) < 0; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

/** Waits a thousand turns of the event loop for `promise` to settle, and no longer. */
export async function untilSettled(promise) {
    let done = false;
    promise.then(
        () => (done = true),
        () => (done = true),
    );
    for (let turn = 0; turn < 1000 && !done; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

/** That `second` asked for the lock before `first` let go of it, and held it only after. */
export function assertWaited(locks, second, first) {
    const asked = when(locks.events, 'asks', second);
    const letGo = when(locks.events, 'lets go', first);
    assert.ok(
        asked >= 0 && asked < letGo,
        `the ${second} did not ask for the lock while the ${first} held it: ${JSON.stringify(locks.events)}`,
    );
    assert.ok(
        when(locks.events, 'holds', second) > letGo,
        `the ${second} held the lock before the ${first} let go: ${JSON.stringify(locks.events)}`,
    );
}

/**
 * Runs `first` held inside the lock, then `second` until it asks for it, then
 * lets `first` go. A `first` that never takes the lock runs to its end before
 * `second` starts.
 */
export async function race(locks, first, second) {
    const pause = locks.pauseInside(first.who);
    const firstDone = first.run();
    await Promise.race([pause.reached, firstDone.catch(() => {})]);
    const secondDone = second.run();
    await untilAsked(locks, second.who, secondDone);
    pause.letGo();
    return Promise.allSettled([firstDone, secondDone]);
}

/**
 * The subscription rows of `read(tenantId)`: read as they stand, or after
 * waiting for the lock of `locks` on the tenant's row.
 */
export const rowsUnder = (locks, read) => ({
    findByTenantId: async (tenantId) => read(tenantId),
    async findByTenantIdLocked(tenantId, tx) {
        await locks.take(tenantId, tx);
        return read(tenantId);
    },
});

/** A lock over subscriptions read from `rows`, on a runner of `locks`, with no bookings running. */
export function aLockOver(locks, rows, who = 'booking') {
    const subscriptions = rowsUnder(locks, async (tenantId) =>
        structuredClone(rows[tenantId] ?? null),
    );
    const bookings = { listActiveBySubscription: async () => [] };
    return new BookingLock(runnerOf(locks, who), subscriptions, bookings, NOTHING_CACHED);
}
