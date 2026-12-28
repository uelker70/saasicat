// What a plan beside an add-on holds is what the version the subscription is
// bound to holds — or, for a plan it is set to move to, the version that move
// binds: the version a scheduled change names, the one it keeps, or the one on
// sale on the day it lands; the replacement a retirement names.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PlansAheadService, givenPlanCatalogSource } from '../dist/billing/index.js';
import { subscriptionOf } from './helpers/add-on-retirement-fixtures.js';
import { bookingLockOver } from './helpers/subscription-bundle-routes.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const MOVE = new Date('2027-01-01T00:00:00.000Z');

/** A Standard subscription bound to v1, which holds DMS. */
const BOUND = subscriptionOf('t1', {
    planVersion: { id: 'pv-standard-1', planId: 'STANDARD', version: 1, features: ['DMS'] },
}).subscription;

/** Plan versions read by id, and on sale by plan — each read recorded. */
function versions({ byId = {}, onSale = {} } = {}) {
    const reads = [];
    return {
        reads,
        async findVersionById(id) {
            reads.push(['id', id]);
            return byId[id] ?? null;
        },
        async findActivePlanVersion(planKey, asOf) {
            reads.push(['on-sale', planKey, asOf.toISOString()]);
            return onSale[planKey] ?? null;
        },
    };
}

const changeTo = (pendingPlan, fields = {}) => ({
    ...BOUND,
    pendingPlan,
    pendingBillingCycle: 'YEARLY',
    pendingEffectiveAt: MOVE,
    ...fields,
});

const featuresAhead = async (service, subscription) =>
    (await service.of(subscription)).map((plan) => [plan.planKey, plan.by, plan.features]);

describe('a plan a scheduled change moves to holds what the version it binds holds', () => {
    test('the version the change names', async () => {
        const plans = versions({ byId: { 'pv-pro-3': { id: 'pv-pro-3', features: ['AUDIT'] } } });
        const service = new PlansAheadService(null, plans);

        const ahead = await featuresAhead(
            service,
            changeTo('PRO', { pendingChangeVersionId: 'pv-pro-3' }),
        );

        assert.deepEqual(ahead, [['PRO', 'change', ['AUDIT']]]);
        assert.deepEqual(plans.reads, [['id', 'pv-pro-3']]);
    });

    test('the version bound, where the change keeps the plan and names none', async () => {
        const plans = versions();
        const service = new PlansAheadService(null, plans);

        const ahead = await featuresAhead(service, changeTo('STANDARD'));

        assert.deepEqual(ahead, [['STANDARD', 'change', ['DMS']]]);
        assert.deepEqual(plans.reads, []);
    });

    test('the version of another plan on sale on the day it lands, where it names none', async () => {
        const plans = versions({ onSale: { PRO: { id: 'pv-pro-2', features: ['CALENDAR'] } } });
        const service = new PlansAheadService(null, plans);

        const ahead = await featuresAhead(service, changeTo('PRO'));

        assert.deepEqual(ahead, [['PRO', 'change', ['CALENDAR']]]);
        assert.deepEqual(plans.reads, [['on-sale', 'PRO', MOVE.toISOString()]]);
    });

    test('the catalogue’s plan, where no version is read', async () => {
        const catalogs = givenPlanCatalogSource({
            plans: [{ id: 'PRO', features: ['EXPORT'], quotas: {} }],
        });
        const service = new PlansAheadService(null, versions(), catalogs);

        const ahead = await featuresAhead(service, changeTo('PRO'));

        assert.deepEqual(ahead, [['PRO', 'change', ['EXPORT']]]);
    });

    test('is not guessed where neither a version nor the catalogue says', async () => {
        const named = new PlansAheadService(null, versions());
        const unnamed = new PlansAheadService(null, null, null);

        await assert.rejects(
            () => named.of(changeTo('PRO', { pendingChangeVersionId: 'pv-gone' })),
            {
                message:
                    "The change scheduled for subscription sub-t1 to plan 'PRO' binds version " +
                    "'pv-gone', and what that version holds cannot be read: the plan repository " +
                    "has no version 'pv-gone'.",
            },
        );
        await assert.rejects(() => unnamed.of(changeTo('PRO')), {
            message:
                "The change scheduled for subscription sub-t1 to plan 'PRO' binds the version " +
                'on sale, and what that version holds cannot be read: no plan repository is ' +
                'bound (PLAN_REPOSITORY_TOKEN), and no plan catalogue is bound ' +
                '(PLAN_CATALOG_SOURCE_TOKEN).',
        });
    });

    test('says what is missing where a repository and a catalogue are bound and neither has it', async () => {
        const service = new PlansAheadService(
            null,
            versions(),
            givenPlanCatalogSource({
                schemaVersion: 1,
                app: { name: 'Demo' },
                currency: 'EUR',
                plans: [],
            }),
        );
        await assert.rejects(() => service.of(changeTo('PRO')), {
            message:
                "The change scheduled for subscription sub-t1 to plan 'PRO' binds the version on " +
                'sale, and what that version holds cannot be read: no version of plan ' +
                "'PRO' is on sale on 2027-01-01T00:00:00.000Z, and the plan catalogue has no " +
                "plan 'PRO'.",
        });
    });

    test('and nothing is read where nothing is scheduled', async () => {
        const plans = versions();

        assert.deepEqual(await new PlansAheadService(null, plans).of(BOUND), []);
        assert.deepEqual(plans.reads, []);
    });
});

describe('a plan a retirement moves to holds what its replacement holds', () => {
    test('as the notice states it', async () => {
        const told = {
            replacement: { planKey: 'BASIC', features: ['NOTES'] },
            billingCycle: 'YEARLY',
            effectiveAt: MOVE.toISOString(),
        };
        const service = new PlansAheadService({ toldRetirementsOf: async () => [told] });

        assert.deepEqual(await featuresAhead(service, BOUND), [['BASIC', 'retirement', ['NOTES']]]);
    });
});

describe('an activation books its add-ons beside the version it bound', () => {
    test('read back once after the plan is set', async () => {
        const booked = [];
        const judged = [];
        let reads = 0;
        const activated = { ...BOUND, status: 'TRIAL', currentPeriodEnd: null };
        const routes = tenantBillingRoutes({
            entitlements: {
                computeLimits: async () => ({ plan: 'STANDARD', quotas: {}, features: new Set() }),
                ...NAMES_AS_WRITTEN,
                invalidateTenant() {},
            },
            planPreview: {
                preview: async () => ({
                    blockers: [],
                    target: { planVersionId: null },
                    addOnsEnding: [],
                }),
            },
            subscriptionUsage: {
                findForTenant: async () => {
                    reads += 1;
                    return activated;
                },
            },
            usageSnapshot: { snapshot: async () => ({}) },
            subscriptionWrite: {
                async changePlanImmediate(tenantId, input) {
                    return { plan: input.planId, billingCycle: input.cycle, claimed: true };
                },
            },
            tenantIdResolver: () => 't1',
            userIdResolver: () => 'u1',
            // The lock reads the subscription through its own store.
            bookingLock: bookingLockOver({
                subscriptionUsage: { findForTenant: async () => activated },
            }),
            subscriptionBundles: {
                ...NAMES_AS_WRITTEN,
                featureNeedsOf: async () => null,
                refusedInSelection: async (_ids, booking) => {
                    judged.push(booking.planFeatures);
                    return new Map();
                },
                addBundleToSubscription: async (input) => {
                    booked.push(input);
                    return { id: `booked-${booked.length}`, ...input };
                },
            },
        });

        await routes.completeOnboardingSubscription(
            { user: { tenantId: 't1', sub: 'u1' }, headers: {} },
            { plan: 'STANDARD', billingCycle: 'YEARLY', bundleVersionIds: ['bv-a', 'bv-b'] },
        );

        assert.deepEqual(judged, [['DMS']], 'the choice is judged together, beside it');
        assert.deepEqual(
            booked.map((input) => input.planFeatures),
            [['DMS'], ['DMS']],
        );
        assert.equal(reads, 2, 'once to check, once to read what was bound');
    });
});
