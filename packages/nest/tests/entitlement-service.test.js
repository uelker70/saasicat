import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EntitlementService, LimitExceededError } from '../dist/entitlement/index.js';
import { givenPlanCatalogSource } from '../dist/billing/index.js';
import { publishingCatalogue } from './helpers/publishing-catalogue.js';
import {
    FakePlanVersionRepository,
    FakeSubscriptionContractRepository,
    FakeSubscriptionRepository,
    FakeTransactionRunner,
} from '../dist/testing/index.js';

const NOW = new Date('2026-05-08T12:00:00Z');

const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    features: [{ key: 'CASHBOOK' }, { key: 'DMS' }, { key: 'API_ACCESS', plannedOnly: true }],
    plans: [
        {
            id: 'STANDARD',
            label: 'Standard',
            marketed: true,
            monthlyNet: 24.9,
            yearlyNet: 249,
            quotas: { users: 1, vehicles: 15, storageGb: 5 },
            features: ['CASHBOOK'],
        },
        {
            id: 'PROFESSIONAL',
            label: 'Professional',
            marketed: true,
            monthlyNet: 49.9,
            yearlyNet: 499,
            quotas: { users: 3, vehicles: 50, storageGb: 50 },
            features: ['CASHBOOK', 'DMS'],
        },
    ],
};

const STANDARD_PV = {
    planId: 'STANDARD',
    quotas: { users: 1, vehicles: 15, storageGb: 5 },
    features: ['CASHBOOK'],
};
const PROFESSIONAL_PV = {
    planId: 'PROFESSIONAL',
    quotas: { users: 3, vehicles: 50, storageGb: 50 },
    features: ['CASHBOOK', 'DMS'],
};

function buildSub(overrides = {}) {
    return {
        id: 'sub-1',
        tenantId: 't1',
        plan: 'STANDARD',
        status: 'ACTIVE',
        planVersionId: 'pv-1',
        planVersion: STANDARD_PV,
        ...overrides,
    };
}

function buildHarness(resolutionConfig = null, catalogs = givenPlanCatalogSource(CATALOG)) {
    const subRepo = new FakeSubscriptionRepository();
    const pvRepo = new FakePlanVersionRepository();
    const txRunner = new FakeTransactionRunner();
    pvRepo.set(STANDARD_PV);
    pvRepo.set(PROFESSIONAL_PV);
    const svc = new EntitlementService(catalogs, subRepo, pvRepo, txRunner, resolutionConfig);
    return { svc, subRepo, pvRepo, txRunner };
}

function buildContractHarness() {
    const subRepo = new FakeSubscriptionRepository();
    const pvRepo = new FakePlanVersionRepository();
    const txRunner = new FakeTransactionRunner();
    const contractRepo = new FakeSubscriptionContractRepository();
    pvRepo.set(STANDARD_PV);
    const svc = new EntitlementService(
        givenPlanCatalogSource(CATALOG),
        subRepo,
        pvRepo,
        txRunner,
        null,
        null,
        null,
        contractRepo,
    );
    return { svc, subRepo, contractRepo };
}

// @requirement SC-ENTL-016 — An answer computed before an end date arrives is not served after it
describe('EntitlementService — computeLimits + Cache', () => {
    test('returns plan default limits for STANDARD', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub());
        const limits = await svc.computeLimits('t1', NOW);
        assert.equal(limits.plan, 'STANDARD');
        assert.deepEqual(limits.quotas, { users: 1, vehicles: 15, storageGb: 5 });
        assert.deepEqual([...limits.features], ['CASHBOOK']);
    });

    test('second call on the same tenant does NOT hit the DB', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub());
        let dbHits = 0;
        const original = subRepo.findByTenantId.bind(subRepo);
        subRepo.findByTenantId = async (id) => {
            dbHits += 1;
            return original(id);
        };
        await svc.computeLimits('t1', NOW);
        await svc.computeLimits('t1', NOW);
        await svc.computeLimits('t1', NOW);
        assert.equal(dbHits, 1);
    });

    test('NotFound for unknown tenant', async () => {
        const { svc } = buildHarness();
        await assert.rejects(() => svc.computeLimits('unknown'), /No subscription/);
    });

    test('invalidateTenant forces a re-read', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub());
        let dbHits = 0;
        const original = subRepo.findByTenantId.bind(subRepo);
        subRepo.findByTenantId = async (id) => {
            dbHits += 1;
            return original(id);
        };
        await svc.computeLimits('t1', NOW);
        svc.invalidateTenant('t1');
        await svc.computeLimits('t1', NOW);
        assert.equal(dbHits, 2);
    });

    test('TTL: reloads after >60 s', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub());
        let dbHits = 0;
        const original = subRepo.findByTenantId.bind(subRepo);
        subRepo.findByTenantId = async (id) => {
            dbHits += 1;
            return original(id);
        };
        await svc.computeLimits('t1', NOW);
        const later = new Date(NOW.getTime() + 61_000);
        await svc.computeLimits('t1', later);
        assert.equal(dbHits, 2);
    });

    test('different tenants are cached separately', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub({ tenantId: 't1' }));
        subRepo.set(buildSub({ tenantId: 't2', id: 'sub-2' }));
        let dbHits = 0;
        const original = subRepo.findByTenantId.bind(subRepo);
        subRepo.findByTenantId = async (id) => {
            dbHits += 1;
            return original(id);
        };
        await svc.computeLimits('t1', NOW);
        await svc.computeLimits('t2', NOW);
        await svc.computeLimits('t1', NOW);
        await svc.computeLimits('t2', NOW);
        assert.equal(dbHits, 2);
    });
});

/** Who the contracts below are between. Entitlement reads none of it. */
const PARTIES = {
    subscriberId: 'subscriber-t1',
    subscriber: {
        customerNumber: '10001',
        legalName: 'Tenant One GmbH',
        vatId: null,
        taxNumber: null,
        addressLine1: null,
        addressLine2: null,
        postalCode: null,
        city: null,
        country: null,
    },
    issuer: null,
};

// @requirement SC-ENTL-001 — What a tenant may do is their plan plus the add-ons they booked
// @requirement SC-ENTL-026 — What was sold stays sold, except a feature losing its code or withdrawn
describe('EntitlementService — deriveLimits + Resolution', () => {
    test('TRIAL: uses trialEntitlementPlan via DB lookup', async () => {
        const { svc, subRepo } = buildHarness({
            defaultTrialEntitlementPlan: 'PROFESSIONAL',
        });
        subRepo.set(
            buildSub({
                plan: 'STANDARD',
                status: 'TRIAL',
                trialEntitlementPlan: 'PROFESSIONAL',
            }),
        );
        const limits = await svc.computeLimits('t1', NOW);
        assert.equal(limits.plan, 'PROFESSIONAL');
        assert.equal(limits.quotas.vehicles, 50); // PROFESSIONAL default
        assert.equal(limits.features.has('DMS'), true);
    });

    // @requirement SC-PLAN-030 — The catalogue, every price and every plan booking name the same version at once
    test('TRIAL: the plan the trial grants is read at its version on sale at that moment', async () => {
        const { svc, subRepo, pvRepo } = buildHarness({
            defaultTrialEntitlementPlan: 'PROFESSIONAL',
        });
        const asked = [];
        const read = pvRepo.findActive.bind(pvRepo);
        pvRepo.findActive = async (planId, asOf, tx) => {
            asked.push([planId, asOf]);
            return read(planId, asOf, tx);
        };
        subRepo.set(buildSub({ status: 'TRIAL', trialEntitlementPlan: 'PROFESSIONAL' }));

        await svc.computeLimits('t1', NOW);
        assert.deepEqual(asked, [['PROFESSIONAL', NOW]]);
    });

    test('Pilot with config: pilotEntitlementPlan overrides', async () => {
        const { svc, subRepo } = buildHarness({
            pilotEntitlementPlan: 'PROFESSIONAL',
        });
        subRepo.set(buildSub({ plan: 'STANDARD', isPilot: true }));
        const limits = await svc.computeLimits('t1', NOW);
        assert.equal(limits.plan, 'PROFESSIONAL');
    });
});

// @requirement SC-ENTL-026 — What was sold stays sold, except a feature losing its code or withdrawn
// @requirement SC-MKT-017 — One offer yields at most one contract, and only once its prices are frozen
describe('EntitlementService — V3 ContractLineItems', () => {
    test('reads entitlements from active contract snapshot without catalog join', async () => {
        const { svc, subRepo, contractRepo } = buildContractHarness();
        subRepo.set(buildSub());
        await contractRepo.create({
            tenantId: 't1',
            parties: PARTIES,
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            priceSnapshot: {
                currency: 'EUR',
                billingCycle: 'monthly',
                subtotalNet: 61,
                discountNet: 0,
                totalNet: 61,
                vatRate: 19,
                totalGross: 72.59,
            },
            lineItems: [
                {
                    kind: 'plan',
                    sourceKey: 'STANDARD',
                    sourceVersionId: null,
                    titleSnapshot: 'Standard',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 49,
                    priceGross: 58.31,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    featuresSnapshot: ['CASHBOOK'],
                    quotaEffectsSnapshot: { users: 1, vehicles: 15 },
                    metadata: null,
                },
                {
                    kind: 'bundle',
                    sourceKey: 'FINANCE_PLUS',
                    sourceVersionId: 'deleted-bundle-version',
                    titleSnapshot: 'Finance Plus',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 12,
                    priceGross: 14.28,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    featuresSnapshot: ['DMS'],
                    quotaEffectsSnapshot: { storageGb: 100 },
                    metadata: null,
                },
            ],
        });

        const limits = await svc.computeLimits('t1', NOW);
        assert.equal(limits.plan, 'STANDARD');
        assert.deepEqual(limits.quotas, { users: 1, vehicles: 15, storageGb: 100 });
        assert.deepEqual([...limits.features].sort(), ['CASHBOOK', 'DMS']);
    });

    test('Contract entitlementSnapshot wins over line-item aggregation', async () => {
        const { svc, subRepo, contractRepo } = buildContractHarness();
        subRepo.set(buildSub());
        await contractRepo.create({
            tenantId: 't1',
            parties: PARTIES,
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            entitlementSnapshot: {
                plan: 'SNAPSHOT_PLAN',
                quotas: { users: 99 },
                features: ['SNAPSHOT_FEATURE'],
            },
            priceSnapshot: {
                currency: 'EUR',
                billingCycle: 'monthly',
                subtotalNet: 49,
                discountNet: 0,
                totalNet: 49,
                vatRate: 19,
                totalGross: 58.31,
            },
            lineItems: [
                {
                    kind: 'plan',
                    sourceKey: 'STANDARD',
                    sourceVersionId: null,
                    titleSnapshot: 'Standard',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 49,
                    priceGross: 58.31,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    featuresSnapshot: ['CASHBOOK'],
                    quotaEffectsSnapshot: { users: 1 },
                    metadata: null,
                },
            ],
        });

        const limits = await svc.computeLimits('t1', NOW);
        assert.equal(limits.plan, 'SNAPSHOT_PLAN');
        assert.deepEqual(limits.quotas, { users: 99 });
        assert.deepEqual([...limits.features], ['SNAPSHOT_FEATURE']);
    });
});

describe('the read that decides takes the row lock', () => {
    // The port offers two reads and only one of them is safe here. Deciding
    // from the unlocked one lets two callers each see fourteen of fifteen used,
    // each conclude there is room, and each insert — the limit an operator sold
    // is then exceeded by the number of people who asked at once.
    //
    // The other half of the guarantee is already pinned below, where every
    // lookup is shown to receive the runner's transaction: a lock taken and
    // released before the write protects nothing.

    function watchful() {
        const { svc, subRepo, txRunner } = buildHarness();
        const seen = [];
        const locked = subRepo.findByTenantIdLocked.bind(subRepo);
        const unlocked = subRepo.findByTenantId.bind(subRepo);
        // The shipped fake emulates the lock by delegating to the plain read,
        // so that delegation is not a read the service made. Counting it would
        // report a defect nobody has — as it did on the first attempt here.
        let inside = false;
        subRepo.findByTenantIdLocked = async (...args) => {
            seen.push('locked read');
            inside = true;
            try {
                return await locked(...args);
            } finally {
                inside = false;
            }
        };
        subRepo.findByTenantId = async (...args) => {
            if (!inside) seen.push('unlocked read');
            return unlocked(...args);
        };
        return { svc, subRepo, txRunner, seen };
    }

    // @requirement SC-ENTL-007 — Two simultaneous requests cannot both take the last remaining unit of a limit
    test('enforcing a limit reads the subscription locked, never plainly', async () => {
        const { svc, subRepo, seen } = watchful();
        subRepo.set(buildSub());

        await svc.enforceLimit({
            tenantId: 't1',
            dimension: 'vehicles',
            currentUsage: async () => 10,
            insert: async () => 'created-id',
            now: NOW,
        });

        assert.deepEqual(seen, ['locked read'], 'the decision was taken on an unlocked read');
    });

    // @requirement SC-ENTL-007 — Two simultaneous requests cannot both take the last remaining unit of a limit
    test('the count and the write happen while it is still held', async () => {
        const { svc, subRepo, txRunner } = buildHarness();
        subRepo.set(buildSub());
        const order = [];
        const run = txRunner.run.bind(txRunner);
        txRunner.run = async (work) => {
            order.push('transaction opened');
            const result = await run(work);
            order.push('transaction closed');
            return result;
        };

        await svc.enforceLimit({
            tenantId: 't1',
            dimension: 'vehicles',
            currentUsage: async () => {
                order.push('counted');
                return 10;
            },
            insert: async () => {
                order.push('written');
                return 'created-id';
            },
            now: NOW,
        });

        assert.deepEqual(order, ['transaction opened', 'counted', 'written', 'transaction closed']);
    });

    test('and a limit that bites is what the lock is protecting', async () => {
        // The counter-check: both cases above would hold over a service that
        // let everybody through, and there would be no last unit to contend for.
        const { svc, subRepo } = watchful();
        subRepo.set(buildSub()); // STANDARD: vehicles=15

        await assert.rejects(
            () =>
                svc.enforceLimit({
                    tenantId: 't1',
                    dimension: 'vehicles',
                    currentUsage: async () => 15,
                    insert: async () => 'should-not-run',
                    now: NOW,
                }),
            LimitExceededError,
        );
    });
});

// @requirement SC-ENTL-008 — A single large action can be refused by a limit it would cross in one go
// @requirement SC-ENTL-010 — A limit nothing can count does not block anybody
// @requirement SC-ENTL-011 — Enforcing a limit nobody declared is the installation's fault, not the tenant's
describe('EntitlementService.enforceLimit — a limit nobody can read', () => {
    // The two cases look the same from inside `enforceLimit` and are opposite
    // requirements. A dimension nobody declared is the installation's mistake
    // and answers 500. A quota that IS declared and cannot be read is a corrupt
    // row, and the tenant is not refused for it — the adapter carries it
    // through as -1 so the request goes through rather than 500-ing.

    test('a dimension the plan does not declare is a misconfiguration', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub());
        await assert.rejects(
            () =>
                svc.enforceLimit({
                    tenantId: 't1',
                    dimension: 'notesMax',
                    currentUsage: async () => 0,
                    insert: async () => 'created',
                    now: NOW,
                }),
            (err) => {
                assert.equal(err.status, 500);
                assert.equal(err.response?.code, 'QUOTA_DIMENSION_UNKNOWN');
                return true;
            },
        );
    });

    test('a declared quota that cannot be read lets the request through', async () => {
        const { svc, subRepo } = buildHarness();
        // What a legacy row maps to: declared, and nothing can count it.
        subRepo.set(
            buildSub({
                planVersion: { ...STANDARD_PV, quotas: { ...STANDARD_PV.quotas, notesMax: -1 } },
            }),
        );
        let inserted = false;
        const result = await svc.enforceLimit({
            tenantId: 't1',
            dimension: 'notesMax',
            currentUsage: async () => 10_000,
            insert: async () => {
                inserted = true;
                return 'created';
            },
            now: NOW,
        });
        assert.equal(result, 'created');
        assert.equal(inserted, true, 'the tenant is not refused for a corrupt row');
    });
});

describe('EntitlementService.enforceLimit — transactional', () => {
    test('insert runs when under the limit', async () => {
        const { svc, subRepo, txRunner } = buildHarness();
        subRepo.set(buildSub({ plan: 'PROFESSIONAL', planVersion: PROFESSIONAL_PV }));
        let inserted = false;
        const result = await svc.enforceLimit({
            tenantId: 't1',
            dimension: 'vehicles',
            currentUsage: async () => 10,
            insert: async () => {
                inserted = true;
                return 'created-id';
            },
            now: NOW,
        });
        assert.equal(result, 'created-id');
        assert.equal(inserted, true);
        assert.equal(txRunner.runCount, 1);
    });

    test('LimitExceededError when insert would exceed the limit', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub()); // STANDARD: vehicles=15
        await assert.rejects(
            () =>
                svc.enforceLimit({
                    tenantId: 't1',
                    dimension: 'vehicles',
                    currentUsage: async () => 15,
                    insert: async () => 'should-not-run',
                    now: NOW,
                }),
            (err) =>
                err instanceof LimitExceededError &&
                err.dimension === 'vehicles' &&
                err.max === 15 &&
                err.used === 15,
        );
    });

    test('delta>1 for STORAGE: insert of 6 GB against 5 GB limit blocks', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub()); // STANDARD: storageGb=5
        await assert.rejects(
            () =>
                svc.enforceLimit({
                    tenantId: 't1',
                    dimension: 'storageGb',
                    currentUsage: async () => 0,
                    insert: async () => 'doc-id',
                    delta: 6,
                    now: NOW,
                }),
            LimitExceededError,
        );
    });

    test('-1 (unlimited) never blocks', async () => {
        const customCatalog = {
            ...CATALOG,
            plans: [
                { ...CATALOG.plans[0], quotas: { users: -1, vehicles: -1, storageGb: -1 } },
                CATALOG.plans[1],
            ],
        };
        const subRepo = new FakeSubscriptionRepository();
        const pvRepo = new FakePlanVersionRepository();
        pvRepo.set({
            planId: 'STANDARD',
            quotas: { users: -1, vehicles: -1, storageGb: -1 },
            features: ['CASHBOOK'],
        });
        const txRunner = new FakeTransactionRunner();
        const svc = new EntitlementService(
            givenPlanCatalogSource(customCatalog),
            subRepo,
            pvRepo,
            txRunner,
        );
        subRepo.set(
            buildSub({
                planVersion: {
                    planId: 'STANDARD',
                    quotas: { users: -1, vehicles: -1, storageGb: -1 },
                    features: ['CASHBOOK'],
                },
            }),
        );
        const result = await svc.enforceLimit({
            tenantId: 't1',
            dimension: 'users',
            currentUsage: async () => 999_999,
            insert: async () => 'ok',
            now: NOW,
        });
        assert.equal(result, 'ok');
    });

    test('NotFound when subscription is missing', async () => {
        const { svc } = buildHarness();
        await assert.rejects(
            () =>
                svc.enforceLimit({
                    tenantId: 'unknown',
                    dimension: 'users',
                    currentUsage: async () => 0,
                    insert: async () => 'never',
                    now: NOW,
                }),
            /No subscription/,
        );
    });

    test('Error for unknown quota dimension', async () => {
        const { svc, subRepo } = buildHarness();
        subRepo.set(buildSub());
        await assert.rejects(
            () =>
                svc.enforceLimit({
                    tenantId: 't1',
                    dimension: 'blubb',
                    currentUsage: async () => 0,
                    insert: async () => 'never',
                    now: NOW,
                }),
            (error) => {
                // Misconfiguration → coded 500 (the status is unchanged, only
                // the body is now machine-readable).
                assert.equal(error.getStatus(), 500);
                assert.equal(error.getResponse().code, 'QUOTA_DIMENSION_UNKNOWN');
                assert.equal(error.getResponse().message, 'Unknown quota dimension "blubb".');
                assert.equal(error.getResponse().params.dimension, 'blubb');
                return true;
            },
        );
    });
});

// @requirement SC-ENTL-003 — A feature declared as not yet rolled out is never granted
describe('EntitlementService — a feature the catalog says is not built yet', () => {
    // `API_ACCESS` is `plannedOnly: true` in CATALOG. Every path below hands
    // it to the tenant from somewhere the aggregator does not see, which is
    // how it used to reach them: the filter sat in the aggregator, and a
    // frozen contract does not go through one.

    test('a contract snapshot that carries it grants everything else instead', async () => {
        const { svc, subRepo, contractRepo } = buildContractHarness();
        subRepo.set(buildSub());
        await contractRepo.create({
            tenantId: 't1',
            parties: PARTIES,
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            entitlementSnapshot: {
                plan: 'STANDARD',
                quotas: { users: 1 },
                features: ['CASHBOOK', 'API_ACCESS'],
            },
            lineItems: [],
        });
        const limits = await svc.computeLimits('t1', NOW);
        assert.deepEqual([...limits.features], ['CASHBOOK']);
    });

    test('a contract line item that carries it is treated the same', async () => {
        const { svc, subRepo, contractRepo } = buildContractHarness();
        subRepo.set(buildSub());
        await contractRepo.create({
            tenantId: 't1',
            parties: PARTIES,
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            lineItems: [
                {
                    kind: 'plan',
                    sourceKey: 'STANDARD',
                    sourceVersionId: null,
                    titleSnapshot: 'Standard',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 49,
                    priceGross: 58.31,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    featuresSnapshot: ['CASHBOOK', 'API_ACCESS'],
                    quotaEffectsSnapshot: { users: 1 },
                    metadata: null,
                },
            ],
        });
        const limits = await svc.computeLimits('t1', NOW);
        assert.deepEqual([...limits.features], ['CASHBOOK']);
    });

    test('a successor reached through a replaces chain does not slip past it', async () => {
        const subRepo = new FakeSubscriptionRepository();
        const pvRepo = new FakePlanVersionRepository();
        pvRepo.set(STANDARD_PV);
        const svc = new EntitlementService(
            givenPlanCatalogSource(CATALOG),
            subRepo,
            pvRepo,
            new FakeTransactionRunner(),
            null,
            null,
            null,
            null,
            { features: [{ featureKey: 'API_ACCESS', replaces: ['CASHBOOK'] }] },
        );
        subRepo.set(buildSub());
        const limits = await svc.computeLimits('t1', NOW);
        assert.deepEqual([...limits.features], ['CASHBOOK']);
    });

    test('a successor that is built is still granted through the same chain', async () => {
        const subRepo = new FakeSubscriptionRepository();
        const pvRepo = new FakePlanVersionRepository();
        pvRepo.set(STANDARD_PV);
        const svc = new EntitlementService(
            givenPlanCatalogSource(CATALOG),
            subRepo,
            pvRepo,
            new FakeTransactionRunner(),
            null,
            null,
            null,
            null,
            { features: [{ featureKey: 'DMS', replaces: ['CASHBOOK'] }] },
        );
        subRepo.set(buildSub());
        const limits = await svc.computeLimits('t1', NOW);
        assert.deepEqual([...limits.features].sort(), ['CASHBOOK', 'DMS']);
    });

    // `DMS` is built and replaces `API_ACCESS`, which never was: whoever holds
    // the old name has the new feature, whichever way the grant is put together.
    const RENAMED_BEFORE_IT_WAS_BUILT = {
        features: [{ featureKey: 'DMS', replaces: ['API_ACCESS'] }],
    };
    const HOLDS_THE_OLD_NAME = { ...STANDARD_PV, features: ['CASHBOOK', 'API_ACCESS'] };
    const ADD_ON_WITH_THE_OLD_NAME = {
        id: 'sb-1',
        bundleVersionId: 'bv-1',
        quantity: 1,
        canceledEffectiveAt: null,
    };
    for (const [where, { planVersion = STANDARD_PV, customLimits, addOns = [], contract }] of [
        ['the plan of a tenant without a contract', { planVersion: HOLDS_THE_OLD_NAME }],
        [
            'what was agreed for a tenant without a contract',
            { customLimits: { features: ['API_ACCESS'] } },
        ],
        ['an add-on beside no contract', { addOns: [ADD_ON_WITH_THE_OLD_NAME] }],
        ['a contract', { contract: ['CASHBOOK', 'API_ACCESS'] }],
        [
            'an add-on booked after the contract',
            { addOns: [ADD_ON_WITH_THE_OLD_NAME], contract: ['CASHBOOK'] },
        ],
    ]) {
        test(`a feature renamed before it was built is granted by its new name from ${where}`, async () => {
            const subRepo = new FakeSubscriptionRepository();
            const pvRepo = new FakePlanVersionRepository();
            pvRepo.set(planVersion);
            const { contractRepo } = buildContractHarness();
            const svc = new EntitlementService(
                givenPlanCatalogSource(CATALOG),
                subRepo,
                pvRepo,
                new FakeTransactionRunner(),
                null,
                { listActiveBySubscription: async () => addOns },
                { findVersionById: async () => ({ quotas: {}, features: ['API_ACCESS'] }) },
                contractRepo,
                RENAMED_BEFORE_IT_WAS_BUILT,
            );
            subRepo.set({ ...buildSub(), planVersion, customLimits: customLimits ?? null });
            if (contract) {
                await contractRepo.create({
                    tenantId: 't1',
                    parties: PARTIES,
                    effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
                    entitlementSnapshot: {
                        plan: 'STANDARD',
                        quotas: { users: 1 },
                        features: contract,
                    },
                    lineItems: [],
                });
            }
            const limits = await svc.computeLimits('t1', NOW);
            assert.deepEqual([...limits.features].sort(), ['CASHBOOK', 'DMS']);
        });
    }

    test('a contract keeps everything the catalog does say is built', async () => {
        const { svc, subRepo, contractRepo } = buildContractHarness();
        subRepo.set(buildSub());
        await contractRepo.create({
            tenantId: 't1',
            parties: PARTIES,
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            entitlementSnapshot: {
                plan: 'STANDARD',
                quotas: { users: 1 },
                features: ['CASHBOOK', 'DMS'],
            },
            lineItems: [],
        });
        const limits = await svc.computeLimits('t1', NOW);
        assert.deepEqual([...limits.features].sort(), ['CASHBOOK', 'DMS']);
    });

    test('a feature the catalog has never heard of is left alone', async () => {
        const { svc, subRepo, contractRepo } = buildContractHarness();
        subRepo.set(buildSub());
        await contractRepo.create({
            tenantId: 't1',
            parties: PARTIES,
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            entitlementSnapshot: {
                plan: 'STANDARD',
                quotas: { users: 1 },
                features: ['CASHBOOK', 'SOMETHING_THE_APP_ADDED'],
            },
            lineItems: [],
        });
        const limits = await svc.computeLimits('t1', NOW);
        assert.deepEqual([...limits.features].sort(), ['CASHBOOK', 'SOMETHING_THE_APP_ADDED']);
    });
});

// @requirement SC-ENTL-003 — A feature declared as not yet rolled out is never granted
// @requirement SC-PLAN-026 — A version is sold from the moment it is published, not from the next start
describe('EntitlementService — a feature marked planned only after the service was built', () => {
    const later = (ms) => new Date(NOW.getTime() + ms);

    test('is granted at most a minute longer, the time a cached answer may be old', async () => {
        const operator = publishingCatalogue(CATALOG);
        const { svc, subRepo } = buildHarness(null, operator.source);
        subRepo.set(buildSub({ plan: 'PROFESSIONAL', planVersion: PROFESSIONAL_PV }));
        assert.equal((await svc.computeLimits('t1', NOW)).features.has('DMS'), true);

        operator.markPlannedOnly('DMS');
        assert.equal((await svc.computeLimits('t1', later(59_000))).features.has('DMS'), true);
        assert.equal((await svc.computeLimits('t1', later(60_001))).features.has('DMS'), false);
    });

    test('a caller that read the catalogue gets the answer computed from that reading', async () => {
        const operator = publishingCatalogue(CATALOG);
        const { svc, subRepo } = buildHarness(null, operator.source);
        subRepo.set(buildSub({ plan: 'PROFESSIONAL', planVersion: PROFESSIONAL_PV }));
        assert.equal((await svc.computeLimits('t1', NOW)).features.has('DMS'), true);

        operator.markPlannedOnly('DMS');
        const reading = await operator.source.current();
        const reads = operator.source.reads;
        const limits = await svc.computeLimits('t1', NOW, reading);
        assert.equal(limits.features.has('DMS'), false, 'the cached answer was served instead');
        assert.equal(operator.source.reads, reads, 'the reading handed in was not the one used');
    });

    test('a reading handed in does not become the answer for everybody else', async () => {
        const operator = publishingCatalogue(CATALOG);
        const { svc, subRepo } = buildHarness(null, operator.source);
        subRepo.set(buildSub({ plan: 'PROFESSIONAL', planVersion: PROFESSIONAL_PV }));
        const older = await operator.source.current();
        operator.markPlannedOnly('DMS');

        assert.equal((await svc.computeLimits('t1', NOW, older)).features.has('DMS'), true);
        assert.equal((await svc.computeLimits('t1', NOW)).features.has('DMS'), false);
    });
});

describe('EntitlementService.enforceLimit — the catalogue is read before the transaction', () => {
    test('so a limit check holding the row lock does not wait for a second connection', async () => {
        const events = [];
        const catalogs = {
            origin: 'database',
            async current() {
                events.push('catalogue');
                return CATALOG;
            },
        };
        const { svc, subRepo, txRunner } = buildHarness(null, catalogs);
        const run = txRunner.run.bind(txRunner);
        txRunner.run = (fn) => {
            events.push('transaction');
            return run(fn);
        };
        subRepo.set(buildSub());

        await svc.enforceLimit({
            tenantId: 't1',
            dimension: 'vehicles',
            currentUsage: async () => 0,
            insert: async () => 'created-id',
            now: NOW,
        });
        assert.deepEqual(events, ['catalogue', 'transaction']);
    });
});

// @requirement SC-BUN-033 — An add-on bought after a contract was agreed takes effect immediately
describe('EntitlementService — bundles booked after the contract was signed', () => {
    // A contract freezes what was agreed at signing time. A bundle bought
    // afterwards must take effect right away — before this it stayed without
    // consequence, because the snapshot was the only source of truth.
    function buildBundleContractHarness(bookings, versionsByid) {
        const subRepo = new FakeSubscriptionRepository();
        const pvRepo = new FakePlanVersionRepository();
        const txRunner = new FakeTransactionRunner();
        const contractRepo = new FakeSubscriptionContractRepository();
        pvRepo.set(STANDARD_PV);
        const subscriptionBundles = {
            listBySubscription: async () => bookings,
            findById: async () => null,
            listActiveBySubscription: async () => bookings,
            add: async () => {
                throw new Error('unused');
            },
            cancel: async () => {
                throw new Error('unused');
            },
            reactivate: async () => {
                throw new Error('unused');
            },
            countActiveByBundleVersionId: async () => 0,
        };
        const bundles = {
            findVersionById: async (versionId) => versionsByid[versionId] ?? null,
        };
        const svc = new EntitlementService(
            givenPlanCatalogSource(CATALOG),
            subRepo,
            pvRepo,
            txRunner,
            null,
            subscriptionBundles,
            bundles,
            contractRepo,
        );
        return { svc, subRepo, contractRepo };
    }

    const PRICE = {
        currency: 'EUR',
        billingCycle: 'monthly',
        subtotalNet: 49,
        discountNet: 0,
        totalNet: 49,
        vatRate: 19,
        totalGross: 58.31,
    };

    async function createSnapshotContract(contractRepo, extra = {}) {
        await contractRepo.create({
            tenantId: 't1',
            parties: PARTIES,
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            priceSnapshot: PRICE,
            entitlementSnapshot: {
                plan: 'STANDARD',
                quotas: { users: 1, vehicles: 15, storageGb: 5 },
                features: ['CASHBOOK'],
            },
            lineItems: [],
            ...extra,
        });
    }

    test('adds features and quotas of a bundle missing from the contract', async () => {
        const { svc, subRepo, contractRepo } = buildBundleContractHarness(
            [{ bundleVersionId: 'bv-export', canceledEffectiveAt: null }],
            {
                'bv-export': { bundleKey: 'EXPORT', features: ['DMS'], quotas: { storageGb: 20 } },
            },
        );
        subRepo.set(buildSub());
        await createSnapshotContract(contractRepo);

        const limits = await svc.computeLimits('t1', NOW);

        assert.deepEqual([...limits.features].sort(), ['CASHBOOK', 'DMS']);
        assert.equal(limits.quotas.storageGb, 25);
        // The frozen plan itself stays untouched.
        assert.equal(limits.plan, 'STANDARD');
        assert.equal(limits.quotas.vehicles, 15);
    });

    test('does not count a bundle already frozen into the contract twice', async () => {
        const { svc, subRepo, contractRepo } = buildBundleContractHarness(
            [{ bundleVersionId: 'bv-frozen', canceledEffectiveAt: null }],
            {
                'bv-frozen': { bundleKey: 'FROZEN', features: ['DMS'], quotas: { storageGb: 20 } },
            },
        );
        subRepo.set(buildSub());
        await createSnapshotContract(contractRepo, {
            originalBundleVersionIds: ['bv-frozen'],
            entitlementSnapshot: {
                plan: 'STANDARD',
                quotas: { users: 1, vehicles: 15, storageGb: 25 },
                features: ['CASHBOOK', 'DMS'],
            },
        });

        const limits = await svc.computeLimits('t1', NOW);

        assert.equal(limits.quotas.storageGb, 25);
        assert.deepEqual([...limits.features].sort(), ['CASHBOOK', 'DMS']);
    });

    test('skips a bundle already covered by a contract line item', async () => {
        const { svc, subRepo, contractRepo } = buildBundleContractHarness(
            [{ bundleVersionId: 'bv-line', canceledEffectiveAt: null }],
            { 'bv-line': { bundleKey: 'LINE', features: ['DMS'], quotas: { storageGb: 30 } } },
        );
        subRepo.set(buildSub());
        await contractRepo.create({
            tenantId: 't1',
            parties: PARTIES,
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            priceSnapshot: PRICE,
            lineItems: [
                {
                    kind: 'plan',
                    sourceKey: 'STANDARD',
                    sourceVersionId: null,
                    titleSnapshot: 'Standard',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 49,
                    priceGross: 58.31,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    featuresSnapshot: ['CASHBOOK'],
                    quotaEffectsSnapshot: { storageGb: 5 },
                    metadata: null,
                },
                {
                    kind: 'bundle',
                    sourceKey: 'LINE',
                    sourceVersionId: 'bv-line',
                    titleSnapshot: 'Line',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 12,
                    priceGross: 14.28,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    featuresSnapshot: ['DMS'],
                    quotaEffectsSnapshot: { storageGb: 30 },
                    metadata: null,
                },
            ],
        });

        const limits = await svc.computeLimits('t1', NOW);

        assert.equal(limits.quotas.storageGb, 35);
    });

    test('does not grant a plannedOnly feature from a later bundle', async () => {
        // API_ACCESS is flagged plannedOnly in the catalog — the plan path
        // filters it out, and the contract path must behave the same.
        const { svc, subRepo, contractRepo } = buildBundleContractHarness(
            [{ bundleVersionId: 'bv-planned', canceledEffectiveAt: null }],
            {
                'bv-planned': {
                    bundleKey: 'PLANNED',
                    features: ['API_ACCESS', 'DMS'],
                    quotas: {},
                },
            },
        );
        subRepo.set(buildSub());
        await createSnapshotContract(contractRepo);

        const limits = await svc.computeLimits('t1', NOW);

        assert.deepEqual([...limits.features].sort(), ['CASHBOOK', 'DMS']);
    });

    test('ignores a booking that is already canceled', async () => {
        const { svc, subRepo, contractRepo } = buildBundleContractHarness(
            [
                {
                    bundleVersionId: 'bv-gone',
                    canceledEffectiveAt: new Date('2026-04-01T00:00:00.000Z'),
                },
            ],
            { 'bv-gone': { bundleKey: 'GONE', features: ['DMS'], quotas: { storageGb: 20 } } },
        );
        subRepo.set(buildSub());
        await createSnapshotContract(contractRepo);

        const limits = await svc.computeLimits('t1', NOW);

        assert.deepEqual([...limits.features], ['CASHBOOK']);
        assert.equal(limits.quotas.storageGb, 5);
    });
});

// @requirement SC-ENTL-007 — Two simultaneous requests cannot both take the last remaining unit of a limit
describe('EntitlementService.enforceLimit — forwards tx to lookup ports (#70)', () => {
    test('contract, bundle and bundle-version lookups receive the runner tx', async () => {
        const subRepo = new FakeSubscriptionRepository();
        const pvRepo = new FakePlanVersionRepository();
        const txRunner = new FakeTransactionRunner();
        pvRepo.set(STANDARD_PV);
        subRepo.set(buildSub());

        const seen = { contract: [], bundles: [], versions: [] };
        const contractRepo = {
            list: async () => [],
            findById: async () => null,
            findActiveByTenantId: async (_tenantId, _asOf, tx) => {
                seen.contract.push(tx);
                return null;
            },
            create: async () => {
                throw new Error('unused');
            },
            terminate: async () => {
                throw new Error('unused');
            },
        };
        const subscriptionBundles = {
            listBySubscription: async () => [],
            findById: async () => null,
            listActiveBySubscription: async (_subscriptionId, _asOf, tx) => {
                seen.bundles.push(tx);
                return [{ bundleVersionId: 'bv-1', canceledEffectiveAt: null }];
            },
            add: async () => {
                throw new Error('unused');
            },
            cancel: async () => {
                throw new Error('unused');
            },
            reactivate: async () => {
                throw new Error('unused');
            },
            countActiveByBundleVersionId: async () => 0,
        };
        const bundles = {
            // Nur der im Entitlement-Pfad berührte Teil des BundleRepository-Ports.
            findVersionById: async (_versionId, tx) => {
                seen.versions.push(tx);
                return { bundleKey: 'B1', features: [], quotas: {} };
            },
        };

        const svc = new EntitlementService(
            givenPlanCatalogSource(CATALOG),
            subRepo,
            pvRepo,
            txRunner,
            null,
            subscriptionBundles,
            bundles,
            contractRepo,
        );

        const result = await svc.enforceLimit({
            tenantId: 't1',
            dimension: 'vehicles',
            currentUsage: async () => 0,
            insert: async () => 'created-id',
            now: NOW,
        });

        assert.equal(result, 'created-id');
        assert.deepEqual(seen.contract, [FakeTransactionRunner.TX_SENTINEL]);
        assert.deepEqual(seen.bundles, [FakeTransactionRunner.TX_SENTINEL]);
        assert.deepEqual(seen.versions, [FakeTransactionRunner.TX_SENTINEL]);
    });
});

// @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
describe('EntitlementService — the names features go by today', () => {
    /** The entitlements where the code says `replacing`, and how often they read the catalogue. */
    function replacing(features, catalog = CATALOG) {
        const read = { count: 0 };
        const catalogs = {
            current: async () => {
                read.count += 1;
                return catalog;
            },
        };
        const service = new EntitlementService(
            catalogs,
            ...Array(7).fill(null),
            features && { features },
        );
        return { service, read };
    }

    test('follow a chain of replacements to its end, and stay as they are when asked again', async () => {
        const { service } = replacing([
            { featureKey: 'MID', replaces: ['OLD'] },
            { featureKey: 'NEW', replaces: ['MID'] },
        ]);
        const names = await service.standingNames();

        for (const written of [['OLD'], ['MID'], ['NEW'], ['OLD', 'NEW']]) {
            assert.deepEqual(names(written), ['NEW'], String(written));
        }
        assert.deepEqual(names(names(['OLD', 'OTHER'])), ['NEW', 'OTHER']);
    });

    test('keep the old one while its only successor has no code yet', async () => {
        const { service } = replacing([{ featureKey: 'API_ACCESS', replaces: ['CASHBOOK'] }]);

        assert.deepEqual((await service.standingNames())(['CASHBOOK']), ['CASHBOOK']);
    });

    test('are answered from the catalogue the caller has read, and read it once otherwise', async () => {
        const replaced = [{ featureKey: 'API_ACCESS', replaces: ['CASHBOOK'] }];
        const { service, read } = replacing(replaced);
        const rolledOut = { ...CATALOG, features: [{ key: 'API_ACCESS' }] };

        assert.deepEqual((await service.standingNames(rolledOut))(['CASHBOOK']), ['API_ACCESS']);
        assert.equal(read.count, 0);
        await service.standingNames();
        assert.equal(read.count, 1);
    });

    test('are those written, without reading the catalogue, where nothing was replaced or no code was scanned', async () => {
        for (const features of [[{ featureKey: 'NEW' }], null]) {
            const { service, read } = replacing(features);

            assert.deepEqual((await service.standingNames())(['OLD', 'NEW']), ['OLD', 'NEW']);
            assert.equal(read.count, 0);
        }
    });
});
