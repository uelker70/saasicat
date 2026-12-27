// A billing window is opened in the calendar of the installation, and keeps it.
//
// An installation in Berlin sells at half past midnight on 31 January: the
// window it opens is billed on the 31st, and runs to half past midnight on
// 28 February there. In UTC the same moment is still the 30th, and the window
// would end at half past eleven on the evening of 28 February. Whatever opens
// the window — a change today, an activation, a scheduled change coming due, a
// tenant coming back — hands the write the installation's zone, and the row
// records it with the day (`columnsOfPeriodOpened`). A window already running
// is counted in the zone its row records, whatever the installation names by
// then.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { columnsOfPeriodOpened } from '@saasicat/core';

import {
    TaxTreatments,
    billingAnchorDay,
    computeNextPeriod,
    contractTaxPeriod,
    initialPeriodWindow,
    retirementReach,
} from '../dist/billing/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import { anAccount, line } from './helpers/charge-journal.js';
import { ADMIN, TENANT, V3, aTenantThatEnded } from './helpers/subscription-return.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';
import { scheduledChangeRun } from './helpers/scheduled-change-run.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const BERLIN = 'Europe/Berlin';
const NEW_YORK = 'America/New_York';
const at = (iso) => new Date(iso);
const isoOf = (d) => d.toISOString();

/** Half past midnight on 31 January in Berlin; still 30 January in UTC. */
const NIGHT = '2026-01-30T23:30:00.000Z';
/** Half past midnight on 28 February in Berlin: one month on there. */
const FEB28_IN_BERLIN = '2026-02-27T23:30:00.000Z';
/** One month on from NIGHT counted in UTC, on the 30th clamped to the 28th. */
const FEB28_IN_UTC = '2026-02-28T23:30:00.000Z';
/** Half past midnight on 31 March in Berlin, after the clocks went forward. */
const MAR31_IN_BERLIN = '2026-03-30T22:30:00.000Z';

/** What a write that opens a window records, as every adapter writes it. */
const recorded = (write) => {
    const columns = columnsOfPeriodOpened(write.periodStart, write.periodEnd, write.timeZone);
    return {
        currentPeriodStart: isoOf(columns.currentPeriodStart),
        currentPeriodEnd: isoOf(columns.currentPeriodEnd),
        billingAnchorDay: columns.billingAnchorDay,
        billingTimeZone: columns.billingTimeZone,
    };
};

const OPENED_IN_BERLIN = {
    currentPeriodStart: NIGHT,
    currentPeriodEnd: FEB28_IN_BERLIN,
    billingAnchorDay: 31,
    billingTimeZone: BERLIN,
};

const OPENED_IN_UTC = {
    currentPeriodStart: NIGHT,
    currentPeriodEnd: FEB28_IN_UTC,
    billingAnchorDay: 30,
    billingTimeZone: 'UTC',
};

/** The write port of the tenant's routes, recording what it is asked to write. */
function recordingWrites({ atomic = false } = {}) {
    const writes = {
        immediate: [],
        onboarding: [],
        async changePlanImmediate(tenantId, input) {
            this.immediate.push(input);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
        async schedulePlanChange() {
            return { claimed: true };
        },
    };
    if (atomic) {
        writes.applyOnboardingSelection = async function (tenantId, input) {
            this.onboarding.push(input);
            return {
                plan: input.planId,
                billingCycle: input.cycle,
                subscriptionId: 'sub-1',
                promoRedemption: null,
                claimed: true,
            };
        };
    }
    return writes;
}

/** A monthly subscription that has no period yet, as an activation or a first change finds it. */
const WITHOUT_A_PERIOD = {
    id: 'sub-1',
    plan: 'STARTER',
    billingCycle: 'MONTHLY',
    status: 'ACTIVE',
    isPilot: false,
    pilotEndsAt: null,
    trialEndsAt: null,
    startedAt: at('2026-01-01T00:00:00.000Z'),
    currentPeriodStart: null,
    currentPeriodEnd: null,
    billingAnchorDay: null,
    billingTimeZone: null,
    minimumTermUntil: null,
    canceledAt: null,
    canceledEffectiveAt: null,
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
    planVersion: null,
};

/** The tenant's routes in an installation whose `config/saas.yaml` names `timeZone`. */
function routesIn(timeZone, writes, ports = {}) {
    return tenantBillingRoutes({
        entitlements: {
            computeLimits: async () => ({ plan: 'STARTER', quotas: {}, features: new Set() }),
            invalidateTenant() {},
        },
        planPreview: {
            // A change the preview decides opens a period of its own today.
            preview: async () => ({
                blockers: [],
                isImmediate: true,
                effectiveAt: null,
                proration: { basis: 'newPeriod' },
                target: { planVersionId: null },
                addOnsEnding: [],
            }),
            versionOnSaleOf: async () => null,
        },
        subscriptionUsage: { findForTenant: async () => WITHOUT_A_PERIOD },
        usageSnapshot: { snapshot: async () => ({}) },
        subscriptionWrite: writes,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        settings: timeZone ? { timeZone } : null,
        ...ports,
    });
}

const REQUEST = { user: { tenantId: 't1', sub: 'u1' }, headers: {} };
const STANDARD_MONTHLY = { plan: 'STANDARD', billingCycle: 'MONTHLY' };

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a window opened in an installation in Berlin', () => {
    test('by a change today is billed on the 31st there, and records Berlin', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: at(NIGHT).getTime() });
        const writes = recordingWrites();

        await routesIn(BERLIN, writes).changePlan(REQUEST, STANDARD_MONTHLY);

        assert.equal(writes.immediate.length, 1, 'the change was not made today');
        assert.deepEqual(recorded(writes.immediate[0]), OPENED_IN_BERLIN);
    });

    test('by an activation the store makes whole', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: at(NIGHT).getTime() });
        const writes = recordingWrites({ atomic: true });

        await routesIn(BERLIN, writes).completeOnboardingSubscription(REQUEST, STANDARD_MONTHLY);

        assert.equal(writes.onboarding.length, 1, 'the atomic path was not taken');
        assert.deepEqual(recorded(writes.onboarding[0]), OPENED_IN_BERLIN);
    });

    test('by an activation, which books its add-ons in the calendar of that window', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: at(NIGHT).getTime() });
        const booked = [];
        const subscriptionBundles = {
            ...NAMES_AS_WRITTEN,
            featureNeedsOf: async () => null,
            refusedInSelection: async () => new Map(),
            addBundleToSubscription: async (input) => {
                booked.push(input);
                return { id: `booked-${booked.length}`, ...input };
            },
        };

        // Bound to a version once activated: its add-ons are booked beside it,
        // in the window the activation wrote.
        const writes = recordingWrites({ atomic: true });
        const bound = { ...WITHOUT_A_PERIOD, planVersion: { id: 'pv-standard', features: [] } };
        const activated = () => {
            const written = writes.onboarding[0];
            if (!written) return bound;
            return {
                ...bound,
                plan: written.planId,
                currentPeriodStart: written.periodStart,
                currentPeriodEnd: written.periodEnd,
            };
        };
        await routesIn(BERLIN, writes, {
            subscriptionBundles,
            subscriptionUsage: { findForTenant: async () => activated() },
        }).completeOnboardingSubscription(REQUEST, {
            ...STANDARD_MONTHLY,
            bundleVersionIds: ['bv-archive'],
        });

        assert.deepEqual(
            booked.map((input) => [isoOf(input.planPeriodEnd), input.planCalendar]),
            [[FEB28_IN_BERLIN, { timeZone: BERLIN, anchorDay: 31 }]],
        );
    });

    test('by an activation made step by step', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: at(NIGHT).getTime() });
        const writes = recordingWrites();

        await routesIn(BERLIN, writes).completeOnboardingSubscription(REQUEST, STANDARD_MONTHLY);

        assert.equal(writes.immediate.length, 1, 'the sequential path was not taken');
        assert.deepEqual(recorded(writes.immediate[0]), OPENED_IN_BERLIN);
    });

    test('by a scheduled change coming due', async () => {
        const { service, written } = materializationIn({ timeZone: BERLIN });

        await service.materializeDuePlanChanges(at(NIGHT));

        assert.deepEqual(recorded(written[0]), OPENED_IN_BERLIN);
    });

    test('by a tenant coming back before its deletion day', async () => {
        // Half past midnight on 20 October in Berlin, still the 19th in UTC;
        // a month on is half past midnight on 20 November there, in winter time.
        const tenant = await aTenantThatEnded();
        const cameBack = at('2026-10-19T22:30:00.000Z');

        await tenant.service.takeOut(
            TENANT,
            { plan: 'STANDARD', billingCycle: 'MONTHLY', planVersionId: V3.id },
            ADMIN,
            cameBack,
        );

        const row = tenant.subscription.row;
        assert.deepEqual(
            [
                isoOf(row.currentPeriodStart),
                isoOf(row.currentPeriodEnd),
                row.billingAnchorDay,
                row.billingTimeZone,
            ],
            ['2026-10-19T22:30:00.000Z', '2026-11-19T23:30:00.000Z', 20, BERLIN],
        );
    });
});

/** The run that applies due changes, in an installation that names `settings`. */
function materializationIn(settings) {
    const written = [];
    const service = scheduledChangeRun({
        query: {
            findDuePendingPlanChanges: async () => [
                {
                    tenantId: 't1',
                    pendingPlan: 'STANDARD',
                    pendingBillingCycle: 'MONTHLY',
                    pendingEffectiveAt: at(NIGHT),
                },
            ],
        },
        writes: {
            async changePlanImmediate(tenantId, input) {
                written.push(input);
                return { plan: input.planId, billingCycle: input.cycle, claimed: true };
            },
        },
        entitlements: { invalidateTenant() {} },
        settings,
    });
    return { service, written };
}

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a window opened in an installation that names no zone', () => {
    test('is counted in UTC, and records it', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: at(NIGHT).getTime() });
        const writes = recordingWrites();

        await routesIn(null, writes).changePlan(REQUEST, STANDARD_MONTHLY);

        assert.deepEqual(recorded(writes.immediate[0]), OPENED_IN_UTC);
    });

    test('and so is one a scheduled change opens', async () => {
        const { service, written } = materializationIn(null);

        await service.materializeDuePlanChanges(at(NIGHT));

        assert.deepEqual(recorded(written[0]), OPENED_IN_UTC);
    });
});

// @requirement SC-SUB-052 — A billing window keeps the calendar it was opened in
describe('an installation that changes its zone', () => {
    test('opens the next window in the zone it names now', async () => {
        const { service, written } = materializationIn({ timeZone: NEW_YORK });

        await service.materializeDuePlanChanges(at(NIGHT));

        // Half past six on the evening of 30 January in New York, and a month
        // on, the 30th clamped to 28 February, at half past six there.
        assert.deepEqual(recorded(written[0]), {
            currentPeriodStart: NIGHT,
            currentPeriodEnd: '2026-02-28T23:30:00.000Z',
            billingAnchorDay: 30,
            billingTimeZone: NEW_YORK,
        });
    });

    test('counts a window opened in Berlin on in Berlin', () => {
        // Told on 10 February: three months on is 10 May, and the first term
        // end after it is 31 May at half past midnight in Berlin.
        const reach = retirementReach(
            {
                plan: 'STANDARD',
                status: 'ACTIVE',
                billingCycle: 'MONTHLY',
                trialEndsAt: null,
                startedAt: at(NIGHT),
                currentPeriodStart: at(NIGHT),
                currentPeriodEnd: at(FEB28_IN_BERLIN),
                billingAnchorDay: 31,
                billingTimeZone: BERLIN,
                canceledAt: null,
                canceledEffectiveAt: null,
                pendingPlan: null,
                pendingBillingCycle: null,
                pendingEffectiveAt: null,
                pendingChangeVersionId: null,
                planVersion: { id: 'pv-1' },
            },
            at('2026-02-10T12:00:00Z'),
            NEW_YORK,
        );
        assert.equal(isoOf(reach.effectiveAt), '2026-05-30T22:30:00.000Z');
    });
});

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a window opened at half past midnight in Berlin, from end to end', () => {
    test('is rolled on and charged along the boundaries it stored', async () => {
        const window = initialPeriodWindow(at(NIGHT), 'MONTHLY', BERLIN);
        const columns = columnsOfPeriodOpened(window.start, window.end, BERLIN);
        assert.equal(billingAnchorDay(window.start, BERLIN), columns.billingAnchorDay);

        const rolled = computeNextPeriod(
            {
                currentPeriodEnd: columns.currentPeriodEnd,
                billingCycle: 'MONTHLY',
                billingAnchorDay: columns.billingAnchorDay,
                billingTimeZone: columns.billingTimeZone,
                canceledAt: null,
                canceledEffectiveAt: null,
            },
            at('2026-03-01T12:00:00Z'),
        );
        assert.deepEqual(
            [isoOf(columns.currentPeriodEnd), isoOf(rolled.currentPeriodEnd)],
            [FEB28_IN_BERLIN, MAR31_IN_BERLIN],
        );

        const account = anAccount({ subscription: { startedAt: window.start, ...columns } });
        await account.contract({
            effectiveFrom: window.start,
            lineItems: [line('plan', 'STANDARD', 49)],
        });
        await account.charge(window.start);
        account.roll(rolled.currentPeriodStart, rolled.currentPeriodEnd);
        await account.charge(rolled.currentPeriodStart);

        assert.deepEqual(
            account.ledger.rows.map((row) => [isoOf(row.periodStart), isoOf(row.periodEnd)]),
            [
                [NIGHT, FEB28_IN_BERLIN],
                [FEB28_IN_BERLIN, MAR31_IN_BERLIN],
            ],
        );
    });
});

describe('the period a rate is decided over', () => {
    test('is the first period counted in the installation’s zone', () => {
        const asked = [];
        const taxes = new TaxTreatments(
            { currency: 'EUR', vatRate: 19, timeZone: BERLIN, issuer: { country: 'DE' } },
            {
                name: 'recording',
                version: '1.0.0',
                decide: (request) => {
                    asked.push(request.period);
                    return {
                        supported: true,
                        treatment: { kind: 'standard', rate: 19, note: null, adapter: {} },
                    };
                },
            },
        );

        taxes.shown(at(NIGHT), 'MONTHLY');

        assert.equal(taxes.timeZone, BERLIN);
        assert.deepEqual(
            asked.map(({ from, until }) => [isoOf(from), isoOf(until)]),
            [[NIGHT, FEB28_IN_BERLIN]],
        );
    });

    test('of a contract ends where the contract does, if earlier, and is counted in the zone given', () => {
        const contract = { effectiveFrom: at(NIGHT), billingCycle: 'monthly' };
        assert.equal(isoOf(contractTaxPeriod(contract, BERLIN).until), FEB28_IN_BERLIN);
        assert.equal(isoOf(contractTaxPeriod(contract, 'UTC').until), FEB28_IN_UTC);
        const ending = { ...contract, effectiveUntil: at('2026-02-15T00:00:00Z') };
        assert.equal(isoOf(contractTaxPeriod(ending, BERLIN).until), '2026-02-15T00:00:00.000Z');
    });

    test('is counted by the contracts in the installation’s zone, UTC where it names none', () => {
        const repo = {};
        const subscribers = {};
        assert.equal(
            new SubscriptionContractService(repo, subscribers, null, null, { timeZone: BERLIN })
                .installationZone,
            BERLIN,
        );
        assert.equal(new SubscriptionContractService(repo, subscribers).installationZone, 'UTC');
    });
});
