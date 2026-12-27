// A scheduled change beside the contracts written while it was due, through
// the real contract freeze and the real contract service.
//
// A change scheduled for ten to midnight on 31 January in Berlin is made by a
// run at two the next morning. It takes effect at the moment it was scheduled
// for, its contract with it — unless a contract that began at or after that
// moment is in force when the run comes: an add-on booked in between, or a
// contract written at that very moment. A contract cannot be ended before it
// began, so the new one cannot begin before it; it then begins when the run
// makes the change, and records that it prices from the moment scheduled for.
// Asked the other way, the change would stay due for good, and every run would
// try the same contract and be refused.
//
// The contracts are written and read by the services the platform runs, over
// the in-memory store. What these cases turn on — a superseded contract is in
// force at no moment, its successor from the moment it begins — is what the
// persistence contract holds every adapter to (`@saasicat/persistence-testing`,
// "a successor takes over without erasing the contract it replaces"), and the
// store answers it with the same window and the same statuses.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    SubscriptionContractFreezeService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import { FakeSubscriptionContractRepository } from '../dist/testing/index.js';
import { PARTIES } from './helpers/charge-journal.js';
import { boundPlanVersion, rowWritingPort, usageRecord } from './helpers/subscription-fixtures.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);

const STANDARD = {
    id: 'STANDARD',
    name: 'Standard',
    tagline: '',
    marketed: true,
    monthlyNet: 30,
    yearlyNet: 300,
    quotas: {},
    features: ['CORE'],
};
const STARTER = { ...STANDARD, id: 'STARTER', name: 'Starter', monthlyNet: 10, yearlyNet: 100 };
const PLANS = { STANDARD, STARTER };
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [STANDARD, STARTER],
};

/** Ten to midnight on 31 December in Berlin: the first contract began then. */
const LONG_BEFORE = '2025-12-31T22:50:00.000Z';
/** Ten to midnight on 31 January in Berlin: the change was scheduled for it. */
const AGREED = '2026-01-31T22:50:00.000Z';
/** Half past midnight on 1 February in Berlin: after that moment, before the run. */
const BETWEEN = '2026-01-31T23:30:00.000Z';
/** Two in the morning on 1 February in Berlin: the run. */
const RUN = '2026-02-01T01:00:00.000Z';
/** Two in the morning on 2 February in Berlin: the next run. */
const NEXT_RUN = '2026-02-02T01:00:00.000Z';

/**
 * A STANDARD subscription, monthly, with a downgrade to STARTER due at the end
 * of its term. The clock stands still while a run works, so a contract that
 * begins when it is written begins at the moment of the run.
 */
function aTenant(t) {
    t.mock.timers.enable({ apis: ['Date'], now: at(RUN).getTime() });
    const row = usageRecord({
        id: 'sub-1',
        plan: 'STANDARD',
        billingCycle: 'MONTHLY',
        startedAt: at(LONG_BEFORE),
        currentPeriodStart: at(LONG_BEFORE),
        currentPeriodEnd: at(AGREED),
        billingAnchorDay: 31,
        billingTimeZone: BERLIN,
        pendingPlan: 'STARTER',
        pendingBillingCycle: 'MONTHLY',
        pendingEffectiveAt: at(AGREED),
        pendingChangeVersionId: 'pv-starter',
        pendingAgreement: null,
        planVersion: { id: 'pv-standard', planId: 'STANDARD', version: 1 },
    });
    const store = new FakeSubscriptionContractRepository();
    const contracts = new SubscriptionContractService(store, {
        requireForTenant: async () => ({ id: PARTIES.subscriberId }),
        contractPartyFor: async () => ({ parties: PARTIES, origin: null }),
    });
    const freeze = new SubscriptionContractFreezeService(
        givenPlanCatalogSource(CATALOG),
        {
            ...NAMES_AS_WRITTEN,
            invalidateTenant() {},
            async computeContractLimits() {
                return {
                    limits: { plan: row.plan, quotas: {}, features: new Set(['CORE']) },
                    leftOutBundleVersionIds: [],
                };
            },
            async computeLimitsAfter(_tenantId, { binds }) {
                return { plan: binds.planId, quotas: {}, features: new Set(['CORE']) };
            },
        },
        contracts,
        {
            findBoundPlanVersion: async () =>
                boundPlanVersion(PLANS[row.plan], `pv-${row.plan.toLowerCase()}`),
            loadBookedBundles: async () => ({ lineItems: [], bundleVersionIds: [] }),
        },
        discountsFromTheContract(contracts),
        undefined,
        null,
        null,
        null,
        {
            findVersionById: async (id) =>
                Object.values(PLANS)
                    .map((plan) => boundPlanVersion(plan, `pv-${plan.id.toLowerCase()}`))
                    .find((version) => version.id === id) ?? null,
        },
        null,
        null,
        undefined,
        null,
        { findByTenantIdLocked: async () => ({ planVersionId: row.planVersion.id }) },
    );
    const run = scheduledChangeRun({
        query: {
            findDuePendingPlanChanges: async (now) =>
                row.pendingPlan && row.pendingEffectiveAt <= now
                    ? [
                          {
                              tenantId: 't1',
                              pendingPlan: row.pendingPlan,
                              pendingBillingCycle: row.pendingBillingCycle,
                              pendingEffectiveAt: row.pendingEffectiveAt,
                              pendingChangeVersionId: row.pendingChangeVersionId,
                              canceledAt: row.canceledAt,
                              canceledEffectiveAt: row.canceledEffectiveAt,
                          },
                      ]
                    : [],
        },
        writes: rowWritingPort(row),
        entitlements: { ...NAMES_AS_WRITTEN, invalidateTenant() {} },
        contractFreeze: freeze,
        usage: { findForTenant: async () => ({ ...row }) },
        audit: { log: async () => {} },
        settings: { timeZone: BERLIN },
        contracts,
    });
    // Quiet: a case reads the row and the contracts, not the log.
    run.logger = { log() {}, error() {} };
    return {
        row,
        store,
        contracts,
        freeze,
        run,
        /**
         * Writes the contract for the plan the tenant is on from `moment`, as
         * an add-on booked then or an application's contract run writes it.
         */
        writeContract: (moment) =>
            freeze.freezeOnPlanChange('t1', row.plan, 'MONTHLY', at(moment), null),
    };
}

/** The plan and the start of the contract in force at `moment`, and from when it prices where it says so; or null. */
async function contractAt(tenant, moment) {
    const contract = await tenant.store.findActiveByTenantId('t1', at(moment));
    if (!contract) return null;
    const plan = contract.lineItems.find((item) => item.kind === 'plan');
    return {
        plan: plan.sourceKey,
        from: contract.effectiveFrom.toISOString(),
        ...plan.metadata,
    };
}

/** Runs the change at `RUN` and again a day later; what the tenant is left with. */
async function madeAndRunAgain(tenant) {
    const first = await tenant.run.materializeDuePlanChanges(at(RUN));
    const second = await tenant.run.materializeDuePlanChanges(at(NEXT_RUN));
    return {
        applied: [first.applied, second.applied],
        stillDue: tenant.row.pendingPlan,
        window: tenant.row.currentPeriodStart.toISOString(),
        contract: await contractAt(tenant, NEXT_RUN),
    };
}

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a scheduled change and the contract in force when it was scheduled for', () => {
    test('a contract in force since long before: the change takes effect at the moment it was scheduled for', async (t) => {
        const tenant = aTenant(t);
        await tenant.writeContract(LONG_BEFORE);

        assert.deepEqual(await madeAndRunAgain(tenant), {
            applied: [1, 0],
            stillDue: null,
            window: AGREED,
            contract: { plan: 'STARTER', from: AGREED },
        });
    });

    test('no contract at all: the change takes effect at the moment it was scheduled for, with its contract', async (t) => {
        const tenant = aTenant(t);

        assert.deepEqual(await madeAndRunAgain(tenant), {
            applied: [1, 0],
            stillDue: null,
            window: AGREED,
            contract: { plan: 'STARTER', from: AGREED },
        });
    });

    test('a contract that had ended before that moment: the change takes effect at it, with its contract', async (t) => {
        const tenant = aTenant(t);
        await tenant.writeContract(LONG_BEFORE);
        const [first] = await tenant.store.list({ tenantId: 't1' });
        await tenant.contracts.terminate(first.id, {
            tenantId: 't1',
            effectiveUntil: at('2026-01-20T12:00:00.000Z'),
            status: 'terminated',
        });

        assert.deepEqual(await madeAndRunAgain(tenant), {
            applied: [1, 0],
            stillDue: null,
            window: AGREED,
            contract: { plan: 'STARTER', from: AGREED },
        });
    });
});

// @requirement SC-CHG-040 — A scheduled change counts from its date, and leaves the tenant in the period that runs
describe('a scheduled change and a contract that began at or after the moment it was scheduled for', () => {
    const writtenWhileDue = [
        { what: 'an add-on booked after that moment, before the run', moment: BETWEEN },
        { what: 'a contract written at that very moment', moment: AGREED },
    ];
    for (const { what, moment } of writtenWhileDue) {
        test(`${what}: the change takes effect at the moment it was scheduled for, its contract when the run writes it, and is made once`, async (t) => {
            const tenant = aTenant(t);
            await tenant.writeContract(LONG_BEFORE);
            await tenant.writeContract(moment);

            assert.deepEqual(await madeAndRunAgain(tenant), {
                applied: [1, 0],
                stillDue: null,
                window: AGREED,
                contract: { plan: 'STARTER', from: RUN, pricedFrom: AGREED },
            });
        });
    }

    test('the first contract, concluded ahead to begin at that very moment: the change takes effect at it all the same, its contract when the run writes it', async (t) => {
        const tenant = aTenant(t);
        await tenant.writeContract(AGREED);

        assert.deepEqual(await madeAndRunAgain(tenant), {
            applied: [1, 0],
            stillDue: null,
            window: AGREED,
            contract: { plan: 'STARTER', from: RUN, pricedFrom: AGREED },
        });
    });

    test('the contract the change was scheduled under is in force at no moment once it was superseded', async (t) => {
        // The answer the run asks the freeze for, from the store: it does not
        // read history, it reads which contract is live.
        const tenant = aTenant(t);
        await tenant.writeContract(LONG_BEFORE);
        await tenant.writeContract(BETWEEN);

        assert.deepEqual(
            await Promise.all(
                [LONG_BEFORE, AGREED, BETWEEN, RUN].map((moment) =>
                    tenant.freeze.hasContractInForce('t1', at(moment)),
                ),
            ),
            [false, false, true, true],
        );
    });
});
