// Tests for SubscriptionContractFreezeService (#18) — generic freeze:
// plan line item from the version the subscription is bound to, bundle line
// items from the source port, entitlementSnapshot from computeContractLimits,
// previous contract is superseded.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import {
    BookingLock,
    CONTRACT_FREEZE_SOURCE_PORT_TOKEN,
    DiscountsAsCharged,
    PlanCatalogModule,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
    SubscriptionContractFreezeService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import {
    ENTITLEMENT_SERVICE_TOKEN,
    SUBSCRIPTION_REPOSITORY_TOKEN,
} from '../dist/entitlement/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import { aContractFreeze } from './helpers/a-contract-freeze.js';
import { publishingCatalogue } from './helpers/publishing-catalogue.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { versionOf } from './helpers/covered-add-ons.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    plans: [
        {
            id: 'STANDARD',
            name: 'Standard',
            tagline: 'Für Wachsende',
            marketed: true,
            monthlyNet: 49,
            yearlyNet: 490,
            quotas: { users: 8, members: 1000 },
            features: ['CORE', 'WHATSAPP'],
        },
    ],
};

const IN_FORCE = {
    tenantId: 't1',
    status: 'active',
    effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
    effectiveUntil: null,
    lineItems: [],
};

function makeService({
    previousContract = null,
    bundles = { lineItems: [], bundleVersionIds: [] },
    catalog = CATALOG,
    catalogs = givenPlanCatalogSource(catalog),
    boundFor = () => boundPlanVersion(catalog.plans[0], 'pv-standard-3'),
    tenantHasSubscriber = true,
    recordedContracts = [],
    subscriptions = null,
    promoCodes = null,
    notices = null,
    bookings = null,
    addOnVersions = null,
} = {}) {
    const calls = { terminated: [], created: [], invalidated: 0, limitsFrom: [], options: [] };
    const entitlements = {
        ...NAMES_AS_WRITTEN,
        invalidateTenant() {
            calls.invalidated += 1;
        },
        async computeContractLimits(_tenantId, _now, catalog) {
            calls.limitsFrom.push(catalog);
            return {
                limits: {
                    plan: 'STANDARD',
                    quotas: { users: 8, members: 1000 },
                    features: new Set(['CORE', 'WHATSAPP']),
                },
                leftOutBundleVersionIds: [],
            };
        },
        async computeLimitsAfter() {
            return { plan: 'STANDARD', quotas: {}, features: new Set() };
        },
    };
    const contracts = {
        installationZone: 'UTC',
        async assertPartyFor(tenantId) {
            if (!tenantHasSubscriber) {
                throw Object.assign(new Error(`Tenant '${tenantId}' has no subscriber.`), {
                    code: 'SUBSCRIBER_REQUIRED',
                });
            }
        },
        async findActiveByTenantId() {
            return previousContract && { ...IN_FORCE, ...previousContract };
        },
        async list() {
            return recordedContracts;
        },
        async terminate(id, data) {
            calls.terminated.push({ id, data });
        },
        async create(data) {
            calls.created.push(data);
            return { id: 'new-contract', ...data };
        },
        // Supersedes `previous` from `at` and writes `data` — recorded as the
        // two writes it stands for, so that a refusal is seen writing neither.
        async writeSuccessor(previous, data, at, options = {}) {
            if (previous) calls.terminated.push({ id: previous.id, at });
            calls.created.push(data);
            calls.options.push(options);
            return { id: 'new-contract', ...data };
        },
    };
    const source = {
        async findBoundPlanVersion() {
            return boundFor();
        },
        async loadBookedBundles() {
            return bundles;
        },
    };
    const service = aContractFreeze({
        catalogs,
        entitlements,
        contracts,
        source,
        discounts: discountsFromTheContract(contracts),
        subscriptions,
        promoCodes,
        notices,
        bookings,
        addOnVersions,
    });
    return { calls, service };
}

test('freezes plan as active contract with snapshot + plan line item', async () => {
    const { calls, service } = makeService();
    await service.freezeOnPlanChange(
        't1',
        'STANDARD',
        'MONTHLY',
        new Date('2026-06-09T00:00:00.000Z'),
    );

    assert.equal(calls.created.length, 1);
    const contract = calls.created[0];
    assert.equal(contract.tenantId, 't1');
    assert.equal(contract.status, 'active');
    assert.equal(contract.originalPlanVersionId, 'pv-standard-3');
    assert.deepEqual(contract.entitlementSnapshot.features, ['CORE', 'WHATSAPP']);
    assert.equal(contract.entitlementSnapshot.plan, 'STANDARD');

    const planLine = contract.lineItems[0];
    assert.equal(planLine.kind, 'plan');
    assert.equal(planLine.sourceKey, 'STANDARD');
    assert.equal(planLine.priceNet, 49);
    assert.equal(planLine.priceGross, 58.31); // 49 * 1.19
    assert.equal(planLine.billingCycle, 'monthly');
});

describe('the plan line records the version the subscription is bound to', () => {
    const effectiveFrom = new Date('2026-06-09T00:00:00.000Z');
    const V1 = CATALOG.plans[0];
    const V2 = {
        ...V1,
        monthlyNet: 59,
        quotas: { users: 12, members: 2000 },
        features: ['CORE', 'WHATSAPP', 'EXPORT'],
    };

    // @requirement SC-SUB-024 — A subscription keeps its plan version until the subscriber takes another
    test('a tenant on v1 who books an add-on after v2 is published keeps v1', async () => {
        const operator = publishingCatalogue(CATALOG);
        const { calls, service } = makeService({
            catalogs: operator.source,
            boundFor: () => boundPlanVersion(V1, 'pv-standard-1'),
        });
        operator.publish(V2);

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', effectiveFrom);

        const planLine = calls.created[0].lineItems[0];
        assert.equal(calls.created[0].originalPlanVersionId, 'pv-standard-1');
        assert.equal(planLine.sourceVersionId, 'pv-standard-1');
        assert.equal(planLine.priceNet, 49, 'charged the price of the successor');
        assert.deepEqual(planLine.featuresSnapshot, V1.features);
        assert.deepEqual(planLine.quotaEffectsSnapshot, V1.quotas);
    });

    test('after a plan change, the version the write bound: its id, price, features and quotas', async () => {
        let bound = boundPlanVersion(V1, 'pv-standard-1');
        const { calls, service } = makeService({ boundFor: () => bound });
        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', effectiveFrom);
        bound = boundPlanVersion(V2, 'pv-standard-2');

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', effectiveFrom);

        const planLine = calls.created[1].lineItems[0];
        assert.equal(planLine.sourceVersionId, 'pv-standard-2');
        assert.equal(planLine.priceNet, 59);
        assert.equal(planLine.priceGross, 70.21); // 59 * 1.19
        assert.deepEqual(planLine.featuresSnapshot, V2.features);
        assert.deepEqual(planLine.quotaEffectsSnapshot, V2.quotas);
    });

    test('a plan the subscription is not bound to is refused before the contract in force is closed', async () => {
        const { calls, service } = makeService({ previousContract: { id: 'old-1' } });

        await assert.rejects(
            () => service.freezeOnPlanChange('t1', 'PREMIUM', 'MONTHLY', effectiveFrom),
            /bound to 'STANDARD'/,
        );
        assert.deepEqual(calls.terminated, [], 'the contract in force was closed');
        assert.deepEqual(calls.created, []);
    });
});

describe('a freeze beside a write that does not bind the plan version', () => {
    // Booted through Nest rather than constructed: the write reaches the
    // freeze by its token, and a freeze that never received it would start
    // beside any write at all.
    async function boot(writes) {
        const app = await Test.createTestingModule({
            imports: [PlanCatalogModule.forRootWithCatalog(CATALOG)],
            providers: [
                { provide: ENTITLEMENT_SERVICE_TOKEN, useValue: {} },
                { provide: SubscriptionContractService, useValue: {} },
                { provide: CONTRACT_FREEZE_SOURCE_PORT_TOKEN, useValue: {} },
                { provide: SUBSCRIPTION_WRITE_PORT_TOKEN, useValue: writes },
                { provide: BookingLock, useValue: {} },
                { provide: DiscountsAsCharged, useValue: {} },
                { provide: SUBSCRIPTION_REPOSITORY_TOKEN, useValue: {} },
                SubscriptionContractFreezeService,
            ],
        }).compile();
        await app.close();
    }

    test('stops the start, naming the option that binds it', async () => {
        await assert.rejects(() => boot({ bindsPlanVersion: false }), /synchronizePlanVersion/);
    });

    test('starts beside a write that binds, or that does not say', async () => {
        await boot({ bindsPlanVersion: true });
        await boot({});
    });
});

// @requirement SC-PLAN-026 — A version is sold from the moment it is published, not from the next start
describe('a plan the operator publishes after the service was built', () => {
    const effectiveFrom = new Date('2026-06-09T00:00:00.000Z');

    test('is recorded under the name it is sold under, at the price it was bound at', async () => {
        const operator = publishingCatalogue(CATALOG);
        const PREMIUM = {
            id: 'PREMIUM',
            name: 'Premium',
            marketed: true,
            monthlyNet: 99,
            yearlyNet: 990,
            quotas: { users: 50 },
            features: ['CORE'],
        };
        let bound = boundPlanVersion(CATALOG.plans[0], 'pv-standard-3');
        const { calls, service } = makeService({
            catalogs: operator.source,
            boundFor: () => bound,
        });
        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', effectiveFrom);
        operator.publish(PREMIUM);
        bound = boundPlanVersion(PREMIUM);

        await service.freezeOnPlanChange('t1', 'PREMIUM', 'MONTHLY', effectiveFrom);

        const planLine = calls.created[1].lineItems[0];
        assert.equal(planLine.titleSnapshot, 'Premium');
        assert.equal(planLine.priceNet, 99);
    });

    test('its entitlement snapshot is filtered against the same reading', async () => {
        const operator = publishingCatalogue(CATALOG);
        const { calls, service } = makeService({ catalogs: operator.source });

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', effectiveFrom);

        assert.equal(operator.source.reads, 1, 'one contract, one reading');
        assert.ok(calls.limitsFrom[0]?.plans, 'the entitlements read a catalogue of their own');
    });
});

test('supersedes the previous active contract before creating the new one', async () => {
    const { calls, service } = makeService({ previousContract: { id: 'old-1' } });
    await service.freezeOnPlanChange(
        't1',
        'STANDARD',
        'YEARLY',
        new Date('2026-06-09T00:00:00.000Z'),
    );

    assert.equal(calls.terminated.length, 1);
    assert.equal(calls.terminated[0].id, 'old-1');
    assert.equal(calls.terminated[0].at.toISOString(), '2026-06-09T00:00:00.000Z');
    assert.equal(calls.created[0].priceSnapshot.billingCycle, 'yearly');
});

// @requirement SC-CFG-035 — Every tax rate is a percentage, wherever it is stated
test('a catalogue rate that is not a percentage is refused before the previous contract is closed', async () => {
    const { calls, service } = makeService({
        previousContract: { id: 'old-1' },
        catalog: { ...CATALOG, vatRate: 0.19 },
    });

    await assert.rejects(
        () =>
            service.freezeOnPlanChange(
                't1',
                'STANDARD',
                'MONTHLY',
                new Date('2026-06-09T00:00:00.000Z'),
            ),
        (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT',
    );

    assert.deepEqual(calls.terminated, [], 'the contract in force was closed');
    assert.deepEqual(calls.created, []);
});

// @requirement SC-CHG-019 — A plan is booked only in a rhythm it carries a price for
test('a plan without a price for the rhythm is refused before the previous contract is closed', async () => {
    const monthlyOnly = { ...CATALOG.plans[0], yearlyNet: null };
    const { calls, service } = makeService({
        previousContract: { id: 'old-1' },
        catalog: { ...CATALOG, plans: [monthlyOnly] },
    });

    await assert.rejects(
        () =>
            service.freezeOnPlanChange(
                't1',
                'STANDARD',
                'YEARLY',
                new Date('2026-06-09T00:00:00.000Z'),
            ),
        (error) => {
            const body = error.getResponse();
            assert.equal(body.code, 'PLAN_NOT_SOLD_IN_CYCLE');
            assert.deepEqual(body.params, {
                planName: 'Standard',
                planKey: 'STANDARD',
                billingCycle: 'YEARLY',
            });
            return true;
        },
    );

    assert.deepEqual(calls.terminated, [], 'the contract in force was closed');
    assert.deepEqual(calls.created, [], 'a plan line of 0.00 was recorded');
});

test('the same plan is recorded in the rhythm it carries a price for', async () => {
    const monthlyOnly = { ...CATALOG.plans[0], yearlyNet: null };
    const { calls, service } = makeService({ catalog: { ...CATALOG, plans: [monthlyOnly] } });

    await service.freezeOnPlanChange(
        't1',
        'STANDARD',
        'MONTHLY',
        new Date('2026-06-09T00:00:00.000Z'),
    );

    assert.equal(calls.created[0].lineItems[0].priceNet, 49);
});

// @requirement SC-PRIC-106 — A contract is priced only in `MONTHLY` or `YEARLY`, spelled exactly so
describe('a contract is composed only in a rhythm BillingCycle names', () => {
    const AT = new Date('2026-06-09T00:00:00.000Z');

    /** A service that counts what it reads, beside what `makeService` records of its writes. */
    function watched() {
        const reads = { catalog: 0, boundVersion: 0 };
        const { calls, service } = makeService({
            previousContract: { id: 'old-1' },
            catalogs: {
                origin: 'given',
                current: async () => {
                    reads.catalog += 1;
                    return CATALOG;
                },
            },
            boundFor: () => {
                reads.boundVersion += 1;
                return boundPlanVersion(CATALOG.plans[0], 'pv-standard-3');
            },
        });
        return { reads, calls, service };
    }

    function refusalNaming(shown) {
        return (error) => {
            assert.ok(error instanceof RangeError, String(error));
            assert.equal(
                error.message,
                `The contract for tenant t1 names the billing rhythm ${shown}, which is none of MONTHLY, YEARLY.`,
            );
            return true;
        };
    }

    const NOTHING_READ = { catalog: 0, boundVersion: 0 };

    test('a freeze in a lower-case rhythm writes no contract at the monthly price', async () => {
        const { reads, calls, service } = watched();

        await assert.rejects(
            () => service.freezeOnPlanChange('t1', 'STANDARD', 'yearly', AT),
            refusalNaming("'yearly'"),
        );

        assert.deepEqual(calls.created, [], 'a contract was written');
        assert.deepEqual(calls.terminated, [], 'the contract in force was closed');
        assert.deepEqual(reads, NOTHING_READ, 'it read before it refused');
    });

    test('a full re-freeze shows no contract in an empty rhythm', async () => {
        const { reads, service } = watched();

        await assert.rejects(
            () => service.composeOnPlanChange('t1', 'STANDARD', '', AT),
            refusalNaming("''"),
        );

        assert.deepEqual(reads, NOTHING_READ, 'it read before it refused');
    });

    test('the contract a change will write is not composed in an unknown rhythm', async () => {
        const { reads, service } = watched();

        await assert.rejects(
            () =>
                service.composeFor(
                    't1',
                    { plan: 'STANDARD', planVersionId: null },
                    { effectiveFrom: AT, cycle: 'WEEKLY', endsAt: null },
                ),
            refusalNaming("'WEEKLY'"),
        );

        assert.deepEqual(reads, NOTHING_READ, 'it read before it refused');
    });

    test('a change is not let through by a contract in a misspelt rhythm', async () => {
        const { reads, service } = watched();

        await assert.rejects(
            () =>
                service.assertContractFor(
                    't1',
                    { plan: 'STANDARD', planVersionId: null },
                    { effectiveFrom: AT, cycle: 'Monthly', endsAt: null },
                ),
            refusalNaming("'Monthly'"),
        );

        assert.deepEqual(reads, NOTHING_READ, 'it read before it refused');
    });

    test('the party is not asked of a contract in a rhythm it does not know', async () => {
        let asked = 0;
        const subscribers = {
            async requireForTenant() {
                asked += 1;
            },
        };
        const contracts = new SubscriptionContractService({}, subscribers);
        const service = aContractFreeze({
            catalogs: givenPlanCatalogSource(CATALOG),
            entitlements: {},
            contracts,
            source: {},
            discounts: discountsFromTheContract(contracts),
        });

        await assert.rejects(
            () => service.assertPartyFor('t1', { effectiveFrom: AT, cycle: 'month', endsAt: null }),
            refusalNaming("'month'"),
        );

        assert.equal(asked, 0, 'the subscriber was looked up before the rhythm was read');
        await service.assertPartyFor('t1', null);
        assert.equal(asked, 1, 'a change that ends in no contract still asks for the party');
    });

    test('YEARLY is priced as a year and MONTHLY as a month', async () => {
        for (const [cycle, priceNet, rhythm] of [
            ['YEARLY', 490, 'yearly'],
            ['MONTHLY', 49, 'monthly'],
        ]) {
            const { calls, service } = watched();

            await service.freezeOnPlanChange('t1', 'STANDARD', cycle, AT);

            const [contract] = calls.created;
            assert.equal(contract.priceSnapshot.billingCycle, rhythm, cycle);
            assert.equal(contract.lineItems[0].priceNet, priceNet, cycle);
        }
    });
});

test('an end that is not after the start is refused before the previous contract is closed', async () => {
    const { calls, service } = makeService({ previousContract: { id: 'old-1' } });
    const effectiveFrom = new Date('2026-06-09T00:00:00.000Z');

    await assert.rejects(
        () => service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', effectiveFrom, effectiveFrom),
        (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_INVALID_WINDOW',
    );

    assert.deepEqual(calls.terminated, [], 'the contract in force was closed');
    assert.deepEqual(calls.created, []);
});

test('a second plan line from the source is refused before the previous contract is closed', async () => {
    const { calls, service } = makeService({
        previousContract: { id: 'old-1' },
        bundles: {
            lineItems: [
                {
                    kind: 'plan',
                    sourceKey: 'OTHER',
                    sourceVersionId: null,
                    titleSnapshot: 'Other',
                    descriptionSnapshot: null,
                    quantity: 1,
                    unit: null,
                    priceNet: 10,
                    priceGross: 11.9,
                    billingCycle: 'monthly',
                    minimumTermUntil: null,
                    featuresSnapshot: [],
                    quotaEffectsSnapshot: {},
                    metadata: null,
                },
            ],
            bundleVersionIds: [],
        },
    });

    await assert.rejects(
        () =>
            service.freezeOnPlanChange(
                't1',
                'STANDARD',
                'MONTHLY',
                new Date('2026-06-09T00:00:00.000Z'),
            ),
        (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_PLAN_LINE_ITEM_REQUIRED',
    );

    assert.deepEqual(calls.terminated, [], 'the contract in force was closed');
    assert.deepEqual(calls.created, []);
});

test('appends consumer bundle line items + version ids', async () => {
    const bundleLine = {
        kind: 'bundle',
        sourceKey: 'SPORT',
        sourceVersionId: 'bv-1',
        titleSnapshot: 'Sportplatz',
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: 20,
        billingCycle: 'monthly',
        minimumTermUntil: null,
        featuresSnapshot: ['RESOURCES'],
        quotaEffectsSnapshot: { resources: 5 },
        metadata: null,
    };
    const { calls, service } = makeService({
        bundles: { lineItems: [bundleLine], bundleVersionIds: ['bv-1'] },
    });
    await service.freezeOnPlanChange(
        't1',
        'STANDARD',
        'MONTHLY',
        new Date('2026-06-09T00:00:00.000Z'),
    );

    const contract = calls.created[0];
    assert.equal(contract.lineItems.length, 2);
    assert.equal(contract.lineItems[1].kind, 'bundle');
    assert.deepEqual(contract.originalBundleVersionIds, ['bv-1']);
    // Subtotal = plan 49 + bundle 20 = 69.
    assert.equal(contract.priceSnapshot.subtotalNet, 69);
});

// A contract that mixes rhythms.
//
// A bundle's term may not outlast the plan it hangs on, so a yearly add-on
// beside a monthly plan is refused — but the other way round is legal, and a
// tenant on a yearly plan may hold monthly add-ons. Both rhythms then sit in
// one contract, and its total states one period of the contract's own rhythm.
// Adding the figures as they stand would put a single month of an add-on into
// a year's total, which the contract is then evidence of.

const monthlyAddOn = (priceNet) => ({
    kind: 'bundle',
    sourceKey: 'ANALYTICS',
    sourceVersionId: 'bv-1',
    titleSnapshot: 'Analytics',
    descriptionSnapshot: null,
    quantity: 1,
    unit: null,
    priceNet,
    billingCycle: 'monthly',
    minimumTermUntil: null,
    featuresSnapshot: [],
    quotaEffectsSnapshot: {},
    metadata: null,
});

// @requirement SC-PRIC-012 — A contract mixing rhythms totals one period of its own rhythm
// @requirement SC-MKT-017 — One offer yields at most one contract, and only once its prices are frozen
describe('a yearly contract holding a monthly add-on', () => {
    test('counts the add-on as often as it falls due', async () => {
        const { calls, service } = makeService({
            bundles: { lineItems: [monthlyAddOn(10)], bundleVersionIds: ['bv-1'] },
        });
        await service.freezeOnPlanChange(
            't1',
            'STANDARD',
            'YEARLY',
            new Date('2026-06-09T00:00:00.000Z'),
        );
        const { priceSnapshot, lineItems } = calls.created[0];
        // 490 for the year, plus twelve months of a ten-a-month add-on.
        assert.equal(priceSnapshot.totalNet, 610);
        assert.equal(priceSnapshot.billingCycle, 'yearly');
        // The line keeps what it actually is, so the contract still says the
        // add-on is billed monthly at ten.
        const addOn = lineItems.find((li) => li.kind === 'bundle');
        assert.equal(addOn.billingCycle, 'monthly');
        assert.equal(addOn.priceNet, 10);
    });

    test('a yearly add-on beside a yearly plan is counted once', async () => {
        const { calls, service } = makeService({
            bundles: {
                lineItems: [{ ...monthlyAddOn(100), billingCycle: 'yearly' }],
                bundleVersionIds: ['bv-1'],
            },
        });
        await service.freezeOnPlanChange(
            't1',
            'STANDARD',
            'YEARLY',
            new Date('2026-06-09T00:00:00.000Z'),
        );
        assert.equal(calls.created[0].priceSnapshot.totalNet, 590);
    });

    // @requirement SC-PRIC-050 — A contract's lines add up to its totals in net, gross and tax
    test('each rhythm pays its tax on its own net, so the gross is what the charges come to', async () => {
        // One yearly charge of 583.10 and twelve monthly ones of 11.92 are
        // 726.14; converting the year's 610.24 once would state 726.19.
        const { calls, service } = makeService({
            bundles: { lineItems: [monthlyAddOn(10.02)], bundleVersionIds: ['bv-1'] },
        });
        await service.freezeOnPlanChange(
            't1',
            'STANDARD',
            'YEARLY',
            new Date('2026-06-09T00:00:00.000Z'),
        );
        const { priceSnapshot, lineItems } = calls.created[0];
        assert.deepEqual(
            lineItems.map((li) => [li.kind, li.priceGross, li.taxAmount]),
            [
                ['plan', 583.1, 93.1],
                ['bundle', 11.92, 1.9],
            ],
        );
        assert.equal(priceSnapshot.totalNet, 610.24);
        assert.equal(priceSnapshot.totalGross, 726.14);
    });

    test('a monthly contract adds a monthly add-on as it stands', async () => {
        const { calls, service } = makeService({
            bundles: { lineItems: [monthlyAddOn(10)], bundleVersionIds: ['bv-1'] },
        });
        await service.freezeOnPlanChange(
            't1',
            'STANDARD',
            'MONTHLY',
            new Date('2026-06-09T00:00:00.000Z'),
        );
        assert.equal(calls.created[0].priceSnapshot.totalNet, 59);
    });
});

// The money facts a bookkeeping record needs, and where they come from.
//
// The source port prices what it sells; the currency and the rate belong to the
// installation, so the platform records them. Asked of both kinds of line,
// because a stamping that reaches only the one the platform builds itself is
// the shape this would fail in.

// @requirement SC-PRIC-015 — An amount records the currency it was booked in
// @requirement SC-PRIC-017 — The tax rate and the tax amount are recorded, not re-derived
describe('what a frozen line records about its money', () => {
    const addOn = {
        kind: 'bundle',
        sourceKey: 'SPORT',
        sourceVersionId: 'bv-1',
        titleSnapshot: 'Sportplatz',
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: 20,
        billingCycle: 'monthly',
        minimumTermUntil: null,
        featuresSnapshot: [],
        quotaEffectsSnapshot: {},
        metadata: null,
    };

    async function freeze(options) {
        const { calls, service } = makeService(options);
        await service.freezeOnPlanChange(
            't1',
            'STANDARD',
            'MONTHLY',
            new Date('2026-06-09T00:00:00.000Z'),
        );
        return calls.created[0];
    }

    test('every line names the currency and the rate the installation applies', async () => {
        const contract = await freeze({
            bundles: { lineItems: [addOn], bundleVersionIds: ['bv-1'] },
        });
        assert.equal(contract.lineItems.length, 2);
        for (const line of contract.lineItems) {
            assert.equal(line.currency, 'EUR', `${line.kind} line lost its currency`);
            assert.equal(line.taxRate, 19, `${line.kind} line lost its rate`);
        }
    });

    test('and the tax it names closes the gap between its own net and gross', async () => {
        const contract = await freeze({
            bundles: { lineItems: [addOn], bundleVersionIds: ['bv-1'] },
        });
        assert.equal(contract.lineItems[0].taxAmount, 9.31); // 58.31 − 49
        assert.equal(contract.lineItems[1].taxAmount, 3.8); //  23.80 − 20
        for (const line of contract.lineItems) {
            assert.equal(Math.round((line.priceNet + line.taxAmount) * 100) / 100, line.priceGross);
        }
    });

    test('a rate of zero is recorded as zero, not left to be read as absent', async () => {
        // An installation that charges no VAT is not one whose lines forgot to
        // say so. Zero is a fact about the line, and a reader that has to tell
        // "no tax" from "nobody wrote it" has to guess.
        const contract = await freeze({ catalog: { ...CATALOG, vatRate: 0 } });
        const [planLine] = contract.lineItems;
        assert.equal(planLine.taxRate, 0);
        assert.equal(planLine.taxAmount, 0);
        assert.equal(planLine.priceGross, planLine.priceNet);
    });

    // @requirement SC-PRIC-050 — A contract's lines add up to its totals in net, gross and tax
    test("the gross is the platform's share of the tax, not one a source sends along", async () => {
        // Ten-oh-two each: converted on their own, 11.92 + 11.92 under a total
        // of 23.85. The add-on carries the cent, and a gross the source still
        // puts on its line is not what is recorded.
        const contract = await freeze({
            catalog: { ...CATALOG, plans: [{ ...CATALOG.plans[0], monthlyNet: 10.02 }] },
            boundFor: () =>
                boundPlanVersion({ ...CATALOG.plans[0], monthlyNet: 10.02 }, 'pv-standard-3'),
            bundles: {
                lineItems: [{ ...addOn, priceNet: 10.02, priceGross: 999 }],
                bundleVersionIds: ['bv-1'],
            },
        });
        assert.deepEqual(
            contract.lineItems.map((li) => li.priceGross),
            [11.92, 11.93],
        );
        assert.equal(contract.priceSnapshot.totalGross, 23.85);
    });

    test('a currency other than the euro is the one that is recorded', async () => {
        // The value comes from the catalogue rather than a default anywhere in
        // the path — which every case above would pass over, EUR being what
        // this fixture already configures.
        const contract = await freeze({ catalog: { ...CATALOG, currency: 'CHF' } });
        assert.equal(contract.lineItems[0].currency, 'CHF');
    });
});

// @requirement SC-PRIC-051 — Nothing a contract takes off is negative
test('a discount line from the source that adds money is refused before the contract in force is closed', async () => {
    const { calls, service } = makeService({
        previousContract: { id: 'old-contract' },
        bundles: {
            lineItems: [{ ...monthlyAddOn(0.01), kind: 'discount', sourceKey: 'SURCHARGE' }],
            bundleVersionIds: [],
        },
    });
    await assert.rejects(
        () =>
            service.freezeOnPlanChange(
                't1',
                'STANDARD',
                'MONTHLY',
                new Date('2026-06-09T00:00:00.000Z'),
            ),
        (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE',
    );
    assert.deepEqual(calls.terminated, [], 'the contract in force was closed');
    assert.deepEqual(calls.created, []);
});

// @requirement SC-SUB-016 — A subscription always has its subscriber, whichever path created the tenant
test('a tenant without a subscriber is refused before the contract in force is closed', async () => {
    // The freeze runs after a plan change is written, and a refusal after the
    // termination below would leave the tenant with no contract at all.
    const { calls, service } = makeService({
        previousContract: { id: 'old-contract', status: 'active' },
        tenantHasSubscriber: false,
    });

    await assert.rejects(
        () =>
            service.freezeOnPlanChange(
                't1',
                'STANDARD',
                'MONTHLY',
                new Date('2026-06-01T00:00:00.000Z'),
                null,
            ),
        { code: 'SUBSCRIBER_REQUIRED' },
    );
    assert.deepEqual(calls.terminated, [], 'the contract in force was closed anyway');
    assert.deepEqual(calls.created, []);
});

// @requirement SC-PROMO-033 — A code redeemed without an offer is in the contracts written after it while it runs
describe('a code redeemed without an offer is recorded in the first contract after it', () => {
    const FROM = new Date('2026-06-09T00:00:00.000Z');
    const REDEEMED_AT = new Date('2026-05-10T00:00:00.000Z');
    const redeemedWith = (overrides = {}) => ({
        subscriptions: { findForTenant: async () => ({ id: 'sub-1' }) },
        promoCodes: {
            async redeemedCodeFor(subscriptionId) {
                assert.equal(subscriptionId, 'sub-1');
                return {
                    code: 'WELCOME10',
                    valueType: 'PERCENT',
                    value: '10.00',
                    durationType: 'ONCE',
                    durationValue: null,
                    redeemedAt: REDEEMED_AT,
                    ...overrides,
                };
            },
        },
    });

    test('as a discount line resolved against the plan, with the values it was redeemed at', async () => {
        const { calls, service } = makeService(redeemedWith());

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', FROM);

        const [contract] = calls.created;
        const discount = contract.lineItems.find((item) => item.kind === 'discount');
        // 10 % of 58.31 gross is 5.83, which is 4.90 net.
        assert.equal(discount.priceNet, -4.9);
        assert.equal(discount.sourceKey, 'WELCOME10');
        assert.equal(discount.metadata.generated, true);
        assert.equal(discount.metadata.promoCodeSnapshot.durationType, 'ONCE');
        assert.equal(contract.priceSnapshot.discountNet, 4.9);
        assert.equal(contract.priceSnapshot.totalNet, 44.1);
        assert.deepEqual(
            contract.promoCodeSnapshots.map(({ code, valueType, value, resolvedAmountNet }) => ({
                code,
                valueType,
                value,
                resolvedAmountNet,
            })),
            [{ code: 'WELCOME10', valueType: 'PERCENT', value: 10, resolvedAmountNet: 4.9 }],
        );
    });

    test('an amount larger than the plan takes off the plan, not more', async () => {
        const { calls, service } = makeService(
            redeemedWith({ valueType: 'FIXED', value: '100.00' }),
        );

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', FROM);

        const discount = calls.created[0].lineItems.find((item) => item.kind === 'discount');
        assert.equal(discount.priceNet, -49);
    });

    test('not again once a contract records it — an earlier freeze or the offer it came with', async () => {
        const { calls, service } = makeService({
            ...redeemedWith(),
            recordedContracts: [
                { promoCodeSnapshots: [{ code: 'WELCOME10' }], createdAt: REDEEMED_AT },
            ],
        });

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', FROM);

        assert.equal(
            calls.created[0].lineItems.filter((item) => item.kind === 'discount').length,
            0,
        );
        assert.deepEqual(calls.created[0].promoCodeSnapshots, []);
    });

    test('not where a contract written since the redemption does not record it', async () => {
        for (const [createdAt, recorded] of [
            [new Date(REDEEMED_AT.getTime() + 1), false],
            [REDEEMED_AT, true],
            [new Date('2026-01-01T00:00:00.000Z'), true],
        ]) {
            const { calls, service } = makeService({
                ...redeemedWith(),
                recordedContracts: [
                    { promoCodeSnapshots: [], effectiveFrom: createdAt, createdAt },
                ],
            });

            await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', FROM);

            assert.equal(
                calls.created[0].promoCodeSnapshots.length,
                recorded ? 1 : 0,
                `a contract written ${createdAt.toISOString()}`,
            );
        }
    });

    test('nothing without a redemption, or for a subscription the adapter gives no id', async () => {
        for (const setup of [
            { ...redeemedWith(), promoCodes: { redeemedCodeFor: async () => null } },
            {
                ...redeemedWith(),
                subscriptions: { findForTenant: async () => ({ id: undefined }) },
            },
        ]) {
            const { calls, service } = makeService(setup);

            await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', FROM);

            assert.deepEqual(calls.created[0].promoCodeSnapshots, []);
        }
    });
});

describe('a contract a retirement writes', () => {
    const SWITCHED_AT = new Date('2026-03-20T10:00:00.000Z');
    const DATE = new Date('2026-07-01T00:00:00.000Z');

    // @requirement SC-PRIC-156 — A period from a retirement's date is charged once, and never above the price announced
    test('marks its plan line with the retirement, and adds nothing to the move', async () => {
        const { calls, service } = makeService();

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', DATE, null, {
            retirementId: 'ret-1',
        });

        const [data] = calls.created;
        assert.deepEqual(
            data.lineItems.map((line) => [line.kind, line.metadata]),
            [['plan', { retirementId: 'ret-1' }]],
        );
    });

    // @requirement SC-PRIC-063 — After a free switch to a dearer replacement, the price is held until the date
    // @requirement SC-LANG-015 — A line the platform writes itself reads in German and in English
    test('holds the price of a switch to a dearer replacement as a discount line until the date', async () => {
        const { calls, service } = makeService();

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', SWITCHED_AT, null, {
            retirementId: 'ret-1',
            priceHold: { amountNet: 3, until: DATE, lastDay: '2026-06-30' },
        });

        const [data] = calls.created;
        const hold = data.lineItems.find((line) => line.kind === 'discount');
        assert.equal(hold.sourceKey, 'retirement-hold:ret-1');
        assert.equal(hold.priceNet, -3);
        assert.equal(hold.billingCycle, 'monthly');
        assert.equal(
            hold.titleSnapshot,
            'Preis gehalten bis 30.06.2026 / Price held until 30.06.2026',
        );
        assert.equal(hold.metadata.generated, true);
        assert.deepEqual(hold.metadata.priceHold, {
            retirementId: 'ret-1',
            planVersionId: 'pv-standard-3',
            until: DATE.toISOString(),
            resolvedAmountNet: 3,
        });
        assert.equal(data.priceSnapshot.discountNet, 3);
        assert.equal(data.priceSnapshot.totalNet, 46);
    });

    // @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
    test('an add-on retirement marks the line of the version it moves a booking onto, and only that one', async () => {
        const { calls, service } = makeService({
            bundles: {
                lineItems: [
                    { ...monthlyAddOn(12), sourceVersionId: 'bv-2' },
                    { ...monthlyAddOn(8), sourceKey: 'ARCHIVE', sourceVersionId: 'bv-archive' },
                ],
                bundleVersionIds: ['bv-2', 'bv-archive'],
            },
        });

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', DATE, null, {
            retirementId: 'bret-1',
            addOn: { bundleVersionId: 'bv-2', subscriptionBundleId: 'sb-1' },
        });

        const [data] = calls.created;
        assert.deepEqual(
            data.lineItems.map((line) => [line.kind, line.sourceVersionId, line.metadata]),
            [
                ['plan', 'pv-standard-3', null],
                ['bundle', 'bv-2', { retirementId: 'bret-1' }],
                ['bundle', 'bv-archive', null],
            ],
        );
    });

    test('an add-on retirement whose booking the source hands no line for writes nothing', async () => {
        const { calls, service } = makeService({
            bundles: {
                lineItems: [
                    { ...monthlyAddOn(8), sourceKey: 'ARCHIVE', sourceVersionId: 'bv-archive' },
                ],
                bundleVersionIds: ['bv-archive'],
            },
        });

        await assert.rejects(
            () =>
                service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', DATE, null, {
                    retirementId: 'bret-1',
                    addOn: { bundleVersionId: 'bv-2', subscriptionBundleId: 'sb-1' },
                }),
            /returned no line for that version/,
        );
        assert.equal(calls.created.length, 0);
    });

    test('an add-on switch holds the add-on’s price in the booking’s rhythm, and nothing on the plan', async () => {
        const { calls, service } = makeService({
            bundles: {
                lineItems: [
                    {
                        ...monthlyAddOn(129),
                        sourceVersionId: 'bv-2',
                        titleSnapshot: 'Reports',
                        billingCycle: 'yearly',
                    },
                ],
                bundleVersionIds: ['bv-2'],
            },
        });

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', DATE, null, {
            retirementId: 'bret-1',
            addOn: { bundleVersionId: 'bv-2', subscriptionBundleId: 'sb-1' },
            priceHold: {
                amountNet: 30,
                until: new Date('2027-02-01T00:00:00.000Z'),
                lastDay: '2027-01-31',
            },
        });

        const [data] = calls.created;
        const discounts = data.lineItems.filter((line) => line.kind === 'discount');
        assert.deepEqual(
            discounts.map((line) => [
                line.sourceKey,
                line.titleSnapshot,
                line.priceNet,
                line.billingCycle,
                line.metadata.priceHold,
            ]),
            [
                [
                    'retirement-hold:bret-1',
                    'Preis von Reports gehalten bis 31.01.2027 / Price of Reports held until 31.01.2027',
                    -30,
                    'yearly',
                    {
                        retirementId: 'bret-1',
                        subscriptionBundleId: 'sb-1',
                        bundleVersionId: 'bv-2',
                        until: '2027-02-01T00:00:00.000Z',
                        resolvedAmountNet: 30,
                    },
                ],
            ],
        );
    });

    test('a contract written for anything else marks nothing and holds nothing', async () => {
        const { calls, service } = makeService();

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', SWITCHED_AT, null);

        const [data] = calls.created;
        assert.deepEqual(
            data.lineItems.map((line) => [line.kind, line.metadata]),
            [['plan', null]],
        );
    });
});

// @requirement SC-BUN-107 — A newer add-on version is taken by naming it, the way its kind says
describe('a contract a switch to a newer add-on version writes', () => {
    const SWITCHED_AT = new Date('2026-10-15T09:00:00.000Z');
    const addOnSwitch = {
        subscriptionBundleId: 'sb-1',
        fromBundleVersionId: 'bv-1',
        bundleVersionId: 'bv-2',
        effectiveAt: new Date('2026-11-01T00:00:00.000Z'),
    };

    test('marks the line of the version taken with the booking, the version left and its moment, and only that one', async () => {
        const { calls, service } = makeService({
            bundles: {
                lineItems: [
                    { ...monthlyAddOn(12), sourceVersionId: 'bv-2' },
                    { ...monthlyAddOn(8), sourceKey: 'ARCHIVE', sourceVersionId: 'bv-archive' },
                ],
                bundleVersionIds: ['bv-2', 'bv-archive'],
            },
        });

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', SWITCHED_AT, null, {
            addOnSwitch,
        });

        const [data] = calls.created;
        assert.deepEqual(
            data.lineItems.map((line) => [line.kind, line.sourceVersionId, line.metadata]),
            [
                ['plan', 'pv-standard-3', null],
                [
                    'bundle',
                    'bv-2',
                    {
                        addOnSwitch: {
                            subscriptionBundleId: 'sb-1',
                            fromBundleVersionId: 'bv-1',
                            effectiveAt: '2026-11-01T00:00:00.000Z',
                        },
                    },
                ],
                ['bundle', 'bv-archive', null],
            ],
        );
        assert.equal(data.effectiveFrom, SWITCHED_AT);
    });

    test('whose booking the source hands no line for writes nothing', async () => {
        const { calls, service } = makeService({
            bundles: {
                lineItems: [
                    { ...monthlyAddOn(8), sourceKey: 'ARCHIVE', sourceVersionId: 'bv-archive' },
                ],
                bundleVersionIds: ['bv-archive'],
            },
        });

        await assert.rejects(
            () =>
                service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', SWITCHED_AT, null, {
                    addOnSwitch,
                }),
            /returned no line for that version/,
        );
        assert.equal(calls.created.length, 0);
    });
});

// @requirement SC-CFG-038 — The terms are a version and a file, and an archived version stays as it was
// @requirement SC-CANC-048 — A cancellation is judged by the notice period the subscriber agreed to
describe('what the subscriber agreed to, on a contract a change writes', () => {
    const AT = new Date('2026-07-01T00:00:00.000Z');
    const AGREED = {
        termsVersion: '2026-04',
        cancellationNoticeDays: 30,
        agreedAt: new Date('2026-04-02T00:00:00.000Z'),
    };

    for (const [what, terms, expected, said] of [
        ['a plan change', undefined, undefined, 'reads it from the file'],
        [
            'the switch a retirement offered, taken',
            { retirementId: 'ret-1', kind: 'switch' },
            undefined,
            'reads it from the file',
        ],
        [
            "a retirement's move at its date",
            { retirementId: 'ret-1', kind: 'move' },
            'kept',
            'keeps it from the contract replaced',
        ],
        [
            'a change the subscriber scheduled',
            { agreed: AGREED },
            AGREED,
            'hands on what they agreed to then',
        ],
        [
            'a change that ends add-ons',
            { endsAddOns: ['sb-dms'] },
            undefined,
            'reads it from the file',
        ],
    ]) {
        test(`${what} ${said}`, async () => {
            const { calls, service } = makeService();

            await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', AT, null, terms);

            assert.deepEqual(calls.options[0].agreement, expected);
        });
    }
});

// A booking a change ended because what it binds holds every feature of it:
// the contract written from that moment names the end in a line of its own,
// once per tenant, which the account credits the booking's rest under.
describe('the line for an add-on a change ended', () => {
    const ENDED = new Date('2026-11-16T00:00:00.000Z');
    const KEY = `covered-add-on:sb-dms:${ENDED.toISOString()}`;

    /** The record a change writes before it ends the booking. */
    const endedByChange = (fields = {}) => ({
        kind: 'add-on-ended-by-change',
        subject: `sb-dms@${ENDED.toISOString()}`,
        content: {
            kind: 'add-on-ended-by-change',
            tenantId: 't1',
            subscriptionId: 'sub-1',
            subscriptionBundleId: 'sb-dms',
            bundleVersionId: 'bv-dms',
            bundleName: 'DMS',
            coveredBy: 'STANDARD',
            endedAt: ENDED.toISOString(),
            by: { kind: 'plan-change', planKey: 'STANDARD' },
            ...fields,
        },
    });
    const booking = (id, bundleVersionId, canceledEffectiveAt = null) => ({
        id,
        bundleVersionId,
        canceledAt: canceledEffectiveAt,
        canceledEffectiveAt,
    });

    function withEnds({
        told = [endedByChange()],
        bookings = [booking('sb-dms', 'bv-dms', ENDED)],
        recordedContracts = [],
    } = {}) {
        return makeService({
            recordedContracts,
            subscriptions: { findForTenant: async () => ({ id: 'sub-1' }) },
            notices: { listForSubscription: async () => told },
            bookings: { listBySubscription: async () => bookings },
            addOnVersions: { findVersionById: async (id) => versionOf(id) },
        });
    }

    const coveredLines = (contract) =>
        contract.lineItems.filter((line) => line.metadata?.source === 'covered-add-on');

    test('is written into the contract from the end, worth nothing, and says what the subscriber gains', async () => {
        const { calls, service } = withEnds();

        await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', ENDED);

        const [written] = calls.created;
        assert.deepEqual(
            coveredLines(written).map((line) => [
                line.kind,
                line.sourceKey,
                line.priceNet,
                line.titleSnapshot,
                line.metadata,
            ]),
            [
                [
                    'discount',
                    KEY,
                    0,
                    'DMS ist jetzt in STANDARD enthalten: Den nicht genutzten Rest rechnen wir Ihnen an / DMS is now included in STANDARD: we credit you the unused rest',
                    {
                        generated: true,
                        source: 'covered-add-on',
                        subscriptionBundleId: 'sb-dms',
                        bundleVersionId: 'bv-dms',
                        endedAt: ENDED.toISOString(),
                    },
                ],
            ],
        );
        const { calls: without, service: plain } = makeService();
        await plain.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', ENDED);
        assert.deepEqual(
            written.priceSnapshot,
            without.created[0].priceSnapshot,
            'totals unchanged',
        );
    });

    test('is written once per tenant: not where a contract records it already', async () => {
        const { calls, service } = withEnds({
            recordedContracts: [{ lineItems: [{ sourceKey: KEY }] }],
        });

        await service.freezeOnPlanChange(
            't1',
            'STANDARD',
            'MONTHLY',
            new Date('2026-11-20T00:00:00.000Z'),
        );

        assert.deepEqual(coveredLines(calls.created[0]), []);
    });

    test('is not written for an end that was taken back, nor into a contract that begins before the end', async () => {
        for (const [what, options, at] of [
            ['taken back', { bookings: [booking('sb-dms', 'bv-dms', null)] }, ENDED],
            [
                'ended at another moment',
                { bookings: [booking('sb-dms', 'bv-dms', new Date('2026-11-17T00:00:00.000Z'))] },
                ENDED,
            ],
            ['before the end', {}, new Date('2026-11-15T00:00:00.000Z')],
            [
                'another kind of record',
                { told: [{ ...endedByChange(), content: { kind: 'ended-at-once' } }] },
                ENDED,
            ],
        ]) {
            const { calls, service } = withEnds(options);

            await service.freezeOnPlanChange('t1', 'STANDARD', 'MONTHLY', at);

            assert.deepEqual(coveredLines(calls.created[0]), [], what);
        }
    });

    test('the contract a change will write leaves out the add-on it ends, and keeps the rest', async () => {
        const { service } = withEnds({
            told: [],
            bookings: [booking('sb-dms', 'bv-dms'), booking('sb-calendar', 'bv-calendar')],
        });
        const target = { plan: 'STANDARD', planVersionId: null };
        const intended = { effectiveFrom: ENDED, cycle: 'MONTHLY', endsAt: null };

        const ending = await service.composeFor('t1', target, intended, { endsAddOns: ['sb-dms'] });
        const running = await service.composeFor('t1', target, intended);

        const addOns = (contract) =>
            contract.lineItems
                .filter((line) => line.kind === 'bundle')
                .map((line) => line.sourceKey);
        assert.deepEqual(addOns(ending), ['CALENDAR']);
        assert.deepEqual(ending.originalBundleVersionIds, ['bv-calendar']);
        assert.deepEqual(addOns(running), ['DMS', 'CALENDAR']);
    });
});
