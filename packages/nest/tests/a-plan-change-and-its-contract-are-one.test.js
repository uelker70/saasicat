// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all

// A plan change made at once, and a switch to a newer version made at once,
// end in the contract that records them, or nothing changes. The contract is
// composed before anything is written, which is where it is refused; and it is
// written on the transaction the change is, so a store that fails on it leaves
// nothing of either. Left standing without it, the subscription would name the
// new plan while the contract in force — what entitlements read first and the
// journal charges from — names the old one.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { BadRequestException, ConflictException } from '@nestjs/common';
import { CONTRACT_ERROR_CODES } from '@saasicat/core';

import {
    AddOnsBesideAChangeService,
    PlanChangePreviewService,
    SubscriptionContractFreezeService,
    VersionOfferService,
    VersionSwitchService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { freezeOfAChange } from './helpers/freeze-of-a-change.js';
import { bookingLockOver } from './helpers/subscription-bundle-routes.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';
import {
    boundPlanVersion,
    entitlementsGranting,
    usageRecord,
} from './helpers/subscription-fixtures.js';
import { BOUND, NOW, V2, repositoryWith, subscription } from './helpers/version-offers.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const DAY_MS = 86_400_000;

const STARTER = {
    id: 'STARTER',
    name: 'Starter',
    tagline: '',
    marketed: true,
    monthlyNet: 19,
    yearlyNet: 190,
    quotas: { users: 3 },
    features: ['CORE'],
};
const STANDARD = { ...STARTER, id: 'STANDARD', name: 'Standard', monthlyNet: 49, yearlyNet: 490 };
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [STARTER, STANDARD],
};

/**
 * A STARTER subscription inside a running month opened in Berlin, past due,
 * with a change of rhythm scheduled.
 */
function starter(overrides = {}) {
    const now = Date.now();
    return usageRecord({
        plan: 'STARTER',
        billingCycle: 'MONTHLY',
        status: 'PAST_DUE',
        currentPeriodStart: new Date(now - 15 * DAY_MS),
        currentPeriodEnd: new Date(now + 16 * DAY_MS),
        billingAnchorDay: 31,
        billingTimeZone: 'Europe/Berlin',
        pendingPlan: 'STARTER',
        pendingBillingCycle: 'YEARLY',
        pendingEffectiveAt: new Date(now + 16 * DAY_MS),
        pendingChangeVersionId: null,
        pendingAgreement: null,
        ...overrides,
    });
}

/** A transaction runner that hands out one transaction and says how each ended. */
function transactionsRecorded() {
    const ended = [];
    return {
        ended,
        async run(work) {
            const tx = { of: 'the lock' };
            try {
                const answer = await work(tx);
                ended.push('committed');
                return answer;
            } catch (error) {
                ended.push('rolled back');
                throw error;
            }
        },
    };
}

const refusedWith = (code) => (error) => error.response?.code === code;

/** A store that fails, as a database does: no code, nothing for the tenant to act on. */
const storeDown = () => {
    throw new Error('connection reset');
};

/**
 * A plan change through the tenant route, over `subscription`, with every port
 * it writes to recorded. `freeze` is what writing the contract does, `check`
 * what composing it does.
 */
function theRoute(subscription, { freeze, check } = {}) {
    const contractFreeze = freezeOfAChange({ check, write: freeze });
    const transactions = transactionsRecorded();
    const calls = {
        ...contractFreeze.calls,
        immediate: [],
        changedOnTx: [],
        scheduled: [],
        charged: [],
        audited: [],
        ended: transactions.ended,
    };
    const writes = {
        async changePlanImmediate(tenantId, input, tx) {
            calls.immediate.push(input);
            calls.changedOnTx.push(tx);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
        async schedulePlanChange(tenantId, input) {
            calls.scheduled.push(input);
            return { claimed: true };
        },
    };
    const entitlements = entitlementsGranting({ plan: 'STARTER', quotas: { users: 3 } });
    const usage = { findForTenant: async () => subscription };
    const controller = tenantBillingRoutes({
        entitlements,
        planPreview: new PlanChangePreviewService(
            givenPlanCatalogSource(CATALOG),
            entitlements,
            usage,
            { snapshot: async () => ({ users: 1 }) },
        ),
        subscriptionUsage: usage,
        usageSnapshot: { snapshot: async () => ({}) },
        subscriptionWrite: writes,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        auditService: { log: async (entry) => calls.audited.push(entry.action) },
        contractFreeze: contractFreeze.port,
        transactions,
        charges: {
            async recordDueCharges(tenantId) {
                calls.charged.push(tenantId);
                return [];
            },
            async recordChargesBefore(tenantId) {
                calls.charged.push(tenantId);
                return [];
            },
            // Nothing waits: these plans are not retired.
            async recordWaitedOn() {
                return [];
            },
            // No add-on runs beside these plans.
            async recordChargesOfAddOnsBefore() {
                return [];
            },
        },
    });
    const change = (plan, billingCycle) =>
        controller.changePlan(
            { user: { tenantId: 't1', sub: 'u1' }, headers: {} },
            {
                plan,
                billingCycle,
            },
        );
    return { calls, change };
}

describe('a plan change made at once, whose contract is written', () => {
    test('stands with it on one transaction, is charged and recorded', async () => {
        const { calls, change } = theRoute(starter());

        const result = await change('STANDARD', 'MONTHLY');

        assert.equal(result.plan, 'STANDARD');
        assert.equal(calls.immediate.length, 1);
        assert.equal(calls.written.length, 1);
        assert.equal(calls.onTx[0], calls.changedOnTx[0], 'the contract is written beside it');
        assert.ok(calls.onTx[0], 'and on a transaction');
        assert.deepEqual(calls.ended, ['committed']);
        assert.deepEqual(calls.charged, ['t1']);
        assert.ok(calls.audited.includes('CHANGE_PLAN'));
    });

    test('is composed whole first: the plan, the rhythm, from today', async () => {
        const { calls, change } = theRoute(starter());

        await change('STANDARD', 'YEARLY');

        const [tenantId, asked, intended] = calls.composed[0];
        assert.equal(tenantId, 't1');
        assert.deepEqual([asked.plan, asked.planVersionId], ['STANDARD', null]);
        assert.deepEqual([intended.cycle, intended.endsAt], ['YEARLY', null]);
        assert.ok(Date.now() - intended.effectiveFrom < 1000, 'from today');
        assert.deepEqual(
            calls.written,
            [['t1', 'STANDARD', 'YEARLY', intended.effectiveFrom, null, undefined]],
            'and written as it was composed',
        );
    });
});

describe('a plan change made at once, whose contract is refused before it is written', () => {
    test('is refused with the contract’s reason, and nothing is written', async () => {
        const { calls, change } = theRoute(starter(), {
            check: async () => {
                throw new BadRequestException({ code: 'SUBSCRIBER_REQUIRED' });
            },
        });

        await assert.rejects(change('STANDARD', 'MONTHLY'), refusedWith('SUBSCRIBER_REQUIRED'));

        assert.deepEqual(calls.immediate, [], 'nothing moved');
        assert.deepEqual(calls.written, []);
        assert.deepEqual(calls.charged, []);
        assert.ok(!calls.audited.includes('CHANGE_PLAN'));
    });

    test('and with a code where a store failed while it was composed', async () => {
        const { calls, change } = theRoute(starter(), { check: storeDown });

        await assert.rejects(
            change('STANDARD', 'MONTHLY'),
            refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'),
        );

        assert.deepEqual(calls.immediate, []);
        assert.deepEqual(calls.ended, [], 'the lock was never taken');
    });
});

describe('a plan change made at once, whose contract cannot be written with it', () => {
    for (const cycle of ['MONTHLY', 'YEARLY']) {
        test(`rolls back and is refused with a code where the store failed: ${cycle}`, async () => {
            const { calls, change } = theRoute(starter(), { freeze: storeDown });

            await assert.rejects(change('STANDARD', cycle), (error) => {
                assert.equal(error.getStatus(), 503);
                assert.equal(error.getResponse().code, 'PLAN_CHANGE_CONTRACT_NOT_WRITTEN');
                assert.doesNotMatch(JSON.stringify(error.getResponse()), /connection reset/);
                return true;
            });

            assert.equal(calls.immediate.length, 1, 'nothing writes the subscription back');
            assert.equal(calls.onTx[0], calls.changedOnTx[0]);
            assert.deepEqual(calls.ended, ['rolled back']);
            assert.ok(
                !calls.audited.includes('CHANGE_PLAN'),
                'nothing recorded that did not happen',
            );
        });
    }

    test('charges nothing from a contract that was not written', async () => {
        const { calls, change } = theRoute(starter(), { freeze: storeDown });

        await assert.rejects(change('STANDARD', 'MONTHLY'));

        assert.deepEqual(calls.charged, []);
    });

    // @requirement SC-CHG-011 — A decision taken against one state is not written into another
    test('is told to look again where what the contract was composed from moved', async () => {
        const { calls, change } = theRoute(starter(), { freeze: async () => false });

        await assert.rejects(change('STANDARD', 'MONTHLY'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(calls.ended, ['rolled back']);
        assert.deepEqual(calls.charged, []);
        assert.ok(!calls.audited.includes('CHANGE_PLAN'));
    });

    test('is refused with the contract’s own code where it refused as it was written', async () => {
        const { calls, change } = theRoute(starter(), {
            freeze: async () => {
                throw new ConflictException({
                    code: CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_CHANGED,
                });
            },
        });

        await assert.rejects(
            change('STANDARD', 'MONTHLY'),
            refusedWith('SUBSCRIPTION_CONTRACT_CHANGED'),
        );

        assert.deepEqual(calls.ended, ['rolled back']);
    });
});

describe('a plan change made at once in a trial', () => {
    test('ends in no contract: the party alone is asked, and none is composed', async () => {
        const end = new Date(Date.now() + 10 * DAY_MS);
        const { calls, change } = theRoute(starter({ status: 'TRIAL', trialEndsAt: end }), {
            freeze: storeDown,
        });

        await change('STANDARD', 'MONTHLY');

        assert.deepEqual(calls.party, [['t1', null]]);
        assert.deepEqual(calls.composed, [], 'its contract is composed when it converts');
        assert.deepEqual(calls.written, []);
        assert.equal(calls.immediate.length, 1);
    });

    test('and the party cannot be asked for: refused with its code, and nothing is written', async () => {
        const end = new Date(Date.now() + 10 * DAY_MS);
        const { calls, change } = theRoute(starter({ status: 'TRIAL', trialEndsAt: end }), {
            check: storeDown,
        });

        await assert.rejects(change('STANDARD', 'MONTHLY'), (error) => {
            assert.equal(error.getStatus(), 503);
            return refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN')(error);
        });

        assert.deepEqual(calls.immediate, []);
        assert.deepEqual(calls.written, []);
    });
});

describe('a plan change scheduled for the end of the period', () => {
    test('is refused with a code where the party of its contract cannot be asked for, and not scheduled', async () => {
        const { calls, change } = theRoute(starter({ plan: 'STANDARD' }), { check: storeDown });

        await assert.rejects(
            change('STARTER', 'MONTHLY'),
            refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'),
        );

        assert.equal(calls.party.length, 1);
        assert.deepEqual(calls.composed, [], 'premise: it waits for the end of the period');
        assert.deepEqual(calls.scheduled, []);
    });
});

/**
 * The switch to version 2 of STANDARD over tenant t1, its ports recorded: one
 * that gives more, unless `offered` names its quotas. `freeze` is what writing
 * its contract does, `check` what asking for it does.
 */
function aSwitch({ freeze, check, offered = { users: 5, vehicles: 150 } } = {}) {
    const contractFreeze = freezeOfAChange({ check, write: freeze });
    const transactions = transactionsRecorded();
    const calls = {
        ...contractFreeze.calls,
        immediate: [],
        changedOnTx: [],
        charged: [],
        audited: [],
        ended: transactions.ended,
    };
    const sub = subscription();
    const subscriptions = { findForTenant: async (id) => (id === 't1' ? sub : null) };
    const offers = new VersionOfferService(
        subscriptions,
        repositoryWith([BOUND], V2({ quotas: offered })),
    );
    const write = {
        changePlanImmediate: async (tenantId, input, tx) => {
            calls.immediate.push(input);
            calls.changedOnTx.push(tx);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
    };
    const service = new VersionSwitchService(
        offers,
        subscriptions,
        { snapshot: async () => ({}) },
        write,
        {
            ...NAMES_AS_WRITTEN,
            invalidateTenant() {},
            computeLimitsAfter: async () => ({ plan: 'STANDARD', quotas: offered }),
        },
        contractFreeze.port,
        {
            recordDueCharges: async (tenantId) => calls.charged.push(tenantId),
            recordChargesOfAddOnsBefore: async () => [],
            recordWaitedOn: async () => [],
        },
        null,
        null,
        bookingLockOver({ subscriptionUsage: subscriptions, transactions }),
        new AddOnsBesideAChangeService(),
    );
    const routes = tenantBillingRoutes({
        versionSwitches: service,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        auditService: { log: async (entry) => calls.audited.push(entry) },
    });
    const accept = () =>
        routes.acceptVersionOffer(
            { user: { tenantId: 't1', sub: 'u1' }, headers: {} },
            { planVersionId: 'pv-2' },
        );
    return { calls, take: () => service.take('t1', 'pv-2', NOW), accept };
}

describe('a switch to a newer version made at once', () => {
    test('is composed at the version offered, and written with the switch on one transaction', async () => {
        const { calls, take } = aSwitch();

        await take();

        const [, asked] = calls.composed[0];
        assert.deepEqual([asked.plan, asked.planVersionId], ['STANDARD', 'pv-2']);
        assert.equal(calls.immediate.length, 1);
        assert.equal(calls.onTx[0], calls.changedOnTx[0]);
        assert.deepEqual(calls.ended, ['committed']);
        assert.deepEqual(calls.charged, ['t1']);
    });

    test('is recorded by the route as the switch it made', async () => {
        const { calls, accept } = aSwitch();

        await accept();

        assert.deepEqual(
            calls.audited.map(({ action, changes }) => [action, changes.toPlanVersionId]),
            [['SWITCH_PLAN_VERSION', 'pv-2']],
        );
    });

    for (const [why, freeze, code] of [
        ['the store failed on its contract', storeDown, 'PLAN_CHANGE_CONTRACT_NOT_WRITTEN'],
        ['its contract moved', async () => false, 'SUBSCRIPTION_CHANGED'],
    ]) {
        test(`rolls back, and nothing is charged or recorded, where ${why}`, async () => {
            const { calls, accept } = aSwitch({ freeze });

            await assert.rejects(accept(), refusedWith(code));

            assert.equal(calls.immediate.length, 1, 'nothing writes the version back');
            assert.deepEqual(calls.ended, ['rolled back']);
            assert.deepEqual(calls.charged, []);
            assert.deepEqual(calls.audited, []);
        });
    }

    test('is refused with a code too where it waits for the end of the term and the party cannot be asked for', async () => {
        const { calls, accept } = aSwitch({
            check: storeDown,
            offered: { users: 1, vehicles: 1 },
        });

        await assert.rejects(accept(), refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'));

        assert.equal(calls.party.length, 1);
        assert.deepEqual(calls.composed, [], 'premise: it waits for the end of the term');
        assert.deepEqual(calls.immediate, []);
        assert.deepEqual(calls.audited, []);
    });
});

describe('the contract a change made at once is checked against', () => {
    const MONTHLY_ONLY = { ...STARTER, yearlyNet: null };
    const catalog = { ...CATALOG, plans: [MONTHLY_ONLY, STANDARD] };

    function freezeService({ plans } = {}) {
        const calls = { asked: [], written: [] };
        const contractsWritten = {
            async assertPartyFor(...args) {
                calls.asked.push(args);
            },
            async writeSuccessor(...args) {
                calls.written.push(args);
                return { id: 'c' };
            },
            async findActiveByTenantId() {
                return null;
            },
        };
        const service = new SubscriptionContractFreezeService(
            givenPlanCatalogSource(catalog),
            {
                ...NAMES_AS_WRITTEN,
                invalidateTenant() {},
                async computeContractLimits() {
                    return {
                        limits: { plan: 'STARTER', quotas: {}, features: new Set() },
                        leftOutBundleVersionIds: [],
                    };
                },
                async computeLimitsAfter() {
                    return { plan: 'STARTER', quotas: {}, features: new Set() };
                },
            },
            contractsWritten,
            {
                // Bound today: STANDARD, the plan being left.
                findBoundPlanVersion: async () => boundPlanVersion(STANDARD, 'pv-standard'),
                loadBookedBundles: async () => ({ lineItems: [], bundleVersionIds: [] }),
            },
            discountsFromTheContract(contractsWritten),
            undefined,
            null,
            null,
            null,
            plans,
        );
        return { calls, service };
    }

    const yearlyFromToday = { effectiveFrom: new Date(), cycle: 'YEARLY', endsAt: null };
    const monthlyFromToday = { ...yearlyFromToday, cycle: 'MONTHLY' };
    const starterVersion = {
        findVersionById: async () => boundPlanVersion(MONTHLY_ONLY, 'pv-starter'),
    };

    test('is composed at the version the change binds, not the one bound now', async () => {
        const { service } = freezeService({ plans: starterVersion });

        await assert.rejects(
            service.assertContractFor(
                't1',
                { plan: 'STARTER', planVersionId: 'pv-starter' },
                yearlyFromToday,
            ),
            (error) => error.response?.code === 'PLAN_NOT_SOLD_IN_CYCLE',
        );
    });

    test('and is written nowhere where it holds', async () => {
        const { calls, service } = freezeService({ plans: starterVersion });

        await service.assertContractFor(
            't1',
            { plan: 'STARTER', planVersionId: 'pv-starter' },
            monthlyFromToday,
        );

        assert.equal(calls.asked.length, 1, 'the party was asked of it');
        assert.deepEqual(calls.written, []);
    });

    test('asks the party alone where no repository reads the version', async () => {
        const { calls, service } = freezeService({ plans: null });

        await service.assertContractFor(
            't1',
            { plan: 'STARTER', planVersionId: 'pv-starter' },
            yearlyFromToday,
        );

        assert.deepEqual(calls.asked, [['t1', yearlyFromToday]]);
    });
});
