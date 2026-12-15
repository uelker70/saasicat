// The component suites read the wall clock through `steadyWallClock`
// (`support/steady-wall-clock.ts`): a host's time sync steps a virtual
// machine's clock, backwards too, and Vue drops a click stamped no later than
// its listener was attached. Here the clock is stepped by hand, as a WSL2 host
// was measured to step it, and what the reading and a click make of it is read.

import { afterEach, describe, expect, test } from 'vitest';
import { defineComponent, h } from 'vue';
import { mount } from '@vue/test-utils';

import { steadyWallClock, systemWallClock } from './support/steady-wall-clock.js';

/** How far the host stepped the clock back. */
const STEP_BACK = 1108;
/** How far the host stepped the clock ahead, every half minute or so. */
const STEP_AHEAD = 2614;

describe('a steady wall clock', () => {
    /** A wall clock at 1,000 ms and a clock that counts what has elapsed, both moved by hand. */
    function clocks() {
        const at = { wall: 1_000, elapsed: 0 };
        const reading = steadyWallClock(
            () => at.wall,
            () => at.elapsed,
        );
        /** `ms` elapse; the wall clock moves by as much, or by `wallMoves` where the host steps it. */
        const pass = (ms: number, wallMoves = ms) => {
            at.elapsed += ms;
            at.wall += wallMoves;
        };
        return { reading, pass };
    }

    test('follows the wall clock forward, a step ahead included', () => {
        const { reading, pass } = clocks();
        pass(5);
        expect(reading()).toBe(1_005);
        pass(5, 5 + STEP_AHEAD);
        expect(reading()).toBe(1_010 + STEP_AHEAD);
    });

    test('where the wall clock steps back, carries on by the time that elapsed, in whole milliseconds', () => {
        const { reading, pass } = clocks();
        expect(reading()).toBe(1_000);
        pass(1.5, 1.5 - STEP_BACK);
        expect(reading()).toBe(1_001);
        pass(1.5);
        expect(reading()).toBe(1_003);
    });

    test('follows the wall clock again once it is ahead', () => {
        const { reading, pass } = clocks();
        reading();
        pass(10, 10 - STEP_BACK);
        expect(reading()).toBe(1_010);
        pass(10, 10 + STEP_AHEAD);
        expect(reading()).toBe(1_020 + STEP_AHEAD - STEP_BACK);
    });
});

describe('the clock of this suite', () => {
    const system = systemWallClock.now;
    afterEach(() => {
        systemWallClock.now = system;
    });

    test('is the steady one: a step ahead shows, a step back does not', () => {
        systemWallClock.now = () => system() + STEP_AHEAD;
        const stepped = system() + STEP_AHEAD;
        const ahead = Date.now();
        expect(ahead).toBeGreaterThanOrEqual(stepped);

        systemWallClock.now = () => system() - STEP_BACK;
        expect(Date.now()).toBeGreaterThanOrEqual(ahead);
    });

    test('lets a click reach a listener attached before the clock stepped back', async () => {
        let clicks = 0;
        const wrapper = mount(
            defineComponent({
                setup: () => () => h('button', { onClick: () => (clicks += 1) }, 'Delete'),
            }),
        );
        systemWallClock.now = () => system() - STEP_BACK;

        await wrapper.get('button').trigger('click');

        expect(clicks).toBe(1);
        wrapper.unmount();
    });
});
