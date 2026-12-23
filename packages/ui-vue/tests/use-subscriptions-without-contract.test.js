// useSubscriptionsWithoutContract — which tenants of a list nobody charges,
// asked for only where the platform writes contracts and says so.

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
// @requirement SC-ADM-015 — The administration only offers what the application actually has

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { nextTick, ref } from 'vue';

import { useSubscriptionsWithoutContract } from '../dist/index.js';

async function settle() {
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();
}

const announcing = (capability = true) => ({
    capabilities: { 'subscriptions.read': true, 'subscriptions.withoutContract': capability },
});

function recordingTenants(answer = async () => ['t-2']) {
    const asked = [];
    return {
        asked,
        tenants: {
            withoutContract: (ids) => {
                asked.push([...ids]);
                return answer(ids);
            },
        },
    };
}

describe('useSubscriptionsWithoutContract', () => {
    test('asks once for the tenants shown, and says of each whether nobody charges it', async () => {
        const { asked, tenants } = recordingTenants();

        const found = useSubscriptionsWithoutContract(
            ref(['t-1', 't-2']),
            ref(announcing()),
            tenants,
        );
        await settle();

        assert.equal(found.available.value, true);
        assert.deepEqual(asked, [['t-1', 't-2']]);
        assert.equal(found.has('t-2'), true);
        assert.equal(found.has('t-1'), false);
        assert.equal(found.has(undefined), false, 'a row without a tenant id');
    });

    for (const [label, manifest] of [
        ['no manifest', null],
        ['a manifest that does not name it', { capabilities: { 'subscriptions.read': true } }],
        ['the capability set to false', announcing(false)],
    ]) {
        test(`with ${label}, nothing is asked and nobody is marked`, async () => {
            const { asked, tenants } = recordingTenants();

            const found = useSubscriptionsWithoutContract(ref(['t-2']), ref(manifest), tenants);
            await settle();

            assert.equal(found.available.value, false);
            assert.deepEqual(asked, []);
            assert.equal(found.has('t-2'), false);
        });
    }

    test('an empty list asks nothing', async () => {
        const { asked, tenants } = recordingTenants();

        useSubscriptionsWithoutContract(ref([]), ref(announcing()), tenants);
        await settle();

        assert.deepEqual(asked, []);
    });

    test('a read that fails leaves an error and nobody marked, and asked again it answers', async () => {
        let offline = true;
        const { tenants } = recordingTenants(async () => {
            if (offline) throw new Error('offline');
            return ['t-2'];
        });

        const found = useSubscriptionsWithoutContract(ref(['t-2']), ref(announcing()), tenants);
        await settle();
        assert.ok(found.error.value);
        assert.equal(found.has('t-2'), false);

        offline = false;
        await found.reload();
        assert.equal(found.error.value, null);
        assert.equal(found.has('t-2'), true);
    });
});
