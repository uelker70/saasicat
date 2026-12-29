// A contract refuses an add-on line every feature of which its plan line and
// its other add-on lines hold already — but only a line it adds. A line the
// contract in force carries is continued whatever covers it now, so that a
// booking that was running before stays cancellable and billed. Covered is
// measured against the features of the plan version the subscription is
// bound to; quotas do not count.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { givenPlanCatalogSource } from '../dist/billing/index.js';
import { aContractFreeze } from './helpers/a-contract-freeze.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const STANDARD = {
    id: 'STANDARD',
    name: 'Standard',
    marketed: true,
    monthlyNet: 49,
    yearlyNet: 490,
    quotas: { users: 8 },
    features: ['CORE', 'DMS', 'CALENDAR'],
};
const BUSINESS = {
    ...STANDARD,
    id: 'BUSINESS',
    name: 'Business',
    features: [...STANDARD.features, 'AUDIT'],
};
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [STANDARD, BUSINESS],
};

const FROM = new Date('2026-12-01T00:00:00.000Z');

/** A running booking as a source hands it to the freeze: one line, named by its add-on. */
function addOn(sourceKey, featuresSnapshot, { version = 1, title = sourceKey } = {}) {
    return {
        kind: 'bundle',
        sourceKey,
        sourceVersionId: `bv-${sourceKey.toLowerCase()}-${version}`,
        titleSnapshot: title,
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: 10,
        billingCycle: 'monthly',
        minimumTermUntil: null,
        featuresSnapshot: featuresSnapshot,
        quotaEffectsSnapshot: { storage: 5 },
        metadata: null,
    };
}

/** The contract in force, carrying the add-ons named by `keys`. */
function carrying(...keys) {
    return {
        id: 'in-force',
        status: 'active',
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        effectiveUntil: null,
        lineItems: [
            { kind: 'plan', sourceKey: 'STANDARD' },
            ...keys.map((sourceKey) => ({ kind: 'bundle', sourceKey })),
        ],
    };
}

/**
 * The freeze over a tenant bound to `plan`, whose bookings are `lines`, of
 * which those whose version is in `cancelled` have a declared cancellation,
 * and whose contract in force at the moment asked is `inForce(at)`.
 */
function freezeOver({ plan = STANDARD, lines = [], cancelled = [], inForce = () => null } = {}) {
    const asked = [];
    const written = [];
    const contracts = {
        async assertPartyFor() {},
        async findActiveByTenantId(_tenantId, at) {
            asked.push(at);
            return inForce(at);
        },
        async list() {
            return [];
        },
        async writeSuccessor(_previous, data) {
            written.push(data);
            return { id: 'successor', ...data };
        },
    };
    const entitlements = {
        ...NAMES_AS_WRITTEN,
        invalidateTenant() {},
        async computeContractLimits() {
            return {
                limits: { plan: plan.id, quotas: {}, features: new Set(plan.features) },
                leftOutBundleVersionIds: cancelled,
            };
        },
        async computeLimitsAfter() {
            return { plan: plan.id, quotas: {}, features: new Set(plan.features) };
        },
    };
    const source = {
        async findBoundPlanVersion() {
            return boundPlanVersion(plan, `pv-${plan.id.toLowerCase()}-1`);
        },
        async loadBookedBundles() {
            return {
                lineItems: lines,
                bundleVersionIds: lines.map((line) => line.sourceVersionId),
            };
        },
    };
    const service = aContractFreeze({
        catalogs: givenPlanCatalogSource(CATALOG),
        entitlements,
        contracts,
        source,
        discounts: discountsFromTheContract(contracts),
    });
    const freeze = (terms) =>
        service.freezeOnPlanChange('t1', plan.id, 'MONTHLY', FROM, null, terms);
    return { service, freeze, written, asked };
}

/** Asserts that `promise` refuses `bundleName` as covered by `coveredBy`. */
async function refusedAsCovered(promise, bundleName, coveredBy) {
    await assert.rejects(promise, (error) => {
        assert.equal(error.getStatus(), 422);
        assert.deepEqual(error.getResponse(), {
            code: 'BUNDLE_ALREADY_COVERED',
            message:
                `Every feature of ${bundleName} is already included in ${coveredBy}. ` +
                'Booking it would mean paying for them twice.',
            params: { bundleName, coveredBy },
        });
        return true;
    });
}

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('a first contract, with no contract in force', () => {
    test('refuses an add-on the plan holds every feature of, and writes nothing', async () => {
        const { freeze, written } = freezeOver({
            lines: [addOn('ALLROUND', ['DMS', 'CALENDAR'], { title: 'Premium Allround' })],
        });

        await refusedAsCovered(freeze(), 'Premium Allround', 'Standard');
        assert.deepEqual(written, []);
    });

    test('is refused when asked before the change, as a composition', async () => {
        const { service } = freezeOver({ lines: [addOn('ALLROUND', ['DMS'])] });

        await refusedAsCovered(
            service.assertContractFor(
                't1',
                { plan: 'STANDARD', planVersionId: null },
                { effectiveFrom: FROM, cycle: 'MONTHLY', endsAt: null },
            ),
            'ALLROUND',
            'Standard',
        );
    });

    test('writes an add-on the plan holds every feature of but one', async () => {
        const { freeze, written } = freezeOver({
            lines: [addOn('ALLROUND', ['DMS', 'CALENDAR', 'AUDIT'])],
        });

        await freeze();
        assert.deepEqual(
            written[0].lineItems
                .filter((line) => line.kind === 'bundle')
                .map((line) => line.sourceKey),
            ['ALLROUND'],
        );
    });

    test('writes an add-on that brings quotas only', async () => {
        const { freeze, written } = freezeOver({ lines: [addOn('STORAGE', [])] });

        await freeze();
        assert.equal(written.length, 1);
    });

    test('names the other add-on that holds the features', async () => {
        const { freeze } = freezeOver({
            lines: [
                addOn('ARCHIVE', ['ARCHIVE', 'AUDIT'], { title: 'Archive' }),
                addOn('AUDIT', ['AUDIT']),
            ],
        });

        await refusedAsCovered(freeze(), 'AUDIT', 'Archive');
    });

    test('names the plan first where the plan and another add-on hold the features together', async () => {
        const { freeze } = freezeOver({
            lines: [
                addOn('ARCHIVE', ['ARCHIVE', 'AUDIT'], { title: 'Archive' }),
                addOn('SUITE', ['AUDIT', 'DMS']),
            ],
        });

        await refusedAsCovered(freeze(), 'SUITE', 'Standard, Archive');
    });

    for (const order of [
        ['AUDIT_A', 'AUDIT_B'],
        ['AUDIT_B', 'AUDIT_A'],
    ]) {
        test(`of two that cover each other, refuses the one a browser drops, whichever comes first (${order.join(', ')})`, async () => {
            const { freeze } = freezeOver({ lines: order.map((key) => addOn(key, ['AUDIT'])) });

            await refusedAsCovered(freeze(), 'AUDIT_A', 'AUDIT_B');
        });
    }
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('a successor, beside the contract in force', () => {
    test('refuses an add-on it adds that the plan covers', async () => {
        const { freeze, written } = freezeOver({
            lines: [addOn('ARCHIVE', ['ARCHIVE']), addOn('ALLROUND', ['DMS', 'CALENDAR'])],
            inForce: () => carrying('ARCHIVE'),
        });

        await refusedAsCovered(freeze(), 'ALLROUND', 'Standard');
        assert.deepEqual(written, []);
    });

    test('refuses an add-on it adds that a carried one covers, naming that one', async () => {
        const { freeze } = freezeOver({
            lines: [
                addOn('ARCHIVE', ['ARCHIVE', 'AUDIT'], { title: 'Archive' }),
                addOn('AUDIT', ['AUDIT']),
            ],
            inForce: () => carrying('ARCHIVE'),
        });

        await refusedAsCovered(freeze(), 'AUDIT', 'Archive');
    });

    test('refuses an added add-on a carried one covers, even where the order would keep the added one', async () => {
        const { freeze } = freezeOver({
            lines: [addOn('AUDIT_B', ['AUDIT']), addOn('AUDIT_A', ['AUDIT'])],
            inForce: () => carrying('AUDIT_A'),
        });

        await refusedAsCovered(freeze(), 'AUDIT_B', 'AUDIT_A');
    });

    test('asks for the contract in force on the day the new one takes effect', async () => {
        const { freeze, asked, written } = freezeOver({
            lines: [addOn('ALLROUND', ['DMS'])],
            inForce: (at) => (at.getTime() === FROM.getTime() ? carrying('ALLROUND') : null),
        });

        await freeze();
        assert.deepEqual(asked.slice(0, 1), [FROM]);
        assert.equal(written.length, 1);
    });

    describe('continues a covered add-on the contract in force carries', () => {
        const covered = addOn('ALLROUND', ['DMS', 'CALENDAR'], { title: 'Premium Allround' });

        test('when another add-on is booked beside it', async () => {
            const { freeze, written } = freezeOver({
                lines: [covered, addOn('ARCHIVE', ['ARCHIVE'])],
                inForce: () => carrying('ALLROUND'),
            });

            await freeze();
            assert.equal(written.length, 1);
        });

        test('when it is itself cancelled and keeps its line until the cancellation lands', async () => {
            const { freeze, written } = freezeOver({
                lines: [covered],
                inForce: () => carrying('ALLROUND'),
            });

            await freeze();
            assert.equal(written.length, 1);
        });

        test('when another add-on is cancelled', async () => {
            const { freeze, written } = freezeOver({
                lines: [covered],
                inForce: () => carrying('ALLROUND', 'ARCHIVE'),
            });

            await freeze();
            assert.equal(written.length, 1);
        });

        test('when the operator composes the contract again in full', async () => {
            const { service } = freezeOver({
                lines: [covered],
                inForce: () => carrying('ALLROUND'),
            });

            const composed = await service.composeOnPlanChange('t1', 'STANDARD', 'MONTHLY', FROM);
            assert.equal(composed.lineItems.filter((line) => line.kind === 'bundle').length, 1);
        });

        test('when its booking moves to its next version', async () => {
            const next = addOn('ALLROUND', ['DMS', 'CALENDAR'], { version: 2 });
            const { freeze, written } = freezeOver({
                lines: [next],
                inForce: () => carrying('ALLROUND'),
            });

            await freeze({
                addOnSwitch: {
                    subscriptionBundleId: 'sb-1',
                    fromBundleVersionId: 'bv-allround-1',
                    bundleVersionId: next.sourceVersionId,
                    effectiveAt: FROM,
                },
            });
            assert.equal(written.length, 1);
        });

        test('when the plan it moves to covers it', async () => {
            const { freeze, written } = freezeOver({
                plan: BUSINESS,
                lines: [addOn('AUDITOR', ['AUDIT'])],
                inForce: () => carrying('AUDITOR'),
            });

            await freeze();
            assert.equal(written.length, 1);
        });
    });

    test('refuses a plan change whose plan covers an add-on the contract in force does not carry', async () => {
        const { freeze } = freezeOver({
            plan: BUSINESS,
            lines: [addOn('AUDITOR', ['AUDIT'])],
            inForce: () => carrying(),
        });

        await refusedAsCovered(freeze(), 'AUDITOR', 'Business');
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('a covered add-on whose cancellation is declared', () => {
    const covered = addOn('ALLROUND', ['DMS', 'CALENDAR'], { title: 'Premium Allround' });

    test('goes into a first contract, and runs to its date there', async () => {
        const { freeze, written } = freezeOver({
            lines: [covered],
            cancelled: [covered.sourceVersionId],
        });

        await freeze();
        assert.deepEqual(
            written[0].lineItems
                .filter((line) => line.kind === 'bundle')
                .map((line) => line.sourceKey),
            ['ALLROUND'],
        );
        assert.deepEqual(written[0].entitlementSnapshot.leftOutBundleVersionIds, [
            covered.sourceVersionId,
        ]);
    });

    test('goes into a successor that does not carry it', async () => {
        const { freeze, written } = freezeOver({
            lines: [addOn('ARCHIVE', ['ARCHIVE']), covered],
            cancelled: [covered.sourceVersionId],
            inForce: () => carrying('ARCHIVE'),
        });

        await freeze();
        assert.equal(written.length, 1);
    });

    test('lets no other covered add-on through: only its own cancellation counts', async () => {
        const { freeze } = freezeOver({
            lines: [addOn('ARCHIVE', ['ARCHIVE']), covered],
            cancelled: ['bv-archive-1'],
        });

        await refusedAsCovered(freeze(), 'Premium Allround', 'Standard');
    });

    test('still covers another add-on the contract adds, because it runs until its date', async () => {
        const { freeze } = freezeOver({
            lines: [addOn('AUDIT', ['AUDIT']), addOn('ARCHIVE', ['ARCHIVE', 'AUDIT'])],
            cancelled: ['bv-archive-1'],
        });

        await refusedAsCovered(freeze(), 'AUDIT', 'ARCHIVE');
    });

    test('is never the one of two covering each other that falls, even where the order would drop it', async () => {
        const { freeze } = freezeOver({
            lines: [addOn('AUDIT_A', ['AUDIT']), addOn('AUDIT_B', ['AUDIT'])],
            cancelled: ['bv-audit_a-1'],
        });

        await refusedAsCovered(freeze(), 'AUDIT_B', 'AUDIT_A');
    });

    test('lets an added add-on that covers it through, together with it', async () => {
        const { freeze, written } = freezeOver({
            lines: [addOn('AUDIT', ['AUDIT']), addOn('ARCHIVE', ['ARCHIVE', 'AUDIT'])],
            cancelled: ['bv-audit-1'],
        });

        await freeze();
        assert.deepEqual(
            written[0].lineItems
                .filter((line) => line.kind === 'bundle')
                .map((line) => line.sourceKey),
            ['AUDIT', 'ARCHIVE'],
        );
    });
});

test('a subscription started again carries no add-on, so none is refused', async () => {
    const { service } = freezeOver({ lines: [addOn('ALLROUND', ['DMS'])] });

    const composed = await service.composeFor(
        't1',
        { plan: 'STANDARD', planVersionId: null, startsAgain: true },
        { effectiveFrom: FROM, cycle: 'MONTHLY', endsAt: null },
    );
    assert.deepEqual(
        composed.lineItems.filter((line) => line.kind === 'bundle'),
        [],
    );
});
