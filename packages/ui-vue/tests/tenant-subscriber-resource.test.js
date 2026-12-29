// The tenant's subscriber, what the lists mark, which changes of its plan were
// not made and where its deletion stands — requests of the tenants descriptor that have no twin in the admin
// client.
//
// Pinned the way `subscriber-charges-resource.test.js` pins its request: the path
// is the one `@saasicat/nest` serves, and
// `tests/openapi-covers-the-implementation.test.js` holds it to the contract
// from the other side.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SUBSCRIBER_ATTENTION_PAGE_SIZE } from '@saasicat/core';

import { bindResource, tenantsResource } from '../dist/index.js';

const CTX = { apiBase: '/api/v1/admin', locale: 'en' };

function answering(answer) {
    const calls = [];
    const http = (url, init) => {
        calls.push({ url, method: init?.method ?? 'GET' });
        const { status, body } = answer(url);
        return Promise.resolve({
            status,
            headers: { get: () => (body === undefined ? null : 'application/json') },
            json: async () => body,
            text: async () => (body === undefined ? '' : JSON.stringify(body)),
        });
    };
    return { http, calls };
}

const STANDING = {
    subscriber: { id: 's-1', customerNumber: 'K-10001', legalName: 'Northwind GmbH' },
    readiness: { ready: true, missing: [], taxRefusal: null },
};

/** The tenant ids a request named, in order. */
const namedIn = (url) => new URL(url, 'http://admin.example').searchParams.getAll('tenantId');

// @requirement SC-PRIC-070 — The operator and the tenant see what holds a subscriber's next contract back
describe('tenantsResource.subscriber', () => {
    test("asks for the tenant's subscriber, with its slug escaped", async () => {
        const { http, calls } = answering(() => ({ status: 200, body: STANDING }));

        const standing = await bindResource(tenantsResource, http, CTX).subscriber('a b');

        assert.deepEqual(calls, [{ url: '/api/v1/admin/tenants/a%20b/subscriber', method: 'GET' }]);
        assert.deepEqual(standing, STANDING);
    });

    test('an answer with no body is an error, not a tenant without a subscriber', async () => {
        const { http } = answering(() => ({ status: 204, body: undefined }));

        await assert.rejects(
            () => bindResource(tenantsResource, http, CTX).subscriber('northwind'),
            /no body/,
        );
    });
});

// @requirement SC-PRIC-070 — The operator and the tenant see what holds a subscriber's next contract back
describe('tenantsResource.subscriberAttention', () => {
    const heldBack = (tenantId) => ({
        tenantId,
        readiness: { ready: false, missing: ['city'], taxRefusal: null },
    });

    test('names each tenant once, and answers what the server holds back', async () => {
        const { http, calls } = answering((url) => ({
            status: 200,
            body: {
                attention: namedIn(url)
                    .filter((id) => id !== 't-1')
                    .map(heldBack),
            },
        }));

        const attention = await bindResource(tenantsResource, http, CTX).subscriberAttention([
            't-1',
            't-2',
            't-1',
            't 3',
        ]);

        assert.equal(calls.length, 1);
        assert.ok(calls[0].url.startsWith('/api/v1/admin/subscribers/attention?'));
        assert.deepEqual(namedIn(calls[0].url), ['t-1', 't-2', 't 3']);
        assert.deepEqual(
            attention.map(({ tenantId }) => tenantId),
            ['t-2', 't 3'],
        );
    });

    test('no tenants, no request', async () => {
        const { http, calls } = answering(() => ({ status: 200, body: { attention: [] } }));

        assert.deepEqual(
            await bindResource(tenantsResource, http, CTX).subscriberAttention([]),
            [],
        );
        assert.deepEqual(calls, []);
    });
});

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
describe('tenantsResource.withoutContract', () => {
    test('names each tenant once, and answers those nobody charges', async () => {
        const { http, calls } = answering(() => ({ status: 200, body: { tenantIds: ['t 3'] } }));

        const found = await bindResource(tenantsResource, http, CTX).withoutContract([
            't-1',
            't-1',
            't 3',
        ]);

        assert.equal(calls.length, 1);
        assert.ok(calls[0].url.startsWith('/api/v1/admin/subscriptions/without-contract?'));
        assert.deepEqual(namedIn(calls[0].url), ['t-1', 't 3']);
        assert.deepEqual(found, ['t 3']);
    });

    test('no tenants, no request', async () => {
        const { http, calls } = answering(() => ({ status: 200, body: { tenantIds: [] } }));

        assert.deepEqual(await bindResource(tenantsResource, http, CTX).withoutContract([]), []);
        assert.deepEqual(calls, []);
    });

    test('an answer with no body is an error, not a list where everybody is charged', async () => {
        const { http } = answering(() => ({ status: 204, body: undefined }));

        await assert.rejects(
            () => bindResource(tenantsResource, http, CTX).withoutContract(['t-1']),
            /no body/,
        );
    });

    test('one part that fails fails the whole, so no list seems complete that is not', async () => {
        const ids = Array.from({ length: 101 }, (_, index) => `t-${index}`);
        const { http } = answering((url) =>
            namedIn(url).includes('t-100')
                ? { status: 500, body: { message: 'broken' } }
                : { status: 200, body: { tenantIds: ['t-0'] } },
        );

        await assert.rejects(
            () => bindResource(tenantsResource, http, CTX).withoutContract(ids),
            (error) => error.status === 500,
        );
    });
});

/** What nginx takes as one request line unless it is configured otherwise. */
const REQUEST_LINE_OF_NGINX = 8 * 1024;

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
// @requirement SC-PRIC-070 — The operator and the tenant see what holds a subscriber's next contract back
describe('a list of many tenants', () => {
    // As long as the ids get that a store hands out by default.
    const ids = Array.from({ length: 401 }, () => crypto.randomUUID());

    for (const [question, answerOf, tenantOf] of [
        ['withoutContract', (tenantIds) => ({ tenantIds }), (tenantId) => tenantId],
        [
            'subscriberAttention',
            (tenantIds) => ({ attention: tenantIds.map((tenantId) => ({ tenantId })) }),
            ({ tenantId }) => tenantId,
        ],
    ]) {
        test(`is asked in parts a proxy lets through, and answered whole: ${question}`, async () => {
            const { http, calls } = answering((url) => ({
                status: 200,
                body: answerOf(namedIn(url)),
            }));

            const found = await bindResource(tenantsResource, http, CTX)[question](ids);

            assert.deepEqual(
                calls.map(({ url }) => namedIn(url).length),
                [100, 100, 100, 100, 1],
            );
            for (const { url } of calls) {
                assert.ok(`GET ${url} HTTP/1.1`.length < REQUEST_LINE_OF_NGINX);
                assert.ok(namedIn(url).length <= SUBSCRIBER_ATTENTION_PAGE_SIZE);
            }
            assert.deepEqual(found.map(tenantOf), ids);
        });

        test(`is asked one part after the other: ${question}`, async () => {
            const { http } = answering((url) => ({ status: 200, body: answerOf(namedIn(url)) }));
            let open = 0;
            let most = 0;
            const counted = async (url, init) => {
                open += 1;
                most = Math.max(most, open);
                await new Promise((resolve) => setImmediate(resolve));
                open -= 1;
                return http(url, init);
            };

            await bindResource(tenantsResource, counted, CTX)[question](ids);

            assert.equal(most, 1);
        });
    }
});

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made
describe('tenantsResource.changesNotMade', () => {
    const CHANGE = {
        kind: 'scheduled-change',
        since: '2026-07-01T00:00:00.000Z',
        charging: 'nothing',
        subscriptionEnded: false,
        reasons: [{ reason: 'no-party', recordedAt: null, code: null, params: null }],
    };

    test("asks which changes of the tenant's plan were not made, with its slug escaped", async () => {
        const { http, calls } = answering(() => ({
            status: 200,
            body: { changesNotMade: [CHANGE] },
        }));

        const changes = await bindResource(tenantsResource, http, CTX).changesNotMade('a b');

        assert.deepEqual(calls, [
            { url: '/api/v1/admin/tenants/a%20b/changes-not-made', method: 'GET' },
        ]);
        assert.deepEqual(changes, [CHANGE]);
    });

    test('an unknown tenant is refused with its code, not answered as one with nothing due', async () => {
        const { http } = answering(() => ({
            status: 404,
            body: { code: 'TENANT_NOT_FOUND', message: 'Tenant gone not found' },
        }));

        await assert.rejects(
            () => bindResource(tenantsResource, http, CTX).changesNotMade('gone'),
            (error) => error.status === 404 && error.code === 'TENANT_NOT_FOUND',
        );
    });

    test('an answer with no body is an error', async () => {
        const { http } = answering(() => ({ status: 204, body: undefined }));

        await assert.rejects(
            () => bindResource(tenantsResource, http, CTX).changesNotMade('northwind'),
            /no body/,
        );
    });
});

// @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
describe('tenantsResource.deletion', () => {
    const DELETION = {
        tenantId: 't-1',
        status: { kind: 'due', deletesOn: '2026-12-01' },
        record: null,
    };

    test("asks where the tenant's deletion stands, with its slug escaped", async () => {
        const { http, calls } = answering(() => ({ status: 200, body: { deletion: DELETION } }));

        const deletion = await bindResource(tenantsResource, http, CTX).deletion('a b');

        assert.deepEqual(calls, [{ url: '/api/v1/admin/tenants/a%20b/deletion', method: 'GET' }]);
        assert.deepEqual(deletion, DELETION);
    });

    test('a tenant with no deletion to come answers none', async () => {
        const { http } = answering(() => ({ status: 200, body: { deletion: null } }));

        assert.equal(await bindResource(tenantsResource, http, CTX).deletion('northwind'), null);
    });

    test('an unknown tenant is refused with its code, not answered as one with no deletion', async () => {
        const { http } = answering(() => ({
            status: 404,
            body: { code: 'TENANT_NOT_FOUND', message: 'Tenant gone not found' },
        }));

        await assert.rejects(
            () => bindResource(tenantsResource, http, CTX).deletion('gone'),
            (error) => error.status === 404 && error.code === 'TENANT_NOT_FOUND',
        );
    });

    test('an answer with no body is an error', async () => {
        const { http } = answering(() => ({ status: 204, body: undefined }));

        await assert.rejects(
            () => bindResource(tenantsResource, http, CTX).deletion('northwind'),
            /no body/,
        );
    });
});
