// useAsyncData — the load-and-render shape, and what it leaves on the page
// when the load fails.

// @requirement SC-UI-007 — Loading, empty and error are handled deliberately on every screen
// @requirement SC-UI-020 — A page never takes the whole screen down because data arrived in an unexpected shape

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { nextTick, ref } from 'vue';

import { AdminError, useAsyncData } from '../dist/index.js';

/** Lets the `immediate` microtask and any watcher run. */
async function settle() {
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();
}

describe('useAsyncData — loading', () => {
    test('starts at the initial value', () => {
        const state = useAsyncData(async () => ['loaded'], { initial: [], immediate: false });
        assert.deepEqual(state.data.value, []);
        assert.equal(state.pending.value, false);
        assert.equal(state.error.value, null);
    });

    test('loads on creation by default', async () => {
        const state = useAsyncData(async () => ['loaded'], { initial: [] });
        await settle();
        assert.deepEqual(state.data.value, ['loaded']);
    });

    test('immediate: false loads nothing until asked', async () => {
        let calls = 0;
        const state = useAsyncData(
            async () => {
                calls++;
                return 'x';
            },
            { initial: null, immediate: false },
        );
        await settle();
        assert.equal(calls, 0);
        await state.reload();
        assert.equal(calls, 1);
        assert.equal(state.data.value, 'x');
    });

    test('does not block setup — nothing has loaded synchronously', () => {
        const state = useAsyncData(async () => 'x', { initial: 'initial' });
        assert.equal(state.data.value, 'initial');
    });

    test('pending is true while in flight', async () => {
        let release;
        const gate = new Promise((resolve) => {
            release = resolve;
        });
        const state = useAsyncData(() => gate, { initial: null, immediate: false });
        const running = state.reload();
        assert.equal(state.pending.value, true);
        release('done');
        await running;
        assert.equal(state.pending.value, false);
    });
});

describe('useAsyncData — failure', () => {
    test('records the failure as an AdminError', async () => {
        const state = useAsyncData(
            async () => {
                throw { response: { status: 500, data: { message: 'boom' } } };
            },
            { initial: [], immediate: false },
        );
        await state.reload();
        assert.ok(state.error.value instanceof AdminError);
        assert.equal(state.error.value.status, 500);
        assert.equal(state.error.value.detail, 'boom');
    });

    test('puts the data back to initial rather than leaving stale rows', async () => {
        let fail = false;
        const state = useAsyncData(
            async () => {
                if (fail) throw new Error('gone');
                return ['a', 'b'];
            },
            { initial: [], immediate: false },
        );
        await state.reload();
        assert.deepEqual(state.data.value, ['a', 'b']);
        fail = true;
        await state.reload();
        assert.deepEqual(state.data.value, []);
    });

    test('reload does not throw', async () => {
        const state = useAsyncData(
            async () => {
                throw new Error('gone');
            },
            { initial: null, immediate: false },
        );
        await state.reload();
        assert.ok(state.error.value);
    });

    test('clears pending even when the load throws', async () => {
        const state = useAsyncData(
            async () => {
                throw new Error('gone');
            },
            { initial: null, immediate: false },
        );
        await state.reload();
        assert.equal(state.pending.value, false);
    });

    test('a later success clears the error', async () => {
        let fail = true;
        const state = useAsyncData(
            async () => {
                if (fail) throw new Error('first');
                return 'ok';
            },
            { initial: null, immediate: false },
        );
        await state.reload();
        assert.ok(state.error.value);
        fail = false;
        await state.reload();
        assert.equal(state.error.value, null);
        assert.equal(state.data.value, 'ok');
    });
});

describe('useAsyncData — overlapping loads', () => {
    /** A load whose promise the test settles by hand. */
    function gate() {
        let release;
        let fail;
        const promise = new Promise((resolve, reject) => {
            release = resolve;
            fail = reject;
        });
        return { promise, release, fail };
    }

    test('a superseded load does not overwrite the newer one', async () => {
        const gates = [gate(), gate()];
        let call = 0;
        const state = useAsyncData(() => gates[call++].promise, {
            initial: 'initial',
            immediate: false,
        });

        const first = state.reload();
        const second = state.reload();
        // The newer request answers first, the older one last.
        gates[1].release('second');
        gates[0].release('first');
        await Promise.all([first, second]);

        assert.equal(state.data.value, 'second');
    });

    test('a superseded load does not clear pending while the newer one runs', async () => {
        const gates = [gate(), gate()];
        let call = 0;
        const state = useAsyncData(() => gates[call++].promise, {
            initial: null,
            immediate: false,
        });

        const first = state.reload();
        const second = state.reload();
        gates[0].release('first');
        await first;
        assert.equal(state.pending.value, true, 'the newer load is still running');

        gates[1].release('second');
        await second;
        assert.equal(state.pending.value, false);
    });

    test('a superseded load that FAILS does not wipe the page or raise its error', async () => {
        // The worst of the three: the stale catch resets data to `initial` and
        // shows an error for a filter the operator has already left.
        const gates = [gate(), gate()];
        let call = 0;
        const state = useAsyncData(() => gates[call++].promise, {
            initial: [],
            immediate: false,
        });

        const first = state.reload();
        const second = state.reload();
        gates[1].release(['fresh']);
        await second;
        gates[0].fail(new Error('abandoned'));
        await first;

        assert.deepEqual(state.data.value, ['fresh']);
        assert.equal(state.error.value, null);
    });
});

describe('useAsyncData — watch', () => {
    test('reloads when a watched source changes', async () => {
        const slug = ref('acme');
        const seen = [];
        const state = useAsyncData(
            async () => {
                seen.push(slug.value);
                return slug.value.toUpperCase();
            },
            { initial: '', watch: [slug] },
        );
        await settle();
        assert.deepEqual(seen, ['acme']);
        slug.value = 'globex';
        await settle();
        assert.deepEqual(seen, ['acme', 'globex']);
        assert.equal(state.data.value, 'GLOBEX');
    });

    test('a change keeps what was loaded until the new load answers', async () => {
        const filter = ref('open');
        const answers = new Map();
        const state = useAsyncData(
            () => new Promise((resolve) => answers.set(filter.value, resolve)),
            { initial: null, watch: [filter] },
        );
        await settle();
        answers.get('open')(['a']);
        await settle();

        filter.value = 'all';
        await settle();

        assert.deepEqual(
            state.data.value,
            ['a'],
            'the rows of the filter left, until the new ones',
        );
        assert.equal(state.pending.value, true);
    });

    test('a watched source combines with immediate: false — the first load is the change', async () => {
        const slug = ref('acme');
        let calls = 0;
        useAsyncData(
            async () => {
                calls++;
                return null;
            },
            { initial: null, immediate: false, watch: [slug] },
        );
        await settle();
        assert.equal(calls, 0);
        slug.value = 'globex';
        await settle();
        assert.equal(calls, 1);
    });
});

describe('useAsyncData — subject', () => {
    test("a change of subject drops what was loaded at once, so the previous one's never shows as the new one's", async () => {
        const slug = ref('wien');
        const answers = new Map();
        const state = useAsyncData(
            () => new Promise((resolve) => answers.set(slug.value, resolve)),
            { initial: null, subject: slug },
        );
        await settle();
        answers.get('wien')('Wien GmbH');
        await settle();
        assert.equal(state.data.value, 'Wien GmbH');

        slug.value = 'graz';
        await nextTick();

        assert.equal(state.data.value, null);
        assert.equal(state.pending.value, true);
        answers.get('graz')('Graz AG');
        await settle();
        assert.equal(state.data.value, 'Graz AG');
    });
});

describe('useAsyncData — refresh', () => {
    /** A load answered by hand, one gate per call: `answers[n].resolve` or `.reject`. */
    function byHand(options) {
        const answers = [];
        const state = useAsyncData(
            () => new Promise((resolve, reject) => answers.push({ resolve, reject })),
            { initial: null, immediate: false, ...options },
        );
        return { state, answers };
    }

    /** `state` with `value` loaded. */
    async function loaded(options, value = 'first') {
        const { state, answers } = byHand(options);
        const loading = state.reload();
        answers[0].resolve(value);
        await loading;
        return { state, answers };
    }

    test('that fails keeps what was loaded, and says why', async () => {
        const { state, answers } = await loaded();

        const refreshing = state.refresh();
        assert.equal(state.pending.value, true);
        answers[1].reject(new Error('gone'));
        await refreshing;

        assert.equal(state.data.value, 'first');
        assert.ok(state.error.value instanceof AdminError);
        assert.equal(state.pending.value, false);
    });

    test('that fails twice still keeps it, and one that succeeds replaces it and clears the error', async () => {
        const { state, answers } = await loaded();
        for (const at of [1, 2]) {
            const refreshing = state.refresh();
            answers[at].reject(new Error('gone'));
            await refreshing;
        }
        assert.equal(state.data.value, 'first');

        const refreshing = state.refresh();
        answers[3].resolve('second');
        await refreshing;

        assert.deepEqual([state.data.value, state.error.value], ['second', null]);
    });

    test('that fails before anything was loaded leaves the initial value', async () => {
        const { state, answers } = byHand();

        const refreshing = state.refresh();
        answers[0].reject(new Error('gone'));
        await refreshing;

        assert.equal(state.data.value, null);
        assert.ok(state.error.value);
    });

    test('leaves a reload that fails as it is: back to the initial value', async () => {
        const { state, answers } = await loaded();
        const refreshing = state.refresh();
        answers[1].reject(new Error('gone'));
        await refreshing;

        const reloading = state.reload();
        answers[2].reject(new Error('gone'));
        await reloading;

        assert.equal(state.data.value, null);
    });

    test('superseded by a newer one, neither writes what it read nor raises its failure', async () => {
        for (const settleOlder of [
            (older) => older.resolve('stale'),
            (older) => older.reject(new Error('stale')),
        ]) {
            const { state, answers } = await loaded();
            const older = state.refresh();
            const newer = state.refresh();
            answers[2].resolve('fresh');
            await newer;
            settleOlder(answers[1]);
            await older;

            assert.deepEqual([state.data.value, state.error.value], ['fresh', null]);
        }
    });

    test('never keeps what was loaded for another subject', async () => {
        const slug = ref('wien');
        const { state, answers } = await loaded({ subject: slug }, 'Wien GmbH');
        const before = state.refresh();

        slug.value = 'graz';
        await nextTick();
        answers[1].reject(new Error('gone'));
        await before;
        assert.deepEqual([state.data.value, state.error.value], [null, null]);

        const refreshing = state.refresh();
        answers[3].reject(new Error('gone'));
        await refreshing;

        assert.equal(state.data.value, null);
        assert.ok(state.error.value);
    });

    test('does not keep what was loaded before a watched source changed', async () => {
        const filter = ref('open');
        const { state, answers } = await loaded({ watch: [filter] }, ['a']);

        filter.value = 'all';
        await nextTick();
        const refreshing = state.refresh();
        answers[2].reject(new Error('gone'));
        await refreshing;

        assert.equal(state.data.value, null);
    });
});
