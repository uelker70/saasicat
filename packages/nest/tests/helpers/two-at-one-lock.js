// Two calls that meet at one lock, held where a test needs them: the first
// stopped while it has the lock, the second shown to wait for it. Run over the
// in-memory ports and over both shipped adapters against PostgreSQL, so nothing
// here knows how a lock is kept.

import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

/**
 * How long the second is given to go on if nothing holds it up. A database takes
 * longer to answer than the in-memory ports, above all beside other files.
 */
const UNTIL_IT_WOULD_HAVE_GONE_ON_MS = process.env.SAASICAT_TEST_DATABASE_URL ? 1000 : 300;

/**
 * `port`, with a call of `method` stopped before it is made: `reached` settles
 * once it was called, and `goOn` lets it through.
 */
export function stoppedBefore(port, method) {
    const reached = Promise.withResolvers();
    const released = Promise.withResolvers();
    const stopped = async (...args) => {
        reached.resolve();
        await released.promise;
        return port[method](...args);
    };
    return {
        port: new Proxy(port, {
            get(target, name) {
                if (name === method) return stopped;
                const value = target[name];
                return typeof value === 'function' ? value.bind(target) : value;
            },
        }),
        reached: reached.promise,
        goOn: released.resolve,
    };
}

/** Follows `promise`: how it ended, and whether it has. */
export function followed(promise) {
    const state = { settled: false };
    state.outcome = promise.then(
        (value) => {
            state.settled = true;
            return { value };
        },
        (error) => {
            state.settled = true;
            return { error };
        },
    );
    return state;
}

/** The value a followed call came to, or its refusal thrown. */
export async function valueOf(call) {
    const { value, error } = await call.outcome;
    if (error) throw error;
    return value;
}

/** Fails if `second` went on although the first has not ended. */
export async function assertWaits(second, what) {
    await pause(UNTIL_IT_WOULD_HAVE_GONE_ON_MS);
    assert.equal(second.settled, false, `${what} did not wait for the other`);
}

/**
 * Resolves once `call` was stopped at `stop`; fails with what it was refused
 * with where it came to an end before, so a test names that rather than hangs.
 */
export async function untilStopped(stop, call) {
    const ended = await Promise.race([stop.reached, call.outcome]);
    if (ended === undefined) return;
    throw ended.error ?? new Error('The call came to an end without being stopped.');
}
