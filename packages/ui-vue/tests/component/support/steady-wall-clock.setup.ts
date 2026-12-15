// Puts the steady wall clock in place of `Date.now()` for a component suite;
// `steady-wall-clock.ts` says why. Listed under `setupFiles` in this package's
// `vitest.config.ts` and in `@saasicat/ui-vue-tenant`'s.

import { steadyWallClock, systemWallClock } from './steady-wall-clock.js';

const elapsed = performance.now.bind(performance);
Date.now = steadyWallClock(() => systemWallClock.now(), elapsed);
