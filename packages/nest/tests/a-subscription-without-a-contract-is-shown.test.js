// Which subscriptions the operator is shown as running without a contract
// (`SC-ADM-073`): used, paid for, and charged by nobody. Who appears is asked
// of the service over stores that keep what they were asked; what the operator
// gets, and who is refused, of the platform over HTTP as an application
// composes it.

import { AsyncLocalStorage } from 'node:async_hooks';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SUBSCRIPTIONS_WITHOUT_CONTRACT_CAPABILITY } from '@saasicat/core';

import { SubscriptionsWithoutContractService } from '../dist/billing/index.js';
import { storeSecretsInPlainText } from '../dist/index.js';
import { AdminManifestService, SaaSiCatModule } from '../dist/platform/index.js';
import {
    FakeInstallationMarkRepository,
    FakeSubscriberShrinkRepository,
    FakeSubscriptionEndRepository,
    FakeTenantAccessHoldRepository,
    FakeTenantDeletionRepository,
} from '../dist/testing/index.js';
import { HeaderAuthGuard, PEOPLE, PIPES, PLATFORMS } from './helpers/a-deletion-over-http.js';
import { contractOf } from './helpers/contracts-under-retirement.js';
import { aDeletion } from './helpers/installation-mark.js';
import { ISSUER } from './helpers/invoice-run.js';
import { controllersIn, handlersOf } from './helpers/operator-routes.js';
import { planVersionReads } from './helpers/subscription-fixtures.js';
import { anExport } from './helpers/tenant-data-export.js';
import { noticeRecord, sendingPort } from './helpers/version-notices.js';

const NOW = new Date('2026-06-15T10:00:00.000Z');
const moments = (from) => ({
    'just before': new Date(from.getTime() - 1),
    'exactly now': new Date(from),
    'just after': new Date(from.getTime() + 1),
});
const { 'just before': JUST_BEFORE, 'just after': JUST_AFTER } = moments(NOW);
const NEXT_MONTH = new Date('2026-07-15T00:00:00.000Z');
const TWO_DAYS_AGO = new Date('2026-06-13T10:00:00.000Z');

/** The subscription of `tenantId`, active and paid for unless `overrides` say otherwise. */
const subscriptionOf = (tenantId, overrides = {}) => ({
    tenantId,
    subscription: {
        id: `sub-${tenantId}`,
        status: 'ACTIVE',
        isPilot: false,
        trialEndsAt: null,
        canceledAt: null,
        canceledEffectiveAt: null,
        ...overrides,
    },
});

/**
 * Stores over `contracts` and `subscriptions` that keep each question. Neither
 * narrows by anything it is asked, as one of an application's own may not: the
 * answer has to be right over the widest a store gives.
 */
function stores({ contracts = [], subscriptions = [] }) {
    const asked = { contracts: [], subscriptions: [] };
    return {
        asked,
        contracts: {
            async list(filter) {
                asked.contracts.push(filter);
                return contracts;
            },
        },
        subscriptions: {
            async listForTenants(tenantIds) {
                asked.subscriptions.push([...tenantIds]);
                return subscriptions;
            },
        },
    };
}

/** What the service answers of `tenantIds` over the stores of `kept`, and what it asked them. */
async function amongThe(tenantIds, kept) {
    const { asked, contracts, subscriptions } = stores(kept);
    const service = new SubscriptionsWithoutContractService(contracts, subscriptions);
    return { found: await service.among(tenantIds, NOW), asked };
}

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
describe('without a contract, the operator is shown', () => {
    for (const [what, subscription, shown] of [
        ['an active subscription', {}, true],
        ['one whose payment is late', { status: 'PAST_DUE' }, true],
        ['one with a status the platform does not know', { status: 'ON_HOLD' }, true],
        ['a trial that still runs', { status: 'TRIAL', trialEndsAt: NEXT_MONTH }, false],
        ['a trial that ran out just now', { status: 'TRIAL', trialEndsAt: JUST_BEFORE }, false],
        [
            'a trial that ran out not quite two days ago',
            { status: 'TRIAL', trialEndsAt: new Date(TWO_DAYS_AGO.getTime() + 1) },
            false,
        ],
        ['a trial that ran out two days ago', { status: 'TRIAL', trialEndsAt: TWO_DAYS_AGO }, true],
        [
            'a trial that ran out long ago and was cancelled in it',
            {
                status: 'TRIAL',
                trialEndsAt: TWO_DAYS_AGO,
                canceledAt: TWO_DAYS_AGO,
                canceledEffectiveAt: TWO_DAYS_AGO,
            },
            false,
        ],
        [
            'a pilot whose trial ran out long ago',
            { status: 'TRIAL', isPilot: true, trialEndsAt: TWO_DAYS_AGO },
            false,
        ],
        ['a trial without an end', { status: 'TRIAL' }, false],
        ['one that waits for the sales team', { status: 'PENDING_SALES' }, false],
        ['a pilot', { isPilot: true }, false],
        ['one cancelled for a day ahead', { canceledEffectiveAt: NEXT_MONTH }, true],
        ['one ending just after now', { canceledEffectiveAt: JUST_AFTER }, true],
        ['one ending exactly now', { canceledEffectiveAt: NOW }, false],
        ['one that ended just before now', { canceledEffectiveAt: JUST_BEFORE }, false],
        ['one whose only date, its cancellation, is past', { canceledAt: JUST_BEFORE }, false],
        ['one whose only date, its cancellation, is ahead', { canceledAt: NEXT_MONTH }, true],
        ['a cancelled one without a date', { status: 'CANCELED' }, false],
        [
            'a cancelled one that runs until its term ends',
            { status: 'CANCELED', canceledAt: JUST_BEFORE, canceledEffectiveAt: NEXT_MONTH },
            true,
        ],
    ]) {
        test(`${what}: ${shown ? 'yes' : 'no'}`, async () => {
            const { found } = await amongThe(['t1'], {
                subscriptions: [subscriptionOf('t1', subscription)],
            });
            assert.deepEqual(found, shown ? ['t1'] : []);
        });
    }

    test('nobody who has no subscription', async () => {
        assert.deepEqual((await amongThe(['t1'], {})).found, []);
    });
});

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
describe('an active subscription is under a contract', () => {
    for (const [what, contract, under] of [
        ['in force', {}, true],
        ['that begins later', { effectiveFrom: NEXT_MONTH }, true],
        ['that ends today, just after now', { effectiveUntil: JUST_AFTER }, true],
        ['that ends today, exactly now', { effectiveUntil: NOW }, false],
        ['that ended today, just before now', { effectiveUntil: JUST_BEFORE }, false],
        ['that was superseded', { status: 'superseded' }, false],
        ['that was terminated', { status: 'terminated' }, false],
    ]) {
        test(`${what}: ${under ? 'yes' : 'no'}`, async () => {
            const { found } = await amongThe(['t1'], {
                contracts: [contractOf('t1', contract)],
                subscriptions: [subscriptionOf('t1')],
            });
            assert.deepEqual(found, under ? [] : ['t1']);
        });
    }

    test("not under another tenant's", async () => {
        const { found } = await amongThe(['t1'], {
            contracts: [contractOf('t2')],
            subscriptions: [subscriptionOf('t1')],
        });
        assert.deepEqual(found, ['t1']);
    });
});

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
describe('the question of a list', () => {
    test('about nobody asks no store', async () => {
        const { found, asked } = await amongThe([], { subscriptions: [subscriptionOf('t1')] });
        assert.deepEqual(found, []);
        assert.deepEqual(asked, { contracts: [], subscriptions: [] });
    });

    test('about two tenants names the one without a contract, and reads only its subscription', async () => {
        const { found, asked } = await amongThe(['t1', 't2'], {
            contracts: [contractOf('t1')],
            subscriptions: [subscriptionOf('t2')],
        });
        assert.deepEqual(found, ['t2']);
        assert.deepEqual(asked.subscriptions, [['t2']]);
    });

    test('about a tenant named twice names it once', async () => {
        const { found, asked } = await amongThe(['t1', 't1'], {
            subscriptions: [subscriptionOf('t1')],
        });
        assert.deepEqual(found, ['t1']);
        assert.deepEqual(asked.subscriptions, [['t1']]);
    });

    test('reads no subscription where everybody has a contract', async () => {
        const { found, asked } = await amongThe(['t1', 't2'], {
            contracts: [contractOf('t1'), contractOf('t2')],
        });
        assert.deepEqual(found, []);
        assert.equal(asked.contracts.length, 1);
        assert.deepEqual(asked.subscriptions, []);
    });

    test('takes one read of each store, however many tenants it names', async () => {
        const tenantIds = Array.from({ length: 200 }, (_, index) => `t-${index}`);
        const { found, asked } = await amongThe(tenantIds, {
            subscriptions: tenantIds.map((tenantId) => subscriptionOf(tenantId)),
        });
        assert.deepEqual(found, tenantIds);
        assert.deepEqual(asked.contracts, [{ runningFrom: NOW, tenantIds }]);
        assert.deepEqual(asked.subscriptions, [tenantIds]);
    });

    test('answers for nobody it was not asked about, whatever a store returns', async () => {
        const { found } = await amongThe(['t1'], {
            subscriptions: [subscriptionOf('t1'), subscriptionOf('t-foreign')],
        });
        assert.deepEqual(found, ['t1']);
    });

    test('over a port that cannot read several tenants at once says what is missing', async () => {
        const { contracts, asked } = stores({});
        const service = new SubscriptionsWithoutContractService(contracts, {
            findForTenant: async () => null,
        });
        assert.equal(service.available, false);
        await assert.rejects(() => service.among(['t1'], NOW), /listForTenants/);
        assert.deepEqual(asked.contracts, [], 'and nothing is read for an answer it cannot give');
    });
});

const ROUTE = 'GET admin/subscriptions/without-contract';

/**
 * The options of `SaaSiCatModule` over stores that hold Northwind under a
 * contract and Contoso without one. `read` keeps each question with the frame
 * it was asked in. `change` changes the options, `usagePort` replaces the port
 * the subscriptions are read through.
 */
function optionsOver(read, { change = (options) => options, usagePort } = {}) {
    const frame = new AsyncLocalStorage();
    const { contracts, subscriptions } = stores({
        contracts: [contractOf('t-northwind')],
        subscriptions: [subscriptionOf('t-contoso')],
    });
    const noting = (store, method, name) => ({
        [method]: (...args) => {
            read.push([name, frame.getStore() ?? 'request']);
            return store[method](...args);
        },
    });
    const contractRepository = noting(contracts, 'list', 'contracts');
    const none = async () => null;
    const entitlement = {
        subscriberRepository: { findByTenantId: none },
        subscriptionRepository: { findByTenantId: none },
        planVersionRepository: { findById: none },
        subscriptionContractRepository: contractRepository,
    };
    return change({
        adapters: { secretSealer: storeSecretsInPlainText() },
        planCatalog: {
            schemaVersion: 1,
            app: { name: 'Probe' },
            currency: 'EUR',
            vatRate: 19,
            issuer: ISSUER,
            tenantBilling: {
                cancellationNoticeDays: { monthly: 0, yearly: 0 },
                selfServiceBlockedPlans: { asTarget: [], asSource: [] },
                endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [29, 10, 3] },
            },
            plans: [],
        },
        controller: { guards: [HeaderAuthGuard] },
        discoverySnapshotPath: null,
        persistence: {
            capabilities: {
                transactions: true,
                pessimisticLocking: true,
                rowLevelSecurity: true,
                advisoryLocks: false,
            },
            core: {
                mfa: {},
                audit: { write: async () => {} },
                rlsBypass: { runWithBypass: (work) => frame.run('bypass', work) },
                transactionRunner: { run: (work) => work({}) },
                tenantAccessHolds: new FakeTenantAccessHoldRepository(),
                subscriptionEnds: new FakeSubscriptionEndRepository(),
                installationMark: new FakeInstallationMarkRepository(),
                tenantDeletions: new FakeTenantDeletionRepository(),
                subscriberShrinks: new FakeSubscriberShrinkRepository(),
            },
            entitlement,
            tenantBilling: {
                subscriptionUsagePort: usagePort ?? {
                    findForTenant: none,
                    listCancelled: async () => [],
                    listByIds: async () => [],
                    ...noting(subscriptions, 'listForTenants', 'subscriptions'),
                },
                subscriptionWritePort: {},
            },
            adminResources: {
                resources: {
                    getTenantDetail: none,
                    findTenantsByIds: async () => [],
                    listTenants: async () => [],
                    listUsers: async () => [],
                    listAudit: async () => [],
                    listSubscriptions: async () => [],
                },
            },
        },
        adminResources: true,
        tenantBilling: {
            authGuards: [],
            notices: { port: sendingPort(), record: noticeRecord() },
            subscriptionEnds: { export: anExport(), deletion: aDeletion() },
            planRepository: planVersionReads(),
            contractFreeze: {
                sourcePort: {},
                subscriptionContractRepository: contractRepository,
                subscriberRepository: entitlement.subscriberRepository,
            },
        },
    });
}

/** The platform over `optionsOver(…)`, and whether it serves the route and announces it. */
async function composed(given) {
    const read = [];
    const root = SaaSiCatModule.forRoot(optionsOver(read, given));
    const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();
    const { capabilities } = await moduleRef.get(AdminManifestService).getManifest();
    return {
        moduleRef,
        read,
        served: controllersIn(root)
            .flatMap(handlersOf)
            .some(({ route }) => route === ROUTE),
        announced: capabilities[SUBSCRIPTIONS_WITHOUT_CONTRACT_CAPABILITY],
    };
}

/** `composed(…)` listening until `t` ends; `ask` sends the query as it is given. */
async function overHttp(t, { on = PLATFORMS[0], pipe = PIPES[1].options } = {}) {
    const { moduleRef, read } = await composed();
    const app = moduleRef.createNestApplication(on.adapter(), { logger: false });
    if (pipe) app.useGlobalPipes(new ValidationPipe(pipe));
    await app.listen(0, '127.0.0.1');
    t.after(() => app.close());
    const base = await app.getUrl();
    return {
        read,
        async ask(query, as = PEOPLE.operator) {
            const response = await fetch(
                `${base}/admin/subscriptions/without-contract${query && `?${query}`}`,
                { headers: as },
            );
            return { status: response.status, body: await response.json() };
        },
    };
}

const queryOf = (tenantIds) => new URLSearchParams(tenantIds.map((id) => ['tenantId', id]));
const BOTH = queryOf(['t-northwind', 't-contoso']);

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
describe('the route of the question', () => {
    for (const on of PLATFORMS) {
        for (const { pipe, options } of PIPES) {
            test(`on ${on.name} with ${pipe} answers the platform's administrator`, async (t) => {
                const { ask, read } = await overHttp(t, { on, pipe: options });

                assert.deepEqual(await ask(BOTH), {
                    status: 200,
                    body: { tenantIds: ['t-contoso'] },
                });
                assert.deepEqual(
                    read,
                    [
                        ['contracts', 'bypass'],
                        ['subscriptions', 'bypass'],
                    ],
                    'read across the tenants, each store once',
                );
                assert.deepEqual(
                    (await ask(queryOf(['t-contoso']))).body,
                    { tenantIds: ['t-contoso'] },
                    'one tenant, which a query carries as a string',
                );
                assert.deepEqual((await ask('')).body, { tenantIds: [] }, 'and none');
            });
        }
    }

    for (const who of ['support', 'itsAdministrator', 'anotherAdministrator', 'nobody']) {
        test(`refuses ${who}, and reads nothing`, async (t) => {
            const { ask, read } = await overHttp(t);

            const { status, body } = await ask(BOTH, PEOPLE[who]);

            assert.ok([401, 403].includes(status), `${status}`);
            assert.equal(JSON.stringify(body).includes('t-contoso'), false);
            assert.deepEqual(read, []);
        });
    }

    test('takes a page of tenants and refuses one more, and an empty id', async (t) => {
        const { ask, read } = await overHttp(t);
        const page = Array.from({ length: 200 }, (_, index) => `t-${index}`);

        assert.equal((await ask(queryOf(page))).status, 200);
        read.length = 0;
        assert.equal((await ask(queryOf([...page, 't-200']))).status, 400);
        assert.equal((await ask(queryOf(['t-1', '']))).status, 400);
        assert.deepEqual(read, [], 'and what is refused reads nothing');
    });
});

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
describe('the question is offered', () => {
    for (const [where, given, expected] of [
        ['where the platform writes contracts', {}, { served: true, announced: true }],
        [
            'beside an administration of the application’s own',
            { change: (options) => ({ ...options, adminResources: { includeController: false } }) },
            { served: true, announced: true },
        ],
        [
            'nowhere without contracts of the platform',
            {
                change: (options) => ({
                    ...options,
                    tenantBilling: { ...options.tenantBilling, contractFreeze: undefined },
                }),
            },
            { served: false, announced: undefined },
        ],
        [
            'nowhere without the administration',
            { change: (options) => ({ ...options, adminResources: undefined }) },
            { served: false, announced: undefined },
        ],
        [
            'not announced over a port that reads tenant by tenant',
            { usagePort: { findForTenant: async () => null } },
            { served: true, announced: undefined },
        ],
    ]) {
        test(where, async () => {
            const { moduleRef, served, announced } = await composed(given);
            await moduleRef.close();
            assert.deepEqual({ served, announced }, expected);
        });
    }
});
