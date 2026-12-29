// A tenant whose first contract is refused because a running add-on is covered
// clears the refusal by cancelling that add-on, even where a minimum term keeps
// the booking running for months.
//
// The booking can exist without a contract: a trial writes none, and an
// application may write a booking itself. The contract that ends the trial
// would add the add-on, and the plan holds every feature of it. A cancelled
// booking keeps its line until its effective date, so the freeze has to let it
// through, or the tenant could not reach a contract before that date and nobody
// could end the booking sooner.
//
// Runs through the real freeze and the real entitlement service over one set
// of bookings, in the order the tenant meets them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { givenPlanCatalogSource } from '../dist/billing/index.js';
import { EntitlementService } from '../dist/entitlement/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import {
    FakePlanVersionRepository,
    FakeSubscriptionContractRepository,
    FakeSubscriptionRepository,
    FakeTransactionRunner,
} from '../dist/testing/index.js';
import { aContractFreeze } from './helpers/a-contract-freeze.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';

const BUSINESS = {
    id: 'BUSINESS',
    name: 'Business',
    marketed: true,
    monthlyNet: 99,
    yearlyNet: 990,
    quotas: { users: 10 },
    features: ['CORE', 'DMS', 'CALENDAR'],
};
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Demo App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [BUSINESS],
};
const ALLROUND = { bundleKey: 'ALLROUND', features: ['DMS', 'CALENDAR'], quotas: {} };
const PARTIES = {
    subscriberId: 'subscriber-t1',
    subscriber: { customerNumber: '10001', legalName: 'Tenant One GmbH' },
    issuer: null,
};

const TRIAL_ENDS = new Date('2026-12-15T00:00:00.000Z');
const TERM_ENDS = new Date('2027-06-01T00:00:00.000Z');
const AFTER_THE_TERM = new Date('2027-06-15T00:00:00.000Z');

/** A tenant in a trial on BUSINESS, with a booking of ALLROUND and no contract. */
function tenantInATrial() {
    const booking = { id: 'sb-1', bundleVersionId: 'bv-allround', canceledEffectiveAt: null };
    const clock = { today: TRIAL_ENDS };
    const subscriptions = new FakeSubscriptionRepository();
    const planVersions = new FakePlanVersionRepository();
    const contracts = new FakeSubscriptionContractRepository();
    const planVersion = {
        planId: 'BUSINESS',
        quotas: BUSINESS.quotas,
        features: BUSINESS.features,
    };
    planVersions.set(planVersion);
    subscriptions.set({
        id: 'sub-1',
        tenantId: 't1',
        plan: 'BUSINESS',
        status: 'TRIAL',
        isPilot: false,
        trialEntitlementPlan: null,
        pendingPlan: null,
        pendingEffectiveAt: null,
        customLimits: null,
        planVersionId: 'pv-business',
        planVersion,
        canceledAt: null,
        canceledEffectiveAt: null,
    });
    const running = (at) =>
        booking.canceledEffectiveAt === null || booking.canceledEffectiveAt > at ? [booking] : [];

    const entitlements = new EntitlementService(
        givenPlanCatalogSource(CATALOG),
        subscriptions,
        planVersions,
        new FakeTransactionRunner(),
        null,
        { listActiveBySubscription: async (_subscriptionId, asOf) => running(asOf) },
        { findVersionById: async () => ALLROUND },
        contracts,
    );
    // The source bills every booking that has not ended on the day it is
    // asked, a cancelled one included.
    const contractService = new SubscriptionContractService(contracts, {
        requireForTenant: async () => ({ id: PARTIES.subscriberId }),
        contractPartyFor: async () => ({ parties: PARTIES, origin: null }),
    });
    const freeze = aContractFreeze({
        catalogs: givenPlanCatalogSource(CATALOG),
        entitlements,
        contracts: contractService,
        source: {
            findBoundPlanVersion: async () => boundPlanVersion(BUSINESS, 'pv-business'),
            loadBookedBundles: async () => {
                const lines = running(clock.today).map((b) => ({
                    kind: 'bundle',
                    sourceKey: ALLROUND.bundleKey,
                    sourceVersionId: b.bundleVersionId,
                    titleSnapshot: 'Premium Allround',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 10,
                    billingCycle: 'monthly',
                    minimumTermUntil: TERM_ENDS,
                    featuresSnapshot: ALLROUND.features,
                    quotaEffectsSnapshot: ALLROUND.quotas,
                    metadata: null,
                }));
                return { lineItems: lines, bundleVersionIds: lines.map((l) => l.sourceVersionId) };
            },
        },
        discounts: discountsFromTheContract(contractService),
        subscriptionOf: (tenantId) => subscriptions.findByTenantId(tenantId),
    });
    return {
        clock,
        contracts,
        cancelAtTheEndOfItsTerm() {
            booking.canceledEffectiveAt = TERM_ENDS;
        },
        /** The contract the application writes when the trial ends. */
        firstContract() {
            return freeze.freezeOnPlanChange('t1', 'BUSINESS', 'MONTHLY', clock.today, null);
        },
    };
}

/** The add-on lines of the contract in force at `at`. */
async function addOnLinesAt(contracts, at) {
    const contract = await contracts.findActiveByTenantId('t1', at);
    return contract.lineItems.filter((line) => line.kind === 'bundle');
}

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
test('the first contract is refused while the covered add-on runs uncancelled', async () => {
    const t = tenantInATrial();

    await assert.rejects(t.firstContract(), (error) => {
        assert.equal(error.getResponse().code, 'BUNDLE_ALREADY_COVERED');
        assert.deepEqual(error.getResponse().params, {
            bundleName: 'Premium Allround',
            coveredBy: 'Business',
        });
        return true;
    });
    assert.equal(await t.contracts.findActiveByTenantId('t1', TRIAL_ENDS), null);
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
test('cancelled, the add-on lets the first contract through, billed until the end of its term', async () => {
    const t = tenantInATrial();
    await assert.rejects(t.firstContract());

    t.cancelAtTheEndOfItsTerm();
    await t.firstContract();

    const lines = await addOnLinesAt(t.contracts, TRIAL_ENDS);
    assert.deepEqual(
        lines.map((line) => line.sourceVersionId),
        ['bv-allround'],
    );
    const contract = await t.contracts.findActiveByTenantId('t1', TRIAL_ENDS);
    assert.deepEqual(contract.entitlementSnapshot.leftOutBundleVersionIds, ['bv-allround']);
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
test('once the cancellation has landed, a contract written then has no line of it', async () => {
    const t = tenantInATrial();
    t.cancelAtTheEndOfItsTerm();
    t.clock.today = AFTER_THE_TERM;

    await t.firstContract();

    assert.deepEqual(await addOnLinesAt(t.contracts, AFTER_THE_TERM), []);
});
