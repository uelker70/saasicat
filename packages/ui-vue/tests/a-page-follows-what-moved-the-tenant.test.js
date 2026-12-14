// Whatever shows what follows from the tenant's state reads again when that
// state is moved on the page: a return taken out in the banner, a cancellation
// in the plan section, a payment started. Decided once, for every reader of
// it; here each of them is held to the same five answers.

import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { effectScope } from 'vue';

import {
    announceTenantAccessChanged,
    onTenantAccessChanged,
    useEntitlement,
    useTenantAccessState,
    useTenantAccount,
    useTenantBilling,
    useTenantBillingCatalog,
    useTenantFeatureWithdrawals,
    useTenantInvoices,
    useTenantManifest,
    useTenantPaymentMethod,
    useTenantReturn,
    useTenantSubscriptionBundles,
} from '../dist/index.js';

const PERIOD = { until: '2026-11-19', from: '2026-11-20' };

/**
 * A server whose routes answer what `state` holds for them now, or fail with
 * its status where it is a number; `held` keeps an answer back until it is
 * let go.
 */
function aServer(state) {
    const calls = [];
    const held = [];
    const client = async (url, init) => {
        const key = `${init?.method ?? 'GET'} ${url}`;
        calls.push(key);
        const route = key.split('?')[0];
        const answer = route in state ? state[route] : 404;
        const [status, body] = typeof answer === 'number' ? [answer, {}] : [200, answer];
        if (server.holding) await new Promise((letGo) => held.push(letGo));
        return {
            status,
            headers: { get: () => null },
            json: async () => body,
            text: async () => JSON.stringify(body),
        };
    };
    const server = { client, calls, state, held, holding: false };
    server.count = (key) => calls.filter((call) => call.split('?')[0] === key).length;
    return server;
}

async function settled() {
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
}

const scopes = [];
function inAScope(create) {
    const scope = effectScope();
    scopes.push(scope);
    return { scope, reader: scope.run(create) };
}
afterEach(() => {
    for (const scope of scopes.splice(0)) scope.stop();
});

const manual = (http) => ({ http, autoLoad: false });
const invoice = (id) => ({ id, number: `RE-${id}` });

/**
 * Every composable that shows what follows from the tenant's state: how a page
 * reads it, the route it is told by, two answers of that route, and what it
 * shows of either.
 */
const READERS = [
    {
        name: 'useTenantAccessState',
        route: 'GET /billing/access',
        before: anAccess('read-only'),
        after: anAccess('open'),
        create: (http) => useTenantAccessState(manual(http)),
        read: (reader) => reader.reload(),
        shows: (reader) => reader.view.value?.state,
        expected: ['read-only', 'open'],
    },
    {
        name: 'useTenantBilling',
        route: 'GET /billing/usage',
        before: { plan: 'OLD' },
        after: { plan: 'NEW' },
        create: (http) => useTenantBilling(manual(http)),
        read: (reader) => reader.reload(),
        shows: (reader) => reader.usage.value?.plan,
        expected: ['OLD', 'NEW'],
    },
    {
        name: 'useEntitlement',
        route: 'GET /entitlements',
        before: { plan: 'OLD', features: [], quotas: {} },
        after: { plan: 'NEW', features: [], quotas: {} },
        create: (http) => useEntitlement({ ...manual(http), endpoint: '/entitlements' }),
        read: (reader) => reader.load(),
        shows: (reader) => reader.entitlement.value?.plan,
        expected: ['OLD', 'NEW'],
    },
    {
        name: 'useTenantManifest',
        route: 'GET /tenant/manifest',
        before: { planId: 'OLD', features: [], quotas: {}, navigation: [] },
        after: { planId: 'NEW', features: [], quotas: {}, navigation: [] },
        create: (http) => useTenantManifest({ ...manual(http), endpoint: '/tenant/manifest' }),
        read: (reader) => reader.load(),
        shows: (reader) => reader.manifest.value?.planId,
        expected: ['OLD', 'NEW'],
    },
    {
        name: 'useTenantSubscriptionBundles',
        route: 'GET /v1/billing/subscription-bundles',
        before: [{ id: 'old' }],
        after: [{ id: 'new' }],
        create: (http) =>
            useTenantSubscriptionBundles({ http, billingEndpoint: '/v1', autoLoad: false }),
        read: (reader) => reader.load(),
        shows: (reader) => reader.bundles.value.map((bundle) => bundle.id).join(),
        expected: ['old', 'new'],
    },
    {
        name: 'useTenantFeatureWithdrawals',
        route: 'GET /billing/feature-withdrawals',
        before: [aWithdrawal('old')],
        after: [aWithdrawal('new')],
        create: (http) => useTenantFeatureWithdrawals(manual(http)),
        read: (reader) => reader.reload(),
        shows: (reader) => reader.withdrawals.value.map((each) => each.withdrawalId).join(),
        expected: ['old', 'new'],
    },
    {
        name: 'useTenantAccount',
        route: 'GET /billing/account',
        before: { balances: [{ open: 59 }], directDebitCollectedOn: null },
        after: { balances: [{ open: 0 }], directDebitCollectedOn: null },
        create: (http) => useTenantAccount(manual(http)),
        read: (reader) => reader.reload(),
        shows: (reader) => reader.balances.value[0]?.open,
        expected: [59, 0],
    },
    {
        name: 'useTenantInvoices',
        route: 'GET /billing/invoices',
        before: { invoices: [invoice('1')], next: null },
        after: { invoices: [invoice('2'), invoice('1')], next: null },
        create: (http) => useTenantInvoices(manual(http)),
        read: (reader) => reader.reload(),
        shows: (reader) => reader.invoices.value.map((each) => each.id).join(),
        expected: ['1', '2,1'],
        beside: { 'GET /billing/contracts': { confirmations: [] } },
    },
];

function anAccess(state) {
    return { state, reasons: [], holdsBillingPermission: true, mayPay: true };
}

function aWithdrawal(withdrawalId) {
    return {
        withdrawalId,
        featureLabel: 'Exports',
        reason: 'retired',
        effectiveFrom: '2020-01-01T00:00:00.000Z',
        inEffect: true,
        liftedFrom: null,
        lines: [],
        endable: { subscription: false, subscriptionBundleIds: [] },
    };
}

// @requirement SC-UI-030 — What a page shows of the tenant follows a change made on it
describe('what a change of the subscription made on the page moves', () => {
    for (const each of READERS) {
        const server = () => aServer({ ...each.beside, [each.route]: each.before });

        describe(each.name, () => {
            test('is read again, and shows the old answer until the new one is there', async () => {
                const asked = server();
                const { reader } = inAScope(() => each.create(asked.client));
                await each.read(reader);
                assert.deepEqual(each.shows(reader), each.expected[0]);

                asked.state[each.route] = each.after;
                asked.holding = true;
                announceTenantAccessChanged();
                await settled();
                assert.deepEqual(each.shows(reader), each.expected[0], 'while it is being read');

                asked.holding = false;
                for (const letGo of asked.held.splice(0)) letGo();
                await settled();
                assert.deepEqual(each.shows(reader), each.expected[1]);
                assert.equal(asked.count(each.route), 2);
            });

            test('keeps what it showed where reading again fails', async () => {
                const asked = server();
                const { reader } = inAScope(() => each.create(asked.client));
                await each.read(reader);

                asked.state[each.route] = 502;
                announceTenantAccessChanged();
                await settled();

                assert.equal(asked.count(each.route), 2);
                assert.deepEqual(each.shows(reader), each.expected[0]);
                assert.equal(reader.loading.value, false);
            });

            test('is not read for a page that has not read it', async () => {
                const asked = server();
                inAScope(() => each.create(asked.client));

                announceTenantAccessChanged();
                await settled();

                assert.equal(asked.count(each.route), 0);
            });

            test('is not read for a page that is gone', async () => {
                const asked = server();
                const { scope, reader } = inAScope(() => each.create(asked.client));
                await each.read(reader);
                scope.stop();

                announceTenantAccessChanged();
                await settled();

                assert.equal(asked.count(each.route), 1);
            });

            test('shows the later answer where the earlier one arrives after it', async () => {
                const asked = server();
                const { reader } = inAScope(() => each.create(asked.client));
                await each.read(reader);

                asked.holding = true;
                const first = each.read(reader);
                await settled();
                asked.state[each.route] = each.after;
                announceTenantAccessChanged();
                await settled();
                asked.holding = false;
                // The newest request is answered first; one that waits for the
                // earlier to end is asked only after it.
                while (asked.held.length > 0) {
                    asked.held.pop()();
                    await settled();
                }
                await first;
                await settled();

                assert.deepEqual(each.shows(reader), each.expected[1]);
            });

            for (const [failed, status] of [
                ['fails', 502],
                ['is refused', 403],
            ]) {
                test(`stays with the later answer where the earlier read ${failed} after it`, async () => {
                    const asked = server();
                    const { reader } = inAScope(() => each.create(asked.client));
                    asked.holding = true;
                    asked.state[each.route] = status;
                    const first = each.read(reader);
                    await settled();
                    const ofTheFirst = asked.held.splice(0);
                    asked.state[each.route] = each.after;
                    const second = each.read(reader);
                    await settled();
                    // The later one is answered while the earlier one is out.
                    asked.holding = false;
                    for (const letGo of asked.held.splice(0)) letGo();
                    await settled();
                    for (const letGo of ofTheFirst) letGo();
                    await Promise.all([first, second]);
                    await settled();

                    assert.deepEqual(each.shows(reader), each.expected[1]);
                    assert.equal(reader.error.value, null);
                    assert.notEqual(reader.available?.value, false);
                    assert.equal(reader.loading.value, false);
                });
            }
        });
    }
});

// @requirement SC-UI-030 — What a page shows of the tenant follows a change made on it
describe('what stays as it was', () => {
    test('the catalogue and the payment method, which no such change moves', async () => {
        const asked = aServer({
            'GET /billing/payment-method': { method: null },
            'GET /public/plans': [],
            'GET /billing/plans': [],
            'GET /billing/bundles': [],
        });
        const { reader: method } = inAScope(() => useTenantPaymentMethod(manual(asked.client)));
        const { reader: catalog } = inAScope(() => useTenantBillingCatalog(manual(asked.client)));
        await method.reload();
        await catalog.load();
        const before = asked.calls.length;

        announceTenantAccessChanged();
        await settled();

        assert.ok(before > 0);
        assert.equal(asked.calls.length, before);
    });

    test('a composable created outside any scope, which nothing would ever stop — unless the application holds it', async () => {
        const asked = aServer({
            'GET /billing/usage': { plan: 'OLD' },
            'GET /entitlements': { plan: 'OLD', features: [], quotas: {} },
            'GET /tenant/manifest': { planId: 'OLD', features: [], quotas: {}, navigation: [] },
        });
        const billing = useTenantBilling(manual(asked.client));
        const entitlement = useEntitlement({ ...manual(asked.client), endpoint: '/entitlements' });
        const manifest = useTenantManifest({
            ...manual(asked.client),
            endpoint: '/tenant/manifest',
        });
        await billing.reload();
        await entitlement.load();
        await manifest.load();

        announceTenantAccessChanged();
        await settled();

        assert.equal(asked.count('GET /billing/usage'), 1);
        assert.equal(asked.count('GET /entitlements'), 2);
        assert.equal(asked.count('GET /tenant/manifest'), 2);
    });

    test('the add-ons that were read, where the plan can be read again and they cannot', async () => {
        const state = {
            'GET /billing/usage': { plan: 'OLD' },
            'GET /billing/subscription-bundles': [{ id: 'sb-1' }],
        };
        const { reader } = inAScope(() => useTenantBilling(manual(aServer(state).client)));
        await reader.reload();
        state['GET /billing/usage'] = { plan: 'NEW' };
        state['GET /billing/subscription-bundles'] = 503;

        announceTenantAccessChanged();
        await settled();

        assert.equal(reader.usage.value.plan, 'NEW');
        assert.deepEqual(reader.subscriptionBundles.value, [{ id: 'sb-1' }]);
    });

    test('an entitlement asked for by the application itself and refused is cleared, as a lock-out has to be', async () => {
        const asked = aServer({ 'GET /entitlements': { plan: 'OLD', features: [], quotas: {} } });
        const { reader } = inAScope(() =>
            useEntitlement({ ...manual(asked.client), endpoint: '/entitlements' }),
        );
        await reader.load();
        asked.state['GET /entitlements'] = 403;

        await reader.load();

        assert.equal(reader.entitlement.value, null);
    });
});

// @requirement SC-UI-030 — What a page shows of the tenant follows a change made on it
describe('what tells the page', () => {
    let heard;
    let stop;
    beforeEach(() => {
        heard = 0;
        stop = onTenantAccessChanged(() => {
            heard += 1;
        });
    });
    afterEach(() => stop());

    const CHANGES = [
        {
            name: 'a cancellation',
            own: 'GET /billing/usage',
            moved: 'POST /billing/cancel',
            answer: { effectiveAt: '2026-11-20T00:00:00.000Z', effectiveDays: PERIOD },
            create: (http) => useTenantBilling(manual(http)),
            read: (reader) => reader.reload(),
            change: (reader) => reader.cancelSubscription(),
        },
        {
            name: 'an ending at once',
            own: 'GET /billing/feature-withdrawals',
            moved: 'POST /billing/feature-withdrawals/w1/end',
            answer: { endedAt: '2026-11-20T00:00:00.000Z' },
            create: (http) => useTenantFeatureWithdrawals(manual(http)),
            read: (reader) => reader.reload(),
            change: (reader) => reader.end('w1', null),
        },
        {
            name: 'a payment',
            own: 'GET /billing/account',
            moved: 'POST /billing/account/pay',
            answer: { collected: 1 },
            create: (http) => useTenantAccount(manual(http)),
            read: (reader) => reader.reload(),
            change: (reader) => reader.payNow(),
        },
    ];

    for (const each of CHANGES) {
        test(`${each.name} tells everybody else once, and reads its own once`, async () => {
            const asked = aServer({
                'GET /billing/usage': { plan: 'OLD' },
                'GET /billing/feature-withdrawals': [],
                'GET /billing/account': { balances: [], directDebitCollectedOn: null },
                'GET /billing/access': anAccess('open'),
                [each.moved]: each.answer,
            });
            const { reader } = inAScope(() => each.create(asked.client));
            const { reader: state } = inAScope(() => useTenantAccessState(manual(asked.client)));
            await each.read(reader);
            await state.reload();

            await each.change(reader);
            await settled();

            assert.equal(asked.count(each.moved), 1);
            assert.equal(heard, 1);
            assert.equal(asked.count(each.own), 2);
            assert.equal(asked.count('GET /billing/access'), 2);
        });

        test(`${each.name} refused tells them too, since the state usually moved`, async () => {
            const asked = aServer({ [each.moved]: 409 });
            const { reader } = inAScope(() => each.create(asked.client));

            await Promise.resolve(each.change(reader)).catch(() => undefined);

            assert.equal(heard, 1);
        });
    }

    // The composables that change the subscription or its add-ons. What each of
    // them writes is read off the composable itself, by calling all it hands
    // out, so a way to write added to one is asked the same.
    const WRITERS = [
        { name: 'useTenantBilling', create: (http) => useTenantBilling(manual(http)) },
        {
            name: 'useTenantSubscriptionBundles',
            create: (http) =>
                useTenantSubscriptionBundles({ http, billingEndpoint: '/v1', autoLoad: false }),
        },
    ];
    /** A request that changes nothing although it is not a `GET`. */
    const ASKS = ['/preview', '/prices'];
    const writes = (call) =>
        !call.startsWith('GET ') && !ASKS.some((question) => call.endsWith(question));

    for (const { name, create } of WRITERS) {
        for (const [answered, status] of [
            ['gone through', 200],
            ['refused', 409],
        ]) {
            test(`${name}: every change ${answered} tells them once, and nothing it only asks`, async () => {
                const { reader: everything } = inAScope(() => create(async () => ({})));
                const told = [];
                for (const called of Object.keys(everything)) {
                    if (typeof everything[called] !== 'function') continue;
                    const calls = [];
                    const { reader } = inAScope(() =>
                        create(async (url, init) => {
                            calls.push(`${init?.method ?? 'GET'} ${url}`);
                            return {
                                status: writes(calls.at(-1)) ? status : 200,
                                headers: { get: () => null },
                                json: async () => ({}),
                            };
                        }),
                    );
                    heard = 0;
                    await Promise.resolve(reader[called]('id-1', 'id-2')).catch(() => undefined);
                    await settled();

                    assert.equal(heard, calls.filter(writes).length, `${called}: ${calls}`);
                    if (heard > 0) told.push(called);
                }
                assert.ok(told.length >= 4, told.join());
            });
        }
    }

    const READ_AGAIN = ['GET /billing/usage', 'GET /billing/subscription-bundles'];
    for (const [failing, down] of [
        ['neither can', READ_AGAIN],
        ['the plan cannot', READ_AGAIN.slice(0, 1)],
        ['the add-ons cannot', READ_AGAIN.slice(1)],
    ]) {
        test(`a change gone through keeps the plan and its add-ons where ${failing} be read again, and says so`, async () => {
            const { reader: everything } = inAScope(() =>
                useTenantBilling(manual(async () => ({}))),
            );
            const kept = [];
            for (const called of Object.keys(everything)) {
                if (typeof everything[called] !== 'function') continue;
                const state = {
                    'GET /billing/usage': { plan: 'OLD', limits: { features: [] } },
                    'GET /billing/subscription-bundles': [{ id: 'sb-1' }],
                };
                const calls = [];
                const server = aServer(state);
                const { reader } = inAScope(() =>
                    useTenantBilling(
                        manual(async (url, init) => {
                            calls.push(`${init?.method ?? 'GET'} ${url}`);
                            if (calls.at(-1).startsWith('GET ')) return server.client(url, init);
                            return {
                                status: 200,
                                headers: { get: () => null },
                                json: async () => ({}),
                            };
                        }),
                    ),
                );
                await reader.reload();
                for (const route of down) state[route] = 502;
                calls.length = 0;

                await Promise.resolve(reader[called]('id-1', 'id-2')).catch(() => undefined);
                await settled();
                if (!calls.some(writes)) continue;

                assert.equal(reader.usage.value?.plan, 'OLD', called);
                assert.deepEqual(reader.subscriptionBundles.value, [{ id: 'sb-1' }], called);
                assert.equal(reader.error.value?.status, 502, called);
                kept.push(called);
            }
            assert.ok(kept.length >= 9, kept.join());
        });
    }

    test('add-ons read later stand where an earlier read of them fails after it', async () => {
        const state = {
            'GET /billing/usage': { plan: 'OLD' },
            'GET /billing/subscription-bundles': [{ id: 'sb-1' }],
        };
        const asked = aServer(state);
        let letTheEarlierGo;
        const { reader } = inAScope(() =>
            useTenantBilling(
                manual(async (url, init) => {
                    const answer = await asked.client(url, init);
                    if (answer.status === 502) await new Promise((go) => (letTheEarlierGo = go));
                    return answer;
                }),
            ),
        );
        await reader.reload();
        state['GET /billing/subscription-bundles'] = 502;
        announceTenantAccessChanged();
        await settled();
        state['GET /billing/subscription-bundles'] = [{ id: 'sb-2' }];
        announceTenantAccessChanged();
        await settled();

        letTheEarlierGo();
        await settled();

        assert.deepEqual(reader.subscriptionBundles.value, [{ id: 'sb-2' }]);
        assert.equal(reader.error.value, null);
    });

    test('a change on a page without add-ons says nothing of them', async () => {
        const asked = aServer({
            'GET /billing/usage': { plan: 'OLD' },
            'POST /billing/plan': {},
        });
        const { reader } = inAScope(() => useTenantBilling(manual(asked.client)));
        await reader.reload();

        await reader.changePlan('PRO', 'MONTHLY', null);

        assert.equal(asked.count('GET /billing/subscription-bundles'), 2);
        assert.equal(reader.error.value, null);
    });

    for (const [name, change] of [
        ['a plan changed', (billing) => billing.changePlan('PRO', 'MONTHLY', null)],
        ['an add-on booked', (billing) => billing.addBundle('bv-1')],
        ['an add-on cancelled', (billing) => billing.cancelBundle('sb-1')],
        ['a cancellation of an add-on taken back', (billing) => billing.reactivateBundle('sb-1')],
    ]) {
        test(`${name}: the plan, its add-ons and what the tenant may use are read once`, async () => {
            const asked = aServer({
                'GET /billing/usage': { plan: 'OLD' },
                'GET /billing/subscription-bundles': [],
                'GET /entitlements': { plan: 'OLD', features: [], quotas: {} },
                'POST /billing/plan': {},
                'POST /billing/subscription-bundles': {},
                'DELETE /billing/subscription-bundles/sb-1': {},
                'POST /billing/subscription-bundles/sb-1/reactivate': {},
            });
            const { reader: billing } = inAScope(() => useTenantBilling(manual(asked.client)));
            const { reader: entitlement } = inAScope(() =>
                useEntitlement({ ...manual(asked.client), endpoint: '/entitlements' }),
            );
            await billing.reload();
            await entitlement.load();
            asked.calls.length = 0;

            await change(billing);
            await settled();

            assert.equal(asked.count('GET /billing/usage'), 1);
            assert.equal(asked.count('GET /billing/subscription-bundles'), 1);
            assert.equal(asked.count('GET /entitlements'), 1);
        });
    }

    test('a preview tells nobody', async () => {
        const asked = aServer({
            'POST /billing/subscription/return/preview': {
                refusal: 'suspended',
                deletesOn: '2026-10-30',
            },
        });
        await useTenantReturn({ http: asked.client }).preview({
            plan: 'STANDARD',
            billingCycle: 'MONTHLY',
        });
        assert.equal(heard, 0);
    });

    test('an application that stopped hearing it hears nothing', () => {
        stop();
        announceTenantAccessChanged();
        assert.equal(heard, 0);
    });
});

// @requirement SC-UI-030 — What a page shows of the tenant follows a change made on it
describe('a list of invoices the reader paged through', () => {
    /** Two invoices a page, the newest first; `after` names the last one read. */
    function pagedServer(state) {
        const calls = [];
        return {
            calls,
            client: async (url) => {
                calls.push(url);
                const after = new URL(url, 'http://x').searchParams.get('after');
                const from = after === null ? 0 : state.ids.indexOf(after) + 1;
                const ids = state.ids.slice(from, from + 2);
                const next = from + 2 < state.ids.length ? ids.at(-1) : null;
                const body = url.includes('/contracts')
                    ? { confirmations: state.confirmations }
                    : { invoices: ids.map(invoice), next };
                return { status: 200, headers: { get: () => null }, json: async () => body };
            },
        };
    }

    test('keeps its length, gains the new invoice at its head, and shows the new confirmation', async () => {
        const state = { ids: ['6', '5', '4', '3', '2', '1'], confirmations: [] };
        const { client } = pagedServer(state);
        const { reader } = inAScope(() => useTenantInvoices(manual(client)));
        await reader.reload();
        await reader.more();
        assert.equal(reader.invoices.value.map((each) => each.id).join(), '6,5,4,3');

        state.ids = ['7', ...state.ids];
        state.confirmations = [{ contractId: 'c2' }];
        announceTenantAccessChanged();
        for (let i = 0; i < 10; i += 1) await settled();

        assert.equal(reader.invoices.value.map((each) => each.id).join(), '7,6,5,4');
        assert.equal(reader.confirmations.value.length, 1);
        assert.equal(reader.hasMore.value, true);

        await reader.more();
        assert.equal(reader.invoices.value.map((each) => each.id).join(), '7,6,5,4,3,2');
    });

    test('adds no page twice where the change comes while one is being read', async () => {
        const state = { ids: ['4', '3', '2', '1'], confirmations: [] };
        const { client } = pagedServer(state);
        const { reader } = inAScope(() => useTenantInvoices(manual(client)));
        await reader.reload();

        const more = reader.more();
        announceTenantAccessChanged();
        await more;
        for (let i = 0; i < 10; i += 1) await settled();

        assert.equal(reader.invoices.value.map((each) => each.id).join(), '4,3,2,1');
        assert.equal(reader.hasMore.value, false);
    });

    /** The same server, each answer held back until `release` lets go of those `which` names. */
    function heldServer(state) {
        const { calls, client } = pagedServer(state);
        let held = [];
        const everythingAsked = async () => {
            for (let i = 0; i < 10; i += 1) await settled();
        };
        return {
            calls,
            client: async (url) => {
                const answer = await client(url);
                await new Promise((go) => held.push({ url, go }));
                return answer;
            },
            async release(which = () => true) {
                await everythingAsked();
                const now = held.filter(({ url }) => which(url));
                held = held.filter(({ url }) => !which(url));
                for (const { go } of now) go();
                await everythingAsked();
            },
        };
    }

    const shown = (reader) => reader.invoices.value.map((each) => each.id).join();
    const aFurtherPage = (url) => url.includes('after=');

    test('leaves out no invoice where the next page is asked for while it is read again', async () => {
        const state = { ids: ['6', '5', '4', '3', '2', '1'], confirmations: [] };
        const { calls, client, release } = heldServer(state);
        const { reader } = inAScope(() => useTenantInvoices(manual(client)));
        void reader.reload();
        await release();

        void reader.more();
        await settled();
        state.ids = ['7', ...state.ids];
        announceTenantAccessChanged();
        await release(aFurtherPage);
        assert.equal(shown(reader), '6,5,4,3', 'the page asked for before the change is there');

        void reader.more();
        const askedOfTheOldList = (url) => url.endsWith('after=3');
        for (let i = 0; i < 3; i += 1) await release((url) => !askedOfTheOldList(url));
        await release();
        assert.equal(shown(reader), '7,6,5,4');
        assert.equal(calls.some(askedOfTheOldList), false, 'the list read again is waited for');

        void reader.more();
        await release();
        assert.equal(shown(reader), '7,6,5,4,3,2');
    });

    test('adds a page only to the list it was asked for', async () => {
        const state = { ids: ['6', '5', '4', '3', '2', '1'], confirmations: [] };
        const { client, release } = heldServer(state);
        const { reader } = inAScope(() => useTenantInvoices(manual(client)));
        void reader.reload();
        await release();

        void reader.more();
        await settled();
        state.ids = ['7', ...state.ids];
        void reader.reload();
        await release((url) => !aFurtherPage(url));
        assert.equal(shown(reader), '7,6');

        await release();
        assert.equal(shown(reader), '7,6', 'what comes after 5 does not belong below 6');
        assert.equal(reader.hasMore.value, true);
    });

    test('says nothing of a page of the old list that failed, and keeps reading', async () => {
        const state = { ids: ['6', '5', '4', '3'], confirmations: [] };
        const { client, release } = heldServer(state);
        const { reader } = inAScope(() =>
            useTenantInvoices(
                manual(async (url) => {
                    const answer = await client(url);
                    return aFurtherPage(url) ? { ...answer, status: 502 } : answer;
                }),
            ),
        );
        void reader.reload();
        await release();

        void reader.more();
        await settled();
        void reader.reload();
        await release(aFurtherPage);
        assert.equal(reader.error.value, null);
        assert.equal(reader.loading.value, true, 'the list asked for anew is still being read');

        await release();
        assert.equal(shown(reader), '6,5');
        assert.equal(reader.loading.value, false);
    });

    test('is read once where it was asked for anew after the change', async () => {
        const state = { ids: ['6', '5', '4', '3'], confirmations: [] };
        const { calls, client, release } = heldServer(state);
        const { reader } = inAScope(() => useTenantInvoices(manual(client)));
        void reader.reload();
        await release();

        void reader.more();
        await settled();
        announceTenantAccessChanged();
        state.ids = ['7', ...state.ids];
        void reader.reload();
        for (let i = 0; i < 4; i += 1) await release();

        assert.equal(shown(reader), '7,6');
        assert.equal(calls.filter((url) => url.endsWith('/billing/invoices')).length, 2);
    });

    test('waits with a further page for the list asked for anew', async () => {
        const state = { ids: ['6', '5', '4', '3'], confirmations: [] };
        const { calls, client, release } = heldServer(state);
        const { reader } = inAScope(() => useTenantInvoices(manual(client)));
        void reader.reload();
        await release();
        state.ids = ['7', ...state.ids];

        void reader.reload();
        void reader.more();
        for (let i = 0; i < 4; i += 1) await release();

        assert.equal(shown(reader), '7,6');
        assert.equal(calls.some(aFurtherPage), false);
    });
});
