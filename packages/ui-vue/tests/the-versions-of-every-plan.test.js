// The plans page keeps the versions of each plan under that plan. What an
// answer that arrives late, or none at all, makes of them is held here without
// a page.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ref } from 'vue';

import { usePlanVersionReadings } from '../dist/vue/index.js';

const PRO = { id: 'pl-1' };
const TEAM = { id: 'pl-2' };
const failure = new Error('HTTP 500');

/** The readings over a server whose answers are given by hand, in any order. */
function openReadings() {
    const asked = [];
    const readings = usePlanVersionReadings((planId) => {
        const versions = ref([]);
        const error = ref(null);
        const load = () =>
            new Promise((resolve) => {
                asked.push({
                    planId,
                    answer: async (found) => {
                        if (found instanceof Error) error.value = found;
                        else versions.value = found;
                        resolve();
                        await Promise.resolve();
                    },
                });
            });
        return { load, versions, error };
    });
    return { asked, readings };
}

const v = (version) => ({ id: `v-${version}`, version });

describe('the versions of every plan', () => {
    test('stand under the plan they were asked for, whichever answers first', async () => {
        const { asked, readings } = openReadings();
        const all = readings.readAll([PRO, TEAM]);
        assert.equal(readings.readingAll.value, true);
        await asked[1].answer([v(2)]);
        await asked[0].answer([v(1)]);
        await all;
        assert.deepEqual(readings.byPlanId.value, { 'pl-1': [v(1)], 'pl-2': [v(2)] });
        assert.equal(readings.readingAll.value, false);
    });

    test('that were never read are not there, and one without versions is', async () => {
        const { asked, readings } = openReadings();
        const all = readings.readAll([PRO, TEAM]);
        await asked[0].answer([]);
        await asked[1].answer(failure);
        await all;
        assert.deepEqual(readings.byPlanId.value, { 'pl-1': [] });
        assert.deepEqual(readings.unreadable.value, { 'pl-2': failure });
    });

    test('stay as they were read before where they cannot be read again', async () => {
        const { asked, readings } = openReadings();
        const first = readings.read(PRO);
        await asked[0].answer([v(1)]);
        assert.equal(await first, null);

        const second = readings.read(PRO);
        await asked[1].answer(failure);
        assert.equal(await second, failure);
        assert.deepEqual(readings.byPlanId.value['pl-1'], [v(1)]);
        assert.deepEqual(readings.unreadable.value, { 'pl-1': failure });

        const third = readings.read(PRO);
        await asked[2].answer([v(1), v(2)]);
        assert.equal(await third, null);
        assert.deepEqual(readings.unreadable.value, {});
    });

    test('asked for twice are what the later one answers, though the earlier arrives last', async () => {
        const { asked, readings } = openReadings();
        const both = [readings.read(PRO), readings.read(PRO)];
        await asked[1].answer([v(1), v(2)]);
        await asked[0].answer(failure);
        assert.deepEqual(await Promise.all(both), [null, null]);
        assert.deepEqual(readings.byPlanId.value['pl-1'], [v(1), v(2)]);
        assert.deepEqual(readings.unreadable.value, {});
    });
});
