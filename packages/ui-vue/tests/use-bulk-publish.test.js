// @requirement SC-UI-009 — A destructive action says what it will destroy, by name
// @requirement SC-PLAN-017 — Publishing happens in the administration, never in a seed

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { useBulkPublish, SA_MESSAGES, DEFAULT_SA_LOCALE, formatMessage } from '../dist/index.js';
import { authenticating } from './support/authenticating-client.mjs';

// Read from the catalogue rather than restated here: the wording follows
// DEFAULT_SA_LOCALE, and these cases are about which sentence, not its words.
const WORDS = SA_MESSAGES[DEFAULT_SA_LOCALE];

// A refusal the platform knows: its code, and what it is about.
const NOT_EDITABLE = { code: 'PLAN_VERSION_NOT_EDITABLE', params: { versionId: 'v-1' } };
const NOT_EDITABLE_TEXT = formatMessage(
    WORDS.errors.codes.PLAN_VERSION_NOT_EDITABLE,
    NOT_EDITABLE.params,
);

const DRAFTS = { plan: (id) => `/api/v1/admin/plan-versions/${id}` };
const ENDPOINTS = {
    plan: (id) => `/api/v1/admin/plan-versions/${id}/publish`,
};

function buildHttp(responseFor) {
    const calls = [];
    const http = (url, init) => {
        calls.push({ url, init });
        const r = responseFor(url, init) ?? { status: 200, body: { ok: true } };
        return Promise.resolve({
            status: r.status,
            headers: { get: () => null },
            json: async () => r.body,
            text: async () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)),
        });
    };
    return { http, calls };
}

describe('useBulkPublish.setItems', () => {
    test('sets items with default status pending', () => {
        const { http } = buildHttp(() => null);
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([
            { key: 'plan:p1', kind: 'plan', draftId: 'p1', label: 'STANDARD v3' },
            { key: 'plan:p2', kind: 'plan', draftId: 'p2', label: 'BASIC v2' },
        ]);
        assert.equal(bp.items.value.length, 2);
        for (const item of bp.items.value) {
            assert.equal(item.status, 'pending');
        }
    });
});

describe('useBulkPublish.run — parallel publishes', () => {
    test('all successful → success count = 3, done=true', async () => {
        const { http, calls } = buildHttp(() => ({ status: 200, body: { id: 'p' } }));
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([
            { key: 'p:1', kind: 'plan', draftId: '1', label: 'A' },
            { key: 'p:2', kind: 'plan', draftId: '2', label: 'B' },
            { key: 'p:3', kind: 'plan', draftId: '3', label: 'C' },
        ]);
        await bp.run({ changeNote: 'Bulk-Update Q3' });
        assert.equal(calls.length, 3);
        assert.equal(bp.successCount.value, 3);
        assert.equal(bp.failureCount.value, 0);
        assert.equal(bp.done.value, true);
        assert.equal(bp.progress.value, 1);
    });

    test('single error → success=2, failure=1, done=true', async () => {
        const { http } = buildHttp((url) => {
            if (url.includes('/2/')) return { status: 409, body: { code: 'ALREADY_PUBLISHED' } };
            return { status: 200, body: { id: 'p' } };
        });
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([
            { key: 'p:1', kind: 'plan', draftId: '1', label: 'A' },
            { key: 'p:2', kind: 'plan', draftId: '2', label: 'B' },
            { key: 'p:3', kind: 'plan', draftId: '3', label: 'C' },
        ]);
        await bp.run({ changeNote: 'Update' });
        assert.equal(bp.successCount.value, 2);
        assert.equal(bp.failureCount.value, 1);
        const failed = bp.items.value.find((i) => i.draftId === '2');
        assert.equal(failed.status, 'failed');
        assert.equal(failed.error, WORDS.errors.conflict);
    });

    // @requirement SC-UI-006 — What a person is shown after a failure is what the failing side said
    test('a failed item says what the server said, and never the body itself', async () => {
        const REFUSED = { code: 'PLAN_VERSION_CONFLICT', message: 'Published meanwhile.' };
        const page = () => Promise.reject(new SyntaxError('Unexpected token <'));
        const http = async (url) => ({
            status: url.includes('/1/') ? 409 : 502,
            headers: { get: () => null },
            json: url.includes('/1/') ? async () => REFUSED : page,
            text: async () => '<html>Bad Gateway</html>',
        });
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([
            { key: 'p:1', kind: 'plan', draftId: '1', label: 'A' },
            { key: 'p:2', kind: 'plan', draftId: '2', label: 'B' },
        ]);

        await bp.run({ changeNote: 'Update' });

        assert.deepEqual(
            bp.items.value.map((item) => item.error),
            ['Published meanwhile.', WORDS.errors.server],
        );
    });

    // @requirement SC-UI-005 — A failure appears where the person was looking
    test('a refusal the platform knows is worded in the language of the interface', async () => {
        const { http } = buildHttp(() => ({
            status: 409,
            body: { ...NOT_EDITABLE, message: 'not editable' },
        }));
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([{ key: 'p:1', kind: 'plan', draftId: '1', label: 'A' }]);
        await bp.run({ changeNote: 'Update' });
        assert.equal(bp.items.value[0].error, NOT_EDITABLE_TEXT);
    });

    test('a request that never arrived says so', async () => {
        const http = async () => ({ status: 0, json: async () => undefined });
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([{ key: 'p:1', kind: 'plan', draftId: '1', label: 'A' }]);
        await bp.run({ changeNote: 'Update' });
        assert.equal(bp.items.value[0].error, WORDS.errors.network);
    });

    // @requirement SC-PLAN-007 — Publishing says what changed
    test('the note is stored on each draft before that draft is published', async () => {
        const { http, calls } = buildHttp(() => ({ status: 200, body: {} }));
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS, draftEndpoints: DRAFTS });
        bp.setItems([{ key: 'p:1', kind: 'plan', draftId: '1', label: 'A' }]);
        await bp.run({ changeNote: '  Prices for 2027  ', mfaCode: '482159' });
        assert.deepEqual(
            calls.map(({ url, init }) => [init.method, url, JSON.parse(init.body)]),
            [
                ['PATCH', DRAFTS.plan('1'), { changeNote: 'Prices for 2027' }],
                ['POST', ENDPOINTS.plan('1'), { changeNote: 'Prices for 2027' }],
            ],
        );
        // The code answers for the publishing and is used up by it.
        assert.deepEqual(
            calls.map(({ init }) => init.headers['X-Mfa-Code']),
            [undefined, '482159'],
        );
    });

    test('a draft that did not take the note is not published, and the others are', async () => {
        const { http, calls } = buildHttp((url, init) =>
            init.method === 'PATCH' && url === DRAFTS.plan('1')
                ? { status: 409, body: NOT_EDITABLE }
                : { status: 200, body: {} },
        );
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS, draftEndpoints: DRAFTS });
        bp.setItems([
            { key: 'p:1', kind: 'plan', draftId: '1', label: 'A' },
            { key: 'p:2', kind: 'plan', draftId: '2', label: 'B' },
        ]);
        await bp.run({ changeNote: 'Update' });
        assert.deepEqual(
            calls.filter(({ init }) => init.method === 'POST').map(({ url }) => url),
            [ENDPOINTS.plan('2')],
        );
        assert.deepEqual(
            bp.items.value.map((item) => item.status),
            ['failed', 'published'],
        );
        assert.equal(bp.items.value[0].error, NOT_EDITABLE_TEXT);
    });

    // @requirement SC-PLAN-007 — Publishing says what changed
    for (const note of ['', '   ']) {
        test(`without a note (${JSON.stringify(note)}) nothing is sent, and each item names its version`, async () => {
            const { http, calls } = buildHttp(() => ({ status: 200, body: {} }));
            const bp = useBulkPublish({ http, endpoints: ENDPOINTS, draftEndpoints: DRAFTS });
            bp.setItems([
                { key: 'p:1', kind: 'plan', draftId: '1', label: 'STANDARD v3' },
                { key: 'p:2', kind: 'plan', draftId: '2', label: 'BASIC v2' },
            ]);
            await bp.run({ changeNote: note });
            assert.equal(calls.length, 0);
            assert.deepEqual(
                bp.items.value.map((item) => item.error),
                ['STANDARD v3', 'BASIC v2'].map((version) =>
                    formatMessage(WORDS.planVersions.bulkPublish.changeNoteRequired, { version }),
                ),
            );
        });
    }

    describe('a second attempt', () => {
        /** Three drafts, of which the server refuses the second until it is let off. */
        async function refusedOnce() {
            const server = { refuses: true };
            const { http, calls } = buildHttp((url) =>
                server.refuses && url.includes('/2')
                    ? { status: 500, body: {} }
                    : { status: 200, body: { url } },
            );
            const bp = useBulkPublish({ http, endpoints: ENDPOINTS, draftEndpoints: DRAFTS });
            bp.setItems(
                ['1', '2', '3'].map((id) => ({
                    key: `p:${id}`,
                    kind: 'plan',
                    draftId: id,
                    label: `v${id}`,
                })),
            );
            await bp.run({ changeNote: 'The first note.' });
            calls.length = 0;
            server.refuses = false;
            return { bp, calls };
        }
        const states = (bp) => bp.items.value.map(({ status, error }) => [status, error]);

        test('sends only what is not published yet', async () => {
            const { bp, calls } = await refusedOnce();
            const published = bp.items.value[0].result;
            await bp.run({ changeNote: 'Another note.' });
            assert.deepEqual(
                calls.map(({ url }) => url),
                [DRAFTS.plan('2'), ENDPOINTS.plan('2')],
            );
            assert.deepEqual(states(bp), [
                ['published', undefined],
                ['published', undefined],
                ['published', undefined],
            ]);
            assert.equal(bp.items.value[0].result, published);
        });

        test('without a note leaves what is published as it is', async () => {
            const { bp, calls } = await refusedOnce();
            await bp.run({ changeNote: ' ' });
            assert.deepEqual(calls, []);
            assert.deepEqual(
                states(bp).map(([status]) => status),
                ['published', 'failed', 'published'],
            );
            assert.equal(bp.successCount.value, 2);
        });

        test('sends nothing a second time that is on its way', async () => {
            const { http, calls } = buildHttp(() => ({ status: 200, body: {} }));
            const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
            bp.setItems([{ key: 'p:1', kind: 'plan', draftId: '1', label: 'A' }]);
            await Promise.all([bp.run({ changeNote: 'X' }), bp.run({ changeNote: 'X' })]);
            assert.equal(calls.length, 1);
        });

        test('says nothing of the first one while it runs', async () => {
            const { bp } = await refusedOnce();
            const running = bp.run({ changeNote: 'X' });
            assert.deepEqual(states(bp)[1], ['publishing', undefined]);
            await running;
        });
    });

    test('empty changeNote → all items failed', async () => {
        const { http, calls } = buildHttp(() => ({ status: 200, body: {} }));
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([{ key: 'p:1', kind: 'plan', draftId: '1', label: 'A' }]);
        await bp.run({ changeNote: '   ' });
        assert.equal(calls.length, 0); // no HTTP call
        assert.equal(bp.failureCount.value, 1);
    });

    test('mfaCode sets X-Mfa-Code header', async () => {
        const { http, calls } = buildHttp(() => ({ status: 200, body: {} }));
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([{ key: 'p:1', kind: 'plan', draftId: '1', label: 'A' }]);
        await bp.run({ changeNote: 'X', mfaCode: '482159' });
        assert.equal(calls[0].init.headers['X-Mfa-Code'], '482159');
    });

    test('auth token is sent along', async () => {
        const { http, calls } = buildHttp(() => ({ status: 200, body: {} }));
        const bp = useBulkPublish({ http: authenticating(http, 'jwt-x'), endpoints: ENDPOINTS });
        bp.setItems([{ key: 'p:1', kind: 'plan', draftId: '1', label: 'A' }]);
        await bp.run({ changeNote: 'X' });
        assert.equal(calls[0].init.headers.Authorization, 'Bearer jwt-x');
    });
});

describe('useBulkPublish — endpoint mapping', () => {
    test('endpoints are called per kind', async () => {
        const { http, calls } = buildHttp(() => ({ status: 200, body: {} }));
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([
            { key: 'p:1', kind: 'plan', draftId: '1', label: 'A' },
            { key: 'p:2', kind: 'plan', draftId: '2', label: 'B' },
        ]);
        await bp.run({ changeNote: 'X' });
        assert.match(calls[0].url, /\/api\/v1\/admin\/plan-versions\/1\/publish/);
        assert.match(calls[1].url, /\/api\/v1\/admin\/plan-versions\/2\/publish/);
    });

    test('override endpoints configurable', async () => {
        const { http, calls } = buildHttp(() => ({ status: 200, body: {} }));
        const bp = useBulkPublish({
            http,
            endpoints: {
                plan: (id) => `/custom/${id}`,
            },
        });
        bp.setItems([{ key: 'p:1', kind: 'plan', draftId: '1', label: 'A' }]);
        await bp.run({ changeNote: 'X' });
        assert.equal(calls[0].url, '/custom/1');
    });
});

describe('useBulkPublish — progress', () => {
    test('progress=0 for empty set', () => {
        const { http } = buildHttp(() => null);
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        assert.equal(bp.progress.value, 0);
        assert.equal(bp.done.value, false);
    });

    test('progress=0 before run, =1 after run', async () => {
        const { http } = buildHttp(() => ({ status: 200, body: {} }));
        const bp = useBulkPublish({ http, endpoints: ENDPOINTS });
        bp.setItems([
            { key: 'p:1', kind: 'plan', draftId: '1', label: 'A' },
            { key: 'p:2', kind: 'plan', draftId: '2', label: 'B' },
        ]);
        assert.equal(bp.progress.value, 0);
        await bp.run({ changeNote: 'X' });
        assert.equal(bp.progress.value, 1);
    });
});
