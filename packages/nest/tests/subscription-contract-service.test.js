import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { CONTRACT_ERROR_CODES } from '@saasicat/core';
import {
    contractLineItemToInvoiceLineItem,
    subscriptionContractToInvoiceSnapshot,
    SubscriptionContractService,
} from '../dist/subscription-contract/index.js';
import { FakeSubscriptionContractRepository } from '../dist/testing/index.js';
import { subscribersFor } from './helpers/subscribers.js';

const EFFECTIVE_FROM = new Date('2026-06-01T00:00:00.000Z');
const BUNDLE_MINIMUM_TERM_UNTIL = new Date('2027-06-01T00:00:00.000Z');

const PRICE = {
    currency: 'EUR',
    billingCycle: 'yearly',
    subtotalNet: 708,
    discountNet: 70.8,
    totalNet: 637.2,
    vatRate: 19,
    totalGross: 758.27,
};

/** What a contract of the plan line alone comes to. */
const PLAN_ONLY_PRICE = {
    currency: 'EUR',
    billingCycle: 'yearly',
    subtotalNet: 588,
    discountNet: 0,
    totalNet: 588,
    vatRate: 19,
    totalGross: 699.72,
};

const PLAN_LINE = {
    kind: 'plan',
    sourceKey: 'STANDARD',
    sourceVersionId: 'pv-1',
    titleSnapshot: 'Standard',
    descriptionSnapshot: null,
    quantity: 1,
    unit: null,
    priceNet: 588,
    priceGross: 699.72,
    billingCycle: 'yearly',
    currency: 'EUR',
    taxRate: 19,
    taxAmount: 111.72,
    minimumTermUntil: null,
    featuresSnapshot: ['CRM'],
    quotaEffectsSnapshot: { users: 5 },
    metadata: null,
};

const BUNDLE_LINE = {
    kind: 'bundle',
    sourceKey: 'FINANCE_PLUS',
    sourceVersionId: 'bv-1',
    titleSnapshot: 'Finance Plus',
    descriptionSnapshot: null,
    quantity: 1,
    unit: null,
    priceNet: 120,
    priceGross: 142.8,
    billingCycle: 'yearly',
    currency: 'EUR',
    taxRate: 19,
    taxAmount: 22.8,
    minimumTermUntil: BUNDLE_MINIMUM_TERM_UNTIL,
    featuresSnapshot: ['FINANCE_EXPORT'],
    quotaEffectsSnapshot: { exports: 100 },
    metadata: null,
};

const DISCOUNT_LINE = {
    kind: 'discount',
    sourceKey: 'START10',
    sourceVersionId: null,
    titleSnapshot: 'Start-Rabatt',
    descriptionSnapshot: '10 % im ersten Jahr',
    quantity: 1,
    unit: null,
    priceNet: -70.8,
    priceGross: -84.25,
    billingCycle: 'yearly',
    currency: 'EUR',
    taxRate: 19,
    taxAmount: -13.45,
    minimumTermUntil: null,
    featuresSnapshot: [],
    quotaEffectsSnapshot: {},
    metadata: { promoCode: 'START10' },
};

function consumedOffer() {
    return {
        id: 'offer-1',
        planKey: 'STANDARD',
        planVersionId: 'pv-1',
        billingCycle: 'yearly',
        promotionId: 'promo-1',
        promoCode: 'START10',
        bundles: ['FINANCE_PLUS'],
        bundleVersionIds: ['bv-1'],
        quotas: {},
        priceBreakdown: {
            currency: 'EUR',
            billingCycle: 'yearly',
            planNet: 588,
            bundlesNet: 120,
            regularNet: 708,
            effectiveNet: 637.2,
            vatRate: 19,
            effectiveGross: 758.27,
        },
        lineItems: [PLAN_LINE, BUNDLE_LINE],
        promotionSnapshots: [{ id: 'promo-1', label: 'Start', resolvedAmountNet: 70.8 }],
        promoCodeSnapshot: {
            code: 'START10',
            label: 'Start',
            valueType: 'PERCENT',
            value: 10,
            resolvedAmountNet: 70.8,
        },
        locale: 'de',
        validUntil: null,
        status: 'consumed',
        consumedAt: '2026-05-24T12:00:00.000Z',
        createdAt: '2026-05-24T11:00:00.000Z',
        updatedAt: '2026-05-24T12:00:00.000Z',
    };
}

// @requirement SC-MKT-017 — One offer yields at most one contract, and only once its prices are frozen
// @requirement SC-MKT-018 — A contract has exactly one plan line and at least one line in total
// @requirement SC-MKT-019 — A contract that is already closed is not closed again
describe('SubscriptionContractService', () => {
    let repo;
    let service;

    beforeEach(async () => {
        repo = new FakeSubscriptionContractRepository();
        service = new SubscriptionContractService(
            repo,
            (await subscribersFor(['tenant-1'])).service,
        );
    });

    // @requirement SC-SEC-001 — A tenant never sees another tenant's data
    describe('terminate', () => {
        async function aContractOfTenantOne() {
            return service.createFromOffer(consumedOffer(), {
                tenantId: 'tenant-1',
                effectiveFrom: EFFECTIVE_FROM,
                entitlementSnapshot: { plan: 'STANDARD', quotas: {}, features: [] },
            });
        }
        const endsAt = new Date(EFFECTIVE_FROM.getTime() + 30 * 24 * 60 * 60 * 1000);

        test('ends a contract of the tenant it acts for', async () => {
            const contract = await aContractOfTenantOne();

            const ended = await service.terminate(contract.id, {
                tenantId: 'tenant-1',
                effectiveUntil: endsAt,
                status: 'terminated',
            });

            assert.equal(ended.status, 'terminated');
            assert.equal(ended.effectiveUntil.getTime(), endsAt.getTime());
        });

        test('answers a contract closed when it is read as already closed', async () => {
            const contract = await aContractOfTenantOne();
            const end = { tenantId: 'tenant-1', effectiveUntil: endsAt, status: 'terminated' };
            await service.terminate(contract.id, end);

            await assert.rejects(service.terminate(contract.id, end), (error) => {
                assert.equal(error.getStatus(), 409);
                assert.deepEqual(
                    [error.getResponse().code, error.getResponse().params],
                    [
                        CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_ALREADY_CLOSED,
                        { contractId: contract.id, status: 'terminated' },
                    ],
                );
                return true;
            });
        });

        // @requirement SC-CANC-041 — A subscription's end lands on the contract that runs, not on one replaced meanwhile
        test('answers a contract replaced since it was read as changed, for the caller to read again, and leaves its end', async () => {
            const contract = await aContractOfTenantOne();
            const replacedAt = new Date(EFFECTIVE_FROM.getTime() + 24 * 60 * 60 * 1000);
            const terminate = repo.terminate.bind(repo);
            // A successor takes its place between the service's read and its write.
            repo.terminate = async (...args) => {
                await repo.supersede(contract.id, {
                    tenantId: 'tenant-1',
                    at: replacedAt,
                    readEffectiveUntil: null,
                });
                return terminate(...args);
            };

            await assert.rejects(
                service.terminate(contract.id, {
                    tenantId: 'tenant-1',
                    effectiveUntil: endsAt,
                    status: 'terminated',
                }),
                (error) => {
                    assert.equal(error.getStatus(), 409);
                    assert.deepEqual(
                        [error.getResponse().code, error.getResponse().params],
                        [
                            CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_CHANGED,
                            { tenantId: 'tenant-1', contractId: contract.id, status: 'superseded' },
                        ],
                    );
                    return true;
                },
            );
            const unchanged = await repo.findById(contract.id);
            assert.deepEqual(
                [unchanged.status, unchanged.effectiveUntil.getTime()],
                ['superseded', replacedAt.getTime()],
            );
        });

        // @requirement SC-CANC-041 — A subscription's end lands on the contract that runs, not on one replaced meanwhile
        test('answers a contract another end closed since it was read as already closed, that end standing', async () => {
            const contract = await aContractOfTenantOne();
            const endedFirst = new Date(EFFECTIVE_FROM.getTime() + 24 * 60 * 60 * 1000);
            const terminate = repo.terminate.bind(repo);
            // Another end comes first between the service's read and its write.
            repo.terminate = async (...args) => {
                repo.terminate = terminate;
                await terminate(contract.id, {
                    tenantId: 'tenant-1',
                    effectiveUntil: endedFirst,
                    status: 'terminated',
                });
                return terminate(...args);
            };

            await assert.rejects(
                service.terminate(contract.id, {
                    tenantId: 'tenant-1',
                    effectiveUntil: endsAt,
                    status: 'terminated',
                }),
                (error) => {
                    assert.equal(error.getStatus(), 409);
                    assert.deepEqual(
                        [error.getResponse().code, error.getResponse().params],
                        [
                            CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_ALREADY_CLOSED,
                            { contractId: contract.id, status: 'terminated' },
                        ],
                    );
                    return true;
                },
            );
            const unchanged = await repo.findById(contract.id);
            assert.deepEqual(
                [unchanged.status, unchanged.effectiveUntil.getTime()],
                ['terminated', endedFirst.getTime()],
            );
        });

        test("answers another tenant's contract as one that does not exist, and leaves it", async () => {
            const contract = await aContractOfTenantOne();

            await assert.rejects(
                service.terminate(contract.id, {
                    tenantId: 'tenant-2',
                    effectiveUntil: endsAt,
                    status: 'terminated',
                }),
                (error) => {
                    assert.equal(error.getStatus(), 404);
                    assert.equal(
                        error.getResponse().code,
                        CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_NOT_FOUND,
                    );
                    return true;
                },
            );
            const unchanged = await repo.findById(contract.id);
            assert.equal(unchanged.status, 'active');
            assert.equal(unchanged.effectiveUntil, null);
        });

        test('does not tell another tenant that a contract of the first one is closed', async () => {
            const contract = await aContractOfTenantOne();
            await service.terminate(contract.id, {
                tenantId: 'tenant-1',
                effectiveUntil: endsAt,
                status: 'terminated',
            });

            await assert.rejects(
                service.terminate(contract.id, {
                    tenantId: 'tenant-2',
                    effectiveUntil: endsAt,
                    status: 'terminated',
                }),
                (error) => {
                    assert.equal(error.getStatus(), 404, 'not 409 ALREADY_CLOSED');
                    return true;
                },
            );
        });

        // @requirement SC-CANC-041 — A subscription's end lands on the contract that runs, not on one replaced meanwhile
        test('refuses a caller an end at the start, which names no moment the contract ran to', async () => {
            const contract = await aContractOfTenantOne();

            await assert.rejects(
                service.terminate(contract.id, {
                    tenantId: 'tenant-1',
                    effectiveUntil: contract.effectiveFrom,
                    status: 'terminated',
                }),
                (error) => {
                    assert.equal(error.getStatus(), 422);
                    assert.equal(
                        error.getResponse().code,
                        CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_TERMINATION_BEFORE_START,
                    );
                    return true;
                },
            );
            assert.equal((await repo.findById(contract.id)).status, 'active');
        });

        // @requirement SC-CANC-041 — A subscription's end lands on the contract that runs, not on one replaced meanwhile
        describe('as it begins, for a successor its subscription ended before', () => {
            test('ends it at its start, terminated: in force on no day', async () => {
                const contract = await aContractOfTenantOne();

                const ended = await service.endAsItBegins(contract, 'tenant-1');

                assert.deepEqual(
                    [ended.status, ended.effectiveUntil.getTime()],
                    ['terminated', contract.effectiveFrom.getTime()],
                );
            });

            test("answers another tenant's contract as one that does not exist, and asks the store nothing", async () => {
                const contract = await aContractOfTenantOne();
                const asked = [];
                const terminate = repo.terminate.bind(repo);
                repo.terminate = async (...args) => {
                    asked.push(args[0]);
                    return terminate(...args);
                };

                await assert.rejects(service.endAsItBegins(contract, 'tenant-2'), (error) => {
                    assert.equal(error.getStatus(), 404);
                    return true;
                });
                assert.deepEqual(asked, [], 'the end of another tenant reached the store');
                assert.equal((await repo.findById(contract.id)).effectiveUntil, null);
            });

            test('refuses one already read as closed, as an end of it is', async () => {
                const contract = await aContractOfTenantOne();
                const replacedAt = new Date(EFFECTIVE_FROM.getTime() + 24 * 60 * 60 * 1000);
                const replaced = await repo.supersede(contract.id, {
                    tenantId: 'tenant-1',
                    at: replacedAt,
                    readEffectiveUntil: null,
                });

                await assert.rejects(service.endAsItBegins(replaced, 'tenant-1'), (error) => {
                    assert.equal(error.getStatus(), 409);
                    assert.equal(
                        error.getResponse().code,
                        CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_ALREADY_CLOSED,
                    );
                    return true;
                });
            });

            test('answers one replaced since it was read with null, and leaves its end', async () => {
                const contract = await aContractOfTenantOne();
                const replacedAt = new Date(EFFECTIVE_FROM.getTime() + 24 * 60 * 60 * 1000);
                await repo.supersede(contract.id, {
                    tenantId: 'tenant-1',
                    at: replacedAt,
                    readEffectiveUntil: null,
                });

                assert.equal(await service.endAsItBegins(contract, 'tenant-1'), null);
                const unchanged = await repo.findById(contract.id);
                assert.deepEqual(
                    [unchanged.status, unchanged.effectiveUntil.getTime()],
                    ['superseded', replacedAt.getTime()],
                );
            });
        });
    });

    test('createFromOffer creates immutable contract line items from a consumed offer', async () => {
        const offer = consumedOffer();
        const contract = await service.createFromOffer(offer, {
            tenantId: 'tenant-1',
            effectiveFrom: EFFECTIVE_FROM,
            entitlementSnapshot: {
                plan: 'STANDARD',
                quotas: { users: 5, exports: 100 },
                features: ['CRM', 'FINANCE_EXPORT'],
            },
        });

        assert.equal(contract.originalOfferId, 'offer-1');
        assert.equal(contract.originalPlanVersionId, 'pv-1');
        assert.deepEqual(contract.originalBundleVersionIds, ['bv-1']);
        assert.equal(contract.lineItems.length, 3);
        assert.equal(contract.priceSnapshot.totalNet, 637.2);
        const discountLine = contract.lineItems.find((item) => item.kind === 'discount');
        assert.ok(discountLine);
        assert.equal(discountLine.sourceKey, 'START10');
        assert.equal(discountLine.priceNet, -70.8);
        assert.equal(discountLine.priceGross, -84.25);
        assert.equal(discountLine.metadata.source, 'promo_code');
        const bundleLine = contract.lineItems.find((item) => item.kind === 'bundle');
        assert.ok(bundleLine);
        assert.equal(
            bundleLine.minimumTermUntil.toISOString(),
            BUNDLE_MINIMUM_TERM_UNTIL.toISOString(),
        );

        offer.lineItems[1].featuresSnapshot.push('MUTATED_AFTER_CONTRACT');
        const persisted = await service.getById(contract.id);
        assert.deepEqual(persisted.lineItems[1].featuresSnapshot, ['FINANCE_EXPORT']);
    });

    // @requirement SC-LANG-014 — A contract line the platform writes itself reads in German and in English
    test('a discount an offer carries without saying what it is for is one in both languages', async () => {
        const contract = await service.createFromOffer(
            {
                ...consumedOffer(),
                promotionId: null,
                promoCode: null,
                promotionSnapshots: [],
                promoCodeSnapshot: null,
            },
            { tenantId: 'tenant-1', effectiveFrom: EFFECTIVE_FROM },
        );

        const discountLine = contract.lineItems.find((item) => item.kind === 'discount');
        assert.equal(discountLine.titleSnapshot, 'Rabatt / Discount');
        assert.equal(discountLine.priceNet, -70.8);
    });

    test('createFromOffer blocks open offers', async () => {
        const offer = consumedOffer();
        offer.status = 'open';
        await assert.rejects(
            () =>
                service.createFromOffer(offer, {
                    tenantId: 'tenant-1',
                    effectiveFrom: EFFECTIVE_FROM,
                }),
            /consumed/,
        );
    });

    test('replaceActiveContract closes the old contract and creates a new one', async () => {
        const first = await service.create({
            tenantId: 'tenant-1',
            effectiveFrom: EFFECTIVE_FROM,
            priceSnapshot: PLAN_ONLY_PRICE,
            lineItems: [PLAN_LINE],
        });
        const secondData = {
            tenantId: 'tenant-1',
            effectiveFrom: new Date('2026-07-01T00:00:00.000Z'),
            priceSnapshot: PLAN_ONLY_PRICE,
            lineItems: [{ ...PLAN_LINE, sourceKey: 'PRO', titleSnapshot: 'Pro' }],
        };

        const result = await service.replaceActiveContract(
            'tenant-1',
            secondData,
            new Date('2026-07-01T00:00:00.000Z'),
        );

        assert.equal(result.previous.id, first.id);
        const closed = await service.getById(first.id);
        assert.equal(closed.status, 'superseded');
        assert.equal(closed.effectiveUntil.toISOString(), '2026-07-01T00:00:00.000Z');
        assert.equal(result.next.lineItems[0].sourceKey, 'PRO');
    });

    // @requirement SC-CFG-035 — Every tax rate is a percentage, wherever it is stated
    test('a replacement whose rate is refused leaves the previous contract active', async () => {
        const first = await service.create({
            tenantId: 'tenant-1',
            effectiveFrom: EFFECTIVE_FROM,
            priceSnapshot: PLAN_ONLY_PRICE,
            lineItems: [PLAN_LINE],
        });

        await assert.rejects(
            () =>
                service.replaceActiveContract(
                    'tenant-1',
                    {
                        tenantId: 'tenant-1',
                        effectiveFrom: new Date('2026-07-01T00:00:00.000Z'),
                        priceSnapshot: { ...PLAN_ONLY_PRICE, vatRate: 0.19 },
                        lineItems: [PLAN_LINE],
                    },
                    new Date('2026-07-01T00:00:00.000Z'),
                ),
            (error) => error.getResponse().code === 'SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT',
        );

        const still = await service.getById(first.id);
        assert.equal(still.status, 'active', 'the refusal closed the contract in force');
        assert.equal(still.effectiveUntil, null);
    });

    test('create requires a plan line item', async () => {
        await assert.rejects(
            () =>
                service.create({
                    tenantId: 'tenant-1',
                    effectiveFrom: EFFECTIVE_FROM,
                    priceSnapshot: PRICE,
                    lineItems: [BUNDLE_LINE],
                }),
            /plan base item/,
        );
    });

    test('a line whose tax does not close its own gap is refused', () => {
        // A contract is append-only, so a line that disagrees with itself is a
        // wrong number nobody can correct afterwards. Both platform paths
        // compute the tax from the line's own net and gross; this is the caller
        // that supplies its own.
        return assert.rejects(
            () =>
                service.create({
                    tenantId: 'tenant-1',
                    effectiveFrom: EFFECTIVE_FROM,
                    priceSnapshot: PLAN_ONLY_PRICE,
                    lineItems: [{ ...PLAN_LINE, taxAmount: 999 }],
                }),
            (error) => {
                assert.equal(
                    error.getResponse().code,
                    'SUBSCRIPTION_CONTRACT_LINE_ITEM_TAX_MISMATCH',
                );
                assert.equal(error.getResponse().params.expected, 111.72);
                return true;
            },
        );
    });

    for (const [what, contract, field] of [
        [
            'a contract rate written as a fraction',
            { priceSnapshot: { ...PLAN_ONLY_PRICE, vatRate: 0.19 }, lineItems: [PLAN_LINE] },
            'priceSnapshot.vatRate',
        ],
        [
            'a line rate written as a fraction',
            { priceSnapshot: PLAN_ONLY_PRICE, lineItems: [{ ...PLAN_LINE, taxRate: 0.19 }] },
            'lineItems[0].taxRate',
        ],
        [
            'a line rate above 100',
            { priceSnapshot: PLAN_ONLY_PRICE, lineItems: [{ ...PLAN_LINE, taxRate: 119 }] },
            'lineItems[0].taxRate',
        ],
    ]) {
        // @requirement SC-CFG-035 — Every tax rate is a percentage, wherever it is stated
        test(`${what} is refused when a contract is created directly`, async () => {
            await assert.rejects(
                () =>
                    service.create({
                        tenantId: 'tenant-1',
                        effectiveFrom: EFFECTIVE_FROM,
                        ...contract,
                    }),
                (error) => {
                    assert.equal(
                        error.getResponse().code,
                        'SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT',
                    );
                    assert.equal(error.getResponse().params.field, field);
                    return true;
                },
            );
            assert.equal(await repo.findActiveByTenantId('tenant-1', EFFECTIVE_FROM), null);
        });
    }

    test('a line booked in another currency than its contract is refused', () => {
        // An installation sells in one currency, so this is not a
        // mixed-currency contract — it is a header and a line that disagree,
        // and the invoice projection would state one in its total and the other
        // on every line.
        return assert.rejects(
            () =>
                service.create({
                    tenantId: 'tenant-1',
                    effectiveFrom: EFFECTIVE_FROM,
                    priceSnapshot: PLAN_ONLY_PRICE,
                    lineItems: [{ ...PLAN_LINE, currency: 'USD' }],
                }),
            (error) => {
                assert.equal(
                    error.getResponse().code,
                    'SUBSCRIPTION_CONTRACT_LINE_ITEM_CURRENCY_MISMATCH',
                );
                assert.equal(error.getResponse().params.expected, 'EUR');
                assert.equal(error.getResponse().params.currency, 'USD');
                return true;
            },
        );
    });

    test('and a line whose tax does close it goes through', async () => {
        // The counter-check: a rule that refused every line would pass the case
        // above and stop every contract from ever being written.
        const contract = await service.create({
            tenantId: 'tenant-1',
            effectiveFrom: EFFECTIVE_FROM,
            priceSnapshot: PLAN_ONLY_PRICE,
            lineItems: [PLAN_LINE],
        });
        assert.equal(contract.lineItems[0].taxAmount, 111.72);
    });

    test('contractLineItemToInvoiceLineItem maps the contract snapshot losslessly to an invoice', () => {
        const invoiceLine = contractLineItemToInvoiceLineItem({
            id: 'cli-discount-1',
            contractId: 'contract-1',
            createdAt: new Date('2026-06-01T00:00:00.000Z'),
            ...DISCOUNT_LINE,
        });

        assert.deepEqual(invoiceLine, {
            sourceContractLineItemId: 'cli-discount-1',
            sourceKey: 'START10',
            sourceVersionId: null,
            kind: 'discount',
            title: 'Start-Rabatt',
            description: '10 % im ersten Jahr',
            quantity: 1,
            unit: null,
            priceNet: -70.8,
            priceGross: -84.25,
            billingCycle: 'yearly',
            currency: 'EUR',
            taxRate: 19,
            taxAmount: -13.45,
            minimumTermUntil: null,
            metadata: { promoCode: 'START10' },
        });
    });

    test('subscriptionContractToInvoiceSnapshot builds a complete invoice projection from the contract', async () => {
        const contract = await service.create({
            tenantId: 'tenant-1',
            effectiveFrom: EFFECTIVE_FROM,
            originalOfferId: 'offer-1',
            priceSnapshot: PRICE,
            lineItems: [DISCOUNT_LINE, BUNDLE_LINE, PLAN_LINE],
        });

        const snapshot = subscriptionContractToInvoiceSnapshot(contract);

        assert.equal(snapshot.contractId, contract.id);
        assert.equal(snapshot.tenantId, 'tenant-1');
        assert.equal(snapshot.originalOfferId, 'offer-1');
        assert.equal(snapshot.currency, 'EUR');
        assert.equal(snapshot.billingCycle, 'yearly');
        assert.equal(snapshot.subtotalNet, 708);
        assert.equal(snapshot.discountNet, 70.8);
        assert.equal(snapshot.totalNet, 637.2);
        assert.equal(snapshot.totalGross, 758.27);
        assert.deepEqual(
            snapshot.lineItems.map((item) => item.kind),
            ['plan', 'bundle', 'discount'],
        );
        assert.deepEqual(
            snapshot.lineItems.map((item) => item.sourceKey),
            ['STANDARD', 'FINANCE_PLUS', 'START10'],
        );
        assert.equal(
            snapshot.lineItems[1].minimumTermUntil.toISOString(),
            BUNDLE_MINIMUM_TERM_UNTIL.toISOString(),
        );
        assert.equal(snapshot.lineItems[2].priceNet, -70.8);
    });

    test('getActiveInvoiceSnapshotForTenant returns the invoice projection of the active contract', async () => {
        await service.create({
            tenantId: 'tenant-1',
            effectiveFrom: EFFECTIVE_FROM,
            priceSnapshot: PRICE,
            lineItems: [PLAN_LINE, BUNDLE_LINE, DISCOUNT_LINE],
        });

        const snapshot = await service.getActiveInvoiceSnapshotForTenant(
            'tenant-1',
            new Date('2026-06-15T00:00:00.000Z'),
        );

        assert.equal(snapshot.tenantId, 'tenant-1');
        assert.equal(snapshot.totalNet, 637.2);
        assert.deepEqual(
            snapshot.lineItems.map((item) => item.sourceKey),
            ['STANDARD', 'FINANCE_PLUS', 'START10'],
        );
    });

    test('getActiveInvoiceSnapshotForTenant throws without an active contract', async () => {
        await assert.rejects(
            () => service.getActiveInvoiceSnapshotForTenant('tenant-missing', EFFECTIVE_FROM),
            /No active subscription contract/,
        );
    });
});

// What a contract concluded from an offer records about its money.
//
// The offer froze the currency and the rate at the moment it was made, and a
// contract concluded at that rate is charged at it for its term — so the values
// come from the offer's own breakdown rather than from whatever the
// installation is configured with today.
//
// The rate needs its unit read rather than assumed: an offer prices its lines
// as `net * (1 + vatRate)` and so states a fraction, while the catalogue states
// per cent, and `taxRate` is one column. The assertion that catches a unit
// error is the one that ties the rate to the tax — `priceNet + taxAmount ===
// priceGross` cannot, because `recordContractLinesMoney` makes it true whatever the
// rate says.

// @requirement SC-PRIC-015 — An amount records the currency it was booked in
// @requirement SC-PRIC-017 — The tax rate and the tax amount are recorded, not re-derived
// @requirement SC-PRIC-067 — A contract records the rate and the treatment it was concluded at
describe('the money facts a contract inherits from its offer', () => {
    async function conclude(offer) {
        const service = new SubscriptionContractService(
            new FakeSubscriptionContractRepository(),
            (await subscribersFor(['tenant-1'])).service,
        );
        return service.createFromOffer(offer, {
            tenantId: 'tenant-1',
            effectiveFrom: EFFECTIVE_FROM,
        });
    }

    /** Within a cent, because a gross is rounded once and a rate is exact. */
    function rateExplainsTax(line) {
        const fromRate = (line.priceNet * line.taxRate) / 100;
        return Math.abs(fromRate - line.taxAmount) <= 0.01;
    }

    test('the rate the offer states is recorded as the percentage it is', async () => {
        const contract = await conclude(consumedOffer());
        for (const line of contract.lineItems) {
            assert.equal(line.taxRate, 19, `${line.sourceKey} recorded ${line.taxRate}`);
        }
        assert.equal(contract.priceSnapshot.vatRate, 19);
    });

    test('and the rate it records explains the tax it records', async () => {
        // The check a unit error cannot pass. `priceNet + taxAmount ===
        // priceGross` cannot: `recordContractLinesMoney` makes that true whatever
        // the rate says, which is why the first version of this missed it.
        const contract = await conclude(consumedOffer());
        for (const line of contract.lineItems) {
            assert.ok(
                rateExplainsTax(line),
                `${line.sourceKey} recorded ${line.taxRate} % beside a tax of ` +
                    `${line.taxAmount} on a net of ${line.priceNet}`,
            );
        }
    });

    test('every line names the currency the offer froze', async () => {
        const offer = consumedOffer();
        offer.priceBreakdown = { ...offer.priceBreakdown, currency: 'CHF' };
        const contract = await conclude(offer);
        assert.ok(contract.lineItems.length >= 2);
        for (const line of contract.lineItems) {
            assert.equal(line.currency, 'CHF', `${line.sourceKey} lost the offer's currency`);
        }
    });

    test('and the tax on each closes the gap between its own net and gross', async () => {
        const contract = await conclude(consumedOffer());
        for (const line of contract.lineItems) {
            assert.equal(
                Math.round((line.priceNet + line.taxAmount) * 100) / 100,
                line.priceGross,
                `${line.sourceKey} does not add up`,
            );
        }
    });

    test('the discount the offer implies carries a negative tax, not a positive one', async () => {
        // The discount line is appended by the platform rather than supplied,
        // so it is the one a stamping applied only to the offer's own lines
        // would miss — and a discount taxed the wrong way round overstates what
        // is owed.
        const contract = await conclude(consumedOffer());
        const discount = contract.lineItems.find((line) => line.kind === 'discount');
        assert.ok(discount, 'the offer carries a promotion, so a discount line is expected');
        assert.ok(discount.priceNet < 0);
        assert.ok(discount.taxAmount < 0, 'a discount reduces the tax as well as the price');
        assert.ok(rateExplainsTax(discount));
    });
});

// Every tax rate in SaaSiCat is a percentage from 0 to 100, and none lies
// between 0 and 1. An offer that states anything else was not priced by the
// server, and its rate is refused rather than read another way.

// @requirement SC-CFG-035 — Every tax rate is a percentage, wherever it is stated
describe('an offer whose tax rate is not a percentage', () => {
    async function refusal(priceBreakdown) {
        const repo = new FakeSubscriptionContractRepository();
        const service = new SubscriptionContractService(
            repo,
            (await subscribersFor(['tenant-1'])).service,
        );
        const offer = consumedOffer();
        offer.priceBreakdown = { ...offer.priceBreakdown, ...priceBreakdown };
        const outcome = await service
            .createFromOffer(offer, { tenantId: 'tenant-1', effectiveFrom: EFFECTIVE_FROM })
            .then(
                () => null,
                (error) => error,
            );
        return { outcome, stored: await repo.findActiveByTenantId('tenant-1', EFFECTIVE_FROM) };
    }

    for (const [what, priceBreakdown] of [
        ['a fraction beside totals it explains', { vatRate: 0.19 }],
        ['a rate just below 1', { vatRate: 0.995 }],
        [
            'a fraction on a fully discounted offer',
            { vatRate: 0.19, effectiveNet: 0, effectiveGross: 0 },
        ],
        ['a rate below zero', { vatRate: -19, effectiveGross: 516.13 }],
        ['a rate above 100', { vatRate: 101, effectiveGross: 1280.77 }],
    ]) {
        test(`${what} is refused and nothing is stored`, async () => {
            const { outcome, stored } = await refusal(priceBreakdown);
            assert.ok(outcome, 'the contract was created');
            assert.equal(
                outcome.getResponse().code,
                CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT,
            );
            assert.equal(stored, null);
        });
    }

    for (const [what, priceBreakdown, expected] of [
        ['zero', { vatRate: 0, effectiveGross: 637.2 }, 0],
        ['one per cent', { vatRate: 1, effectiveGross: 643.57 }, 1],
        ['one hundred per cent', { vatRate: 100, effectiveGross: 1274.4 }, 100],
        ['nineteen', {}, 19],
    ]) {
        test(`${what} is a percentage and is recorded as it stands`, async () => {
            const { outcome, stored } = await refusal(priceBreakdown);
            assert.equal(outcome, null, String(outcome?.message));
            for (const line of stored.lineItems) assert.equal(line.taxRate, expected);
        });
    }
});
