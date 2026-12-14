// What a tenant's request fails with: the status and the body the server sent,
// the body read once, since a response hands it over once. The client is the
// one the package ships, over real `Response`s, which refuse a second reading.

import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    AdminError,
    createFetchHttpClient,
    toAdminError,
    useTenantBilling,
    useTenantReturn,
} from '../dist/index.js';

const JSON_TYPE = { 'content-type': 'application/json' };
const HTML = '<html><body><h1>502 Bad Gateway</h1></body></html>';

/** The package's fetch client, answered with `response` each time, recording what was sent. */
function answeredWith(response) {
    const sent = [];
    mock.method(globalThis, 'fetch', async (url, init) => {
        sent.push({ url, init });
        return response();
    });
    return { http: createFetchHttpClient(), sent };
}

afterEach(() => mock.restoreAll());

const billingOn = (http) => useTenantBilling({ http, autoLoad: false });

async function failureOf(promise) {
    try {
        await promise;
    } catch (err) {
        return err;
    }
    return assert.fail('expected a failure');
}

// @requirement SC-UI-006 — What a person is shown after a failure is what the failing side said
describe('a request of the plan section that fails', () => {
    test('with a coded refusal, carries the status, the code and the whole body', async () => {
        const refusal = { code: 'PLAN_CHANGE_BLOCKED', message: 'no', params: { blockers: [] } };
        const { http } = answeredWith(
            () => new Response(JSON.stringify(refusal), { status: 409, headers: JSON_TYPE }),
        );

        const err = await failureOf(billingOn(http).changePlan('PRO', 'MONTHLY'));

        assert.ok(err instanceof AdminError);
        assert.equal(err.status, 409);
        assert.equal(err.code, 'PLAN_CHANGE_BLOCKED');
        assert.deepEqual(err.body, refusal);
    });

    test('with the page of a proxy, carries the status, and neither the page nor what a parser or a second reading says of it', async () => {
        const { http } = answeredWith(() => new Response(HTML, { status: 502 }));

        const err = await failureOf(billingOn(http).previewPlanChange('PRO', 'MONTHLY'));

        assert.ok(err instanceof AdminError);
        assert.equal(err.status, 502);
        assert.equal(err.body, undefined);
        assert.doesNotMatch(err.message, /html|JSON|already|consumed|unusable/i);
    });

    test('with a success that is a page of HTML, fails as an answer nothing can be read from', async () => {
        const { http } = answeredWith(() => new Response(HTML, { status: 200 }));
        const billing = billingOn(http);

        await billing.reload();

        assert.ok(billing.error.value instanceof AdminError);
        assert.equal(billing.error.value.emptyResponse, true);
        assert.equal(billing.usage.value, null);
        assert.doesNotMatch(billing.error.value.message, /Unexpected token|<html/);
    });

    test('with a redirect nobody followed, fails rather than reading it as an answer', async () => {
        const http = async () => ({
            status: 302,
            headers: { get: () => null },
            json: async () => ({}),
            text: async () => '',
        });

        const err = await failureOf(billingOn(http).changePlan('PRO', 'MONTHLY'));

        assert.equal(err.status, 302);
    });

    test('of a return, says the same of the same answers', async () => {
        const { http } = answeredWith(() => new Response(HTML, { status: 502 }));

        const err = await failureOf(
            useTenantReturn({ http }).preview({ plan: 'PRO', billingCycle: 'MONTHLY' }),
        );

        assert.equal(err.status, 502);
        assert.equal(err.body, undefined);
    });
});

describe('what is sent and answered without a body', () => {
    test('a cancellation that names nothing it was shown carries neither a body nor a content type', async () => {
        const { http, sent } = answeredWith(
            () =>
                new Response(JSON.stringify({ effectiveAt: '2026-11-20T00:00:00.000Z' }), {
                    headers: JSON_TYPE,
                }),
        );

        await billingOn(http).cancelSubscription();

        assert.equal(sent[0].init.method, 'POST');
        assert.equal(sent[0].init.body, undefined);
        assert.equal(new Headers(sent[0].init.headers).get('content-type'), null);
    });

    test('a change answered with 204 went through', async () => {
        const { http, sent } = answeredWith(() => new Response(null, { status: 204 }));

        await billingOn(http).changePlan('PRO', 'MONTHLY');

        assert.deepEqual(JSON.parse(sent[0].init.body), {
            plan: 'PRO',
            billingCycle: 'MONTHLY',
        });
        assert.equal(new Headers(sent[0].init.headers).get('content-type'), 'application/json');
    });

    test('a preview answered with 204 is no preview', async () => {
        const { http } = answeredWith(() => new Response(null, { status: 204 }));

        const err = await failureOf(billingOn(http).previewPlanChange('PRO', 'MONTHLY'));

        assert.equal(err.emptyResponse, true);
    });
});

// @requirement SC-UI-006 — What a person is shown after a failure is what the failing side said
test('what a parser says of a body that is not JSON is not the detail of a failure', () => {
    let thrown;
    try {
        JSON.parse(HTML);
    } catch (err) {
        thrown = err;
    }
    assert.equal(toAdminError(thrown).detail, undefined);
    assert.equal(
        toAdminError(new Error('The promotion has ended.')).detail,
        'The promotion has ended.',
    );
});
