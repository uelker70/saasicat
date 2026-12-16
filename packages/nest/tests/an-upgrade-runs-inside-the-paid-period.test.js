// What an immediate upgrade costs, and which period it runs in.
//
// In the same rhythm the higher plan runs inside the period already paid: the
// window and the billing day stay, and the difference is charged for what is
// left. A longer rhythm cannot run inside a shorter one, so it starts a period
// of its own today, charged in full less the unused rest of the one it
// replaces. The preview says what it costs; the route writes the window the
// preview priced — the two are asked together here, because a price for one
// window and a write of another is exactly the disagreement this rules out.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    PlanChangePreviewService,
    computeNewPeriodCharge,
    computeProration,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { entitlementsGranting } from './helpers/subscription-fixtures.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';

const DAY_MS = 86_400_000;

const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [
        {
            id: 'STARTER',
            name: 'Starter',
            tagline: '',
            marketed: true,
            monthlyNet: 19,
            yearlyNet: 190,
            quotas: { users: 3 },
            features: ['CORE'],
        },
        {
            id: 'STANDARD',
            name: 'Standard',
            tagline: '',
            marketed: true,
            monthlyNet: 49,
            yearlyNet: 490,
            quotas: { users: 8 },
            features: ['CORE', 'EXTRA'],
        },
    ],
};

/** A monthly STARTER subscription inside the window given. */
function starterMonthly(periodStart, periodEnd, overrides = {}) {
    return {
        plan: 'STARTER',
        billingCycle: 'MONTHLY',
        status: 'ACTIVE',
        isPilot: false,
        pilotEndsAt: null,
        trialEndsAt: null,
        startedAt: periodStart,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        minimumTermUntil: null,
        canceledAt: null,
        canceledEffectiveAt: null,
        pendingPlan: null,
        pendingBillingCycle: null,
        pendingEffectiveAt: null,
        planVersion: null,
        ...overrides,
    };
}

const entitlements = entitlementsGranting({ plan: 'STARTER', quotas: { users: 3 } });

function previewService(subscription, { catalog = CATALOG, contract = null } = {}) {
    return new PlanChangePreviewService(
        givenPlanCatalogSource(catalog),
        entitlements,
        { findForTenant: async () => subscription },
        { snapshot: async () => ({ users: 1 }) },
        null,
        null,
        null,
        contract ? { findActiveByTenantId: async () => contract } : null,
    );
}

/** The catalogue after STARTER went up from 19 to 29 a month. */
const RAISED = {
    ...CATALOG,
    plans: CATALOG.plans.map((plan) =>
        plan.id === 'STARTER' ? { ...plan, monthlyNet: 29, yearlyNet: 290 } : plan,
    ),
};

/** A contract in force that bills STARTER at the 19 a month it was bought at. */
const BOUGHT_AT_19 = {
    lineItems: [{ kind: 'plan', sourceKey: 'STARTER', priceNet: 19, billingCycle: 'monthly' }],
};

/** A contract a failed freeze left behind: it still bills the plan before, STANDARD at 49. */
const STILL_ON_STANDARD = {
    lineItems: [{ kind: 'plan', sourceKey: 'STANDARD', priceNet: 49, billingCycle: 'monthly' }],
};

function writePort() {
    return {
        immediate: [],
        scheduled: [],
        async changePlanImmediate(tenantId, input) {
            this.immediate.push(input);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
        async schedulePlanChange(tenantId, input) {
            this.scheduled.push(input);
            return { claimed: true };
        },
    };
}

async function upgradeThroughTheRoute(subscription, target, ports) {
    const writes = await changeThroughTheRoute(subscription, target, ports);
    assert.equal(writes.immediate.length, 1, 'the upgrade was not made today');
    return writes.immediate[0];
}

/** A plan change through the tenant route, today or scheduled as its preview decides. */
async function changeThroughTheRoute(
    subscription,
    target,
    { contractFreeze = null, charges = null } = {},
) {
    const writes = writePort();
    const controller = tenantBillingRoutes({
        entitlements,
        planPreview: previewService(subscription),
        subscriptionUsage: { findForTenant: async () => subscription },
        usageSnapshot: { snapshot: async () => ({}) },
        subscriptionWrite: writes,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        contractFreeze,
        charges,
    });
    await controller.changePlan({ user: { tenantId: 't1', sub: 'u1' }, headers: {} }, target);
    return writes;
}

/** A window around the real clock, since the route asks its preview about now. */
function runningWindow() {
    const now = Date.now();
    return [new Date(now - 15 * DAY_MS), new Date(now + 16 * DAY_MS)];
}

// A window of 31 days, 17 of them left on the 15th.
const JAN_1 = new Date('2026-01-01T00:00:00.000Z');
const FEB_1 = new Date('2026-02-01T00:00:00.000Z');
const JAN_15 = new Date('2026-01-15T00:00:00.000Z');

// @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
describe('an immediate upgrade in the same rhythm', () => {
    test('is charged the difference for what is left of the period', async () => {
        const dto = await previewService(starterMonthly(JAN_1, FEB_1)).preview(
            't1',
            'STANDARD',
            'MONTHLY',
            JAN_15,
        );

        assert.equal(dto.isImmediate, true);
        assert.equal(dto.proration.basis, 'difference');
        assert.equal(dto.proration.daysRemainingInPeriod, 17);
        assert.equal(dto.proration.daysInPeriod, 31);
        assert.equal(dto.proration.prorataDeltaNet, 16.45, '(49 − 19) × 17 / 31');
        assert.equal(dto.proration.remainderNet, 0);
    });

    test('keeps the window and the billing day it runs in', async () => {
        const [start, end] = runningWindow();

        const write = await upgradeThroughTheRoute(starterMonthly(start, end), {
            plan: 'STANDARD',
            billingCycle: 'MONTHLY',
        });

        assert.equal(write.periodStart, null, 'the running period was restarted');
        assert.equal(write.periodEnd, null);
        assert.equal(write.planId, 'STANDARD');
    });

    test('is priced at what the contract bills, not at what the catalogue lists today', async () => {
        const dto = await previewService(starterMonthly(JAN_1, FEB_1), {
            catalog: RAISED,
            contract: BOUGHT_AT_19,
        }).preview('t1', 'STANDARD', 'MONTHLY', JAN_15);

        assert.equal(dto.proration.currentPriceNet, 19);
        assert.equal(dto.proration.prorataDeltaNet, 16.45, '(49 − 19) × 17 / 31, not (49 − 29)');
    });

    test('a contract that still names another plan prices nothing, and the catalogue does', async () => {
        // A deferred downgrade to STARTER took effect and its freeze failed:
        // pricing the rest from the STANDARD line would make the upgrade back
        // free, (49 − 49) × what is left.
        const dto = await previewService(starterMonthly(JAN_1, FEB_1), {
            contract: STILL_ON_STANDARD,
        }).preview('t1', 'STANDARD', 'MONTHLY', JAN_15);

        assert.equal(dto.proration.currentPriceNet, 19, 'priced from a line for another plan');
        assert.equal(dto.proration.prorataDeltaNet, 16.45);
    });

    test('where the subscription has no period yet, is charged a first period in full', async () => {
        const dto = await previewService(starterMonthly(null, null, { startedAt: JAN_1 })).preview(
            't1',
            'STANDARD',
            'MONTHLY',
            JAN_15,
        );

        assert.equal(dto.proration.basis, 'newPeriod');
        assert.equal(dto.proration.remainderNet, 0, 'nothing was paid to run inside');
        assert.equal(dto.proration.prorataDeltaNet, 49);
    });

    test('opens a window where the subscription has none to run inside', async () => {
        // The one case where keeping the window keeps nothing: an active
        // subscription with no period yet gets its first one, as before.
        const write = await upgradeThroughTheRoute(
            starterMonthly(null, null, { startedAt: new Date() }),
            { plan: 'STANDARD', billingCycle: 'MONTHLY' },
        );

        assert.ok(write.periodStart instanceof Date);
        assert.ok(write.periodEnd > write.periodStart);
    });
});

// @requirement SC-CHG-021 — An immediate upgrade into a longer rhythm starts today, less the unused rest
describe('an immediate upgrade into a longer rhythm', () => {
    test('is charged the new period in full, less the unused rest of the old one', async () => {
        const dto = await previewService(starterMonthly(JAN_1, FEB_1)).preview(
            't1',
            'STANDARD',
            'YEARLY',
            JAN_15,
        );

        assert.equal(dto.isImmediate, true);
        assert.equal(dto.proration.basis, 'newPeriod');
        assert.equal(dto.proration.remainderNet, 10.42, '19 × 17 / 31');
        assert.equal(dto.proration.prorataDeltaNet, 479.58, '490 − 10.42');
        assert.equal(dto.proration.targetPriceNet, 490);
    });

    test('takes the unused rest at what the contract bills', async () => {
        const dto = await previewService(starterMonthly(JAN_1, FEB_1), {
            catalog: RAISED,
            contract: BOUGHT_AT_19,
        }).preview('t1', 'STANDARD', 'YEARLY', JAN_15);

        assert.equal(dto.proration.remainderNet, 10.42, '19 × 17 / 31, not 29 × 17 / 31');
        assert.equal(dto.proration.prorataDeltaNet, 479.58);
    });

    test('starts its period today, so the billing day becomes today', async () => {
        const [start, end] = runningWindow();
        const before = Date.now();

        const write = await upgradeThroughTheRoute(starterMonthly(start, end), {
            plan: 'STANDARD',
            billingCycle: 'YEARLY',
        });

        assert.ok(
            write.periodStart.getTime() >= before - DAY_MS,
            'the period does not start today',
        );
        assert.ok(write.periodStart.getTime() <= Date.now());
        const year = new Date(write.periodStart);
        year.setUTCFullYear(year.getUTCFullYear() + 1);
        assert.equal(write.periodEnd.toISOString(), year.toISOString());
    });
});

// @requirement SC-CHG-021 — An immediate upgrade into a longer rhythm starts today, less the unused rest
// @requirement SC-PRIC-109 — No charge is paid back, except the unused rest of what ends at once
describe('the unused rest at its edges', () => {
    const charge = (now, currentPriceNet, targetPriceNet) =>
        computeNewPeriodCharge({
            periodStart: JAN_1,
            periodEnd: FEB_1,
            now,
            currentPriceNet,
            targetPriceNet,
        });

    test('on the first day of the period the whole of it is left', () => {
        const dto = charge(JAN_1, 19, 490);
        assert.equal(dto.remainderNet, 19);
        assert.equal(dto.prorataDeltaNet, 471);
    });

    test('on its last day nothing is left, and the new period costs its price', () => {
        const dto = charge(FEB_1, 19, 490);
        assert.equal(dto.remainderNet, 0);
        assert.equal(dto.prorataDeltaNet, 490);
    });

    test('a rest worth more than the new period makes it free, and nothing is paid out', () => {
        const dto = charge(JAN_1, 500, 490);
        assert.equal(dto.rawDeltaNet, -10);
        assert.equal(dto.prorataDeltaNet, 0);
        assert.equal(dto.isFree, true);
    });

    test('a rest worth exactly the new period costs nothing and is not free', () => {
        const dto = charge(JAN_1, 490, 490);
        assert.equal(dto.prorataDeltaNet, 0);
        assert.equal(dto.isFree, false);
    });
});

// @requirement SC-PRIC-061 — A derived amount is rounded the way a person computing it by hand rounds
describe('half of a price that ends on an odd cent', () => {
    // 1.15 for 15 of 30 days is 0.575. The decimal rounds to 0.58; its binary
    // form lies just below and rounded to 0.57.
    const period = {
        periodStart: new Date('2026-04-01T00:00:00.000Z'),
        periodEnd: new Date('2026-05-01T00:00:00.000Z'),
        now: new Date('2026-04-16T00:00:00.000Z'),
    };

    test('is charged as 0.58 for the rest of the period', () => {
        const dto = computeProration({ ...period, currentPriceNet: 0, targetPriceNet: 1.15 });
        assert.equal(dto.rawDeltaNet, 0.58);
    });

    test('and is 0.58 of rest a new period is reduced by', () => {
        const dto = computeNewPeriodCharge({
            ...period,
            currentPriceNet: 1.15,
            targetPriceNet: 20,
        });
        assert.equal(dto.remainderNet, 0.58);
        assert.equal(dto.rawDeltaNet, 19.42);
    });
});

// @requirement SC-PRIC-117 — An immediate upgrade is charged as it was quoted, less the rest of what it replaces
describe('an immediate upgrade brings the account up to date', () => {
    function recorded(events, { fails = false } = {}) {
        return {
            contractFreeze: {
                async assertPartyFor() {},
                async assertContractFor() {},
                async freezeOnPlanChange() {
                    events.push('contract');
                },
            },
            charges: {
                async recordDueCharges(tenantId) {
                    events.push(`charges for ${tenantId}`);
                    if (fails) throw new Error('the journal is down');
                    return [];
                },
            },
        };
    }

    test('once, for the tenant, after the contract that prices the change is written', async () => {
        const events = [];
        const [start, end] = runningWindow();

        await upgradeThroughTheRoute(
            starterMonthly(start, end),
            { plan: 'STANDARD', billingCycle: 'MONTHLY' },
            recorded(events),
        );

        assert.deepEqual(events, ['contract', 'charges for t1']);
    });

    test('a journal that fails does not undo the upgrade', async () => {
        const events = [];
        const [start, end] = runningWindow();

        const write = await upgradeThroughTheRoute(
            starterMonthly(start, end),
            { plan: 'STANDARD', billingCycle: 'MONTHLY' },
            recorded(events, { fails: true }),
        );

        assert.equal(write.planId, 'STANDARD');
        assert.deepEqual(events, ['contract', 'charges for t1']);
    });
});

// @requirement SC-PRIC-067 — A contract records the rate and the treatment it was concluded at
describe('a plan change asks the party about the contract it ends in', () => {
    /** A freeze port that records what it is asked and what it freezes. */
    function recordingFreeze() {
        const seen = { asked: [], frozen: [] };
        return {
            seen,
            contractFreeze: {
                async assertPartyFor(...args) {
                    seen.asked.push(args);
                },
                // A change made today is asked of its whole contract, recorded
                // here by the contract it ends in, as the party is.
                async assertContractFor(tenantId, target, intended) {
                    seen.asked.push([tenantId, intended]);
                },
                async freezeOnPlanChange(...args) {
                    seen.frozen.push(args);
                },
            },
        };
    }

    test('one made today: from today, in the rhythm asked for', async () => {
        const { seen, contractFreeze } = recordingFreeze();
        const [start, end] = runningWindow();

        await upgradeThroughTheRoute(
            starterMonthly(start, end),
            { plan: 'STANDARD', billingCycle: 'YEARLY' },
            { contractFreeze },
        );

        const [, , cycle, effectiveFrom, endsAt] = seen.frozen[0];
        const [[tenantId, intended]] = seen.asked;
        assert.equal(tenantId, 't1');
        assert.deepEqual([intended.cycle, intended.endsAt], ['YEARLY', null]);
        assert.deepEqual([cycle, endsAt], ['YEARLY', null]);
        assert.ok(effectiveFrom - intended.effectiveFrom < 1000, 'from when it is frozen');
    });

    test('one made today in a trial ends in no contract: the party is asked, the tax is not', async () => {
        const { seen, contractFreeze } = recordingFreeze();
        const [start, end] = runningWindow();

        await upgradeThroughTheRoute(
            starterMonthly(start, end, { status: 'TRIAL', trialEndsAt: end }),
            { plan: 'STANDARD', billingCycle: 'YEARLY' },
            { contractFreeze },
        );

        assert.deepEqual(seen.asked, [['t1', null]]);
        assert.deepEqual(seen.frozen, [], 'its contract is frozen when it converts');
    });

    test('one scheduled: from the date it takes effect, before anything is scheduled', async () => {
        const { seen, contractFreeze } = recordingFreeze();
        const [start, end] = runningWindow();

        const writes = await changeThroughTheRoute(
            starterMonthly(start, end, { plan: 'STANDARD' }),
            { plan: 'STARTER', billingCycle: 'MONTHLY' },
            { contractFreeze },
        );

        assert.equal(writes.immediate.length, 0);
        assert.deepEqual(seen.asked, [
            [
                't1',
                {
                    effectiveFrom: writes.scheduled[0].pendingEffectiveAt,
                    cycle: 'MONTHLY',
                    endsAt: null,
                },
            ],
        ]);
        assert.deepEqual(writes.scheduled[0].pendingEffectiveAt, end);
    });
});
