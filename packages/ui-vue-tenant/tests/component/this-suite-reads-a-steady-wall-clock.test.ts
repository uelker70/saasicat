// This suite reads the wall clock the admin's component suite reads, which a
// host's time sync cannot step back: Vue drops a click stamped no later than
// its listener was attached, and a virtual machine's clock is stepped by
// seconds, backwards too (`ui-vue/tests/component/support/steady-wall-clock.ts`,
// whose own test steps it the way a WSL2 host was measured to).

import { afterEach, expect, test } from 'vitest';

import { systemWallClock } from '../../../ui-vue/tests/component/support/steady-wall-clock.js';

const system = systemWallClock.now;
afterEach(() => {
    systemWallClock.now = system;
});

test('a step of the system clock ahead shows in Date.now(), a step back does not', () => {
    systemWallClock.now = () => system() + 60_000;
    const stepped = system() + 60_000;
    const ahead = Date.now();
    expect(ahead).toBeGreaterThanOrEqual(stepped);

    systemWallClock.now = () => system() - 60_000;
    expect(Date.now()).toBeGreaterThanOrEqual(ahead);
});
