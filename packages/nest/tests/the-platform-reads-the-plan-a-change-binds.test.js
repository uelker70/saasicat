// Where the platform is composed, what the plan a subscription is set to move
// to holds is read from the plan versions and, failing that, from the
// catalogue, by the service the add-on routes ask. It reads through optional
// injections, so what proves they are bound is the platform itself, started: a
// scheduled change whose version neither holds is refused with a sentence that
// names each of them as asked, not as missing. An add-on retirement asks only
// whether an add-on runs beside those plans, so it reads nothing of the kind,
// and the same change stops none of its answers.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';

import { BundleVersionRetirementService, PlansAheadService } from '../dist/billing/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { answersEverything, bootable } from './helpers/operator-routes.js';
import { usageRecord } from './helpers/subscription-fixtures.js';

const MOVE = new Date('2027-01-01T00:00:00.000Z');

/** A Standard subscription set to move to a plan nothing knows on 1 January. */
const MOVING = usageRecord({
    id: 'sub-1',
    plan: 'STANDARD',
    planVersion: { id: 'pv-standard-1', planId: 'STANDARD', version: 1, features: ['DMS'] },
    pendingPlan: 'NOWHERE',
    pendingBillingCycle: 'YEARLY',
    pendingEffectiveAt: MOVE,
});

/** What the platform says where neither the plan versions nor the catalogue hold it, both asked. */
const BOTH_ASKED =
    "The change scheduled for subscription sub-1 to plan 'NOWHERE' binds the version on sale, " +
    "and what that version holds cannot be read: no version of plan 'NOWHERE' is on sale on " +
    "2027-01-01T00:00:00.000Z, and the plan catalogue has no plan 'NOWHERE'.";

/** A booking of version 1 of an add-on being retired, cancelled before it was told. */
const BOOKING = {
    id: 'sb-1',
    subscriptionId: 'sub-1',
    bundleVersionId: 'bv-1',
    canceledAt: new Date('2026-05-01T00:00:00.000Z'),
    canceledEffectiveAt: new Date('2099-01-01T00:00:00.000Z'),
};

/** An add-on version priced alike beside every plan, in both rhythms. */
const pricedForEveryPlan = (id) => ({
    id,
    bundleId: 'b-archive',
    bundleKey: 'ARCHIVE',
    compatibility: {},
    pricingOverrides: [],
    monthlyNet: '9.90',
    yearlyNet: '99.00',
});

/** The notices of a subscription that was told nothing. */
const TOLD_NOTHING = { listForSubscription: async () => [] };

/** The platform with every feature on, over `own` ports where given, started. */
async function started(own = {}) {
    const options = bootable();
    options.persistence.tenantBilling.subscriptionNotices = answersEverything(TOLD_NOTHING);
    for (const [group, ports] of Object.entries(own)) {
        for (const [name, port] of Object.entries(ports)) {
            options.persistence[group][name] = answersEverything(port);
        }
    }
    return Test.createTestingModule({ imports: [SaaSiCatModule.forRoot(options)] }).compile();
}

describe('the plans a subscription is set to move to, where the platform is composed', () => {
    test('are read from the plan versions on sale on the day of the move', async () => {
        const moduleRef = await started({
            catalog: {
                planRepository: {
                    findActivePlanVersion: async (planKey, asOf) =>
                        planKey === 'BUSINESS' && asOf.getTime() === MOVE.getTime()
                            ? { id: 'pv-business-3', planId: 'BUSINESS', features: ['DMS', 'SIGN'] }
                            : null,
                },
            },
        });
        const ahead = await moduleRef
            .get(PlansAheadService, { strict: false })
            .of({ ...MOVING, pendingPlan: 'BUSINESS' });
        assert.deepEqual(
            ahead.map((plan) => [plan.planKey, plan.features]),
            [['BUSINESS', ['DMS', 'SIGN']]],
        );
        await moduleRef.close();
    });

    test('ask the plan versions and the catalogue, and say so where neither holds the plan', async () => {
        const moduleRef = await started();
        await assert.rejects(() => moduleRef.get(PlansAheadService, { strict: false }).of(MOVING), {
            message: BOTH_ASKED,
        });
        await moduleRef.close();
    });

    test('are not read by an add-on retirement, which asks only whether the add-on runs beside them', async () => {
        const moduleRef = await started({
            tenantBilling: {
                bundleVersionRetirements: {
                    list: async () => [
                        {
                            retired: { bundleVersionId: 'bv-1', bundleKey: 'ARCHIVE', version: 1 },
                            replacement: { bundleVersionId: 'bv-2', version: 2 },
                        },
                    ],
                },
                subscriptionUsagePort: { listByIds: async () => [{ subscription: MOVING }] },
            },
            entitlement: { subscriptionBundleRepository: { findById: async () => BOOKING } },
            catalog: {
                bundleRepository: { findVersionById: async (id) => pricedForEveryPlan(id) },
            },
        });
        const retirements = moduleRef.get(BundleVersionRetirementService, { strict: false });
        const refusal = await retirements.refusalToReinstate(
            'sub-1',
            'sb-1',
            new Date('2026-06-01T00:00:00Z'),
        );
        assert.equal(refusal?.code, 'BUNDLE_RETIREMENT_REINSTATE_REFUSED');
        await moduleRef.close();
    });
});
