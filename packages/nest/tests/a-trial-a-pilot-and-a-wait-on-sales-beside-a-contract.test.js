// A trial, a pilot and a wait on sales are grants while they hold, not part of
// what the tenant agreed to. While one holds, the plan named for it is granted
// over the contract in force; a contract written meanwhile records the plan
// booked; once it ends, the contract applies.
//
// The tenant books plan B (5 users, 100 vehicles, 100 GB). Its trial grants A
// (3 users, 50 vehicles, 25 GB), a pilot C (10 users, 200 vehicles, 500 GB), and
// a wait on sales A again. The application concludes the contract at sign-up,
// priced and measured as B. Every case runs through the real add-on route,
// refresh, freeze, contract and entitlement services over in-memory stores,
// against the clock the routes read.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { AdminAuditService } from '../dist/admin/index.js';
import {
    ContractRefreshService,
    SubscriptionContractFreezeService,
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
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';
import { subscriptionBundleRoutes } from './helpers/subscription-bundle-routes.js';
import { boundPlanVersion, usageRecord } from './helpers/subscription-fixtures.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const DAY = 86_400_000;
const SIGNED_UP = new Date(Date.now() - 10 * DAY);
const TRIAL_ENDS = new Date(Date.now() + 20 * DAY);

const REQ = { user: { tenantId: 't1' } };
const OPERATOR = { userId: 'user-ops', email: 'ops@example.com', source: 'cli', context: 'host' };

/** What the trial and the wait on sales grant. */
const A = plan('A', 29, { users: 3, vehicles: 50, storageGb: 25 }, ['CORE']);
/** The plan booked. */
const B = plan('B', 99, { users: 5, vehicles: 100, storageGb: 100 }, ['CORE', 'REPORTS']);
/** What the pilot grants, and the plan the tenant may move to while the trial runs. */
const C = plan('C', 199, { users: 10, vehicles: 200, storageGb: 500 }, ['CORE', 'REPORTS', 'API']);

/**
 * The three arrangements: the subscription's fields while one holds, the plan
 * the installation names for it, and the fields once it has ended.
 */
const IN_A_TRIAL = {
    holds: { status: 'TRIAL', trialEntitlementPlan: 'A' },
    config: null,
    ended: { status: 'ACTIVE' },
};
const IN_A_PILOT = {
    holds: { status: 'ACTIVE', isPilot: true },
    config: { pilotEntitlementPlan: 'C' },
    ended: { isPilot: false },
};
const WAITING_ON_SALES = {
    holds: { status: 'PENDING_SALES' },
    config: { pendingSalesEntitlementPlan: 'A' },
    ended: { status: 'ACTIVE' },
};

/** The same three, each naming the plan booked. */
const A_TRIAL_ON_B = { ...IN_A_TRIAL, holds: { status: 'TRIAL', trialEntitlementPlan: 'B' } };
const A_PILOT_ON_B = { ...IN_A_PILOT, config: { pilotEntitlementPlan: 'B' } };
const WAITING_ON_SALES_ON_B = { ...WAITING_ON_SALES, config: { pendingSalesEntitlementPlan: 'B' } };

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
/** The same with the add-on's two users. */
const BOOKED_WITH_TEAM = { plan: 'B', quotas: { users: 7, vehicles: 100, storageGb: 100 } };
const A_GRANTED = { plan: 'A', quotas: { users: 3, vehicles: 50, storageGb: 25 } };
const C_GRANTED = { plan: 'C', quotas: { users: 10, vehicles: 200, storageGb: 500 } };

/**
 * The tenant on B under `arrangement`, a trial unless named, with the contract
 * the application concluded at sign-up: composed the way a plan change composes
 * one, and recording what the tenant booked, as an offer concluded at sign-up
 * records it. `concluded: false` leaves it out, as the platform does, which
 * freezes a trial's contract when it converts.
 */
async function tenantOnB(arrangement = IN_A_TRIAL, { concluded = true } = {}) {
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
    const team = { ...TEAM, features: [...TEAM.features], quotas: { ...TEAM.quotas } };
    /** Whether a booking's line names its version, as the source port asks. */
    const lines = { nameTheVersion: true };
    const bookings = [];
    const subscription = {
        id: 'sub-1',
        tenantId: 't1',
        plan: 'B',
        isPilot: false,
        trialEntitlementPlan: null,
        pendingPlan: null,
        pendingEffectiveAt: null,
        customLimits: null,
        planVersionId: 'pv-b',
        planVersion: { planId: 'B', quotas: plans.B.quotas, features: plans.B.features },
        canceledAt: null,
        canceledEffectiveAt: null,
        ...arrangement.holds,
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
        arrangement.config,
        {
            listActiveBySubscription: async (_subscriptionId, asOf) =>
                bookings.filter(
                    (b) => b.canceledEffectiveAt === null || b.canceledEffectiveAt > asOf,
                ),
        },
        { findVersionById: async (id) => (id === 'bv-team' ? team : null) },
        repo,
    );
    const freeze = new SubscriptionContractFreezeService(
        catalogs,
        entitlements,
        contracts,
        {
            findBoundPlanVersion: async () =>
                boundPlanVersion(plans[subscription.plan], subscription.planVersionId),
            // Every booking that has not ended is billed, a cancelled one included.
            loadBookedBundles: async () => ({
                lineItems: bookings.map((b) => ({
                    kind: 'bundle',
                    sourceKey: 'TEAM',
                    sourceVersionId: lines.nameTheVersion ? b.bundleVersionId : null,
                    titleSnapshot: 'Team',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 10,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    // Copied, as a store reads them: a contract keeps what it recorded.
                    featuresSnapshot: [...team.features],
                    quotaEffectsSnapshot: { ...team.quotas },
                    metadata: null,
                })),
                bundleVersionIds: bookings.map((b) => b.bundleVersionId),
            }),
        },
        discountsFromTheContract(contracts),
    );
    /** The subscription as the tenant routes read it. */
    const usage = () =>
        usageRecord({
            id: subscription.id,
            plan: subscription.plan,
            billingCycle: 'MONTHLY',
            status: subscription.status,
            isPilot: subscription.isPilot,
            trialEndsAt: TRIAL_ENDS,
            startedAt: SIGNED_UP,
            currentPeriodStart: null,
            planVersion: { id: subscription.planVersionId, planId: subscription.plan },
        });
    /** The contracts the routes asked the party about; `null` where a change writes none. */
    const askedAbout = [];
    const routes = subscriptionBundleRoutes({
        service: {
            ...NAMES_AS_WRITTEN,
            featureNeedsOf: async () => null,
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
            reactivateBundle: async (input) => {
                bookings[0].canceledEffectiveAt = null;
                return { id: input.subscriptionBundleId, canceledAt: null };
            },
        },
        previewService: {},
        subscriptionUsage: { findForTenant: async () => usage() },
        tenantIdResolver: (req) => req.user?.tenantId ?? null,
        // The real freeze, recording what the routes ask the party about.
        contractFreeze: {
            writeContractDue: (...args) => freeze.writeContractDue(...args),
            assertPartyFor: (tenantId, intended) => {
                askedAbout.push(intended);
                return freeze.assertPartyFor(tenantId, intended);
            },
            hasContractInForce: (tenantId, at) => freeze.hasContractInForce(tenantId, at),
            freezeOnPlanChange: (...args) => freeze.freezeOnPlanChange(...args),
        },
        plansAhead: { of: async () => [] },
    });
    const refresh = new ContractRefreshService(
        contracts,
        entitlements,
        { findForTenant: async () => usage() },
        catalogs,
        freeze,
        discountsFromTheContract(contracts),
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
        /** The arrangement ends: the trial converted, the pilot withdrawn, the sale concluded. */
        end() {
            Object.assign(subscription, arrangement.ended);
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
        /** The add-on's version as the catalogue holds it, for a case to edit in place. */
        team,
        bookAddOn: () => routes.add(REQ, { bundleVersionId: 'bv-team' }),
        /** From here on, a booking's line names no version, as a source of an application's own may write it. */
        writeLinesNamingNoVersion() {
            lines.nameTheVersion = false;
        },
        /** A booking no contract records: written by an application's own path, frozen by nothing. */
        bookWithoutAContract() {
            bookings.push({ id: 'sb-team', bundleVersionId: 'bv-team', canceledEffectiveAt: null });
        },
        async cancelAddOn() {
            await aMillisecondLater();
            return routes.cancel(REQ, 'sb-team', {});
        },
        async reinstateAddOn() {
            await aMillisecondLater();
            return routes.reactivate(REQ, 'sb-team');
        },
        askedAbout,
        contractInForce: () => repo.findActiveByTenantId('t1', new Date()),
        /** What the tenant is granted at `at`, uncached. */
        grants(at = new Date()) {
            entitlements.invalidateTenant('t1');
            return entitlements.computeLimits('t1', at);
        },
    };
}

/**
 * Resolves once the clock has left the millisecond it was called in. A
 * successor cannot begin in the millisecond the contract it replaces began, so
 * a change made right after another waits for the clock, as a second request
 * does.
 */
async function aMillisecondLater() {
    const calledAt = Date.now();
    while (Date.now() === calledAt) await new Promise((resolve) => setImmediate(resolve));
}

/** The part of a contract's snapshot that says what it measures. */
function measuredAs(contract) {
    const { plan: planId, quotas } = contract.entitlementSnapshot;
    return { plan: planId, quotas };
}

// @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
describe('an add-on booked during the trial', () => {
    test('re-freezes the contract with the booked plan’s quotas and the add-on’s', async () => {
        const t = await tenantOnB();

        await t.bookAddOn();

        const successor = await t.contractInForce();
        assert.notEqual(successor.id, t.signUpContract.id, 'the booking wrote a successor');
        assert.deepEqual(measuredAs(successor), BOOKED_WITH_TEAM);
    });

    test('after a plan change in the trial, re-freezes it with the plan moved to', async () => {
        const t = await tenantOnB();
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
        const t = await tenantOnB();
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
        const t = await tenantOnB();

        const [preview] = await t.refresh.preview({}, 'full', new Date());

        assert.deepEqual(preview.quotas, []);
        assert.equal(preview.changes, false);
    });

    // @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
    test('applied, leaves the contract as it was concluded', async () => {
        const t = await tenantOnB();

        const [outcome] = await t.refresh.apply({}, 'full', OPERATOR, new Date());

        assert.equal(outcome.successorId, null);
        assert.equal((await t.contractInForce()).id, t.signUpContract.id);
    });

    // @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
    test('applied where a feature was added to the version, the successor is measured as booked', async () => {
        const t = await tenantOnB();
        t.plans.B.features.push('EXPORT');

        const [outcome] = await t.refresh.apply({}, 'full', OPERATOR, new Date());

        const successor = await t.contractInForce();
        assert.equal(successor.id, outcome.successorId);
        assert.deepEqual(measuredAs(successor), AS_BOOKED);
        assert.ok(successor.entitlementSnapshot.features.includes('EXPORT'));
    });

    // @requirement SC-ENTL-029 — An operator carries a changed vocabulary into running contracts, and sees it first
    test('a price edited into the version in place is still refused, and nothing written', async () => {
        const t = await tenantOnB();
        t.plans.B.monthlyNet = 109;

        const [outcome] = await t.refresh.apply({}, 'full', OPERATOR, new Date());

        assert.deepEqual(outcome.refusal, { code: 'MONEY_WOULD_CHANGE' });
        assert.equal((await t.contractInForce()).id, t.signUpContract.id);
    });
});

// @requirement SC-SPEC-011 — A contract written during a trial records the plan booked, not the trial's
describe('the end of the trial', () => {
    test('a contract written in the trial is the one a re-freeze after it composes', async () => {
        const t = await tenantOnB();
        await t.bookAddOn();
        t.end();

        const [preview] = await t.refresh.preview({}, 'full', new Date());

        assert.deepEqual(preview.quotas, []);
        assert.equal(preview.changes, false);
    });

    test('after it, the tenant is granted what its contract prices', async () => {
        const t = await tenantOnB();
        await t.bookAddOn();
        t.end();

        const granted = await t.grants();

        assert.deepEqual(granted.quotas, { users: 7, vehicles: 100, storageGb: 100 });
    });
});

/** The plan granted and its quotas. */
function grantedAs(limits) {
    return { plan: limits.plan, quotas: limits.quotas };
}

describe('while an arrangement holds, the plan named for it is granted over the contract', () => {
    // @requirement SC-SPEC-005 — A trial grants the trial's entitlements, not the booked plan's
    test('a trial grants its plan', async () => {
        const t = await tenantOnB(IN_A_TRIAL);

        assert.deepEqual(grantedAs(await t.grants()), A_GRANTED);
    });

    // @requirement SC-SPEC-006 — A pilot arrangement outranks every other way of resolving what a tenant may do
    test('a pilot grants its plan', async () => {
        const t = await tenantOnB(IN_A_PILOT);

        assert.deepEqual(grantedAs(await t.grants()), C_GRANTED);
    });

    // @requirement SC-SPEC-009 — A subscription waiting on a negotiated contract falls back to a named interim plan
    test('a wait on sales grants the interim plan', async () => {
        const t = await tenantOnB(WAITING_ON_SALES);

        assert.deepEqual(grantedAs(await t.grants()), A_GRANTED);
    });
});

describe('with no contract in force, an arrangement grants the plan named for it', () => {
    // @requirement SC-SPEC-005 — A trial grants the trial's entitlements, not the booked plan's
    test('a trial grants its plan', async () => {
        const t = await tenantOnB(IN_A_TRIAL, { concluded: false });

        assert.deepEqual(grantedAs(await t.grants()), A_GRANTED);
    });

    // @requirement SC-SPEC-006 — A pilot arrangement outranks every other way of resolving what a tenant may do
    test('a pilot grants its plan', async () => {
        const t = await tenantOnB(IN_A_PILOT, { concluded: false });

        assert.deepEqual(grantedAs(await t.grants()), C_GRANTED);
    });

    // @requirement SC-SPEC-009 — A subscription waiting on a negotiated contract falls back to a named interim plan
    test('a wait on sales grants the interim plan', async () => {
        const t = await tenantOnB(WAITING_ON_SALES, { concluded: false });

        assert.deepEqual(grantedAs(await t.grants()), A_GRANTED);
    });
});

/** `granted` with the two users the add-on recorded on top. */
function withTheTeamRecorded({ plan: planId, quotas }) {
    return { plan: planId, quotas: { ...quotas, users: quotas.users + 2 } };
}

/** The plan granted, its quotas and its features, sorted. */
function grantedInFull(limits) {
    return { ...grantedAs(limits), features: [...limits.features].sort() };
}

// @requirement SC-ENTL-026 — What was sold stays sold, except a feature losing its code or withdrawn
describe('while an arrangement holds, the add-ons its contract records are granted as recorded', () => {
    for (const [name, arrangement, granted] of [
        ['a trial', IN_A_TRIAL, A_GRANTED],
        ['a pilot', IN_A_PILOT, C_GRANTED],
        ['a wait on sales', WAITING_ON_SALES, A_GRANTED],
    ]) {
        test(`${name}: an add-on edited in the catalogue afterwards grants what the contract recorded`, async () => {
            const t = await tenantOnB(arrangement);
            await t.bookAddOn();
            t.team.quotas.users = 4;
            t.team.features.push('AUDIT');

            assert.deepEqual(grantedInFull(await t.grants()), {
                ...withTheTeamRecorded(granted),
                features: [...t.plans[granted.plan].features, 'TEAM'].sort(),
            });
        });
    }

    test('a recorded line that names no version is left to its booking, counted once', async () => {
        const t = await tenantOnB(IN_A_TRIAL);
        t.writeLinesNamingNoVersion();
        await t.bookAddOn();
        t.team.quotas.users = 4;

        assert.deepEqual(grantedAs(await t.grants()), {
            plan: 'A',
            quotas: { users: 7, vehicles: 50, storageGb: 25 },
        });
    });

    test('an add-on no contract records is granted as its version reads today', async () => {
        const t = await tenantOnB(IN_A_TRIAL);
        t.bookWithoutAContract();
        t.team.quotas.users = 4;

        assert.deepEqual(grantedAs(await t.grants()), {
            plan: 'A',
            quotas: { users: 7, vehicles: 50, storageGb: 25 },
        });
    });

    test('an add-on whose cancellation the contract records is granted by its booking until its date', async () => {
        const t = await tenantOnB(IN_A_TRIAL);
        await t.bookAddOn();
        await t.cancelAddOn();

        const untilItsDate = grantedAs(await t.grants());
        const afterIt = grantedAs(await t.grants(new Date(TRIAL_ENDS.getTime() + DAY)));

        assert.deepEqual(untilItsDate, withTheTeamRecorded(A_GRANTED));
        assert.deepEqual(afterIt, A_GRANTED);
    });
});

// @requirement SC-ENTL-026 — What was sold stays sold, except a feature losing its code or withdrawn
describe('an arrangement naming the plan its contract records grants the contract', () => {
    for (const [name, arrangement] of [
        ['a trial', A_TRIAL_ON_B],
        ['a pilot', A_PILOT_ON_B],
        ['a wait on sales', WAITING_ON_SALES_ON_B],
    ]) {
        test(`${name}: the plan’s version edited in place afterwards grants what the contract recorded`, async () => {
            const t = await tenantOnB(arrangement);
            t.plans.B.quotas.users = 6;

            assert.deepEqual(grantedAs(await t.grants()), AS_BOOKED);
        });
    }

    test('the operator’s own limits set afterwards are not granted over it', async () => {
        const t = await tenantOnB(A_TRIAL_ON_B);
        t.subscription.customLimits = { quotas: { users: 9 } };

        assert.deepEqual(grantedAs(await t.grants()), AS_BOOKED);
    });

    test('one naming the plan the tenant moved to in the trial grants that plan, not the contract', async () => {
        const t = await tenantOnB({
            ...IN_A_TRIAL,
            holds: { status: 'TRIAL', trialEntitlementPlan: 'C' },
        });
        t.moveTo('C');

        assert.deepEqual(grantedAs(await t.grants()), C_GRANTED);
    });
});

// @requirement SC-SPEC-013 — A contract in force applies once the trial, the pilot or the wait on sales ends
describe('once an arrangement ends, the contract is granted', () => {
    test('a trial: its plan up to its last moment, the contract from the first after it', async () => {
        const t = await tenantOnB(IN_A_TRIAL);
        const lastMoment = grantedAs(await t.grants());

        t.end();

        assert.deepEqual(lastMoment, A_GRANTED);
        assert.deepEqual(grantedAs(await t.grants()), AS_BOOKED);
    });

    test('a pilot withdrawn', async () => {
        const t = await tenantOnB(IN_A_PILOT);
        const whileItHolds = grantedAs(await t.grants());

        t.end();

        assert.deepEqual(whileItHolds, C_GRANTED);
        assert.deepEqual(grantedAs(await t.grants()), AS_BOOKED);
    });

    test('a sale concluded', async () => {
        const t = await tenantOnB(WAITING_ON_SALES);
        const whileItHolds = grantedAs(await t.grants());

        t.end();

        assert.deepEqual(whileItHolds, A_GRANTED);
        assert.deepEqual(grantedAs(await t.grants()), AS_BOOKED);
    });

    test('a pilot the installation names no plan for is granted its contract throughout', async () => {
        const t = await tenantOnB({ ...IN_A_PILOT, config: {} });
        // Edited in place after the contract was concluded, so that the plan
        // version read today and the contract give different answers.
        t.plans.B.quotas.users = 6;

        assert.deepEqual(grantedAs(await t.grants()), AS_BOOKED);
    });
});

// @requirement SC-SPEC-012 — A contract written during a pilot or while waiting on sales records the plan booked
describe('a contract written during a pilot or a wait on sales', () => {
    test('an add-on booked during a pilot re-freezes it with the plan booked', async () => {
        const t = await tenantOnB(IN_A_PILOT);

        await t.bookAddOn();

        assert.deepEqual(measuredAs(await t.contractInForce()), BOOKED_WITH_TEAM);
    });

    test('an add-on booked while waiting on sales re-freezes it with the plan booked', async () => {
        const t = await tenantOnB(WAITING_ON_SALES);

        await t.bookAddOn();

        assert.deepEqual(measuredAs(await t.contractInForce()), BOOKED_WITH_TEAM);
    });
});

// @requirement SC-SPEC-005 — A trial grants the trial's entitlements, not the booked plan's
describe('a trial with no contract in force', () => {
    test('an add-on booked in it writes none, and is granted on the trial plan', async () => {
        const t = await tenantOnB(IN_A_TRIAL, { concluded: false });

        await t.bookAddOn();

        assert.equal(await t.contractInForce(), null);
        assert.deepEqual(grantedAs(await t.grants()), {
            plan: 'A',
            quotas: { users: 5, vehicles: 50, storageGb: 25 },
        });
    });

    test('an add-on cancelled in it writes none either', async () => {
        const t = await tenantOnB(IN_A_TRIAL, { concluded: false });
        await t.bookAddOn();

        await t.cancelAddOn();

        assert.equal(await t.contractInForce(), null);
    });

    test('booking and reinstating an add-on ask for the party alone, and write none', async () => {
        const t = await tenantOnB(IN_A_TRIAL, { concluded: false });
        await t.bookAddOn();
        await t.cancelAddOn();

        await t.reinstateAddOn();

        assert.deepEqual(t.askedAbout, [null, null]);
        assert.equal(await t.contractInForce(), null);
    });
});
