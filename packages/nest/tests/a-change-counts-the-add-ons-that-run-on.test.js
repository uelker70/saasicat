// What a change of plan, plan version or rhythm leaves a tenant with: the plan
// version it binds, the add-ons still running on the day it takes effect, and
// the limits agreed specially. Usage is held against that, the page is shown
// that, and the contract of the change grants that.
//
// The tenant is on Standard (3 users, 25 GB); Professional has 8 users and the
// same 25 GB. Allround adds 250 GB and DMS. It is 16 November; the period ends
// on 1 December. The preview, the switch, the entitlements, the contract and
// its freeze are the platform's own, over one subscription kept in memory.

// @requirement SC-CHG-035 — A change of plan is refused where today's usage would not fit after it

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import {
    AddOnsBesideAChangeService,
    PlanChangePreviewService,
    SubscriptionContractFreezeService,
    VersionOfferService,
    VersionSwitchService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { EntitlementService } from '../dist/entitlement/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import {
    FakeSubscriptionContractRepository,
    FakeTransactionRunner,
} from '../dist/testing/index.js';
import { utc } from './helpers/charge-journal.js';
import { partiesNamed } from './helpers/contract-parties.js';
import { addOn, pricedLine } from './helpers/covered-add-ons.js';
import { bookingLockOver } from './helpers/subscription-bundle-routes.js';
import { REQUEST, boundPlanVersion, usageRecord } from './helpers/subscription-fixtures.js';
import { tenantBillingRoutes } from './helpers/tenant-billing-routes.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';

const NOVEMBER = utc('2026-11-01');
const NOW = utc('2026-11-16');
const DECEMBER = utc('2026-12-01');
const DAY = 86_400_000;

const plan = (id, name, monthlyNet, quotas, features) => ({
    id,
    name,
    tagline: '',
    marketed: true,
    monthlyNet,
    yearlyNet: monthlyNet * 10,
    quotas,
    features,
});
// In catalogue order, which ranks them.
const PLANS = {
    BASIC: plan('BASIC', 'Basic', 19, { users: 1, storageGb: 5 }, ['CORE']),
    STANDARD: plan('STANDARD', 'Standard', 49, { users: 3, storageGb: 25 }, ['CORE', 'EXPORT']),
    PROFESSIONAL: plan('PROFESSIONAL', 'Professional', 99, { users: 8, storageGb: 25 }, [
        'CORE',
        'EXPORT',
        'REPORTS',
    ]),
    UNLIMITED: plan('UNLIMITED', 'Unlimited', 199, { users: 50, storageGb: -1 }, ['CORE']),
};
const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: Object.values(PLANS),
};

/** Version 1 of `planId`, bound and on sale; `version` names another. */
const versionOfPlan = (planId, overrides = {}) => ({
    ...boundPlanVersion(PLANS[planId], `pv-${planId.toLowerCase()}`),
    version: 1,
    publishedAt: '2026-01-01T00:00:00.000Z',
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: null,
    endsAt: null,
    ...overrides,
});
/** Version 2 of Standard with `quotas` and without exports: taken at the end of the term. */
const standard2 = (quotas) =>
    versionOfPlan('STANDARD', { id: 'pv-standard-2', version: 2, features: ['CORE'], quotas });
/** It holds 10 GB where version 1 holds 25, for as many users. */
const LESS_STORAGE = standard2({ users: 3, storageGb: 10 });

const ADD_ONS = {
    allround: addOn('bv-allround', 'Allround', ['DMS'], 25, { quotas: { storageGb: 250 } }),
    // Version 2 of Allround brings less storage, and signing instead of DMS.
    allround2: addOn('bv-allround-2', 'Allround', ['SIGN'], 25, {
        version: 2,
        quotas: { storageGb: 100 },
    }),
    storage: addOn('bv-storage', 'Storage', [], 5, { quotas: { storageGb: 50 } }),
    endless: addOn('bv-endless', 'Endless', [], 50, { quotas: { storageGb: -1 } }),
    calls: addOn('bv-calls', 'Calls', [], 5, { quotas: { calls: 100 } }),
    // Sold beside Standard only: it cannot run on Professional.
    standardOnly: addOn('bv-standard-only', 'Archive', ['ARCHIVE'], 10, {
        quotas: { storageGb: 250 },
        compatibility: { planIds: ['STANDARD'] },
    }),
};

/** A booking of `version`, as a store hands it out; `overrides` are its cancellation or switch. */
const booked = (version, overrides = {}) => ({
    id: `sb-${version.id}`,
    subscriptionId: 'sub-1',
    bundleVersionId: version.id,
    billingCycle: 'MONTHLY',
    startedAt: NOVEMBER,
    currentPeriodStart: NOVEMBER,
    currentPeriodEnd: DECEMBER,
    minimumTermEndsAt: null,
    canceledAt: null,
    canceledEffectiveAt: null,
    pendingBundleVersionId: null,
    pendingVersionEffectiveAt: null,
    ...overrides,
});
/** The same, cancelled for `at`. */
const endingOn = (version, at) =>
    booked(version, { canceledAt: NOVEMBER, canceledEffectiveAt: at });

/**
 * A tenant with `bookings` beside its plan that uses `usage`, and the platform
 * around it. `subscription` are fields of its row, special limits included;
 * `config` names the plans a trial or a pilot grants; `offered` is the version
 * of Standard on sale; `withdrawn` the features withdrawn since 1 November;
 * `told` the retirements its bookings were told of; `bundleModule: false`
 * installs no add-ons, and `readsVersions: false` a catalogue given as a file,
 * whose plan versions nothing reads.
 */
async function aTenant(
    t,
    {
        planId = 'STANDARD',
        bookings = [],
        usage = {},
        subscription = {},
        config = null,
        offered = null,
        withdrawn = [],
        told = [],
        bundleModule = true,
        readsVersions = true,
    } = {},
) {
    t.mock.timers.enable({ apis: ['Date'], now: NOVEMBER.getTime() });
    const catalogs = givenPlanCatalogSource(CATALOG);
    const row = usageRecord({
        id: 'sub-1',
        tenantId: 't1',
        plan: planId,
        planVersion: versionOfPlan(planId),
        billingCycle: 'MONTHLY',
        startedAt: NOVEMBER,
        currentPeriodStart: NOVEMBER,
        currentPeriodEnd: DECEMBER,
        trialEntitlementPlan: null,
        customLimits: null,
        ...subscription,
    });
    // The version bound first: a store answers its identifier with what is bound.
    const versions = [
        row.planVersion,
        ...Object.keys(PLANS).map((id) => versionOfPlan(id)),
        ...(offered ? [offered] : []),
    ];
    const read = async () => ({ ...row, planVersionId: row.planVersion.id });
    const store = {
        listBySubscription: async () => bookings.map((one) => ({ ...one })),
        listActiveBySubscription: async (_subscriptionId, asOf) =>
            bookings
                .filter((one) => one.canceledAt === null || one.canceledEffectiveAt > asOf)
                .map((one) => ({ ...one })),
    };
    const addOnById = (id) => Object.values(ADD_ONS).find((version) => version.id === id) ?? null;
    const addOnVersions = { findVersionById: async (id) => addOnById(id) };
    const plans = {
        findVersionById: async (id) => versions.find((version) => version.id === id) ?? null,
        findActivePlanVersion: async (planKey) =>
            offered?.planId === planKey ? offered : versionOfPlan(planKey),
    };
    const contracts = new FakeSubscriptionContractRepository();
    const entitlements = new EntitlementService(
        catalogs,
        { findByTenantId: read },
        { findActive: async (id) => versionOfPlan(id) },
        new FakeTransactionRunner(),
        config,
        bundleModule ? store : null,
        bundleModule ? addOnVersions : null,
        contracts,
        null,
        {
            list: async () =>
                withdrawn.map((featureKey) => ({
                    id: `fw-${featureKey}`,
                    featureKey,
                    reason: 'The service behind it stopped.',
                    effectiveFrom: NOVEMBER,
                    liftedFrom: null,
                })),
        },
    );
    const contractService = new SubscriptionContractService(contracts, {
        requireForTenant: async () => ({ id: 'subscriber-t1' }),
        contractPartyFor: async () => ({
            parties: partiesNamed('Autohaus Schmidt GmbH'),
            origin: null,
        }),
    });
    const freeze = new SubscriptionContractFreezeService(
        catalogs,
        entitlements,
        contractService,
        {
            findBoundPlanVersion: async () => row.planVersion,
            async loadBookedBundles() {
                const running = bundleModule
                    ? await store.listActiveBySubscription('sub-1', new Date())
                    : [];
                return {
                    lineItems: running.map((one) => {
                        const version = addOnById(one.bundleVersionId);
                        return { ...pricedLine(version), quotaEffectsSnapshot: version.quotas };
                    }),
                    bundleVersionIds: running.map((one) => one.bundleVersionId),
                };
            },
        },
        discountsFromTheContract(contractService),
        undefined,
        undefined,
        null,
        null,
        plans,
        null,
        null,
        undefined,
        null,
        { findByTenantIdLocked: async () => ({ planVersionId: row.planVersion.id }) },
    );
    const subscriptionUsage = { findForTenant: read };
    const usageSnapshot = { snapshot: async () => usage };
    const addOnsAhead = { of: async () => told };
    const planPreview = new PlanChangePreviewService(
        catalogs,
        entitlements,
        subscriptionUsage,
        usageSnapshot,
        null,
        null,
        bundleModule ? store : null,
        contracts,
        readsVersions ? plans : null,
        bundleModule ? addOnVersions : null,
        bundleModule ? addOnsAhead : null,
    );
    const scheduled = [];
    const bind = (id, billingCycle) =>
        Object.assign(row, {
            plan: versions.find((version) => version.id === id).planId,
            planVersion: versions.find((version) => version.id === id),
            billingCycle,
            pendingPlan: null,
            pendingBillingCycle: null,
            pendingEffectiveAt: null,
        });
    const subscriptionWrite = {
        async changePlanImmediate(_tenantId, input) {
            bind(input.quotedPlanVersionId ?? row.planVersion.id, input.cycle);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
        async schedulePlanChange(_tenantId, input) {
            scheduled.push(input);
            return { claimed: true };
        },
    };
    const weighs = new AddOnsBesideAChangeService(
        bundleModule ? store : null,
        bundleModule ? addOnVersions : null,
        null,
        catalogs,
        null,
        entitlements,
        plans,
        bundleModule ? addOnsAhead : null,
    );
    const lock = bookingLockOver({ subscriptionUsage, entitlements, bookings: store, contracts });
    const switches = new VersionSwitchService(
        new VersionOfferService(subscriptionUsage, plans, null, null, null, weighs, contracts),
        subscriptionUsage,
        usageSnapshot,
        subscriptionWrite,
        entitlements,
        freeze,
        null,
        null,
        null,
        lock,
        weighs,
    );
    const routes = tenantBillingRoutes({
        entitlements,
        planPreview,
        subscriptionUsage,
        usageSnapshot,
        subscriptionWrite,
        tenantIdResolver: () => 't1',
        userIdResolver: () => 'u1',
        contractFreeze: freeze,
        bookings: store,
        contracts,
        bookingLock: lock,
    });
    // A subscription outside a trial has been under a contract from its first
    // day, with the add-ons booked then and none of them cancelled.
    if (row.status !== 'TRIAL') {
        await freeze.freezeOnPlanChange('t1', row.plan, 'MONTHLY', NOVEMBER, null);
    }
    t.mock.timers.setTime(NOW.getTime());
    const preview = (target, cycle = 'MONTHLY', options) =>
        planPreview.preview('t1', target, cycle, new Date(), options);
    const grants = () => {
        entitlements.invalidateTenant('t1');
        return entitlements.computeLimits('t1', new Date());
    };
    return {
        scheduled,
        contracts,
        preview,
        grants,
        /** Asks the plan route for the change the preview showed. */
        async change(target, billingCycle = 'MONTHLY') {
            const { planVersionId } = (await preview(target, billingCycle)).target;
            return routes.changePlan(REQUEST, { plan: target, billingCycle, planVersionId });
        },
        take: () => switches.take('t1', offered.id, new Date()),
        blockersOfStartingAgain: (target) =>
            planPreview.blockersOfStartingAgain('t1', target, 'MONTHLY', new Date()),
        /**
         * The change to `versionId` as the run of its day leaves the tenant:
         * each add-on moved by then on the version it moved onto, the version
         * bound, and the contract written.
         */
        async land(versionId, billingCycle, at) {
            t.mock.timers.setTime(at.getTime());
            for (const one of bookings) {
                const moves =
                    told.find((ahead) => ahead.subscriptionBundleId === one.id) ??
                    (one.pendingBundleVersionId && {
                        replacementBundleVersionId: one.pendingBundleVersionId,
                        effectiveAt: one.pendingVersionEffectiveAt.toISOString(),
                    });
                if (moves && new Date(moves.effectiveAt) <= at) {
                    one.bundleVersionId = moves.replacementBundleVersionId;
                }
            }
            bind(versionId, billingCycle);
            await freeze.freezeOnPlanChange('t1', row.plan, billingCycle, at, null);
            return grants();
        },
    };
}

/** The codes of what a preview refuses. */
const refusals = (preview) => preview.blockers.map((blocker) => blocker.code);
/** The codes of what a preview warns of. */
const warnings = (preview) => preview.warnings.map((warning) => warning.code);
/** What each quota allows once the change has taken effect, as the preview says it. */
const limitsThen = (preview) =>
    Object.fromEntries(
        Object.entries(preview.limitsCheck).map(([key, { targetMax }]) => [key, targetMax]),
    );

describe('a change made now counts the add-ons that run on', () => {
    test('storage within the plan and the add-on is no reason to refuse a larger plan', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { users: 2, storageGb: 100 },
        });

        const preview = await tenant.preview('PROFESSIONAL');

        assert.deepEqual(refusals(preview), []);
        assert.deepEqual(preview.limitsCheck.storageGb, {
            used: 100,
            currentMax: 275,
            targetMax: 275,
            exceeded: false,
        });
        assert.deepEqual(preview.target.plan.quotas, { users: 8, storageGb: 25 }, 'the plan’s own');
    });

    test('a feature the add-on goes on bringing is neither lost nor gained', async (t) => {
        const tenant = await aTenant(t, { bookings: [booked(ADD_ONS.allround)] });

        const preview = await tenant.preview('PROFESSIONAL');

        assert.deepEqual(preview.featuresLost, []);
        assert.deepEqual(preview.featuresGained, ['REPORTS']);
        assert.deepEqual(preview.warnings, []);
    });

    for (const [what, bookings, limit] of [
        ['no add-on', [], 25],
        ['one add-on', [booked(ADD_ONS.allround)], 275],
        ['two add-ons', [booked(ADD_ONS.allround), booked(ADD_ONS.storage)], 325],
    ]) {
        test(`with ${what}, ${limit} GB fit and one more is refused`, async (t) => {
            const usage = { storageGb: limit };
            const tenant = await aTenant(t, { bookings, usage });
            assert.deepEqual(refusals(await tenant.preview('PROFESSIONAL')), []);

            usage.storageGb = limit + 1;
            const { blockers } = await tenant.preview('PROFESSIONAL');

            assert.deepEqual(
                blockers.map(({ code, params }) => [code, params]),
                [
                    [
                        'QUOTA_OVER_TARGET',
                        {
                            used: `${limit + 1}.0`,
                            targetMax: limit,
                            quotaKey: 'storageGb',
                            planName: 'Professional',
                        },
                    ],
                ],
            );
        });
    }

    test('unlimited in the plan or in an add-on holds any usage', async (t) => {
        const usage = { storageGb: 100_000 };
        const onUnlimited = await aTenant(t, { bookings: [booked(ADD_ONS.storage)], usage });
        const unlimitedPlan = await onUnlimited.preview('UNLIMITED');
        assert.deepEqual(refusals(unlimitedPlan), []);
        assert.equal(unlimitedPlan.limitsCheck.storageGb.targetMax, -1);

        t.mock.timers.reset();
        const withEndless = await aTenant(t, { bookings: [booked(ADD_ONS.endless)], usage });
        const unlimitedAddOn = await withEndless.preview('PROFESSIONAL');
        assert.deepEqual(refusals(unlimitedAddOn), []);
        assert.equal(unlimitedAddOn.limitsCheck.storageGb.targetMax, -1);
    });

    test('an add-on that cannot run on the target is the one reason given', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.standardOnly)],
            usage: { storageGb: 100 },
        });

        assert.deepEqual(refusals(await tenant.preview('PROFESSIONAL')), [
            'BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN',
        ]);
    });

    test('an add-on cancelled for later counts while it runs', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [endingOn(ADD_ONS.allround, DECEMBER)],
            usage: { storageGb: 100 },
        });

        const preview = await tenant.preview('PROFESSIONAL');

        assert.deepEqual(refusals(preview), []);
        assert.equal(preview.limitsCheck.storageGb.targetMax, 275);
    });

    test('a subscription cancelled for later still has its add-ons', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { storageGb: 100 },
            subscription: { canceledAt: NOVEMBER, canceledEffectiveAt: DECEMBER },
        });

        const preview = await tenant.preview('PROFESSIONAL');

        assert.deepEqual(refusals(preview), []);
        assert.equal(preview.limitsCheck.storageGb.targetMax, 275);
    });

    test('an activation counts those running today, also one that ends by the term', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [endingOn(ADD_ONS.allround, DECEMBER)],
            usage: { storageGb: 100 },
        });

        const asActivated = await tenant.preview('BASIC', 'MONTHLY', { appliedAt: NOW });
        assert.deepEqual(refusals(asActivated), []);
        assert.equal(asActivated.limitsCheck.storageGb.targetMax, 255);

        const asScheduled = await tenant.preview('BASIC');
        assert.deepEqual(refusals(asScheduled), ['QUOTA_OVER_TARGET']);
        assert.equal(asScheduled.limitsCheck.storageGb.targetMax, 5);
    });

    test('where no add-ons are installed, the plan is what counts', async (t) => {
        const tenant = await aTenant(t, { bundleModule: false, usage: { storageGb: 26 } });

        const preview = await tenant.preview('PROFESSIONAL');

        assert.deepEqual(refusals(preview), ['QUOTA_OVER_TARGET']);
        assert.deepEqual(limitsThen(preview), { users: 8, storageGb: 25 });
    });
});

describe('a change that waits for the end of the term counts what runs then', () => {
    for (const [when, at, limit] of [
        ['the day before', new Date(DECEMBER.getTime() - DAY), 5],
        ['the day of the change', DECEMBER, 5],
        ['the moment after', new Date(DECEMBER.getTime() + 1), 255],
        ['the day after', new Date(DECEMBER.getTime() + DAY), 255],
    ]) {
        test(`an add-on cancelled for ${when} leaves ${limit} GB`, async (t) => {
            const tenant = await aTenant(t, {
                bookings: [endingOn(ADD_ONS.allround, at)],
                usage: { storageGb: 100 },
            });

            const preview = await tenant.preview('BASIC');

            assert.equal(preview.limitsCheck.storageGb.targetMax, limit);
            assert.deepEqual(refusals(preview), limit < 100 ? ['QUOTA_OVER_TARGET'] : []);
            assert.deepEqual(preview.featuresLost, limit < 100 ? ['DMS', 'EXPORT'] : ['EXPORT']);
        });
    }

    test('of two add-ons, the one that ends before it is left out', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [endingOn(ADD_ONS.allround, DECEMBER), booked(ADD_ONS.storage)],
        });

        assert.equal((await tenant.preview('BASIC')).limitsCheck.storageGb.targetMax, 55);
    });

    const MOVES = {
        'a switch to a newer version': (at) => ({
            bookings: [
                booked(ADD_ONS.allround, {
                    pendingBundleVersionId: 'bv-allround-2',
                    pendingVersionEffectiveAt: at,
                }),
            ],
        }),
        'the replacement of a retired version': (at) => ({
            bookings: [booked(ADD_ONS.allround)],
            told: [
                {
                    subscriptionBundleId: 'sb-bv-allround',
                    retiredBundleVersionId: 'bv-allround',
                    replacementBundleVersionId: 'bv-allround-2',
                    effectiveAt: at.toISOString(),
                },
            ],
        }),
    };
    for (const [what, movedAt] of Object.entries(MOVES)) {
        test(`${what} due by then counts at that version, one due later does not`, async (t) => {
            const byThen = await aTenant(t, movedAt(DECEMBER));
            const moved = await byThen.preview('BASIC');
            assert.equal(moved.limitsCheck.storageGb.targetMax, 105);
            assert.deepEqual(moved.featuresLost, ['DMS', 'EXPORT']);

            t.mock.timers.reset();
            const later = await aTenant(t, movedAt(new Date(DECEMBER.getTime() + 1)));
            const unmoved = await later.preview('BASIC');
            assert.equal(unmoved.limitsCheck.storageGb.targetMax, 255);
            assert.deepEqual(unmoved.featuresLost, ['EXPORT']);
        });
    }

    test('a quota only the add-on brought allows nothing once it has ended', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [endingOn(ADD_ONS.calls, DECEMBER)],
            usage: { calls: 7 },
        });

        const { limitsCheck, blockers } = await tenant.preview('BASIC');

        assert.deepEqual(limitsCheck.calls, {
            used: 7,
            currentMax: 100,
            targetMax: 0,
            exceeded: true,
        });
        assert.deepEqual(
            blockers.map((blocker) => blocker.params.quotaKey),
            ['calls'],
        );
    });
});

describe('a change of rhythm alone', () => {
    test('leaves what the tenant has today, its add-ons included', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { users: 3, storageGb: 275 },
        });

        const preview = await tenant.preview('STANDARD', 'YEARLY');

        assert.equal(preview.changeType, 'CYCLE_CHANGE');
        assert.deepEqual(refusals(preview), []);
        assert.deepEqual(limitsThen(preview), { users: 3, storageGb: 275 });
        assert.deepEqual([preview.featuresLost, preview.featuresGained], [[], []]);
    });

    // The cancellation takes the add-on, not the rhythm: the page shows what is
    // left on that day, and neither refuses the change nor blames it.
    test('shows what an add-on that ends by then leaves, and is neither refused nor blamed for it', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [endingOn(ADD_ONS.allround, DECEMBER)],
            usage: { storageGb: 26 },
        });

        const preview = await tenant.preview('STANDARD', 'YEARLY');

        assert.deepEqual(preview.limitsCheck.storageGb, {
            used: 26,
            currentMax: 275,
            targetMax: 25,
            exceeded: true,
        });
        assert.deepEqual([preview.featuresLost, preview.featuresGained], [['DMS'], []]);
        assert.deepEqual([refusals(preview), warnings(preview)], [[], []]);

        const another = await tenant.preview('BASIC');
        assert.deepEqual(
            [refusals(another), warnings(another)],
            [['QUOTA_OVER_TARGET'], ['FEATURES_LOST']],
            'another plan is refused, and said to take what it does not hold',
        );
    });

    test('is made where usage is above the limits of today already', async (t) => {
        const tenant = await aTenant(t, { usage: { users: 4 } });

        const preview = await tenant.preview('STANDARD', 'YEARLY');
        assert.equal(preview.limitsCheck.users.exceeded, true);
        assert.deepEqual(refusals(preview), []);

        await tenant.change('STANDARD', 'YEARLY');
        assert.equal(tenant.scheduled.length, 1);
    });

    test('an activation on the plan booked is not refused for usage either', async (t) => {
        const tenant = await aTenant(t, { usage: { users: 4 } });
        const preview = await tenant.preview('STANDARD', 'YEARLY', { appliedAt: NOW });
        assert.deepEqual(refusals(preview), []);
    });

    test('nor where the version on sale, which it binds, allows less than is used', async (t) => {
        const tenant = await aTenant(t, { offered: LESS_STORAGE, usage: { storageGb: 20 } });

        const preview = await tenant.preview('STANDARD', 'YEARLY', { appliedAt: NOW });

        assert.equal(preview.target.planVersionId, LESS_STORAGE.id);
        assert.equal(preview.limitsCheck.storageGb.targetMax, 10);
        assert.equal(preview.limitsCheck.storageGb.exceeded, true);
        assert.deepEqual([refusals(preview), warnings(preview)], [[], []]);
    });

    test('keeps what the version bound allows where the catalogue given as a file allows less', async (t) => {
        const tenant = await aTenant(t, {
            readsVersions: false,
            bookings: [booked(ADD_ONS.allround)],
            subscription: {
                planVersion: versionOfPlan('STANDARD', { quotas: { users: 4, storageGb: 25 } }),
            },
            usage: { users: 4, storageGb: 275 },
        });

        const preview = await tenant.preview('STANDARD', 'YEARLY');

        assert.deepEqual(refusals(preview), []);
        assert.deepEqual(limitsThen(preview), { users: 4, storageGb: 275 });
    });
});

// Special limits are part of what the contract of the change records; a plan
// granted for a while is not, and stays out of what another plan is measured by.
describe('what was agreed beside the plan', () => {
    test('special limits and features are counted, higher or lower than the plan’s', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { users: 20, storageGb: 100 },
            subscription: {
                customLimits: { quotas: { users: 20, storageGb: 80 }, features: ['API'] },
            },
        });

        const preview = await tenant.preview('PROFESSIONAL');

        assert.deepEqual(limitsThen(preview), { users: 20, storageGb: 80 });
        assert.deepEqual(
            preview.blockers.map((blocker) => blocker.params.quotaKey),
            ['storageGb'],
        );
        assert.deepEqual(preview.featuresLost, []);
    });

    const ARRANGEMENTS = {
        'a trial': {
            subscription: {
                status: 'TRIAL',
                trialEndsAt: DECEMBER,
                trialEntitlementPlan: 'PROFESSIONAL',
            },
        },
        'a pilot': {
            subscription: { isPilot: true },
            config: { pilotEntitlementPlan: 'PROFESSIONAL' },
        },
    };
    for (const [what, arrangement] of Object.entries(ARRANGEMENTS)) {
        test(`in ${what}, another plan is measured as booked, the plan granted passed over`, async (t) => {
            const tenant = await aTenant(t, {
                ...arrangement,
                bookings: [booked(ADD_ONS.allround)],
                usage: { users: 2, storageGb: 100 },
            });

            const preview = await tenant.preview('BASIC');

            assert.equal(preview.limitsCheck.users.currentMax, 8, 'granted today');
            assert.deepEqual(limitsThen(preview), { users: 1, storageGb: 255 });
            assert.deepEqual(
                preview.blockers.map((blocker) => blocker.params.quotaKey),
                ['users'],
            );
            assert.deepEqual(preview.featuresLost, ['EXPORT', 'REPORTS']);
        });

        test(`in ${what}, a change of rhythm leaves the plan granted`, async (t) => {
            const tenant = await aTenant(t, {
                ...arrangement,
                bookings: [booked(ADD_ONS.allround)],
                usage: { users: 8, storageGb: 100 },
            });

            const preview = await tenant.preview('STANDARD', 'YEARLY');

            assert.deepEqual(refusals(preview), []);
            assert.deepEqual(limitsThen(preview), { users: 8, storageGb: 275 });
            assert.deepEqual([preview.featuresLost, preview.featuresGained], [[], []]);
        });
    }

    // A withdrawal takes a feature from everybody, whatever plan they are on.
    test('a withdrawn feature the plan or an add-on holds is neither lost nor gained by a change', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.allround)],
            withdrawn: ['DMS', 'EXPORT'],
        });
        assert.deepEqual([...(await tenant.grants()).features], ['CORE']);

        const rhythm = await tenant.preview('STANDARD', 'YEARLY');
        assert.deepEqual([rhythm.featuresLost, rhythm.featuresGained], [[], []]);

        const lower = await tenant.preview('BASIC');
        assert.deepEqual([lower.featuresLost, lower.featuresGained], [[], []]);
    });
});

// One calculation: what the preview shows is what the contract of the change
// and the bookings beside it grant once it has taken effect.
describe('what the preview shows is what the tenant then has', () => {
    const CHANGES = [
        ['a larger plan now', 'PROFESSIONAL', 'MONTHLY', NOW],
        ['a smaller plan at the end of the term', 'BASIC', 'MONTHLY', DECEMBER],
        ['another rhythm at the end of the term', 'STANDARD', 'YEARLY', DECEMBER],
    ];
    const BESIDE = {
        'no add-on': () => ({}),
        'two add-ons': () => ({ bookings: [booked(ADD_ONS.allround), booked(ADD_ONS.storage)] }),
        'one that ends with the term and one that runs on': () => ({
            bookings: [endingOn(ADD_ONS.allround, DECEMBER), booked(ADD_ONS.storage)],
        }),
        'one cancelled for a day after it': () => ({
            bookings: [endingOn(ADD_ONS.allround, new Date(DECEMBER.getTime() + DAY))],
        }),
        'one that moves to a newer version with the term': () => ({
            bookings: [
                booked(ADD_ONS.allround, {
                    pendingBundleVersionId: 'bv-allround-2',
                    pendingVersionEffectiveAt: DECEMBER,
                }),
            ],
        }),
        'special limits and an add-on': () => ({
            bookings: [booked(ADD_ONS.allround)],
            subscription: { customLimits: { quotas: { users: 20 }, features: ['API'] } },
        }),
    };
    for (const [change, target, cycle, at] of CHANGES) {
        for (const [beside, world] of Object.entries(BESIDE)) {
            test(`${change}, beside ${beside}`, async (t) => {
                const tenant = await aTenant(t, world());
                const before = await tenant.grants();

                const preview = await tenant.preview(target, cycle);
                assert.deepEqual(preview.effectiveAt ?? NOW, at);
                const then = await tenant.land(preview.target.planVersionId, cycle, at);

                assert.deepEqual(limitsThen(preview), then.quotas);
                const isLost = (feature) => !then.features.has(feature);
                assert.deepEqual(preview.featuresLost, [...before.features].filter(isLost).sort());
            });
        }
    }
});

// @requirement SC-CHG-010 — Every refusal the preview shows is also enforced where the change is made
describe('the plan route', () => {
    test('makes a change whose usage the plan and the add-on hold, under a contract that grants both', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { storageGb: 100 },
        });

        await tenant.change('PROFESSIONAL');

        const contract = await tenant.contracts.findActiveByTenantId('t1', new Date());
        assert.equal(contract.entitlementSnapshot.plan, 'PROFESSIONAL');
        assert.deepEqual(contract.entitlementSnapshot.quotas, { users: 8, storageGb: 275 });
    });

    test('refuses one whose usage they do not hold, and changes nothing', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { storageGb: 276 },
        });

        await assert.rejects(tenant.change('PROFESSIONAL'), (error) => {
            assert.equal(error.getStatus(), 400);
            assert.equal(error.response.code, 'PLAN_CHANGE_BLOCKED');
            assert.deepEqual(refusals(error.response), ['QUOTA_OVER_TARGET']);
            return true;
        });
        assert.equal((await tenant.grants()).plan, 'STANDARD');
    });
});

// @requirement SC-SUB-021 — A newer version is taken by naming it, the way its kind says
describe('a version that takes something away', () => {
    const taking = (t, world) => aTenant(t, { offered: LESS_STORAGE, ...world });
    /** A subscription bound to a version of Standard with `quotas`. */
    const boundTo = (quotas) => ({ planVersion: versionOfPlan('STANDARD', { quotas }) });
    const refusedFor = (quotaKey, targetMax) => (error) => {
        assert.equal(error.response.code, 'PLAN_CHANGE_BLOCKED');
        assert.deepEqual(
            error.response.blockers.map(({ params }) => [params.quotaKey, params.targetMax]),
            [[quotaKey, targetMax]],
        );
        return true;
    };

    test('is scheduled where the plan and the add-on that runs on hold the usage', async (t) => {
        const tenant = await taking(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { users: 2, storageGb: 260 },
        });
        await tenant.take();
        assert.equal(tenant.scheduled.length, 1);
    });

    test('is refused one above what they hold, naming both together', async (t) => {
        const tenant = await taking(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { users: 2, storageGb: 261 },
        });
        await assert.rejects(tenant.take(), refusedFor('storageGb', 260));
        assert.equal(tenant.scheduled.length, 0);
    });

    test('is refused where the add-on ends with the term', async (t) => {
        const tenant = await taking(t, {
            bookings: [endingOn(ADD_ONS.allround, DECEMBER)],
            usage: { storageGb: 11 },
        });
        await assert.rejects(tenant.take(), refusedFor('storageGb', 10));
    });

    test('is measured with the limits agreed specially', async (t) => {
        const tenant = await taking(t, {
            usage: { storageGb: 100 },
            subscription: { customLimits: { quotas: { storageGb: 100 } } },
        });
        await tenant.take();
        assert.equal(tenant.scheduled.length, 1);
    });

    test('is not refused for a quota only an add-on that ends with the term brought', async (t) => {
        const tenant = await taking(t, {
            bookings: [endingOn(ADD_ONS.calls, DECEMBER)],
            usage: { calls: 1 },
        });
        await tenant.take();
        assert.equal(tenant.scheduled.length, 1);
    });

    test('is refused for a quota it drops, also where the plan of the trial does not name it', async (t) => {
        const tenant = await taking(t, {
            subscription: {
                status: 'TRIAL',
                trialEndsAt: DECEMBER,
                trialEntitlementPlan: 'PROFESSIONAL',
                ...boundTo({ users: 3, storageGb: 25, calls: 100 }),
            },
            usage: { calls: 1 },
        });
        await assert.rejects(tenant.take(), refusedFor('calls', 0));
    });

    // Refused only for a quota it lowers. What it names is compared, so usage
    // above a quota it raises or leaves as it is stays the subscriber's own.
    const calls = (quota) => (quota === null ? {} : { calls: quota });
    for (const [what, before, after, fits, tooMuch] of [
        ['lowered by one', 100, 99, 99, 100],
        ['lowered from unlimited', -1, 100, 100, 101],
        ['dropped', 100, null, 0, 1],
        ['dropped from unlimited', -1, null, 0, 1],
        ['left as it is', 100, 100, 101, null],
        ['raised by one', 99, 100, 101, null],
        ['raised to unlimited', 100, -1, 101, null],
        ['named where none was', null, 5, 6, null],
    ]) {
        const outcome = tooMuch === null ? 'above it is no reason to refuse' : 'is held against it';
        test(`with a quota ${what}, usage ${outcome}`, async (t) => {
            const usage = { calls: fits };
            const tenant = await taking(t, {
                offered: standard2({ users: 3, storageGb: 25, ...calls(after) }),
                subscription: boundTo({ users: 3, storageGb: 25, ...calls(before) }),
                usage,
            });
            await tenant.take();
            assert.equal(tenant.scheduled.length, 1);

            if (tooMuch === null) return;
            usage.calls = tooMuch;
            await assert.rejects(tenant.take(), refusedFor('calls', after ?? 0));
        });
    }
});

// @requirement SC-CANC-039 — An ended tenant can come back until its deletion day, and a held pilot after it too
describe('starting again after the end', () => {
    test('is measured by the plan alone: the add-ons ended with the subscription', async (t) => {
        const tenant = await aTenant(t, {
            bookings: [booked(ADD_ONS.allround)],
            usage: { storageGb: 100 },
        });
        const blockers = await tenant.blockersOfStartingAgain('PROFESSIONAL');
        assert.deepEqual(
            blockers.map(({ params }) => [params.quotaKey, params.targetMax]),
            [['storageGb', 25]],
        );
    });
});
