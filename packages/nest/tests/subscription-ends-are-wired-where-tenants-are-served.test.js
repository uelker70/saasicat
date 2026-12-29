// What serving tenants wires in for the subscriptions that end, and the
// configuration it refuses: an end nobody can record is a deletion day nobody
// is told (`SC-CANC-027`).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import {
    EndAtOnceService,
    PlanCatalogModule,
    SubscriptionCancellationService,
    SUBSCRIPTION_END_PORT_TOKEN,
    SubscriberChargeService,
    SubscriberShrinkService,
    SubscriptionEndCron,
    SubscriptionEndService,
    TenantBillingController,
    TenantBillingModule,
    TenantDataExportController,
    TenantDataExportService,
    TenantDeletionReadingService,
    TenantDeletionResumeService,
    TenantDeletionService,
    TenantExportDeliveryService,
    TenantOperatorDeletionService,
    TrialEndService,
} from '../dist/billing/index.js';
import {
    ENTITLEMENT_SERVICE_TOKEN,
    SUBSCRIPTION_REPOSITORY_TOKEN,
    TRANSACTION_RUNNER_TOKEN,
} from '../dist/entitlement/index.js';
import { TenantAccessService, storeSecretsInPlainText } from '../dist/index.js';
import { SaaSiCatModule, findViolations } from '../dist/platform/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import {
    FakeSubscriptionBundleRepository,
    FakeSubscriptionEndRepository,
    FakeSubscriptionRepository,
    FakeTenantAccessHoldRepository,
    FakeTransactionRunner,
} from '../dist/testing/index.js';
import {
    bootable,
    controllersIn,
    everythingOnOptions,
    handlersOf,
    withoutPaymentLinks,
} from './helpers/operator-routes.js';
import { usageRecord } from './helpers/subscription-fixtures.js';
import { T1, aHaltedDeletion, accepting, theRecord } from './helpers/halted-deletion.js';
import { aDeletion, aHandWiredDeletion } from './helpers/installation-mark.js';
import { OPERATOR, TENANT, confirming } from './helpers/operator-deletion.js';
import { anExport } from './helpers/tenant-data-export.js';
import {
    CHANGES_ARE_MADE_BY_A_RUN,
    DAY,
    ended,
    leaveAChangeDue,
    recordOf,
    setUp,
    workedOut,
} from './helpers/tenant-deletion.js';
import { noticeRecord, sendingPort } from './helpers/version-notices.js';

/**
 * The platform's options with `subscriptionEnds` as given — with this
 * environment's installation unless it names its own `deletion` — and the
 * bundle's store kept or not.
 */
function withEnds(subscriptionEnds, { bundleKeepsEnds = true } = {}) {
    const options = everythingOnOptions();
    const { subscriptionEnds: store, ...core } = options.persistence.core;
    return {
        ...options,
        persistence: {
            ...options.persistence,
            core: bundleKeepsEnds ? { ...core, subscriptionEnds: store } : core,
        },
        tenantBilling: subscriptionEnds
            ? {
                  ...options.tenantBilling,
                  subscriptionEnds: { deletion: aDeletion(), ...subscriptionEnds },
              }
            : options.tenantBilling,
    };
}

// @requirement SC-CANC-027 — An ended subscription leaves the tenant a period to read and export before its deletion
describe('the configuration the ends need', () => {
    const violations = (options) =>
        findViolations({ options, adapters: { secretSealer: storeSecretsInPlainText() } })
            .map((violation) => violation.id)
            .filter((id) => id.startsWith('subscription-ends.'));

    test('serving tenants with nowhere to keep the ends, the start is refused, naming the rule', () => {
        assert.deepEqual(violations(withEnds(undefined, { bundleKeepsEnds: false })), [
            'subscription-ends.requires-store',
        ]);
    });

    test("the bundle's store, or one named, is enough", () => {
        assert.deepEqual(violations(withEnds(undefined)), []);
        assert.deepEqual(
            violations(withEnds({ store: {}, export: anExport() }, { bundleKeepsEnds: false })),
            [],
        );
    });

    test('without tenant billing, nothing is asked for', () => {
        const { tenantBilling: _off, ...options } = withEnds(undefined, { bundleKeepsEnds: false });
        assert.deepEqual(violations(options), []);
    });
});

// @requirement SC-CANC-027 — An ended subscription leaves the tenant a period to read and export before its deletion
describe('an installation that serves tenants', () => {
    async function compiled(options) {
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(bootable(options))],
        }).compile();
        // Nest answers a provider nobody registered with an exception, not null.
        const find = (type) => {
            try {
                return moduleRef.get(type, { strict: false });
            } catch (error) {
                if (error?.constructor?.name === 'UnknownElementException') return null;
                throw error;
            }
        };
        return {
            service: find(SubscriptionEndService),
            cron: find(SubscriptionEndCron),
            trials: find(TrialEndService),
        };
    }

    test('records the ends every quarter of an hour unless told not to', async () => {
        const on = await compiled(withEnds(undefined));
        assert.ok(on.service instanceof SubscriptionEndService);
        assert.ok(on.cron instanceof SubscriptionEndCron);
        assert.ok(on.trials instanceof TrialEndService, 'and the way an application ends a trial');

        const own = await compiled(withEnds({ includeCron: false, export: anExport() }));
        assert.ok(
            own.service instanceof SubscriptionEndService,
            'callable from a scheduler of its own',
        );
        assert.equal(own.cron, null);
    });

    test('hands the run the add-ons booked, so they end with their subscription', async () => {
        const endsAt = new Date('2026-12-31T23:00:00.000Z');
        const bookings = new FakeSubscriptionBundleRepository();
        const booked = await bookings.add({
            subscriptionId: 'sub-t-1',
            bundleVersionId: 'bv-1',
            startedAt: new Date('2026-03-01T00:00:00.000Z'),
        });
        // Every port answers everything, but for the three the run reads here.
        const options = bootable(withEnds(undefined));
        const { persistence } = options;
        const cancelled = {
            tenantId: 't-1',
            subscriptionId: 'sub-t-1',
            canceledAt: new Date('2026-10-01T09:00:00.000Z'),
            canceledEffectiveAt: endsAt,
        };
        const moduleRef = await Test.createTestingModule({
            imports: [
                SaaSiCatModule.forRoot({
                    ...options,
                    persistence: {
                        ...persistence,
                        core: {
                            ...persistence.core,
                            rlsBypass: { runWithBypass: (work) => work() },
                            subscriptionEnds: new FakeSubscriptionEndRepository(),
                            tenantAccessHolds: new FakeTenantAccessHoldRepository(),
                        },
                        entitlement: {
                            ...persistence.entitlement,
                            subscriptionBundleRepository: bookings,
                        },
                        tenantBilling: {
                            ...persistence.tenantBilling,
                            subscriptionUsagePort: {
                                findForTenant: async () => null,
                                listCancelled: async () => [cancelled],
                            },
                        },
                    },
                }),
            ],
        }).compile();
        const service = moduleRef.get(SubscriptionEndService, { strict: false });
        // The run binds the port's `listCancelled` as the application starts;
        // started alone, as every other service here answers everything.
        service.onModuleInit();

        try {
            assert.deepEqual(await service.recordEnded(new Date('2026-12-31T23:15:00.000Z')), {
                ended: 1,
            });
            const kept = await bookings.findById(booked.id);
            assert.deepEqual([kept.canceledAt, kept.canceledEffectiveAt], [endsAt, endsAt]);
        } finally {
            await moduleRef.close();
        }
    });

    test('refuses to start where the file says nothing of the end, naming the setting', async () => {
        const options = withEnds(undefined);
        const { endOfSubscription: _missing, ...tenantBilling } = options.planCatalog.tenantBilling;
        await assert.rejects(
            compiled({ ...options, planCatalog: { ...options.planCatalog, tenantBilling } }),
            /tenantBilling\.endOfSubscription/,
        );
    });
});

// @requirement SC-PRIV-020 — A tenant's administrator takes its full export, from the platform or the application
describe("the application's export, which the ends cannot start without", () => {
    const violationsOf = (options) =>
        findViolations({ options, adapters: { secretSealer: storeSecretsInPlainText() } }).filter(
            (violation) => violation.id === 'subscription-ends.requires-export',
        );

    test('serving tenants without it, the start is refused with one sentence naming the option, the port and why', () => {
        const [violation, ...more] = violationsOf(withEnds({}));
        assert.deepEqual(more, []);
        const message = String(violation?.message);
        assert.match(message, /`tenantBilling\.subscriptionEnds\.export` is missing/);
        assert.match(message, /TenantDataExportPort/);
        assert.match(
            message,
            /read-only period before the deletion day exists for the tenant to take it/,
        );
        assert.equal(message.split('. ').length, 1, 'one sentence');
    });

    test('given, nothing is refused', () => {
        assert.deepEqual(violationsOf(withEnds({ export: anExport() })), []);
    });

    test('without tenant billing, it is not asked for', () => {
        const { tenantBilling: _off, ...options } = withEnds({});
        assert.deepEqual(violationsOf(options), []);
    });

    test('tenant billing wired by hand with the ends and without it does not start, naming the option and the port', () => {
        assert.throws(
            () =>
                TenantBillingModule.forRoot({
                    authGuards: [class Guard {}],
                    subscriptionUsagePort: {},
                    usageSnapshotPort: {},
                    subscriptionWritePort: {},
                    subscriptionEnds: { store: new FakeSubscriptionEndRepository() },
                }),
            /TenantBillingModule: `subscriptionEnds\.export` is missing: .*TenantDataExportPort/,
        );
    });

    test('given, the route is mounted and the export is asked through the port given', async () => {
        const port = anExport();
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(bootable(withEnds({ export: port })))],
        }).compile();

        assert.ok(moduleRef.get(TenantDataExportController, { strict: false }));
        assert.equal(moduleRef.get(TenantDataExportService, { strict: false }).exports, port);
        await moduleRef.close();
    });
});

// @requirement SC-PRIV-020 — A tenant's administrator takes its full export, from the platform or the application
describe('the declaration that the application delivers the export itself', () => {
    const DELIVERED_BY_THE_APPLICATION = { deliveredBy: 'application' };
    const EXPORT_RULES = new Set([
        'subscription-ends.requires-export',
        'subscription-ends.export-delivered-by-the-application',
    ]);
    const violationsOf = (options) =>
        findViolations({ options, adapters: { secretSealer: storeSecretsInPlainText() } }).filter(
            (violation) => EXPORT_RULES.has(violation.id),
        );
    /** Every route the composed module declares, as `VERB path`. */
    const routesOf = (root) =>
        controllersIn(root).flatMap((controller) =>
            handlersOf(controller).map(({ route }) => route),
        );

    test('stands in for the port: nothing is refused', () => {
        assert.deepEqual(violationsOf(withEnds({ export: DELIVERED_BY_THE_APPLICATION })), []);
        assert.deepEqual(violationsOf(withEnds({ export: anExport() })), []);
    });

    test('naming anybody else as delivering it, the start is refused in one sentence naming the application', () => {
        for (const deliveredBy of ['app', 'platform', null]) {
            const [violation, ...more] = violationsOf(withEnds({ export: { deliveredBy } }));
            assert.deepEqual(more, [], String(deliveredBy));
            assert.equal(violation?.id, 'subscription-ends.export-delivered-by-the-application');
            const message = String(violation?.message);
            assert.ok(message.includes(`deliveredBy: ${JSON.stringify(deliveredBy)}`), message);
            assert.ok(message.includes("{ deliveredBy: 'application' }"), message);
            assert.equal(message.split('. ').length, 1, 'one sentence');
        }
    });

    test('tenant billing wired by hand with a declaration naming anybody else does not start', () => {
        assert.throws(
            () =>
                TenantBillingModule.forRoot({
                    authGuards: [class Guard {}],
                    subscriptionUsagePort: {},
                    usageSnapshotPort: {},
                    subscriptionWritePort: {},
                    notices: { port: sendingPort(), record: noticeRecord() },
                    subscriptionEnds: {
                        store: new FakeSubscriptionEndRepository(),
                        export: { deliveredBy: 'app' },
                    },
                }),
            /TenantBillingModule: `subscriptionEnds\.export` declares `deliveredBy: "app"`.*\{ deliveredBy: 'application' \}/,
        );
    });

    test('the refusal of a start with neither names both ways', () => {
        const [violation] = violationsOf(withEnds({}));
        assert.equal(violation?.id, 'subscription-ends.requires-export');
        assert.match(String(violation?.message), /TenantDataExportPort, or declares/);
        assert.match(String(violation?.message), /deliveredBy: 'application'/);
    });

    test('mounts no route of the platform for the export, and asks no port', async () => {
        const root = SaaSiCatModule.forRoot(
            bootable(withEnds({ export: DELIVERED_BY_THE_APPLICATION })),
        );
        const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();

        assert.ok(!routesOf(root).includes('GET billing/export'));
        assert.ok(
            routesOf(root).includes('GET billing/access'),
            'the tenant still reads its state',
        );
        assert.throws(() => moduleRef.get(TenantDataExportService, { strict: false }));
        assert.throws(() => moduleRef.get(TenantDataExportController, { strict: false }));
        await moduleRef.close();
    });

    test('hands the application the service it records each delivered download through', async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [
                SaaSiCatModule.forRoot(
                    bootable(withEnds({ export: DELIVERED_BY_THE_APPLICATION })),
                ),
            ],
        }).compile();

        assert.ok(
            moduleRef.get(TenantExportDeliveryService, { strict: false }) instanceof
                TenantExportDeliveryService,
        );
        await moduleRef.close();
    });

    test('where the platform serves the export, its route is mounted and no such service handed out', async () => {
        const root = SaaSiCatModule.forRoot(bootable(withEnds({ export: anExport() })));
        const moduleRef = await Test.createTestingModule({ imports: [root] }).compile();

        assert.ok(routesOf(root).includes('GET billing/export'));
        assert.throws(() => moduleRef.get(TenantExportDeliveryService, { strict: false }));
        await moduleRef.close();
    });

    test('tenant billing wired by hand with it mounts no route for the export either', () => {
        const module = TenantBillingModule.forRoot({
            authGuards: [class Guard {}],
            subscriptionUsagePort: {},
            usageSnapshotPort: {},
            subscriptionWritePort: {},
            notices: { port: sendingPort(), record: noticeRecord() },
            subscriptionEnds: {
                store: new FakeSubscriptionEndRepository(),
                export: DELIVERED_BY_THE_APPLICATION,
                deletion: aHandWiredDeletion(),
            },
        });

        assert.ok(!module.controllers.includes(TenantDataExportController));
        assert.ok(module.exports.includes(TenantExportDeliveryService));
        assert.ok(!module.providers.includes(TenantDataExportService));
    });
});

// @requirement SC-PRIV-022 — A tenant is erased by the application's stores, after it was told what to keep
describe("the application's stores a tenant is erased from, which the ends cannot start without", () => {
    const DELETION_RULES = new Set([
        'subscription-ends.requires-erasers',
        'subscription-ends.requires-keep-report',
        'subscription-ends.requires-tenant-deletions',
        'subscription-ends.requires-subscriber-shrinks',
        'subscription-ends.requires-subscribers',
    ]);
    const violationsOf = (options) =>
        findViolations({ options, adapters: { secretSealer: storeSecretsInPlainText() } }).filter(
            (violation) => DELETION_RULES.has(violation.id),
        );
    const withDeletion = (deletion) => withEnds({ export: anExport(), deletion });
    const eraser = (name) => ({ name, count: async () => [], erase: async () => {} });

    test('wired, nothing is refused, and the run is there to be called', async () => {
        assert.deepEqual(violationsOf(withDeletion(aDeletion())), []);
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(bootable(withDeletion(aDeletion())))],
        }).compile();
        assert.ok(
            moduleRef.get(TenantDeletionService, { strict: false }) instanceof
                TenantDeletionService,
        );
        await moduleRef.close();
    });

    /** The bundle's stores a deletion is decided from, over `ports`. */
    const coreOver = (ports) => ({
        rlsBypass: { runWithBypass: (work) => work() },
        tenantAccessHolds: ports.holds,
        subscriptionEnds: ports.ends,
        tenantDeletions: ports.records,
        installationMark: ports.marks,
    });

    /** The application's subscriptions, each a pilot of `t1`. */
    const aPilotOfT1 = () => ({
        listByIds: async (ids) =>
            ids.map((id) => ({ tenantId: 't1', subscription: { id, isPilot: true } })),
    });

    /**
     * The run as `SaaSiCatModule` wires it over the application's
     * `subscriptionUsagePort`, with `core` in place of the bundle's stores it
     * names and `contracts` as the store the contracts are written to;
     * `tenantBilling` adds to what the application passes there.
     */
    async function theRunOver(
        subscriptionUsagePort,
        { core = {}, contracts = {}, subscriptionEnds = {}, tenantBilling = {} } = {},
    ) {
        const options = bootable(withDeletion(aDeletion()));
        const { persistence } = options;
        const moduleRef = await Test.createTestingModule({
            imports: [
                SaaSiCatModule.forRoot({
                    ...options,
                    persistence: {
                        ...persistence,
                        core: { ...persistence.core, ...core },
                        tenantBilling: { ...persistence.tenantBilling, subscriptionUsagePort },
                    },
                    tenantBilling: {
                        ...options.tenantBilling,
                        ...tenantBilling,
                        contractFreeze: {
                            ...options.tenantBilling.contractFreeze,
                            subscriptionContractRepository: contracts,
                        },
                        subscriptionEnds: {
                            ...options.tenantBilling.subscriptionEnds,
                            ...subscriptionEnds,
                        },
                    },
                }),
            ],
        }).compile();
        return { moduleRef, run: moduleRef.get(TenantDeletionService, { strict: false }) };
    }

    // @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
    test('the run reads pilots from the subscriptions the application wired, and holds one', async () => {
        const day = new Date('2026-11-30T23:00:00.000Z');
        const { ports } = await setUp();
        await ended(ports, 't1');
        const asked = [];
        const { moduleRef, run } = await theRunOver(
            {
                listByIds: async (ids) => {
                    asked.push(...ids);
                    return ids.map((id) => ({
                        tenantId: 't1',
                        subscription: { id, isPilot: true },
                    }));
                },
            },
            {
                core: coreOver(ports),
                contracts: ports.contracts,
            },
        );

        try {
            assert.deepEqual(await run.deleteDue(day), { deleted: 0, halted: 1, failed: 0 });
            assert.deepEqual(asked, ['subscription-t1']);
            assert.deepEqual(ports.ends.ends[0].deletionHeld, { from: day, by: ['pilot'] });
            assert.deepEqual(ports.records.deletions, []);
        } finally {
            await moduleRef.close();
        }
    });

    /**
     * `t1`, its deletion day come and a change of its plan due and not made, in
     * the platform composed with `tenantBilling`: what the run makes of it, and
     * what holds it as the operator's page and the operator's own deletion say,
     * its account read by `workOutDueCharges`.
     */
    async function aChangeDueUnder(t, tenantBilling, workOutDueCharges = async () => workedOut()) {
        const { ports, subscribers } = await setUp();
        await ended(ports, 't1');
        await leaveAChangeDue(ports, 't1');
        const { moduleRef, run } = await theRunOver(ports.subscriptions, {
            core: { ...coreOver(ports), transactionRunner: ports.transactions },
            contracts: ports.contracts,
            subscriptionEnds: { deletion: { ...aDeletion(), subscribers } },
            tenantBilling,
        });
        t.after(() => moduleRef.close());
        const find = (type) => moduleRef.get(type, { strict: false });
        const reasonsOf = (heldBy = []) => heldBy.map(({ reason }) => reason);
        const charged = t.mock.method(
            find(SubscriberChargeService),
            'recordChargesBeforeErasing',
            async () => [],
        );
        t.mock.method(find(SubscriberChargeService), 'workOutDueCharges', workOutDueCharges);
        const { status } = await find(TenantDeletionReadingService).ofTenant('t1', DAY);
        const { heldBy } = await find(TenantOperatorDeletionService).preview(TENANT, DAY);
        return {
            ports,
            run,
            charged,
            shown: { status: reasonsOf(status.heldBy), preview: reasonsOf(heldBy) },
        };
    }

    // @requirement SC-PRIV-034 — A tenant is not deleted while a change of its plan is due and not made
    test('a change of plan that is due holds the deletion where the application passes the port that names due changes', async (t) => {
        const { ports, run, charged, shown } = await aChangeDueUnder(t, {
            pendingPlanQueryPort: CHANGES_ARE_MADE_BY_A_RUN,
        });
        assert.deepEqual(shown, { status: ['plan-change-due'], preview: ['plan-change-due'] });

        assert.deepEqual(await run.deleteDue(DAY), { deleted: 0, halted: 1, failed: 0 });
        assert.deepEqual(ports.ends.ends[0].deletionHeld, { from: DAY, by: ['plan-change-due'] });
        assert.equal(charged.mock.callCount(), 0);
    });

    // @requirement SC-PRIV-034 — A tenant is not deleted while a change of its plan is due and not made
    test('and holds none where it does not, since nobody would make it: the tenant’s account is brought up to date and its deletion begins', async (t) => {
        const { ports, run, charged, shown } = await aChangeDueUnder(t, {});
        assert.deepEqual(shown, { status: [], preview: [] });

        await run.deleteDue(DAY);
        assert.deepEqual(
            charged.mock.calls.map((call) => call.arguments),
            [['t1', DAY]],
        );
        assert.ok(recordOf(ports, 't1'));
    });

    // @requirement SC-PRIV-034 — A tenant is not deleted while a change of its plan is due and not made
    test('the page and the operator’s own deletion ask the wired account whether it can be read', async (t) => {
        const { shown } = await aChangeDueUnder(t, {}, async () => {
            throw new Error('a row of the account is unknown');
        });
        assert.deepEqual(shown, {
            status: ['account-unreadable'],
            preview: ['account-unreadable'],
        });
    });

    // @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
    // @requirement SC-CANC-037 — An ended subscription's deletion day is shown to the tenant and to the operator
    // @requirement SC-ADM-063 — The operator sees where a tenant's deletion stands and what they may do about it
    for (const deliversItself of [false, true]) {
        const who = deliversItself ? 'the application' : 'the platform';
        test(`the state a tenant reads and the operator’s page read pilots from them too, where ${who} delivers the export`, async () => {
            const { ports } = await setUp();
            await ended(ports, 't1');
            const { moduleRef } = await theRunOver(aPilotOfT1(), {
                core: coreOver(ports),
                contracts: ports.contracts,
                subscriptionEnds: deliversItself ? { export: { deliveredBy: 'application' } } : {},
            });
            try {
                const find = (type) => moduleRef.get(type, { strict: false });
                // What the application's start does for the service that answers the ends.
                find(
                    deliversItself ? TenantExportDeliveryService : TenantDataExportService,
                ).onModuleInit();
                const view = await find(TenantAccessService).viewOf('t1', {
                    timeZone: 'Europe/Berlin',
                    holdsBillingPermission: false,
                    mayPay: false,
                    isTenantAdministrator: true,
                });
                const [reason] = view.reasons;
                assert.deepEqual([reason.deletesOn, reason.deletionHeld], [null, true]);
                assert.equal(view.exportDeliveredBy, deliversItself ? 'application' : 'platform');

                const before = new Date('2026-11-30T22:00:00.000Z');
                const { status } = await find(TenantDeletionReadingService).ofTenant('t1', before);
                assert.equal(status.deletesOn, '2026-12-01');
                assert.ok(status.wouldBeHeldBy.some((held) => held.reason === 'pilot'));
            } finally {
                await moduleRef.close();
            }
        });
    }

    // @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
    test('a suspension is recorded in a transaction of the runner the deletion begins through; without tenant billing there is none, and it is recorded', async () => {
        const { ports } = await setUp();
        await ended(ports, 't1');
        const { moduleRef, run } = await theRunOver(aPilotOfT1(), {
            core: coreOver(ports),
            contracts: ports.contracts,
        });
        try {
            const access = moduleRef.get(TenantAccessService, { strict: false });
            assert.ok(access.transactions, 'the premise: a runner is wired');
            assert.equal(access.transactions, run.transactions);
            moduleRef.get(TenantDataExportService, { strict: false }).onModuleInit();
            const locked = [];
            ports.holds.lockOpen = async (id, tx) => {
                locked.push([id, tx]);
                return null;
            };
            const transaction = { undo: [], release: [] };
            access.transactions.run = async (work) => work(transaction);

            assert.ok(await access.suspend('t1', 'abuse', 'web:ops@example.com:s1', new Date()));
            const [reason] = await ports.holds.listOpen('t1');
            assert.deepEqual(locked, [[reason.id, transaction]]);
        } finally {
            await moduleRef.close();
        }

        const { tenantBilling: _off, ...options } = withoutPaymentLinks(
            bootable(withEnds(undefined)),
        );
        const holds = new FakeTenantAccessHoldRepository();
        options.persistence.core.tenantAccessHolds = holds;
        options.persistence.core.rlsBypass = { runWithBypass: (work) => work() };
        const without = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(options)],
        }).compile();
        try {
            const access = without.get(TenantAccessService, { strict: false });
            assert.equal(access.transactions, null);
            assert.ok(await access.suspend('t1', 'abuse', 'web:ops@example.com:s1', new Date()));
            assert.equal((await holds.listOpen('t1')).length, 1);
        } finally {
            await without.close();
        }
    });

    // @requirement SC-ADM-020 — Six actions require a written reason, cancelling an invoice among them
    test('the operator’s own deletion reads the application’s stores, begins in a transaction of the runner the run begins through, and is audited', async (t) => {
        const { ports, subscribers } = await setUp();
        await ended(ports, 't1');
        const audited = [];
        const { moduleRef, run } = await theRunOver(aPilotOfT1(), {
            core: {
                ...coreOver(ports),
                transactionRunner: ports.transactions,
                audit: { write: async (entry) => void audited.push(entry) },
            },
            contracts: ports.contracts,
            subscriptionEnds: { deletion: { ...aDeletion(), subscribers } },
        });
        try {
            const operator = moduleRef.get(TenantOperatorDeletionService, { strict: false });
            // The stores of the account are the bundle's, which answer nothing.
            const charges = moduleRef.get(SubscriberChargeService, { strict: false });
            t.mock.method(charges, 'workOutDueCharges', async () => workedOut());
            const at = new Date('2026-11-10T08:00:00.000Z');
            const preview = await operator.preview(TENANT, at);
            assert.equal(preview.refusal, null);
            assert.deepEqual(preview.heldBy, [{ reason: 'pilot' }]);

            await operator.confirm(TENANT, confirming(preview), OPERATOR, at);

            assert.equal(operator.transactions, run.transactions);
            const [record] = ports.records.deletions;
            assert.deepEqual(
                [record.tenantId, record.subscriberId, record.byOperator.category],
                ['t1', 'subscriber-t1', 'authority-order'],
            );
            const open = await ports.holds.listOpen('t1');
            assert.deepEqual(open.map(({ kind }) => kind).sort(), ['deleting', 'ended']);
            assert.deepEqual(
                audited.map(({ action, entityId }) => [action, entityId]),
                [['TENANT_DELETION_BROUGHT_FORWARD', record.id]],
            );
        } finally {
            await moduleRef.close();
        }
    });

    // @requirement SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word
    test('a halted deletion is resumed over the application’s stores, counted inside its bypass, and audited', async () => {
        const world = await aHaltedDeletion();
        const audited = [];
        const countedInside = [];
        let depth = 0;
        const count = world.records.commercialRecord;
        world.records.commercialRecord = (subscriberId) => {
            countedInside.push(depth);
            return count(subscriberId);
        };
        const { moduleRef } = await theRunOver(aPilotOfT1(), {
            core: {
                ...coreOver(world),
                rlsBypass: {
                    async runWithBypass(work) {
                        depth += 1;
                        try {
                            return await work();
                        } finally {
                            depth -= 1;
                        }
                    },
                },
                audit: { write: async (entry) => void audited.push(entry) },
            },
            contracts: world.contracts,
        });
        try {
            const operator = moduleRef.get(TenantDeletionResumeService, { strict: false });
            const preview = await operator.preview(T1);

            await operator.resume(T1, accepting(preview), OPERATOR);

            const { id, halt, resumptions } = theRecord(world);
            assert.deepEqual([halt, resumptions.length], [null, 1]);
            assert.deepEqual(countedInside, [1, 1]);
            assert.deepEqual(
                audited.map(({ action, entityId }) => [action, entityId]),
                [['TENANT_DELETION_RESUMED', id]],
            );
        } finally {
            await moduleRef.close();
        }
    });

    // @requirement SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself
    test('subscriptions a pilot cannot be read from are refused at the start, and not asked for where no tenant is deleted', async () => {
        const { moduleRef, run } = await theRunOver({ findForTenant: async () => null });
        assert.throws(() => run.onModuleInit(), /no `listByIds`: .*due for deletion is a pilot/);
        await moduleRef.close();

        const { tenantBilling: _off, ...options } = withoutPaymentLinks(
            bootable(withEnds(undefined)),
        );
        const without = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(options)],
        }).compile();
        assert.throws(() => without.get(TenantDeletionService, { strict: false }));
        await without.close();
    });

    test('erasers missing, none listed, one named twice or named with no stable key: the start is refused in one sentence naming the option and the requirement', () => {
        for (const [erasers, says] of [
            [undefined, 'is missing'],
            [[], 'lists no eraser'],
            [[eraser('data'), eraser('data')], 'position 1 as an eraser before it is named'],
            [[eraser('Data')], 'position 0 with something other than a stable key'],
            [[{ name: 'data' }], 'position 0 that is no TenantEraser'],
        ]) {
            const [violation, ...more] = violationsOf(withDeletion({ ...aDeletion(), erasers }));
            assert.deepEqual(more, [], says);
            assert.equal(violation?.id, 'subscription-ends.requires-erasers', says);
            const message = String(violation.message);
            assert.ok(
                message.includes('`tenantBilling.subscriptionEnds.deletion.erasers`'),
                message,
            );
            assert.ok(message.includes(says), message);
            assert.ok(message.includes('SC-PRIV-022'), message);
        }
    });

    test('erasers a factory builds are held to the same once built, before anything runs', async () => {
        const options = withDeletion({ ...aDeletion(), erasers: { useFactory: () => [] } });
        assert.deepEqual(violationsOf(options), []);
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(bootable(options))],
        }).compile();
        await assert.rejects(
            moduleRef.init(),
            /`subscriptionEnds\.deletion\.erasers` lists no eraser: .*SC-PRIV-022/,
        );
    });

    test('without the report of what a tenant keeps, the start is refused, naming the option and the port', () => {
        const [violation] = violationsOf(withDeletion({ ...aDeletion(), keep: undefined }));
        assert.equal(violation?.id, 'subscription-ends.requires-keep-report');
        assert.match(
            String(violation.message),
            /`tenantBilling\.subscriptionEnds\.deletion\.keep` is missing: .*TenantKeepReportPort/,
        );
    });

    test("with nowhere to record a deletion or to find its subscriber, the start is refused; the bundle's, or one named, is enough", () => {
        const options = withDeletion(aDeletion());
        const { tenantDeletions: _records, ...core } = options.persistence.core;
        const { subscriberRepository: _subscribers, ...entitlement } =
            options.persistence.entitlement;
        const bare = { ...options, persistence: { ...options.persistence, core, entitlement } };
        assert.deepEqual(
            violationsOf(bare)
                .map((violation) => violation.id)
                .sort(),
            [
                'subscription-ends.requires-subscribers',
                'subscription-ends.requires-tenant-deletions',
            ],
        );
        const named = withDeletion({ ...aDeletion(), records: {}, subscribers: {} });
        assert.deepEqual(
            violationsOf({ ...named, persistence: { ...named.persistence, core, entitlement } }),
            [],
        );
    });

    test("with nowhere to record the reduction of a subscriber, the start is refused, naming the option and the bundle's member; either is enough", () => {
        const options = withDeletion(aDeletion());
        const { subscriberShrinks: _shrinks, ...core } = options.persistence.core;
        const bare = { ...options, persistence: { ...options.persistence, core } };

        const [violation, ...others] = violationsOf(bare);

        assert.deepEqual(others, []);
        assert.equal(violation?.id, 'subscription-ends.requires-subscriber-shrinks');
        assert.match(
            String(violation.message),
            /`tenantBilling\.subscriptionEnds\.deletion\.shrinks` or use a bundle providing `persistence\.core\.subscriberShrinks`/,
        );
        const named = withDeletion({ ...aDeletion(), shrinks: {} });
        assert.deepEqual(
            violationsOf({ ...named, persistence: { ...named.persistence, core } }),
            [],
        );
        assert.deepEqual(violationsOf(options), []);
    });

    test('where tenants are served, the run that reduces subscribers is composed, and the quarter-hourly run is handed it', async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(bootable(withEnds(undefined)))],
        }).compile();

        const shrinks = moduleRef.get(SubscriberShrinkService, { strict: false });

        assert.ok(shrinks instanceof SubscriberShrinkService);
        assert.equal(moduleRef.get(SubscriptionEndCron, { strict: false }).shrinks, shrinks);
        await moduleRef.close();
    });

    test('tenant billing wired by hand is refused the same way, naming each option it lacks', () => {
        const wiredWith = (deletion) =>
            TenantBillingModule.forRoot({
                authGuards: [class Guard {}],
                subscriptionUsagePort: {},
                usageSnapshotPort: {},
                subscriptionWritePort: {},
                notices: { port: sendingPort(), record: noticeRecord() },
                subscriptionEnds: {
                    store: new FakeSubscriptionEndRepository(),
                    export: anExport(),
                    deletion,
                },
            });
        for (const option of [
            'erasers',
            'keep',
            'records',
            'shrinks',
            'subscribers',
            'transactionRunner',
        ]) {
            assert.throws(
                () => wiredWith({ ...aHandWiredDeletion(), [option]: undefined }),
                (error) =>
                    error.message.startsWith(
                        `TenantBillingModule: \`subscriptionEnds.deletion.${option}\` is missing:`,
                    ),
                option,
            );
        }
        assert.throws(
            () => wiredWith({ ...aHandWiredDeletion(), erasers: [eraser('Data')] }),
            /`subscriptionEnds\.deletion\.erasers` names the eraser at position 0/,
        );
        assert.doesNotThrow(() => wiredWith(aHandWiredDeletion()));
    });
});

describe('the routes a tenant ends its subscription through', () => {
    // @requirement SC-CANC-021 — The read-only period and the deletion date are stated before a tenant cancels
    // @requirement SC-CANC-029 — A tenant that ends its subscription at once is told the deletion day first
    test('are handed the service that records the ends, where serving tenants composes it', async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [SaaSiCatModule.forRoot(bootable(withEnds(undefined)))],
        }).compile();
        const service = moduleRef.get(SubscriptionEndService, { strict: false });

        assert.ok(service instanceof SubscriptionEndService);
        assert.equal(
            moduleRef.get(SubscriptionCancellationService, { strict: false }).subscriptionEnds,
            service,
        );
        const endAtOnce = moduleRef.get(EndAtOnceService, { strict: false });
        assert.equal(endAtOnce.subscriptionEnds, service);
        // What it tells an agreement concluded after an end from the one before by.
        assert.ok(endAtOnce.ends);
        assert.equal(endAtOnce.ends, moduleRef.get(SUBSCRIPTION_END_PORT_TOKEN, { strict: false }));
        assert.ok(endAtOnce.contracts instanceof SubscriptionContractService);
        await moduleRef.close();
    });

    /** Tenant billing wired by hand over one running subscription, with `subscriptionEnds` or without. */
    async function handWired(subscriptionEnds) {
        const moduleRef = await Test.createTestingModule({
            imports: [
                PlanCatalogModule.forRootWithCatalog(HAND_WIRED_CATALOG),
                {
                    module: class FakeEntitlementModule {},
                    global: true,
                    providers: [
                        {
                            provide: ENTITLEMENT_SERVICE_TOKEN,
                            useValue: {
                                computeLimits: async () => ({
                                    plan: 'STARTER',
                                    quotas: {},
                                    features: new Set(),
                                }),
                                invalidateTenant() {},
                            },
                        },
                        // The runner and the subscriptions the entitlement
                        // module exports beside the service.
                        {
                            provide: TRANSACTION_RUNNER_TOKEN,
                            useValue: new FakeTransactionRunner(),
                        },
                        {
                            provide: SUBSCRIPTION_REPOSITORY_TOKEN,
                            useValue: new FakeSubscriptionRepository(),
                        },
                    ],
                    exports: [
                        ENTITLEMENT_SERVICE_TOKEN,
                        TRANSACTION_RUNNER_TOKEN,
                        SUBSCRIPTION_REPOSITORY_TOKEN,
                    ],
                },
                TenantBillingModule.forRoot({
                    authGuards: [class Guard {}],
                    subscriptionUsagePort: {
                        findForTenant: async () => RUNNING,
                        listCancelled: async () => [],
                    },
                    usageSnapshotPort: { snapshot: async () => ({}) },
                    subscriptionWritePort: {},
                    subscriptionEnds,
                    notices: subscriptionEnds
                        ? { port: sendingPort(), record: noticeRecord() }
                        : undefined,
                }),
            ],
        }).compile();
        return moduleRef.get(TenantBillingController, { strict: false });
    }

    test('wired by hand without the ends, start, and the account tells no deletion day', async () => {
        const route = await handWired(undefined);
        const usage = await route.getUsage({ user: { tenantId: 't1', sub: 'u1' }, headers: {} });
        assert.equal(usage.cancellation.deletion, null);
        assert.equal(usage.announcedDeletion, null);
    });

    // @requirement SC-CANC-021 — The read-only period and the deletion date are stated before a tenant cancels
    test('wired by hand with them, the account tells the day', async () => {
        const route = await handWired({
            store: new FakeSubscriptionEndRepository(),
            export: anExport(),
            deletion: aHandWiredDeletion(),
        });
        const usage = await route.getUsage({ user: { tenantId: 't1', sub: 'u1' }, headers: {} });
        assert.deepEqual(usage.cancellation.deletion, {
            readOnlyDays: 30,
            readOnlyUntil: '2100-01-30',
            deletesOn: '2100-01-31',
        });
    });
});

/** A catalogue as `config/saas.yaml` gives it to a module wired by hand, in Berlin. */
const HAND_WIRED_CATALOG = {
    schemaVersion: 1,
    app: { name: 'Probe', version: '0.0.1' },
    currency: 'EUR',
    vatRate: 19,
    timeZone: 'Europe/Berlin',
    tenantBilling: {
        cancellationNoticeDays: { monthly: 0, yearly: 0 },
        selfServiceBlockedPlans: { asTarget: [], asSource: [] },
        endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [29, 10, 3] },
    },
    plans: [],
};

/** A running subscription whose term ends half past midnight into 1 January 2100 in Berlin. */
const RUNNING = usageRecord({
    id: 'sub-t1',
    billingCycle: 'MONTHLY',
    currentPeriodEnd: new Date('2099-12-31T23:30:00.000Z'),
});

/**
 * Starts the platform over a catalogue built in code whose `tenantBilling`
 * carries `sections` in place of the ones the helper writes.
 */
async function startedWith(sections, catalogue = {}) {
    const options = withEnds(undefined);
    const planCatalog = {
        ...options.planCatalog,
        ...catalogue,
        tenantBilling: { ...options.planCatalog.tenantBilling, ...sections },
    };
    const moduleRef = await Test.createTestingModule({
        imports: [SaaSiCatModule.forRoot(bootable({ ...options, planCatalog }))],
    }).compile();
    await moduleRef.close();
}

/** `endOfSubscription` with `change` applied to the helper's valid one. */
const endOfSubscription = (change) => ({
    endOfSubscription: { readOnlyDays: 30, reminderDaysBefore: [29, 10, 3], ...change },
});

/** Asserts that starting with `sections` is refused with `line` among the problems named. */
async function refusedNaming(sections, line) {
    await assert.rejects(startedWith(sections), (error) => {
        assert.ok(
            error.message.includes('was built in code: check the object passed to `planCatalog`'),
            error.message,
        );
        assert.ok(error.message.includes(`\n  ${line}`), error.message);
        return true;
    });
}

// @requirement SC-CANC-038 — A tenant is reminded before its data is deleted
describe('the lead times of a catalogue built in code', () => {
    test('left out, the start is refused, naming the field', async () => {
        await refusedNaming(
            { endOfSubscription: { readOnlyDays: 30 } },
            "tenantBilling.endOfSubscription.reminderDaysBefore: must have required property 'reminderDaysBefore'",
        );
    });

    for (const [given, line] of [
        [
            [],
            'tenantBilling.endOfSubscription.reminderDaysBefore: must NOT have fewer than 1 items',
        ],
        [[0], 'tenantBilling.endOfSubscription.reminderDaysBefore.0: must be >= 1'],
        [
            [3, 3],
            'tenantBilling.endOfSubscription.reminderDaysBefore: must NOT have duplicate items',
        ],
        [[2.5], 'tenantBilling.endOfSubscription.reminderDaysBefore.0: must be integer'],
        ['29', 'tenantBilling.endOfSubscription.reminderDaysBefore: must be array'],
    ]) {
        test(`given as ${JSON.stringify(given)}, the start is refused, naming the field`, async () => {
            await refusedNaming(endOfSubscription({ reminderDaysBefore: given }), line);
        });
    }

    test('given as [1], the smallest the schema takes, the application starts', async () => {
        await startedWith(endOfSubscription({ reminderDaysBefore: [1] }));
    });
});

// @requirement SC-CANC-027 — An ended subscription leaves the tenant a period to read and export before its deletion
describe('the read-only period of a catalogue built in code', () => {
    test('left out, the start is refused, naming the field', async () => {
        await refusedNaming(
            { endOfSubscription: { reminderDaysBefore: [29, 10, 3] } },
            "tenantBilling.endOfSubscription.readOnlyDays: must have required property 'readOnlyDays'",
        );
    });

    for (const [given, line] of [
        [0, 'tenantBilling.endOfSubscription.readOnlyDays: must be >= 1'],
        [1.5, 'tenantBilling.endOfSubscription.readOnlyDays: must be integer'],
    ]) {
        test(`given as ${given}, the start is refused, naming the field`, async () => {
            await refusedNaming(endOfSubscription({ readOnlyDays: given }), line);
        });
    }

    test('given as 1, the smallest the schema takes, the application starts', async () => {
        await startedWith(endOfSubscription({ readOnlyDays: 1 }));
    });

    test('beside a member the schema does not know, the start is refused, naming the member', async () => {
        await refusedNaming(
            endOfSubscription({ deleteAfterDays: 30 }),
            'tenantBilling.endOfSubscription.deleteAfterDays: must NOT have additional properties',
        );
    });

    test('malformed, it is refused while the application starts, before any run could read it', async () => {
        let compiled = false;
        await assert.rejects(
            startedWith(endOfSubscription({ readOnlyDays: 0 })).then(() => {
                compiled = true;
            }),
            /tenantBilling\.endOfSubscription\.readOnlyDays: must be >= 1/,
        );
        assert.equal(compiled, false, 'no module came up for a run to be scheduled in');
    });
});

describe('the other tenant billing sections of a catalogue built in code', () => {
    test('a negative notice period refuses the start, naming the field', async () => {
        await refusedNaming(
            { cancellationNoticeDays: { monthly: -1, yearly: 90 } },
            'tenantBilling.cancellationNoticeDays.monthly: must be >= 0',
        );
    });

    test('blocked plans without the list of plans not to leave refuse the start, naming the field', async () => {
        await refusedNaming(
            { selfServiceBlockedPlans: { asTarget: [] } },
            "tenantBilling.selfServiceBlockedPlans.asSource: must have required property 'asSource'",
        );
    });

    test('the rest of the catalogue is not held to the schema at start: a member it does not know still starts', async () => {
        await startedWith({}, { notInTheSchema: true });
    });
});
