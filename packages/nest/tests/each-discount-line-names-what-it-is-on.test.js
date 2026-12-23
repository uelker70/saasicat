// What a customer reads on an offer, on their contract and on an invoice: what
// was taken off, and of what. A discount on the plan and one on an add-on are
// two amounts, so they are two lines, and the add-on's says which add-on it is.
//
// STANDARD at 49 a month, DMS at 15 and Calendar at 10, 19 % tax.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { sumToCents } from '@saasicat/core';

import { SubscriptionContractService } from '../dist/subscription-contract/index.js';
import { FakeSubscriptionContractRepository } from '../dist/testing/index.js';

import { START } from './helpers/a-contract-ahead.js';
import { anAprilInvoiced, on } from './helpers/an-invoiced-account.js';
import { START10 } from './helpers/checkout-catalogue.js';
import { AT, aConfirmingInstallation } from './helpers/contract-confirmations.js';
import {
    CALENDAR,
    DMS,
    asOneLine,
    freeAddOns,
    offeredLines,
    offersOf,
    planAt,
    selecting,
} from './helpers/offered-discounts.js';
import { subscribersFor } from './helpers/subscribers.js';

const TEN_PERCENT_TITLE = {
    de: 'Promo-Code START10: 10 % Rabatt für die ersten 2 Monate',
    en: 'Promo code START10: 10% discount for the first 2 months',
};

/** The discounts among `lines`, as `[key, title, net]`. */
const discountsOf = (lines) =>
    lines
        .filter(({ kind }) => kind === 'discount')
        .map((line) => [line.sourceKey, line.titleSnapshot, line.priceNet]);

/** What each line says it was made of: the promotions, the code and the net it takes off. */
const madeOf = (lines) =>
    lines
        .filter(({ kind }) => kind === 'discount')
        .map(({ metadata }) => [
            metadata.promotionSnapshots.map(({ id, appliesTo }) => `${id} on ${appliesTo}`),
            metadata.promoCodeSnapshot?.code ?? null,
            metadata.discountNet,
        ]);

// @requirement SC-PRIC-135 — An offer, its contract and its invoices name a discount for each thing it is on
describe('an offer names each discount on its own line', () => {
    const DMS_FREE = ['free:DMS', 'DMS: 3 Monate gratis', -15];
    const CALENDAR_FREE = ['free:CALENDAR', 'Calendar: 3 Monate gratis', -10];
    const PLAN_AT_29 = ['autumn', 'Herbst', -20];
    const bothTitles = ({ de, en }, before = '') => `${before}${de} / ${before}${en}`;

    const cases = [
        {
            what: 'the plan alone',
            given: { addOns: [DMS], promotions: [planAt(29)] },
            discounts: [PLAN_AT_29],
        },
        {
            what: 'an add-on alone',
            given: { addOns: [DMS], promotions: [freeAddOns(['DMS'])] },
            discounts: [DMS_FREE],
        },
        {
            what: 'both, the plan first',
            given: { addOns: [DMS], promotions: [freeAddOns(['DMS']), planAt(29)] },
            discounts: [PLAN_AT_29, DMS_FREE],
        },
        {
            what: 'the plan’s promotion and the code in one line, and the add-on',
            given: { addOns: [DMS], promotions: [planAt(29), freeAddOns(['DMS'])], withCode: true },
            // Ten per cent of the 29 the promotion leaves.
            discounts: [['START10', bothTitles(TEN_PERCENT_TITLE, 'Herbst, '), -22.9], DMS_FREE],
        },
        {
            what: 'a code alone on the plan, and the add-on',
            given: { addOns: [DMS], promotions: [freeAddOns(['DMS'])], withCode: true },
            discounts: [['START10', bothTitles(TEN_PERCENT_TITLE), -4.9], DMS_FREE],
        },
        {
            what: 'one promotion on two add-ons, each under its own key',
            given: { addOns: [DMS, CALENDAR], promotions: [freeAddOns(['DMS', 'CALENDAR'])] },
            discounts: [DMS_FREE, CALENDAR_FREE],
        },
        {
            what: 'the one of two add-ons it is on',
            given: { addOns: [DMS, CALENDAR], promotions: [freeAddOns(['CALENDAR'])] },
            discounts: [CALENDAR_FREE],
        },
        {
            what: 'nothing, where nothing is taken off',
            given: { addOns: [DMS] },
            discounts: [],
        },
        {
            what: 'as much as each costs, where everything is free',
            given: { addOns: [DMS], promotions: [planAt(0), freeAddOns(['DMS'])] },
            discounts: [['autumn', 'Herbst', -49], DMS_FREE],
        },
        {
            what: 'the add-on, beside a plan that costs nothing',
            given: { plan: 0, addOns: [DMS], promotions: [planAt(0), freeAddOns(['DMS'])] },
            discounts: [DMS_FREE],
        },
        {
            what: 'no code, where the plan costs nothing for it to come off',
            given: { plan: 0, addOns: [DMS], promotions: [freeAddOns(['DMS'])], withCode: true },
            discounts: [DMS_FREE],
        },
        {
            what: 'the plan, beside an add-on that costs nothing',
            given: {
                addOns: [{ ...DMS, monthlyNet: '0.00' }],
                promotions: [planAt(29), freeAddOns(['DMS'])],
            },
            discounts: [PLAN_AT_29],
        },
        {
            what: 'a year of each',
            given: {
                billingCycle: 'yearly',
                addOns: [DMS],
                promotions: [planAt(400), freeAddOns(['DMS'])],
            },
            discounts: [
                ['autumn', 'Herbst', -90],
                ['free:DMS', 'DMS: 3 Monate gratis', -150],
            ],
        },
        {
            what: 'a promotion without a badge, in both languages behind the add-on’s name',
            given: { addOns: [DMS], promotions: [freeAddOns(['DMS'], { i18n: {} })] },
            discounts: [['free:DMS', 'DMS: Aktionsrabatt / DMS: Promotional discount', -15]],
        },
    ];
    for (const { what, given, discounts } of cases) {
        test(what, async () => {
            assert.deepEqual(discountsOf(await offeredLines(given)), discounts);
        });
    }

    test('each line holds the promotions and the code of what it is on, and no other', async () => {
        const lines = await offeredLines({
            addOns: [DMS, CALENDAR],
            promotions: [planAt(29), freeAddOns(['DMS', 'CALENDAR'])],
            withCode: true,
        });
        assert.deepEqual(madeOf(lines), [
            [['autumn on STANDARD'], 'START10', 22.9],
            [['free on DMS'], null, 15],
            [['free on CALENDAR'], null, 10],
        ]);
    });
});

// @requirement SC-PRIC-050 — A contract's lines add up to its totals in net, gross and tax
// @requirement SC-PRIC-135 — An offer, its contract and its invoices name a discount for each thing it is on
test('the lines come to the offer’s totals to the cent, and none takes more than its item costs', async () => {
    const cents = (amount) => Math.round(amount * 100);
    let offers = 0;
    for (const vatRate of [0, 7, 19]) {
        for (const plan of [0.01, 10.02, 33.33, 49.99]) {
            for (const [dms, calendar] of [
                [0.03, 4.99],
                [14.95, 9.99],
                [12.51, 0.01],
            ]) {
                for (const value of [1, 33, 66.6, 100]) {
                    const addOns = [
                        { ...DMS, monthlyNet: String(dms) },
                        { ...CALENDAR, monthlyNet: String(calendar) },
                    ];
                    const percent = { type: 'percent', value };
                    const given = {
                        plan,
                        addOns,
                        promotions: [
                            planAt(0, percent),
                            freeAddOns(['DMS'], percent),
                            freeAddOns(['CALENDAR'], { ...percent, id: 'other', value: 33 }),
                        ],
                        catalog: { currency: 'EUR', vatRate },
                    };
                    const { service } = offersOf(given);
                    const { lineItems, priceBreakdown } = await service.create(selecting(given));
                    const what = `${plan} + ${dms} + ${calendar} less ${value} % at ${vatRate} %`;
                    const sum = (field) => sumToCents(...lineItems.map((line) => line[field]));
                    assert.equal(sum('priceNet'), priceBreakdown.effectiveNet, what);
                    assert.equal(sum('priceGross'), priceBreakdown.effectiveGross, what);
                    const costs = { autumn: plan, 'free:DMS': dms, 'other:CALENDAR': calendar };
                    for (const [key, , net] of discountsOf(lineItems)) {
                        assert.ok(cents(-net) > 0 && cents(-net) <= cents(costs[key]), what);
                    }
                    offers += 1;
                }
            }
        }
    }
    assert.equal(offers, 144);
});

// @requirement SC-PRIC-135 — An offer, its contract and its invoices name a discount for each thing it is on
describe('an offer an application made itself', () => {
    const OFFER = {
        id: 'offer-1',
        planKey: 'STANDARD',
        planVersionId: 'pv-1',
        billingCycle: 'monthly',
        status: 'consumed',
        priceBreakdown: {
            currency: 'EUR',
            billingCycle: 'monthly',
            planNet: 49,
            bundlesNet: 15,
            regularNet: 64,
            effectiveNet: 54,
            vatRate: 19,
            effectiveGross: 64.26,
        },
    };
    const own = {
        kind: 'discount',
        sourceKey: 'own',
        sourceVersionId: null,
        titleSnapshot: 'Our discount',
        quantity: 1,
        priceNet: -10,
        priceGross: -11.9,
        billingCycle: 'monthly',
        metadata: null,
    };
    const contractOf = async (discounts) => {
        const priced = (await offeredLines({ addOns: [DMS] })).slice(0, 2);
        const contracts = new SubscriptionContractService(
            new FakeSubscriptionContractRepository(),
            (await subscribersFor(['t1'])).service,
        );
        return contracts.createFromOffer(
            { ...OFFER, lineItems: [...priced, ...discounts] },
            { tenantId: 't1', effectiveFrom: START },
        );
    };

    test('keeps its own discount line, with none beside it', async () => {
        const { lineItems, priceSnapshot } = await contractOf([own]);
        assert.deepEqual(discountsOf(lineItems), [['own', 'Our discount', -10]]);
        assert.equal(priceSnapshot.totalNet, 54);
    });

    test('gets one line for a discount nothing explains', async () => {
        const { lineItems, priceSnapshot } = await contractOf([]);
        assert.deepEqual(discountsOf(lineItems), [['price-discount', 'Rabatt / Discount', -10]]);
        assert.equal(priceSnapshot.totalNet, 54);
    });
});

// @requirement SC-MKT-027 — An offer's amounts are computed from the catalogue, never taken from the request
describe('an offer stored with one line for all of its discounts', () => {
    const GIVEN = {
        addOns: [DMS],
        promotions: [planAt(29), freeAddOns(['DMS'])],
        withCode: true,
    };
    async function stored() {
        const built = offersOf(GIVEN);
        const { id } = await built.service.create(selecting(GIVEN));
        const row = built.repo.rows.get(id);
        row.lineItems = asOneLine(row.lineItems);
        assert.deepEqual(discountsOf(row.lineItems), [
            ['START10', 'Herbst, 3 Monate gratis', -37.9],
        ]);
        return { ...built, id, row };
    }

    // @requirement SC-PRIC-135 — An offer, its contract and its invoices name a discount for each thing it is on
    test('is concluded, and its contract names each discount', async () => {
        const { service, id } = await stored();
        const offer = await service.consume(id);
        const contracts = new SubscriptionContractService(
            new FakeSubscriptionContractRepository(),
            (await subscribersFor(['t1'])).service,
        );
        const contract = await contracts.createFromOffer(offer, {
            tenantId: 't1',
            effectiveFrom: START,
        });
        assert.deepEqual(
            discountsOf(contract.lineItems).map(([key, , net]) => [key, net]),
            [
                ['START10', -22.9],
                ['free:DMS', -15],
            ],
        );
        // 64 less 37.90, and 19 % on it.
        const { subtotalNet, discountNet, totalNet, totalGross } = contract.priceSnapshot;
        assert.deepEqual([subtotalNet, discountNet, totalNet, totalGross], [64, 37.9, 26.1, 31.06]);
    });

    const edit = (id, change) => (row) => {
        const snapshot = row.promotionSnapshots.find((one) => one.id === id);
        Object.assign(snapshot, change);
    };
    for (const [what, tamper] of [
        ['another amount off the plan', edit('autumn', { resolvedAmountNet: 21 })],
        ['another amount off the add-on', edit('free', { resolvedAmountNet: 14 })],
        ['another promotion', edit('free', { id: 'other' })],
        ['a promotion less', (row) => row.promotionSnapshots.pop()],
        ['another amount off by the code', (row) => (row.promoCodeSnapshot.resolvedAmountNet = 3)],
        ['another code', (row) => (row.promoCodeSnapshot.code = 'OTHER')],
        ['another price of the plan', (row) => (row.lineItems[0].priceNet = 48)],
        ['another price of the add-on', (row) => (row.lineItems[1].priceNet = 14)],
        ['another total', (row) => (row.priceBreakdown.effectiveNet = 26)],
        ['a discount the platform did not write', (row) => (row.lineItems.at(-1).metadata = null)],
    ]) {
        test(`is refused with ${what}`, async () => {
            const { service, id, row } = await stored();
            tamper(row);
            await assert.rejects(
                () => service.consume(id),
                (error) => error.response?.code === 'CHECKOUT_OFFER_PRICE_NOT_CURRENT',
            );
            assert.equal(row.status, 'open');
        });
    }

    test('is refused once the plan it froze costs something else', async () => {
        const { service, id, plans } = await stored();
        (await plans.findVersionById('pv-1')).monthlyNet = '59.00';
        await assert.rejects(
            () => service.consume(id),
            (error) => error.response?.code === 'CHECKOUT_OFFER_PRICE_NOT_CURRENT',
        );
    });
});

// @requirement SC-MKT-027 — An offer's amounts are computed from the catalogue, never taken from the request
test('concluded at another rate, a fixed code moves the plan’s line and leaves the add-on’s', async () => {
    const given = {
        addOns: [DMS],
        promotions: [freeAddOns(['DMS'])],
        withCode: true,
        code: {
            ...START10,
            discount: { ...START10.discount, valueType: 'ABSOLUTE', value: '10.00' },
        },
    };
    const { service } = offersOf(given);
    const offer = await service.consume((await service.create(selecting(given))).id);
    const contracts = new SubscriptionContractService(
        new FakeSubscriptionContractRepository(),
        (await subscribersFor(['t1'])).service,
    );
    const netAt = (rate) =>
        contracts
            .createDataFromOffer(offer, { tenantId: 't1', effectiveFrom: START }, rate)
            .lineItems.filter(({ kind }) => kind === 'discount')
            .map(({ sourceKey, priceNet }) => [sourceKey, priceNet]);
    // Ten euros off what the subscriber pays: 8.40 net at 19 %.
    assert.deepEqual(netAt(19), [
        ['START10', -8.4],
        ['free:DMS', -15],
    ]);
    assert.deepEqual(netAt(0), [
        ['START10', -10],
        ['free:DMS', -15],
    ]);
});

// @requirement SC-PRIC-135 — An offer, its contract and its invoices name a discount for each thing it is on
describe('the lines on what the customer gets', () => {
    const GIVEN = { addOns: [DMS], promotions: [planAt(29), freeAddOns(['DMS'])] };
    const DISCOUNTS = [
        ['Herbst', -20],
        ['DMS: 3 Monate gratis', -15],
    ];

    /** April invoiced, with DMS as the add-on `anAprilInvoiced` books. */
    const invoiced = async (form = (lines) => lines) =>
        anAprilInvoiced({
            lines: form(await offeredLines({ ...GIVEN, addOns: [{ ...DMS, id: 'bv-archive' }] })),
            withdrawnFrom: null,
        });
    const discountsOn = (invoice) =>
        invoice.lines
            .filter(({ source }) => source === 'discount')
            .map((line) => [line.title, line.amountNet]);

    // @requirement SC-LANG-014 — A contract line the platform writes itself reads in German and in English
    test('the invoice takes each off under its own title', async () => {
        const { april } = await invoiced();
        assert.deepEqual(discountsOn(april), DISCOUNTS);
        assert.equal(april.totalNet, 29);
    });

    test('a contract with one line for both has both on its invoice, under the one title', async () => {
        const { april } = await invoiced(asOneLine);
        assert.deepEqual(discountsOn(april), [
            ['Herbst, 3 Monate gratis', -20],
            ['Herbst, 3 Monate gratis', -15],
        ]);
        assert.equal(april.totalNet, 29);
    });

    // @requirement SC-PRIC-133 — An issued invoice is never edited; a cancellation corrects it and its discounts
    test('cancelling half of the add-on takes half of its discount back, and none of the plan’s', async () => {
        const world = await invoiced();
        const { replacement } = await world.cancel(world.april, { bundle: 7.5 }, on('04-20'));
        assert.deepEqual(discountsOn(replacement), [
            ['Herbst', -20],
            ['DMS: 3 Monate gratis', -15],
            ['DMS: 3 Monate gratis', 7.5],
        ]);
        assert.equal(replacement.totalNet, 29);
    });

    // @requirement SC-AUD-016 — Concluding or changing a contract gives the subscriber a confirmation to keep
    test('the confirmation is rendered from the contract with both', async () => {
        const installation = aConfirmingInstallation();
        await installation.aConfirmableContract('t1', { lineItems: await offeredLines(GIVEN) });
        await installation.confirmations.archiveDue(AT);
        const [{ contract }] = installation.renderer.rendered;
        assert.deepEqual(
            discountsOf(contract.lineItems).map(([, title, net]) => [title, net]),
            DISCOUNTS,
        );
    });
});
