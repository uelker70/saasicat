// useSubscriberShrink — what a subscriber still keeps once its tenants are
// gone, asked for only where the platform serves the deletions' view. A
// subscriber the server does not know answers nothing to show: the record that
// names it says so already.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { nextTick, ref } from 'vue';

import { AdminError, useSubscriberShrink } from '../dist/index.js';

/** Lets the `immediate` microtask and any watcher run. */
async function settle() {
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();
}

const HELD = {
    status: {
        kind: 'held',
        claims: [{ kind: 'invoice-owed', number: 'RE-2026-0012', owed: 119, currency: 'EUR' }],
    },
    records: [],
};

const serving = (capability = true) => ({ capabilities: { 'deletions.read': capability } });

function refusal(status, code) {
    return new AdminError({ status, code, url: '/api/v1/admin/x', method: 'GET' });
}

/** A descriptor that records what it was asked and answers `answer`. */
function recording(answer) {
    const asked = [];
    return {
        asked,
        ops: {
            shrink: (subject) => {
                asked.push(subject);
                return answer(subject);
            },
        },
    };
}

describe("useSubscriberShrink — in the subscriber's record", () => {
    test('where the manifest announces the deletions, what the subscriber keeps is read', async () => {
        const { asked, ops } = recording(async () => HELD);

        const shrink = useSubscriberShrink(ref('s-1'), ref(serving()), ops);
        await settle();

        assert.deepEqual(asked, ['s-1']);
        assert.deepEqual(shrink.data.value, HELD);
    });

    for (const [label, manifest] of [
        ['no manifest', null],
        ['a manifest with only the subscribers', { capabilities: { 'subscribers.read': true } }],
        ['a manifest that sets it to false', serving(false)],
    ]) {
        test(`with ${label}, nothing is asked and nothing is shown`, async () => {
            const { asked, ops } = recording(async () => HELD);

            const shrink = useSubscriberShrink(ref('s-1'), ref(manifest), ops);
            await settle();

            assert.deepEqual(asked, []);
            assert.equal(shrink.data.value, null);
        });
    }

    test('a subscriber the server does not know shows nothing, and no error', async () => {
        const { ops } = recording(async () => {
            throw refusal(404, 'SUBSCRIBER_NOT_FOUND');
        });

        const shrink = useSubscriberShrink(ref('gone'), ref(serving()), ops);
        await settle();

        assert.equal(shrink.data.value, null);
        assert.equal(shrink.error.value, null);
    });

    test('a read that fails otherwise is an error, with nothing shown', async () => {
        const { ops } = recording(async () => {
            throw refusal(500, 'INTERNAL');
        });

        const shrink = useSubscriberShrink(ref('s-1'), ref(serving()), ops);
        await settle();

        assert.equal(shrink.data.value, null);
        assert.ok(shrink.error.value);
    });

    test('another subscriber is read anew', async () => {
        const { asked, ops } = recording(async () => HELD);
        const id = ref('s-1');

        useSubscriberShrink(id, ref(serving()), ops);
        await settle();
        id.value = 's-2';
        await settle();

        assert.deepEqual(asked, ['s-1', 's-2']);
    });
});
