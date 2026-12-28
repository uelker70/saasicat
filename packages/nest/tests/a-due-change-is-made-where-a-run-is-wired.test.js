// The port that names the scheduled changes that are due is what wires the run
// that makes them. With it, everything that depends on a change being made
// reaches that run through the platform module: the tenant's plan change, its
// cancellation and its end at once have a due change made first, and the
// account waits for it. Without it nothing makes a change, so nothing waits for
// one, and the start says so once. What takes a subscription
// off its version asks for the move of a retirement the same way, where plan
// versions are retired.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import {
    BundleRetirementMoveService,
    BundleVersionSwitchService,
    EndAtOnceService,
    PendingPlanMaterializationService,
    PlanStepsWaitedForService,
    RetirementMoveService,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SubscriptionReturnService,
    SubscriberChargeService,
    SubscriptionCancellationService,
    TenantBillingController,
    VersionSwitchService,
} from '../dist/billing/index.js';
import { EntitlementService } from '../dist/entitlement/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { anAccount, line, utc } from './helpers/charge-journal.js';
import { answersEverything, bootable, everythingOnOptions } from './helpers/operator-routes.js';
import { usageRecord } from './helpers/subscription-fixtures.js';

const DUE = utc('2026-12-01');
const THE_TENTH = new Date('2026-12-10T09:00:00.000Z');
const BOOKING = {
    id: 'sb-1',
    subscriptionId: 'sub-t1',
    bundleVersionId: 'bv-1',
    canceledAt: null,
    canceledEffectiveAt: null,
};
const WITHDRAWAL = {
    id: 'fw-1',
    featureKey: 'EXPORT',
    effectiveFrom: utc('2026-11-01'),
    announcedAt: utc('2026-10-01'),
    liftedFrom: null,
};
const TOLD = {
    kind: 'feature-withdrawn',
    content: {
        withdrawalId: WITHDRAWAL.id,
        lines: [{ subscriptionBundleId: BOOKING.id }, { subscriptionBundleId: null }],
    },
};

/**
 * The platform started with `tenantBilling` as given, and what it warned of.
 * Its subscription, that of `account` where one is given, has a change due.
 */
async function started(t, tenantBilling, account = null) {
    const warned = [];
    t.mock.method(Logger.prototype, 'warn', (line) => warned.push(String(line)));
    t.mock.method(Logger.prototype, 'error', () => {});
    const options = everythingOnOptions();
    const { contractFreeze, chargeJournal } = options.tenantBilling;
    options.tenantBilling = {
        ...options.tenantBilling,
        contractFreeze: {
            ...contractFreeze,
            subscriptionContractRepository:
                account?.contracts ??
                answersEverything({
                    list: async () => [],
                    findActiveByTenantId: async () => null,
                }),
            subscriberRepository: answersEverything({
                findByTenantId: async () => ({ id: 'subscriber-1' }),
            }),
        },
        chargeJournal: {
            ...chargeJournal,
            ledgerRepository: account?.ledger ?? chargeJournal.ledgerRepository,
        },
        ...tenantBilling,
    };
    const platform = bootable(options);
    const { persistence } = platform;
    persistence.tenantBilling.subscriptionUsagePort = {
        findForTenant: async () =>
            account?.subscription ??
            usageRecord({
                id: 'sub-t1',
                plan: 'BUSINESS',
                currentPeriodStart: DUE,
                currentPeriodEnd: utc('2027-01-01'),
                pendingPlan: 'STANDARD',
                pendingBillingCycle: 'MONTHLY',
                pendingEffectiveAt: DUE,
            }),
    };
    persistence.tenantBilling.featureWithdrawals = answersEverything({
        list: async () => [WITHDRAWAL],
    });
    persistence.tenantBilling.subscriptionNotices = answersEverything({
        listForSubscription: async () => [TOLD],
    });
    persistence.entitlement.subscriptionBundleRepository = answersEverything({
        listBySubscription: async () => [BOOKING],
        findById: async () => BOOKING,
    });
    persistence.core.transactionRunner = { run: (work) => work({}) };
    persistence.core.rlsBypass = { runWithBypass: (work) => work() };
    persistence.core.subscriptionEnds = answersEverything({ listEndsOfTenant: async () => [] });
    persistence.catalog.bundleRepository = answersEverything({
        findVersionById: async () => ({ features: ['EXPORT'] }),
    });
    const moduleRef = await Test.createTestingModule({
        imports: [SaaSiCatModule.forRoot(platform)],
    }).compile();
    t.after(() => moduleRef.close());
    return { warned, provided: (type) => moduleRef.get(type, { strict: false }) };
}

const NAMES_NONE = { pendingPlanQueryPort: { findDuePendingPlanChanges: async () => [] } };
const aboutScheduledChanges = (lines) =>
    lines.filter((line) => line.includes('pendingPlanQueryPort'));

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('started through the platform module with the port that names due changes', () => {
    /** What each action asks of the run, up to where it asks. */
    const ACTIONS = {
        'the change of plan': ({ provided }) =>
            provided(TenantBillingController).changePlan(
                { user: { tenantId: 't1', sub: 'u1' }, headers: {} },
                { plan: 'ECO', billingCycle: 'MONTHLY', planVersionId: 'pv-eco' },
            ),
        'the cancellation': ({ provided }) =>
            provided(SubscriptionCancellationService).declare('t1', {}, null, THE_TENTH),
        'the end at once': ({ provided }) =>
            provided(EndAtOnceService).end('t1', WITHDRAWAL.id, BOOKING.id, THE_TENTH, {
                by: 'web:admin@t1.example:tenant-self-service',
            }),
    };
    for (const [action, act] of Object.entries(ACTIONS)) {
        test(`${action} asks the run for the change due before it`, async (t) => {
            t.mock.timers.enable({ apis: ['Date'], now: THE_TENTH.getTime() });
            const platform = await started(t, NAMES_NONE);
            const asked = t.mock.method(
                platform.provided(PendingPlanMaterializationService),
                'makeDueChangeOf',
                async () => {
                    throw new Error('far enough');
                },
            );

            await assert.rejects(act(platform), /far enough/);

            const [tenantId, read, now] = asked.mock.calls[0].arguments;
            assert.deepEqual([tenantId, read.pendingEffectiveAt, now], ['t1', DUE, THE_TENTH]);
        });
    }

    test('the start says nothing about it', async (t) => {
        const { warned } = await started(t, NAMES_NONE);
        assert.deepEqual(aboutScheduledChanges(warned), []);
    });
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('a retirement whose move is due', () => {
    const LEAVES_THE_VERSION = {
        'the change of plan': ({ provided }) =>
            provided(TenantBillingController).changePlan(
                { user: { tenantId: 't1', sub: 'u1' }, headers: {} },
                { plan: 'ECO', billingCycle: 'MONTHLY', planVersionId: 'pv-eco' },
            ),
        'taking the version offered': ({ provided }) =>
            provided(VersionSwitchService).take('t1', 'pv-new', THE_TENTH),
        'the end of the subscription at once': ({ provided }, t) => {
            // Its plan holds what is withdrawn, or there is nothing to end it for.
            const features = new Set([WITHDRAWAL.featureKey]);
            t.mock.method(provided(EntitlementService), 'contractFeaturesFor', async () => ({
                features,
            }));
            return provided(EndAtOnceService).end('t1', WITHDRAWAL.id, null, THE_TENTH, {
                by: 'web:admin@t1.example:tenant-self-service',
            });
        },
        'coming back after the end': ({ provided }) =>
            provided(SubscriptionReturnService).makeWhatWasDueBeforeTheEnd('t1', THE_TENTH),
    };
    /** What the subscription of each action has, where it is not the one that runs. */
    const STANDING = {
        'coming back after the end': {
            subscription: usageRecord({
                id: 'sub-t1',
                plan: 'BUSINESS',
                canceledAt: DUE,
                canceledEffectiveAt: new Date('2026-12-05T00:00:00.000Z'),
            }),
        },
    };
    for (const [action, act] of Object.entries(LEAVES_THE_VERSION)) {
        test(`${action} asks for the move, where versions are retired`, async (t) => {
            t.mock.timers.enable({ apis: ['Date'], now: THE_TENTH.getTime() });
            // Without the port that names due changes: moves do not depend on it.
            const platform = await started(t, {}, STANDING[action]);
            const asked = t.mock.method(
                platform.provided(RetirementMoveService),
                'makeDueMoveOf',
                async () => {
                    throw new Error('far enough');
                },
            );

            await assert.rejects(act(platform, t), /far enough/);

            const [tenantId, read, now] = asked.mock.calls[0].arguments;
            assert.deepEqual([tenantId, read.id, now], ['t1', 'sub-t1', THE_TENTH]);
        });
    }
});

// @requirement SC-CHG-052 — A scheduled change waits for a retirement's move that is due before it
test('the run that makes scheduled changes asks for the move due before one, where versions are retired', async (t) => {
    const due = {
        tenantId: 't1',
        pendingPlan: 'STANDARD',
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: DUE,
        canceledAt: null,
        canceledEffectiveAt: null,
    };
    const { provided } = await started(t, {
        pendingPlanQueryPort: { findDuePendingPlanChanges: async () => [due] },
    });
    const asked = t.mock.method(
        provided(RetirementMoveService),
        'makeDueMoveOf',
        async () => 'not-made',
    );

    assert.deepEqual(
        await provided(PendingPlanMaterializationService).materializeDuePlanChanges(THE_TENTH),
        { applied: 0 },
    );

    const [tenantId, read, now, { dueBy }] = asked.mock.calls[0].arguments;
    // Before its very moment: only a move due by then holds the change up.
    const before = new Date(DUE.getTime() - 1);
    assert.deepEqual([tenantId, read.id, now, dueBy], ['t1', 'sub-t1', THE_TENTH, before]);
});

// @requirement SC-CHG-051 — While a change is due, acting and cancelling go by the plan it changes to
describe('an add-on retirement whose move is due', () => {
    test('taking the newer version offered asks for the move, where add-on versions are retired', async (t) => {
        const { provided } = await started(t, NAMES_NONE);
        const asked = t.mock.method(
            provided(BundleRetirementMoveService),
            'makeDueMoveOf',
            async () => {
                throw new Error('far enough');
            },
        );

        await assert.rejects(
            provided(BundleVersionSwitchService).take('t1', BOOKING.id, 'bv-new', THE_TENTH),
            /far enough/,
        );

        const [tenantId, read, booking, now] = asked.mock.calls[0].arguments;
        assert.deepEqual(
            [tenantId, read.id, booking.id, now],
            ['t1', 'sub-t1', BOOKING.id, THE_TENTH],
        );
    });
});

// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
describe('started through the platform module without it', () => {
    test('there is no run, and the start says once what that means and what to pass', async (t) => {
        const { warned, provided } = await started(t, {});

        assert.throws(() => provided(PendingPlanMaterializationService));
        const lines = aboutScheduledChanges(warned);
        assert.equal(lines.length, 1);
        assert.match(lines[0], /stays on the plan they wanted to leave and is charged for it/);
        assert.match(lines[0], /materializeDuePlanChanges/);
    });
});

// @requirement SC-PRIC-147 — From its date a scheduled change costs its own price, whichever job is first
describe('the account reached through the platform module', () => {
    /** The days the plan's periods on the account begin on, once it is brought up to `THE_TENTH`. */
    async function chargedPeriods(t, tenantBilling) {
        const account = anAccount({
            subscription: {
                currentPeriodStart: DUE,
                currentPeriodEnd: utc('2027-01-01'),
                pendingPlan: 'STANDARD',
                pendingEffectiveAt: DUE,
            },
        });
        await account.contract({ lineItems: [line('plan', 'BUSINESS', 99)] });
        const { provided } = await started(t, tenantBilling, account);
        await provided(SubscriberChargeService).recordDueCharges('t1', THE_TENTH);
        return account.ledger.rows.map((row) => row.periodStart);
    }

    test('waits for a due change where a run makes it', async (t) => {
        assert.deepEqual(await chargedPeriods(t, NAMES_NONE), []);
    });

    test('waits for none where nothing makes it', async (t) => {
        assert.deepEqual(await chargedPeriods(t, {}), [DUE]);
    });
});

// @requirement SC-BUN-106 — A booking may switch to the replacement before its date, at no more than it paid
describe('since when a tenant’s plan waits, for the switches of an add-on', () => {
    const MOVED_ON = utc('2026-12-05');
    const A_MOVE = {
        kind: 'version-retired',
        delivery: { recipients: ['anna@kundin.example'], channel: 'email' },
        content: {
            kind: 'version-retired',
            subscriptionId: 'sub-t1',
            retired: { planVersionId: 'pv-business' },
            replacement: { planVersionId: 'pv-business-2' },
            effectiveAt: MOVED_ON.toISOString(),
        },
    };
    const SUBSCRIBED = usageRecord({
        id: 'sub-t1',
        plan: 'BUSINESS',
        planVersion: { id: 'pv-business' },
        currentPeriodStart: DUE,
        currentPeriodEnd: utc('2027-01-01'),
        pendingPlan: null,
        pendingEffectiveAt: null,
    });
    const CHANGING = { ...SUBSCRIBED, pendingPlan: 'STANDARD', pendingEffectiveAt: DUE };

    async function waitsSince(t, sub, { records = [], isUnderContract = true, ...options }) {
        const account = anAccount({});
        if (isUnderContract) await account.contract({ lineItems: [line('plan', 'BUSINESS', 99)] });
        const { provided } = await started(t, options, account);
        t.mock.method(
            provided(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN),
            'listForSubscription',
            async () => records,
        );
        const due = await provided(PlanStepsWaitedForService).dueStepsOf('t1', sub, THE_TENTH);
        return due.waitedForSince;
    }

    test('is the day of a change, where a run makes changes', async (t) => {
        assert.deepEqual(await waitsSince(t, CHANGING, NAMES_NONE), DUE);
    });

    test('is no day of a change where nothing makes it', async (t) => {
        assert.equal(await waitsSince(t, CHANGING, {}), null);
    });

    test('is the day of a retirement’s move', async (t) => {
        assert.deepEqual(await waitsSince(t, SUBSCRIBED, { records: [A_MOVE] }), MOVED_ON);
    });

    test('is no day of a move without a contract to succeed, and that of a change all the same', async (t) => {
        const options = { ...NAMES_NONE, records: [A_MOVE], isUnderContract: false };

        assert.equal(await waitsSince(t, SUBSCRIBED, options), null);
        assert.deepEqual(await waitsSince(t, CHANGING, options), DUE);
    });
});

// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
test('started through the platform module, a cancellation on the day a period ended asks the account for the next', async (t) => {
    const endedAtFive = new Date('2026-12-10T05:00:00.000Z');
    t.mock.timers.enable({ apis: ['Date'], now: THE_TENTH.getTime() });
    const { provided } = await started(t, NAMES_NONE, {
        subscription: usageRecord({
            id: 'sub-t1',
            plan: 'BUSINESS',
            currentPeriodStart: new Date('2026-11-10T05:00:00.000Z'),
            currentPeriodEnd: endedAtFive,
        }),
    });
    const asked = t.mock.method(provided(SubscriberChargeService), 'holdsAPeriodFrom', async () => {
        throw new Error('far enough');
    });

    await assert.rejects(
        provided(SubscriptionCancellationService).declare('t1', {}, null, THE_TENTH),
        /far enough/,
    );

    assert.deepEqual(asked.mock.calls[0].arguments, ['t1', endedAtFive]);
});
