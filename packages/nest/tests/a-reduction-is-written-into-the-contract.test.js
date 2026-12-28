import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    FeatureWithdrawalContractService,
    SubscriptionContractFreezeService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import { FakeSubscriptionContractRepository } from '../dist/testing/index.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { SUBSCRIBER_CATALOG, subscribersFor } from './helpers/subscribers.js';
import { noticeRecord } from './helpers/version-notices.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

// A withdrawal's reductions are part of the agreement: the announcement writes
// them into a successor of the contract in force — the same contract, line for
// line, between the same parties, with the reduction lines added — and a
// contract written later for another reason carries those no contract records
// yet. Each reduces the line the subscription was told of, at most to nothing.

const NOW = new Date('2026-06-15T10:00:00.000Z');

/** A line of the contract in force, with the installation's money on it. */
function line(kind, sourceKey, priceNet, overrides = {}) {
    return {
        kind,
        sourceKey,
        sourceVersionId: null,
        titleSnapshot: sourceKey,
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet,
        priceGross: Math.round(priceNet * 119) / 100,
        billingCycle: 'monthly',
        currency: 'EUR',
        taxRate: 19,
        taxAmount: Math.round(priceNet * 19) / 100,
        minimumTermUntil: null,
        featuresSnapshot: [],
        quotaEffectsSnapshot: {},
        metadata: null,
        ...overrides,
    };
}

const GRANTS = { featuresSnapshot: ['EXPORT'] };
const PLAN = line('plan', 'PRO', 49, { sourceVersionId: 'pv-pro-1', ...GRANTS });
const PLAN_BY_THE_YEAR = line('plan', 'PRO', 490, {
    sourceVersionId: 'pv-pro-1',
    billingCycle: 'yearly',
    ...GRANTS,
});
const ADD_ON = line('bundle', 'EXPORT_PLUS', 10, { sourceVersionId: 'bv-export-1', ...GRANTS });
const WITHDRAWN_FROM = new Date('2026-07-01T00:00:00.000Z');

/** What the subscription of t1 was told: its plan reduced by `plan`, its booking by `addOn`. */
function toldOf({ plan = 5, addOn = 2, planCycle = 'MONTHLY' } = {}) {
    return {
        kind: 'feature-withdrawn',
        tenantId: 't1',
        subscriptionId: 'sub-t1',
        withdrawalId: 'fw-1',
        featureKey: 'EXPORT',
        featureLabel: 'Data export',
        reason: 'The export service has been switched off.',
        effectiveFrom: '2026-07-01T00:00:00.000Z',
        lines: [
            {
                line: 'plan',
                key: 'PRO',
                label: 'Pro',
                subscriptionBundleId: null,
                billingCycle: planCycle,
                reductionNet: plan,
            },
            {
                line: 'bundle',
                key: 'EXPORT_PLUS',
                label: 'Export plus',
                subscriptionBundleId: 'sb-t1',
                billingCycle: 'MONTHLY',
                reductionNet: addOn,
            },
        ],
        specialTerms: false,
    };
}

const MONTHLY_TOTALS = {
    currency: 'EUR',
    billingCycle: 'monthly',
    subtotalNet: 59,
    discountNet: 0,
    totalNet: 59,
    vatRate: 19,
    totalGross: 70.21,
};

async function aContractInForce({
    lineItems = [PLAN, ADD_ON],
    priceSnapshot = MONTHLY_TOTALS,
    told = toldOf(),
    withdrawal = {},
    // The first period it pays for is the first without the feature.
    subscription = { id: 'sub-t1', currentPeriodStart: WITHDRAWN_FROM },
    settings,
} = {}) {
    const repo = new FakeSubscriptionContractRepository();
    const { service: subscribers } = await subscribersFor(['t1']);
    const contracts = new SubscriptionContractService(repo, subscribers, null, null, settings);
    const inForce = await contracts.create({
        tenantId: 't1',
        status: 'active',
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        effectiveUntil: null,
        priceSnapshot,
        lineItems,
    });
    const notices = noticeRecord();
    await notices.record(
        [
            {
                tenantId: 't1',
                subscriptionId: 'sub-t1',
                kind: 'feature-withdrawn',
                subject: 'fw-1',
                content: told,
            },
        ],
        NOW,
    );
    let invalidated = 0;
    const withdrawals = [
        {
            id: 'fw-1',
            featureKey: 'EXPORT',
            effectiveFrom: WITHDRAWN_FROM,
            liftedFrom: null,
            ...withdrawal,
        },
    ];
    const discounts = discountsFromTheContract(contracts, { withdrawals, subscription });
    const service = new FeatureWithdrawalContractService(
        { list: async () => withdrawals },
        notices,
        { findForTenant: async () => subscription },
        contracts,
        {
            ...NAMES_AS_WRITTEN,
            invalidateTenant() {
                invalidated += 1;
            },
        },
        discounts,
        { listBySubscription: async () => [{ id: 'sb-t1', bundleVersionId: 'bv-export-1' }] },
    );
    return { repo, contracts, inForce, discounts, service, invalidations: () => invalidated };
}

const reductionsOf = (contract) =>
    contract.lineItems
        .filter((item) => item.kind === 'discount')
        .map((item) => [item.sourceKey, item.priceNet, item.billingCycle]);

// @requirement SC-PRIC-142 — A missing feature takes its share off each day, and never more than the day costs
describe('the reductions of a withdrawal', () => {
    // @requirement SC-LANG-015 — A line the platform writes itself reads in German and in English
    test('are written into a successor of the contract in force, which keeps everything else', async () => {
        const { repo, contracts, inForce, service, invalidations } = await aContractInForce();

        assert.equal(await service.recordReductions('t1', NOW), 'written');

        const successor = await contracts.findActiveByTenantId('t1', NOW);
        assert.notEqual(successor.id, inForce.id);
        assert.equal(successor.effectiveFrom.toISOString(), NOW.toISOString());
        assert.deepEqual(reductionsOf(successor), [
            ['feature-withdrawal:fw-1:plan:PRO:MONTHLY', -5, 'monthly'],
            ['feature-withdrawal:fw-1:sb-t1', -2, 'monthly'],
        ]);
        assert.deepEqual(
            successor.lineItems
                .filter((item) => item.kind !== 'discount')
                .map((item) => [item.kind, item.sourceKey, item.priceNet]),
            [
                ['plan', 'PRO', 49],
                ['bundle', 'EXPORT_PLUS', 10],
            ],
            'every line of the contract replaced, as it was',
        );
        assert.equal(successor.subscriberId, inForce.subscriberId, 'between the same parties');
        assert.deepEqual(
            {
                subtotalNet: successor.priceSnapshot.subtotalNet,
                discountNet: successor.priceSnapshot.discountNet,
                totalNet: successor.priceSnapshot.totalNet,
            },
            { subtotalNet: 59, discountNet: 7, totalNet: 52 },
        );
        const [planReduction] = successor.lineItems.filter((item) => item.kind === 'discount');
        assert.equal(
            planReduction.titleSnapshot,
            'Pro: Minderung, solange Data export nicht zur Verfügung steht / ' +
                'Pro: reduction while Data export is not available',
        );
        assert.deepEqual(planReduction.metadata, {
            generated: true,
            source: 'feature-withdrawal',
            reduction: {
                withdrawalId: 'fw-1',
                line: 'plan',
                key: 'PRO',
                subscriptionBundleId: null,
                amountNet: 5,
            },
        });
        assert.equal((await repo.findById(inForce.id)).status, 'superseded');
        assert.equal(invalidations(), 1);
    });

    test('are written once', async () => {
        const { service } = await aContractInForce();
        await service.recordReductions('t1', NOW);
        assert.equal(
            await service.recordReductions('t1', new Date(NOW.getTime() + 1000)),
            'nothing',
        );
    });

    // @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
    test('count in a trial for the days missing in the first period paid for', async () => {
        // The trial runs out on 1 July; the feature is back on the 16th, after 15 of its 31 days.
        const { contracts, service } = await aContractInForce({
            told: toldOf({ addOn: null }),
            withdrawal: { liftedFrom: new Date('2026-07-16T00:00:00.000Z') },
            subscription: { id: 'sub-t1', status: 'TRIAL', trialEndsAt: WITHDRAWN_FROM },
        });
        await service.recordReductions('t1', NOW);
        assert.deepEqual(reductionsOf(await contracts.findActiveByTenantId('t1', NOW)), [
            ['feature-withdrawal:fw-1:plan:PRO:MONTHLY', -2.42, 'monthly'],
        ]);
    });

    test('reduce a line no further than its price', async () => {
        const { contracts, service } = await aContractInForce({
            told: toldOf({ plan: 60, addOn: null }),
        });
        await service.recordReductions('t1', NOW);
        assert.deepEqual(reductionsOf(await contracts.findActiveByTenantId('t1', NOW)), [
            ['feature-withdrawal:fw-1:plan:PRO:MONTHLY', -49, 'monthly'],
        ]);
    });

    test('keep the amount named for the periods to come, though the line takes off no more than its price', async () => {
        const { contracts, service } = await aContractInForce({
            told: toldOf({ plan: 60, addOn: null }),
        });
        await service.recordReductions('t1', NOW);
        const [reduction] = (await contracts.findActiveByTenantId('t1', NOW)).lineItems.filter(
            (item) => item.kind === 'discount',
        );
        assert.equal(reduction.priceNet, -49);
        assert.equal(
            reduction.metadata.reduction.amountNet,
            60,
            'a version that costs more later is reduced by all of it',
        );
    });

    test('reduce only the lines the subscription was told of, as it was told of them', async () => {
        // The plan was reached in the monthly rhythm; the contract now bills it yearly.
        const { contracts, service } = await aContractInForce({
            lineItems: [PLAN_BY_THE_YEAR, ADD_ON],
            // A year of the plan and twelve months of the add-on.
            priceSnapshot: {
                ...MONTHLY_TOTALS,
                billingCycle: 'yearly',
                subtotalNet: 610,
                totalNet: 610,
                totalGross: 725.9,
            },
        });
        await service.recordReductions('t1', NOW);
        assert.deepEqual(reductionsOf(await contracts.findActiveByTenantId('t1', NOW)), [
            ['feature-withdrawal:fw-1:sb-t1', -2, 'monthly'],
        ]);
    });

    // @requirement SC-SUB-043 — A withdrawal reaches the line a change scheduled before it brings a subscription to
    test('reduce the line a change scheduled before the announcement brings, once its contract is written', async () => {
        // Told of the plan monthly as it is, and yearly as a change scheduled before the announcement makes it.
        const told = toldOf({ addOn: null });
        told.lines.push({ ...told.lines[0], billingCycle: 'YEARLY', reductionNet: 40 });
        const { repo, contracts, inForce, service } = await aContractInForce({ told });
        await service.recordReductions('t1', NOW);

        // The change lands on 1 August, and the contract written for it bills the plan yearly.
        const AUGUST = new Date('2026-08-01T00:00:00.000Z');
        const monthly = await contracts.findActiveByTenantId('t1', NOW);
        await repo.terminate(monthly.id, {
            tenantId: 't1',
            effectiveUntil: AUGUST,
            status: 'superseded',
        });
        await contracts.create({
            tenantId: 't1',
            status: 'active',
            effectiveFrom: AUGUST,
            effectiveUntil: null,
            priceSnapshot: {
                ...MONTHLY_TOTALS,
                billingCycle: 'yearly',
                subtotalNet: 610,
                totalNet: 610,
                totalGross: 725.9,
            },
            lineItems: [PLAN_BY_THE_YEAR, ADD_ON],
        });
        // The next run after it writes what that contract does not record yet.
        const RUN = new Date('2026-08-02T00:00:00.000Z');
        assert.equal(await service.recordReductions('t1', RUN), 'written');

        assert.deepEqual(reductionsOf(monthly), [
            ['feature-withdrawal:fw-1:plan:PRO:MONTHLY', -5, 'monthly'],
        ]);
        assert.deepEqual(reductionsOf(await contracts.findActiveByTenantId('t1', RUN)), [
            ['feature-withdrawal:fw-1:plan:PRO:YEARLY', -40, 'yearly'],
        ]);
        assert.notEqual(monthly.id, inForce.id);
    });

    test('write nothing for a withdrawal lifted before its date', async () => {
        const { service, contracts, inForce } = await aContractInForce({
            withdrawal: { liftedFrom: new Date('2026-06-20T00:00:00.000Z') },
        });
        assert.equal(await service.recordReductions('t1', NOW), 'nothing');
        assert.equal((await contracts.findActiveByTenantId('t1', NOW)).id, inForce.id);
    });

    test('wait for a contract where none is in force', async () => {
        const { service } = await aContractInForce();
        assert.equal(
            await service.recordReductions('t1', new Date('2025-01-01T00:00:00.000Z')),
            'nothing',
        );
    });

    test('go into a contract a later change writes, where none records them yet', async () => {
        const STANDARD = {
            id: 'PRO',
            name: 'Pro',
            monthlyNet: 49,
            yearlyNet: 490,
            quotas: {},
            features: ['EXPORT'],
        };
        const { contracts, discounts, service } = await aContractInForce();
        const freeze = new SubscriptionContractFreezeService(
            givenPlanCatalogSource({ ...SUBSCRIBER_CATALOG, plans: [STANDARD] }),
            {
                ...NAMES_AS_WRITTEN,
                invalidateTenant() {},
                computeContractLimits: async () => ({
                    limits: { plan: 'PRO', quotas: {}, features: new Set() },
                    leftOutBundleVersionIds: [],
                }),
            },
            contracts,
            {
                findBoundPlanVersion: async () => boundPlanVersion(STANDARD, 'pv-pro-1'),
                loadBookedBundles: async () => ({ lineItems: [], bundleVersionIds: [] }),
            },
            discounts,
            null,
            null,
            null,
            service,
        );
        const composed = await freeze.composeOnPlanChange('t1', 'PRO', 'MONTHLY', NOW, null);
        assert.deepEqual(
            composed.lineItems.map((item) => [item.kind, item.sourceKey, item.priceNet]),
            [
                ['plan', 'PRO', 49],
                ['discount', 'feature-withdrawal:fw-1:plan:PRO:MONTHLY', -5],
            ],
        );
        assert.equal(composed.priceSnapshot.totalNet, 44);
    });
});

// @requirement SC-CFG-038 — The terms are a version and a file, and an archived version stays as it was
// @requirement SC-CANC-026 — A cancellation is judged by the notice period the subscriber agreed to
describe('the successor the reductions are written into', () => {
    test('keeps the terms and the notice the subscriber agreed to, whatever the file names since', async () => {
        const settings = {
            tenantBilling: { cancellationNoticeDays: { monthly: 14, yearly: 90 } },
            terms: { version: '2026-01', file: '/srv/config/agb-2026-01.pdf' },
        };
        const { contracts, inForce, service } = await aContractInForce({ settings });
        settings.tenantBilling = { cancellationNoticeDays: { monthly: 30, yearly: 120 } };
        settings.terms = { version: '2026-06', file: '/srv/config/agb-2026-06.pdf' };

        assert.equal(await service.recordReductions('t1', NOW), 'written');

        const successor = await contracts.findActiveByTenantId('t1', NOW);
        assert.deepEqual([inForce.termsVersion, inForce.cancellationNoticeDays], ['2026-01', 14]);
        assert.deepEqual(
            [successor.termsVersion, successor.cancellationNoticeDays],
            ['2026-01', 14],
        );
    });
});
