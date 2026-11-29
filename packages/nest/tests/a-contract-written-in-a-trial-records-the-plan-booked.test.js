// A contract records what was booked, also where it is written during a trial.
// The trial is a grant while it runs, not part of what the tenant agreed to.
//
// The tenant books plan B (5 users, 100 vehicles, 100 GB) and starts a trial
// whose entitlement plan is A (3 users, 50 vehicles, 25 GB); the application
// concludes the contract at sign-up, priced and measured as B. Every case runs
// through the real add-on route, refresh, freeze, contract and entitlement
// services over in-memory stores, against the clock the routes read.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { AdminAuditService } from '../dist/admin/index.js';
import {
    ContractRefreshService,
    SubscriptionContractFreezeService,
    buildTenantSubscriptionBundlesController,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { EntitlementService } from '../dist/entitlement/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import {
    FakePlanVersionRepository,
    FakeSubscriptionContractRepository,
    FakeSubscriptionRepository,
    FakeTransactionRunner,
} from '../dist/testing/index.js';
import { partiesNamed } from './helpers/contract-parties.js';
import { boundPlanVersion, usageRecord } from './helpers/subscription-fixtures.js';

const DAY = 86_400_000;
const SIGNED_UP = new Date(Date.now() - 10 * DAY);
const TRIAL_ENDS = new Date(Date.now() + 20 * DAY);

const REQ = { user: { tenantId: 't1' } };
const OPERATOR = { userId: 'user-ops', email: 'ops@example.com', source: 'cli', context: 'host' };

/** The trial's entitlement plan. */
const A = plan('A', 29, { users: 3, vehicles: 50, storageGb: 25 }, ['CORE']);
/** The plan booked. */
const B = plan('B', 99, { users: 5, vehicles: 100, storageGb: 100 }, ['CORE', 'REPORTS']);
/** The plan the tenant may move to while the trial runs. */
const C = plan('C', 199, { users: 10, vehicles: 200, storageGb: 500 }, ['CORE', 'REPORTS', 'API']);

/** Two more users. */
const TEAM = { bundleKey: 'TEAM', features: ['TEAM'], quotas: { users: 2 } };

function plan(id, monthlyNet, quotas, features) {
    return {
        id,
        name: `Plan ${id}`,
        tagline: '',
        marketed: true,
        monthlyNet,
        yearlyNet: monthlyNet * 10,
        quotas,
        features,
    };
}

/** What a contract measured as B records, written out rather than computed. */
const AS_BOOKED = { plan: 'B', quotas: { users: 5, vehicles: 100, storageGb: 100 } };

/**
 * The tenant in its trial on B, with the contract the application concluded at
 * sign-up: composed the way a plan change composes one, and recording what the
 * tenant booked, as an offer concluded at sign-up records it. `concluded:
 * false` leaves it out, as the platform does, which freezes a trial's contract
 * when it converts.
 */
async function signedUpInATrial({ concluded = true } = {}) {
    // Copies, so that an edit a case makes in place stays in that case.
    const plans = Object.fromEntries(
        [A, B, C].map((each) => [
            each.id,
            { ...each, quotas: { ...each.quotas }, features: [...each.features] },
        ]),
    );
    const catalog = {
        schemaVersion: 1,
        app: { name: 'Demo App' },
        currency: 'EUR',
        vatRate: 19,
        plans: Object.values(plans),
    };
    const catalogs = givenPlanCatalogSource(catalog);
    const bookings = [];
    const subscription = {
        id: 'sub-1',
        tenantId: 't1',
        plan: 'B',
        status: 'TRIAL',
        isPilot: false,
        trialEntitlementPlan: 'A',
        pendingPlan: null,
        pendingEffectiveAt: null,
        customLimits: null,
        planVersionId: 'pv-b',
        planVersion: { planId: 'B', quotas: plans.B.quotas, features: plans.B.features },
        canceledAt: null,
        canceledEffectiveAt: null,
    };
    const subscriptions = new FakeSubscriptionRepository();
    subscriptions.set(subscription);
    const planVersions = new FakePlanVersionRepository();
    for (const each of Object.values(plans)) {
        planVersions.set({ planId: each.id, quotas: each.quotas, features: each.features });
    }
    const repo = new FakeSubscriptionContractRepository();
    const contracts = new SubscriptionContractService(repo, {
        requireForTenant: async () => ({ id: 'subscriber-t1' }),
        contractPartyFor: async () => ({
            parties: partiesNamed('Autohaus Schmidt GmbH'),
            origin: null,
        }),
    });
    const entitlements = new EntitlementService(
        catalogs,
        subscriptions,
        planVersions,
        new FakeTransactionRunner(),
        null,
        {
            listActiveBySubscription: async (_subscriptionId, asOf) =>
                bookings.filter(
                    (b) => b.canceledEffectiveAt === null || b.canceledEffectiveAt > asOf,
                ),
        },
        { findVersionById: async (id) => (id === 'bv-team' ? TEAM : null) },
        repo,
    );
    const freeze = new SubscriptionContractFreezeService(catalogs, entitlements, contracts, {
        findBoundPlanVersion: async () =>
            boundPlanVersion(plans[subscription.plan], subscription.planVersionId),
        // Every booking that has not ended is billed, a cancelled one included.
        loadBookedBundles: async () => ({
            lineItems: bookings.map((b) => ({
                kind: 'bundle',
                sourceKey: 'TEAM',
                sourceVersionId: b.bundleVersionId,
                titleSnapshot: 'Team',
                descriptionSnapshot: null,
                quantity: 1,
                unit: null,
                priceNet: 10,
                billingCycle: 'monthly',
                minimumTermUntil: null,
                featuresSnapshot: TEAM.features,
                quotaEffectsSnapshot: TEAM.quotas,
                metadata: null,
            })),
            bundleVersionIds: bookings.map((b) => b.bundleVersionId),
        }),
    });
    /** The subscription as the tenant routes read it. */
    const usage = () =>
        usageRecord({
            id: subscription.id,
            plan: subscription.plan,
            billingCycle: 'MONTHLY',
            status: subscription.status,
            trialEndsAt: TRIAL_ENDS,
            startedAt: SIGNED_UP,
            currentPeriodStart: null,
            planVersion: { id: subscription.planVersionId, planId: subscription.plan },
        });
    const Routes = buildTenantSubscriptionBundlesController();
    const routes = new Routes(
        {
            addBundleToSubscription: async (input) => {
                bookings.push({
                    id: 'sb-team',
                    bundleVersionId: input.bundleVersionId,
                    canceledEffectiveAt: null,
                });
                return { id: 'sb-team', ...input };
            },
            cancelBundleFromSubscription: async (input) => {
                bookings[0].canceledEffectiveAt = TRIAL_ENDS;
                return { id: input.subscriptionBundleId, canceledAt: new Date() };
            },
        },
        {},
        { findForTenant: async () => usage() },
        (req) => req.user?.tenantId ?? null,
        freeze,
        null,
        { of: async () => [] },
    );
    const refresh = new ContractRefreshService(
        contracts,
        entitlements,
        { findForTenant: async () => usage() },
        catalogs,
        freeze,
        null,
        null,
        new AdminAuditService({ write: async () => {} }),
    );

    const signUpContract = concluded
        ? await contracts.create({
              ...(await freeze.composeOnPlanChange('t1', 'B', 'MONTHLY', SIGNED_UP, null)),
              entitlementSnapshot: { ...AS_BOOKED, features: ['CORE', 'REPORTS'] },
          })
        : null;

    return {
        plans,
        subscription,
        repo,
        refresh,
        signUpContract,
        /** The application converts the trial, as it decides to. */
        convert() {
            subscription.status = 'ACTIVE';
        },
        /** An immediate plan change in the trial, as the write port leaves it: no contract. */
        moveTo(planId) {
            const target = plans[planId];
            Object.assign(subscription, {
                plan: planId,
                planVersionId: `pv-${planId.toLowerCase()}`,
                planVersion: { planId, quotas: target.quotas, features: target.features },
            });
        },
        bookAddOn: () => routes.add(REQ, { bundleVersionId: 'bv-team' }),
        cancelAddOn: () => routes.cancel(REQ, 'sb-team', {}),
        contractInForce: () => repo.findActiveByTenantId('t1', new Date()),
        /** What the tenant is granted at `at`, uncached. */
        grants(at = new Date()) {
            entitlements.invalidateTenant('t1');
            return entitlements.computeLimits('t1', at);
        },
    };
}

/** The part of a contract's snapshot that says what it measures. */
function measuredAs(contract) {
    const { plan: planId, quotas } = contract.entitlementSnapshot;
    return { plan: planId, quotas };
}

// @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
describe('an add-on booked during the trial', () => {
    test('re-freezes the contract with the booked plan’s quotas and the add-on’s', async () => {
        const t = await signedUpInATrial();

        await t.bookAddOn();

        const successor = await t.contractInForce();
        assert.notEqual(successor.id, t.signUpContract.id, 'the booking wrote a successor');
        assert.deepEqual(measuredAs(successor), {
            plan: 'B',
            quotas: { users: 7, vehicles: 100, storageGb: 100 },
        });
    });

    test('after a plan change in the trial, re-freezes it with the plan moved to', async () => {
        const t = await signedUpInATrial();
        t.moveTo('C');

        await t.bookAddOn();

        assert.deepEqual(measuredAs(await t.contractInForce()), {
            plan: 'C',
            quotas: { users: 12, vehicles: 200, storageGb: 500 },
        });
    });
});

// @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
describe('an add-on cancelled during the trial', () => {
    test('re-freezes the contract with the booked plan’s quotas, the add-on left out', async () => {
        const t = await signedUpInATrial();
        await t.bookAddOn();

        await t.cancelAddOn();

        const successor = await t.contractInForce();
        assert.deepEqual(measuredAs(successor), AS_BOOKED);
        assert.deepEqual(successor.entitlementSnapshot.leftOutBundleVersionIds, ['bv-team']);
    });
});

describe('a full re-freeze during the trial', () => {
    // @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
    test('proposes no change to what the contract measures', async () => {
        const t = await signedUpInATrial();

        const [preview] = await t.refresh.preview({}, 'full', new Date());

        assert.deepEqual(preview.quotas, []);
        assert.equal(preview.changes, false);
    });

    // @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
    test('applied, leaves the contract as it was concluded', async () => {
        const t = await signedUpInATrial();

        const [outcome] = await t.refresh.apply({}, 'full', OPERATOR, new Date());

        assert.equal(outcome.successorId, null);
        assert.equal((await t.contractInForce()).id, t.signUpContract.id);
    });

    // @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
    test('applied where a feature was added to the version, the successor is measured as booked', async () => {
        const t = await signedUpInATrial();
        t.plans.B.features.push('EXPORT');

        const [outcome] = await t.refresh.apply({}, 'full', OPERATOR, new Date());

        const successor = await t.contractInForce();
        assert.equal(successor.id, outcome.successorId);
        assert.deepEqual(measuredAs(successor), AS_BOOKED);
        assert.ok(successor.entitlementSnapshot.features.includes('EXPORT'));
    });

    // @requirement SC-ENTL-023 — An operator carries a changed vocabulary into running contracts, seeing it first
    test('a price edited into the version in place is still refused, and nothing written', async () => {
        const t = await signedUpInATrial();
        t.plans.B.monthlyNet = 109;

        const [outcome] = await t.refresh.apply({}, 'full', OPERATOR, new Date());

        assert.deepEqual(outcome.refusal, { code: 'MONEY_WOULD_CHANGE' });
        assert.equal((await t.contractInForce()).id, t.signUpContract.id);
    });
});

// @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
describe('the end of the trial', () => {
    test('a contract written in the trial is the one a re-freeze after it composes', async () => {
        const t = await signedUpInATrial();
        await t.bookAddOn();
        t.convert();

        const [preview] = await t.refresh.preview({}, 'full', new Date());

        assert.deepEqual(preview.quotas, []);
        assert.equal(preview.changes, false);
    });

    test('after it, the tenant is granted what its contract prices', async () => {
        const t = await signedUpInATrial();
        await t.bookAddOn();
        t.convert();

        const granted = await t.grants();

        assert.deepEqual(granted.quotas, { users: 7, vehicles: 100, storageGb: 100 });
    });
});

// @requirement SC-SPEC-005 — A trial grants the trial's entitlements, not the booked plan's
describe('a trial with no contract in force', () => {
    test('grants the trial plan’s entitlements', async () => {
        const t = await signedUpInATrial({ concluded: false });

        const granted = await t.grants();

        assert.equal(granted.plan, 'A');
        assert.deepEqual(granted.quotas, { users: 3, vehicles: 50, storageGb: 25 });
    });
});
