// An add-on a scheduled change will include runs until the change is made.
// Scheduling cancels nothing, so where the change does not take effect on its
// day — its contract refused, so it stays due for the next run (`SC-CHG-037`)
// — the tenant keeps the add-on's features, even where a contract was written
// again in between and left out every booking with a cancellation. Once a run
// makes the change, late as it may be, the add-on ends on the day the change
// was scheduled for, and the plan it moved to grants its features from then.
// What a late run credits of a period already charged is proved with the
// account (`a-scheduled-change-ends-what-it-includes-when-it-takes-effect`).
//
// Every case runs through the real freeze, the real entitlement service and
// the real run: STANDARD (CORE) with DMS and Team booked, a change to BUSINESS
// (CORE, DMS) scheduled for 1 November 2027, Team cancelled in between.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { UnprocessableEntityException } from '@nestjs/common';
import 'reflect-metadata';

import {
    AddOnsBesideAChangeService,
    CoveredAddOnEndService,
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
import { aContractFreeze } from './helpers/a-contract-freeze.js';
import { PARTIES } from './helpers/charge-journal.js';
import { addOn, bookingStore, transactionsOver } from './helpers/covered-add-ons.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';
import { discountsOverAccount } from './helpers/discounts-as-charged.js';

const plan = (id, name, features) => ({
    id,
    name,
    tagline: '',
    marketed: true,
    monthlyNet: 49,
    yearlyNet: 490,
    quotas: {},
    features,
});
const PLANS = {
    STANDARD: plan('STANDARD', 'Standard', ['CORE']),
    BUSINESS: plan('BUSINESS', 'Business', ['CORE', 'DMS']),
};
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Demo App' },
    currency: 'EUR',
    vatRate: 19,
    plans: Object.values(PLANS),
};
const VERSIONS = {
    'bv-dms': addOn('bv-dms', 'DMS', ['DMS'], 10),
    'bv-team': addOn('bv-team', 'Team', ['TEAM'], 10),
};

const BOOKED = new Date('2026-11-01T00:00:00.000Z');
const SCHEDULED = new Date('2026-11-16T00:00:00.000Z');
const TEAM_CANCELLED = new Date('2027-03-01T00:00:00.000Z');
const TERM_END = new Date('2027-11-01T00:00:00.000Z');
const DAY_AFTER = new Date('2027-11-02T00:00:00.000Z');
const LATE = new Date('2027-11-03T04:20:00.000Z');

/** The tenant on STANDARD with DMS and Team booked, each written into a contract. */
async function aTenant() {
    const account = { bookings: [] };
    const subscriptions = new FakeSubscriptionRepository();
    const planVersions = new FakePlanVersionRepository();
    const contracts = new FakeSubscriptionContractRepository();
    const versionOf = (key) => ({
        id: `pv-${key.toLowerCase()}`,
        planId: key,
        quotas: {},
        features: PLANS[key].features,
    });
    planVersions.set(versionOf('STANDARD'));
    planVersions.set(versionOf('BUSINESS'));
    const subscription = {
        id: 'sub-1',
        tenantId: 't1',
        plan: 'STANDARD',
        billingCycle: 'YEARLY',
        status: 'ACTIVE',
        isPilot: false,
        trialEntitlementPlan: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        pendingChangeVersionId: null,
        customLimits: null,
        planVersionId: 'pv-standard',
        planVersion: versionOf('STANDARD'),
        currentPeriodStart: BOOKED,
        currentPeriodEnd: TERM_END,
        canceledAt: null,
        canceledEffectiveAt: null,
    };
    subscriptions.set(subscription);
    const store = bookingStore(account);

    const entitlements = new EntitlementService(
        givenPlanCatalogSource(CATALOG),
        subscriptions,
        planVersions,
        new FakeTransactionRunner(),
        null,
        store,
        { findVersionById: async (id) => VERSIONS[id] ?? null },
        contracts,
    );
    const versionsSold = Object.values(PLANS).map((sold) =>
        boundPlanVersion(sold, `pv-${sold.id.toLowerCase()}`),
    );
    const contractService = new SubscriptionContractService(contracts, {
        requireForTenant: async () => ({ id: PARTIES.subscriberId }),
        contractPartyFor: async () => ({ parties: PARTIES, origin: null }),
    });
    const freeze = aContractFreeze({
        catalogs: givenPlanCatalogSource(CATALOG),
        entitlements,
        contracts: contractService,
        source: {
            findBoundPlanVersion: async () =>
                boundPlanVersion(PLANS[subscription.plan], subscription.planVersionId),
            // Every booking is billed, a cancelled one included, the way both
            // applications built on the platform do.
            loadBookedBundles: async () => ({
                lineItems: account.bookings.map((b) => ({
                    kind: 'bundle',
                    sourceKey: VERSIONS[b.bundleVersionId].bundleKey,
                    sourceVersionId: b.bundleVersionId,
                    titleSnapshot: VERSIONS[b.bundleVersionId].label,
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 10,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    featuresSnapshot: VERSIONS[b.bundleVersionId].features,
                    quotaEffectsSnapshot: VERSIONS[b.bundleVersionId].quotas,
                    metadata: null,
                })),
                bundleVersionIds: account.bookings.map((b) => b.bundleVersionId),
            }),
        },
        discounts: discountsOverAccount(contractService, account),
        subscriptions: { findForTenant: async () => ({ ...subscription }) },
        plans: {
            findVersionById: async (id) =>
                versionsSold.find((version) => version.id === id) ?? null,
            findActivePlanVersion: async (key) =>
                versionsSold.find((version) => version.planId === key) ?? null,
        },
        bookings: store,
        addOnVersions: { findVersionById: async (id) => VERSIONS[id] ?? null },
        subscriptionOf: (tenantId) => subscriptions.findByTenantId(tenantId),
    });
    /** A contract written again with the plan as it is, as a booking's change writes it. */
    const refreeze = (at) => freeze.freezeOnPlanChange('t1', 'STANDARD', 'YEARLY', at, null);

    for (const id of ['bv-dms', 'bv-team']) {
        account.bookings.push({
            id: `sb-${id}`,
            subscriptionId: 'sub-1',
            bundleVersionId: id,
            billingCycle: 'MONTHLY',
            startedAt: BOOKED,
            canceledAt: null,
            canceledEffectiveAt: null,
        });
    }
    await refreeze(BOOKED);

    // The write the run makes the change with.
    const writes = {
        async changePlanImmediate(_tenantId, input) {
            Object.assign(subscription, {
                plan: input.planId,
                billingCycle: input.cycle,
                planVersionId: `pv-${input.planId.toLowerCase()}`,
                planVersion: versionOf(input.planId),
                pendingPlan: null,
                pendingBillingCycle: null,
                pendingEffectiveAt: null,
                pendingChangeVersionId: null,
            });
            subscriptions.set(subscription);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
    };
    let refusals = 0;
    const transactions = transactionsOver(account);
    const run = scheduledChangeRun({
        query: {
            findDuePendingPlanChanges: async (now) =>
                subscription.pendingPlan && subscription.pendingEffectiveAt <= now
                    ? [
                          {
                              tenantId: 't1',
                              pendingPlan: subscription.pendingPlan,
                              pendingBillingCycle: subscription.pendingBillingCycle,
                              pendingChangeVersionId: null,
                              pendingEffectiveAt: subscription.pendingEffectiveAt,
                              canceledAt: null,
                              canceledEffectiveAt: null,
                          },
                      ]
                    : [],
        },
        writes,
        entitlements,
        contractFreeze: {
            writeContractDue: (...args) => freeze.writeContractDue(...args),
            composeForAChange: async (...args) => {
                if (refusals > 0) {
                    refusals -= 1;
                    throw new UnprocessableEntityException({ code: 'SUBSCRIBER_REQUIRED' });
                }
                return freeze.composeForAChange(...args);
            },
            writeOfAChange: (...args) => freeze.writeOfAChange(...args),
            hasContractInForce: (...args) => freeze.hasContractInForce(...args),
            contractInForceSince: (...args) => freeze.contractInForceSince(...args),
            underContractFrom: (...args) => freeze.underContractFrom(...args),
        },
        usage: { findForTenant: async () => ({ ...subscription }) },
        settings: { timeZone: 'UTC' },
        addOns: new AddOnsBesideAChangeService(
            store,
            { findVersionById: async (id) => VERSIONS[id] ?? null },
            null,
            givenPlanCatalogSource(CATALOG),
            null,
            entitlements,
        ),
        addOnEnds: new CoveredAddOnEndService(store, null),
        transactions,
        bookings: store,
    });

    return {
        dms: () => account.bookings.find((b) => b.bundleVersionId === 'bv-dms'),
        /** The change to BUSINESS is scheduled for the end of the term, as the route writes it. */
        scheduleTheChange() {
            Object.assign(subscription, {
                pendingPlan: 'BUSINESS',
                pendingBillingCycle: 'MONTHLY',
                pendingEffectiveAt: TERM_END,
            });
            subscriptions.set(subscription);
        },
        /** Team is cancelled for the end of its month, and the contract written again. */
        async cancelTeam() {
            Object.assign(
                account.bookings.find((b) => b.bundleVersionId === 'bv-team'),
                { canceledAt: TEAM_CANCELLED, canceledEffectiveAt: new Date('2027-04-01') },
            );
            await refreeze(TEAM_CANCELLED);
        },
        /** The next `times` runs find the change's contract refused. */
        refuseTheContract(times) {
            refusals = times;
        },
        /** Runs the materialization at `now`. */
        run: (now) => run.materializeDuePlanChanges(now),
        plan: () => subscription.plan,
        /** What the tenant may use at `at`, read afresh. */
        async features(at) {
            entitlements.invalidateTenant('t1');
            return [...(await entitlements.computeLimits('t1', at)).features].sort();
        },
    };
}

// @requirement SC-CHG-031 — A change scheduled for later ends the add-ons it includes when it takes effect
describe('an add-on a scheduled change will include, while the change stays due past its day', () => {
    test('keeps its features: scheduling cancelled nothing', async () => {
        const tenant = await aTenant();
        tenant.scheduleTheChange();

        assert.deepEqual(await tenant.features(SCHEDULED), ['CORE', 'DMS', 'TEAM']);
        assert.deepEqual(await tenant.features(DAY_AFTER), ['CORE', 'DMS', 'TEAM']);
        assert.deepEqual([tenant.dms().canceledAt, tenant.dms().canceledEffectiveAt], [null, null]);
    });

    test('keeps its features where the contract was written again in between, and the run refused on the day', async () => {
        const tenant = await aTenant();
        tenant.scheduleTheChange();
        await tenant.cancelTeam();
        tenant.refuseTheContract(1);

        assert.deepEqual(await tenant.run(new Date('2027-11-01T04:20:00.000Z')), { applied: 0 });

        assert.equal(tenant.plan(), 'STANDARD');
        assert.deepEqual(await tenant.features(TEAM_CANCELLED), ['CORE', 'DMS', 'TEAM']);
        assert.deepEqual(await tenant.features(DAY_AFTER), ['CORE', 'DMS']);
    });

    test('ends on the day the change was scheduled for once a later run makes it, with the plan granting its features from then', async () => {
        const tenant = await aTenant();
        tenant.scheduleTheChange();
        await tenant.cancelTeam();

        assert.deepEqual(await tenant.run(LATE), { applied: 1 });

        assert.equal(tenant.plan(), 'BUSINESS');
        assert.deepEqual(
            [tenant.dms().canceledAt, tenant.dms().canceledEffectiveAt],
            [TERM_END, TERM_END],
        );
        assert.deepEqual(await tenant.features(LATE), ['CORE', 'DMS']);
    });
});
