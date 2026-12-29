// Shortens how long a run waits for the application to answer, for a test whose
// application does not. The wait is a private field of the class that waits.

import assert from 'node:assert/strict';

/**
 * Has `run` wait `ms` milliseconds, by its own `field`. Refuses a field `run`
 * does not have: written anyway it shortens nothing, and the test still passes,
 * after the whole wait.
 */
export function shortenTheWait(run, field, ms) {
    assert.equal(typeof run[field], 'number', `${run.constructor.name} has no wait in ${field}`);
    run[field] = ms;
}
