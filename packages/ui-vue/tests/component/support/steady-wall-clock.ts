// The wall clock the component suites read: the system's, kept from going
// back.
//
// Vue hands an event to a listener only where the event is stamped later than
// the moment the listener was attached; `@vue/runtime-dom` takes both from
// `Date.now()`, and `@vue/test-utils`' `trigger()` stamps its event
// `Date.now() + 1`. That holds while the wall clock only moves forward. A
// virtual machine's is stepped by its host's time sync — on WSL2 by seconds,
// and now and then backwards — and a step back between mounting a page and
// clicking it drops the click without a word: the dialog it opens never
// comes, and the test fails at whatever it reads next.
//
// `steady-wall-clock.setup.ts` puts `steadyWallClock` in place of `Date.now()`
// for this package's component suite and `@saasicat/ui-vue-tenant`'s.

/**
 * Where the suites read the system's wall clock. A test stands a stepped
 * clock in here to see what the suite makes of the step.
 */
export const systemWallClock: { now: () => number } = { now: Date.now.bind(Date) };

/**
 * A wall clock that follows `wall` and never goes back. Where `wall` steps
 * back, it carries on from its last reading by the time `elapsed` counted
 * since, until `wall` is ahead again. It does not stand still meanwhile: a
 * listener attached and an event dispatched after it would then carry the same
 * stamp, and Vue drops an event stamped no later than its listener.
 *
 * @param wall - the system's wall clock, in milliseconds
 * @param elapsed - a clock in milliseconds that no time sync steps, such as
 *   `performance.now()`
 */
export function steadyWallClock(wall: () => number, elapsed: () => number): () => number {
    let lastReading = wall();
    let lastElapsed = elapsed();
    return () => {
        const now = elapsed();
        const carriedOn = lastReading + (now - lastElapsed);
        lastElapsed = now;
        lastReading = Math.max(wall(), carriedOn);
        return Math.floor(lastReading);
    };
}
