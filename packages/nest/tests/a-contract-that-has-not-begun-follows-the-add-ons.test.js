// A tenant concludes an offer in its trial and changes its add-ons before the
// contract begins. The contract is what the customer agreed to, and the
// add-ons are part of what it is charged from the first day: so the contract
// names them from then, and what the offer agreed stays as it was agreed.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { neverInForce } from '@saasicat/core';

import { TaxTreatments } from '../dist/billing/index.js';

import {
    BOOKED,
    DECEMBER,
    FEBRUARY,
    JANUARY,
    START,
    aTenantWithAContractAhead,
    linesOf,
} from './helpers/a-contract-ahead.js';
import { utc } from './helpers/charge-journal.js';
import { START10, promotion } from './helpers/checkout-catalogue.js';
import { ADD_ONS, LATER_VERSIONS, refusedWith } from './helpers/covered-add-ons.js';
import { namesWhere } from './helpers/features-of-the-code.js';
import { asOneLine } from './helpers/offered-discounts.js';
import { TAX_SETTINGS, TEST_TAX_ADAPTER, taxesDeciding } from './helpers/tax-adapter.js';

const PLAN_LINE = ['plan', 'STANDARD', 49];
const CALENDAR_LINE = ['bundle', 'CALENDAR', 10];
const ADDRESS = { addressLine1: 'Werkstraße 5', postalCode: '20457', city: 'Hamburg' };
const DMS_LINE = ['bundle', 'DMS', 15];

/** What was charged, as `[what, from, net]`. */
const chargedTo = ({ account }) =>
    account.ledger.rows
        .filter((row) => row.origin !== 'credit')
        .map((row) => [
            row.source,
            row.periodStart.toISOString().slice(0, 10),
            Number(row.amountNet),
        ]);

/** What an offer agreed: its lines without what a contract gives them of its own. */
const agreedIn = (contract) =>
    contract.lineItems
        .filter((line) => line.kind !== 'bundle')
        .map(({ id: _id, contractId: _of, createdAt: _writtenThen, ...line }) => line);

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('books an add-on: the contract names it from its first day, and it is charged with the plan', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    const concluded = await tenant.standing();

    await tenant.book(ADD_ONS.calendar);

    const contract = await tenant.standing();
    assert.deepEqual(linesOf(contract), [PLAN_LINE, CALENDAR_LINE]);
    assert.equal(contract.priceSnapshot.totalNet, 59);
    assert.equal(contract.priceSnapshot.totalGross, 70.21);
    assert.deepEqual(contract.effectiveFrom, START);
    assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR']);
    assert.deepEqual(agreedIn(contract), agreedIn(concluded));
    assert.equal(contract.originalOfferId, concluded.originalOfferId);

    await tenant.startsPaying();
    await tenant.pays(DECEMBER, JANUARY);
    assert.deepEqual(chargedTo(tenant), [
        ['plan', '2026-11-16', 49],
        ['bundle', '2026-11-16', 10],
        ['plan', '2026-12-16', 49],
        ['bundle', '2026-12-16', 10],
    ]);
    assert.deepEqual(tenant.frozen, []);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('books an add-on beside a promotion and a code: both stay as agreed and run as long', async (t) => {
    const twice = {
        ...START10,
        discount: { ...START10.discount, durationType: 'BILLING_CYCLES', durationValue: 2 },
    };
    const tenant = await aTenantWithAContractAhead(t, {
        offer: { promoCode: 'START10' },
        promotions: [promotion()],
        promoCodes: [twice],
    });
    const concluded = await tenant.standing();
    assert.deepEqual(linesOf(concluded), [PLAN_LINE, ['discount', 'START10', -13.72]]);

    await tenant.book(ADD_ONS.calendar);

    const contract = await tenant.standing();
    assert.deepEqual(agreedIn(contract), agreedIn(concluded));
    assert.deepEqual(contract.promotionSnapshots, concluded.promotionSnapshots);
    assert.deepEqual(contract.promoCodeSnapshots, concluded.promoCodeSnapshots);
    assert.equal(contract.priceSnapshot.totalNet, concluded.priceSnapshot.totalNet + 10);

    await tenant.startsPaying();
    await tenant.pays(DECEMBER, JANUARY);
    await tenant.pays(JANUARY, FEBRUARY);
    // The promotion is granted once, the code for the first two periods.
    assert.deepEqual(chargedTo(tenant), [
        ['plan', '2026-11-16', 49],
        ['discount', '2026-11-16', -13.72],
        ['bundle', '2026-11-16', 10],
        ['plan', '2026-12-16', 49],
        ['discount', '2026-12-16', -3.92],
        ['bundle', '2026-12-16', 10],
        ['plan', '2027-01-16', 49],
        ['bundle', '2027-01-16', 10],
    ]);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('books an add-on by the month beside a year: the line is monthly, the sum in the year of the contract', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, {
        offer: { billingCycle: 'yearly' },
        trial: { billingCycle: 'YEARLY' },
    });

    await tenant.book(ADD_ONS.calendar, { billingCycle: 'MONTHLY' });

    const contract = await tenant.standing();
    assert.deepEqual(
        contract.lineItems.map((line) => [line.sourceKey, line.priceNet, line.billingCycle]),
        [
            ['STANDARD', 490, 'yearly'],
            ['CALENDAR', 10, 'monthly'],
        ],
    );
    assert.equal(contract.priceSnapshot.billingCycle, 'yearly');
    assert.equal(contract.priceSnapshot.totalNet, 610);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('books two add-ons in turn: one contract names both, and the two before it are never in force', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);

    await tenant.book(ADD_ONS.calendar);
    await tenant.book(ADD_ONS.dms);

    assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, CALENDAR_LINE, DMS_LINE]);
    const replaced = (await tenant.all()).filter(neverInForce);
    assert.deepEqual(
        replaced.map((one) => [one.status, one.effectiveFrom, one.effectiveUntil]),
        [
            ['superseded', START, START],
            ['superseded', START, START],
        ],
    );
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('an add-on cancelled before the contract begins', () => {
    test('that ends before then has no line and is never charged', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const booking = await tenant.book(ADD_ONS.calendar);

        await tenant.cancel(booking);

        const contract = await tenant.standing();
        assert.deepEqual(linesOf(contract), [PLAN_LINE]);
        assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD']);
        assert.deepEqual(contract.originalBundleVersionIds, []);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [['plan', '2026-11-16', 49]]);
    });

    test('that ends after then keeps its line, and is charged until its end', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const booking = await tenant.book(ADD_ONS.calendar);
        endsBy(tenant, booking, DECEMBER);

        const cancelled = await tenant.cancel(booking);

        assert.deepEqual(cancelled.canceledEffectiveAt, DECEMBER);
        const contract = await tenant.standing();
        assert.deepEqual(linesOf(contract), [PLAN_LINE, CALENDAR_LINE]);
        assert.deepEqual(contract.entitlementSnapshot.leftOutBundleVersionIds, ['bv-calendar']);
        assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD']);
        await tenant.startsPaying();
        await tenant.pays(DECEMBER, JANUARY);
        assert.deepEqual(chargedTo(tenant), [
            ['plan', '2026-11-16', 49],
            ['bundle', '2026-11-16', 10],
            ['plan', '2026-12-16', 49],
        ]);
    });

    test('and taken back has its line again', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const booking = await tenant.book(ADD_ONS.calendar);
        endsBy(tenant, booking, utc('2026-11-14'));
        await tenant.cancel(booking);
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE]);

        await tenant.reactivate(booking);

        const contract = await tenant.standing();
        assert.deepEqual(linesOf(contract), [PLAN_LINE, CALENDAR_LINE]);
        assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD', 'CALENDAR']);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [
            ['plan', '2026-11-16', 49],
            ['bundle', '2026-11-16', 10],
        ]);
    });

    test('stands where the contract cannot be written, and the next change writes it', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const booking = await tenant.book(ADD_ONS.calendar);
        const recovers = contractsFail(tenant);

        const cancelled = await tenant.cancel(booking);

        assert.deepEqual(cancelled.canceledEffectiveAt, BOOKED);
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, CALENDAR_LINE]);
        recovers();
        await tenant.book(ADD_ONS.dms);
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, DMS_LINE]);
    });
});

// @requirement SC-PRIC-138 — A discount runs as concluded, off what it is on, and takes no more than that costs
// @requirement SC-PRIC-141 — A contract names the discounts its account takes off, each as often as it does
describe('an add-on the offer gives for free, cancelled before the contract begins', () => {
    const freeCalendar = promotion({
        id: 'free-calendar',
        type: 'intro',
        value: { price: 0, months: 3 },
        appliesTo: ['CALENDAR'],
        targetType: 'BUNDLE',
    });
    const offerWith = (rest = {}) => ({
        offer: { bundleVersionIds: [ADD_ONS.calendar.id], ...rest },
        promotions: [freeCalendar],
    });
    const FREE = (net) => ['discount', 'free-calendar:CALENDAR', net];
    const money = ({ priceSnapshot: { subtotalNet, discountNet, totalNet } }) => [
        subtotalNet,
        discountNet,
        totalNet,
    ];

    test('takes nothing off the plan, in the contract and in the account', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, offerWith());
        const booking = await tenant.book(ADD_ONS.calendar);
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, CALENDAR_LINE, FREE(-10)]);

        await tenant.cancel(booking);

        const contract = await tenant.standing();
        assert.deepEqual(linesOf(contract), [PLAN_LINE, FREE(0)]);
        assert.deepEqual(money(contract), [49, 0, 49]);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [['plan', '2026-11-16', 49]]);
    });

    test('stays so where another add-on is booked after it', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, offerWith());
        await tenant.cancel(await tenant.book(ADD_ONS.calendar));

        await tenant.book(ADD_ONS.dms);

        const contract = await tenant.standing();
        assert.deepEqual(linesOf(contract), [PLAN_LINE, FREE(0), DMS_LINE]);
        assert.deepEqual(money(contract), [64, 0, 64]);
    });

    test('is free again once booked again', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, offerWith());
        await tenant.cancel(await tenant.book(ADD_ONS.calendar));

        await tenant.book(ADD_ONS.calendar);

        const contract = await tenant.standing();
        assert.deepEqual(linesOf(contract), [PLAN_LINE, FREE(-10), CALENDAR_LINE]);
        assert.deepEqual(money(contract), [59, 10, 49]);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [
            ['plan', '2026-11-16', 49],
            ['bundle', '2026-11-16', 10],
            ['discount', '2026-11-16', -10],
        ]);
    });

    test('is free again beside a plan that is free as well', async (t) => {
        const freePlan = promotion({ type: 'intro', value: { price: 0, months: 3 } });
        const { offer, promotions } = offerWith();
        const tenant = await aTenantWithAContractAhead(t, {
            offer,
            promotions: [freePlan, ...promotions],
        });
        const booking = await tenant.book(ADD_ONS.calendar);
        await tenant.cancel(booking);
        assert.deepEqual(money(await tenant.standing()), [49, 49, 0]);

        await tenant.book(ADD_ONS.calendar);

        assert.deepEqual(money(await tenant.standing()), [59, 59, 0]);
    });

    // @requirement SC-PRIC-140 — A discount is named for the thing it is on, and called what it takes off there
    test('keeps the one line a contract has for it and the plan, whatever is booked', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            offer: { bundleVersionIds: [ADD_ONS.calendar.id] },
            promotions: [
                promotion({ type: 'intro', value: { price: 29, months: 3 } }),
                freeCalendar,
            ],
        });
        const booking = await tenant.book(ADD_ONS.calendar);
        const { id, ...written } = await tenant.standing();
        tenant.account.contracts.byId.set(id, {
            ...written,
            id,
            lineItems: asOneLine(written.lineItems),
        });
        const discounts = async () =>
            linesOf(await tenant.standing()).filter(([kind]) => kind === 'discount');
        assert.deepEqual(await discounts(), [['discount', 'promo', -30]]);

        await tenant.cancel(booking);
        assert.deepEqual(await discounts(), [['discount', 'promo', -20]]);
        assert.deepEqual(money(await tenant.standing()), [49, 20, 29]);

        await tenant.book(ADD_ONS.calendar);
        await tenant.book(ADD_ONS.dms);
        assert.deepEqual(await discounts(), [['discount', 'promo', -30]]);
        assert.deepEqual(money(await tenant.standing()), [74, 30, 44]);

        await tenant.startsPaying();
        assert.equal(
            chargedTo(tenant).reduce((sum, [, , net]) => sum + net, 0),
            44,
        );
    });

    test('leaves nothing for a price held and a reduction on it to take', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, offerWith());
        const booking = await tenant.book(ADD_ONS.calendar);
        const contract = await tenant.standing();
        const onCalendar = (sourceKey, amountNet, mark) => ({
            ...contract.lineItems.find((line) => line.kind === 'discount'),
            id: sourceKey,
            sourceKey,
            priceNet: -amountNet,
            metadata: { generated: true, ...mark },
        });
        tenant.account.contracts.byId.set(contract.id, {
            ...contract,
            lineItems: [
                ...contract.lineItems,
                onCalendar('hold', 3, {
                    source: 'retirement',
                    priceHold: {
                        retirementId: 'r-1',
                        subscriptionBundleId: booking.id,
                        bundleVersionId: ADD_ONS.calendar.id,
                        until: FEBRUARY.toISOString(),
                        resolvedAmountNet: 3,
                    },
                }),
                onCalendar('reduction', 4, {
                    source: 'feature-withdrawal',
                    reduction: {
                        withdrawalId: 'fw-1',
                        line: 'bundle',
                        key: 'CALENDAR',
                        subscriptionBundleId: booking.id,
                        amountNet: 4,
                    },
                }),
            ],
        });

        await tenant.book(ADD_ONS.dms);

        assert.deepEqual(money(await tenant.standing()), [74, 10, 64]);
        await tenant.startsPaying();
        assert.equal(
            chargedTo(tenant).reduce((sum, [, , net]) => sum + net, 0),
            64,
        );
    });

    test('leaves the code on the plan as it is', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            ...offerWith({ promoCode: 'START10' }),
            promoCodes: [START10],
        });
        const booking = await tenant.book(ADD_ONS.calendar);
        assert.deepEqual(money(await tenant.standing()), [59, 14.9, 44.1]);

        await tenant.cancel(booking);

        assert.deepEqual(money(await tenant.standing()), [49, 4.9, 44.1]);
    });
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a bigger add-on that holds one the offer names', () => {
    const offer = { bundleVersionIds: [ADD_ONS.calendar.id] };
    const PREMIUM_LINE = ['bundle', 'PREMIUM_ALLROUND', 25];

    test('takes its place where the tenant had it booked, and is the one charged', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, { offer });
        await tenant.book(ADD_ONS.calendar);

        await tenant.book(ADD_ONS.premium);

        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, PREMIUM_LINE]);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [
            ['plan', '2026-11-16', 49],
            ['bundle', '2026-11-16', 25],
        ]);
    });

    test('takes its place where nobody has booked it yet', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, { offer });

        await tenant.book(ADD_ONS.premium);

        const contract = await tenant.standing();
        assert.deepEqual(linesOf(contract), [PLAN_LINE, PREMIUM_LINE]);
        // What the offer named, less what went: the lines say what came.
        assert.deepEqual(contract.originalBundleVersionIds, []);
    });

    test('and one it does not hold stays beside it, booked or not', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, { offer });

        await tenant.book(ADD_ONS.dms);

        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, CALENDAR_LINE, DMS_LINE]);
    });

    test('and one that adds to a quota stays beside it, though its features are held', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            offer: { bundleVersionIds: [ADD_ONS.dmsPlus.id] },
        });

        await tenant.book(ADD_ONS.premium);

        const contract = await tenant.standing();
        assert.deepEqual(linesOf(contract), [PLAN_LINE, ['bundle', 'DMS_PLUS', 20], PREMIUM_LINE]);
        assert.equal(contract.entitlementSnapshot.quotas.storageGb, 10);
    });
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('books an add-on the offer names: the contract says so already, and stays the one concluded', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, {
        offer: { bundleVersionIds: [ADD_ONS.calendar.id] },
    });

    await tenant.book(ADD_ONS.calendar);

    const contracts = await tenant.all();
    assert.deepEqual(contracts.map(linesOf), [[PLAN_LINE, CALENDAR_LINE]]);
    await tenant.startsPaying();
    assert.deepEqual(chargedTo(tenant), [
        ['plan', '2026-11-16', 49],
        ['bundle', '2026-11-16', 10],
    ]);
});

test('books in a trial with no contract: none is written', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, { offer: null });

    const booking = await tenant.book(ADD_ONS.calendar);
    await tenant.cancel(booking);

    assert.deepEqual(await tenant.all(), []);
    assert.deepEqual(tenant.frozen, []);
});

test('books under a contract in force: its successor takes effect now', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    await tenant.startsPaying();
    const booked = utc('2026-11-20');
    tenant.at(booked);

    await tenant.book(ADD_ONS.calendar);

    const [after, before] = await tenant.running();
    assert.deepEqual([before.effectiveFrom, before.effectiveUntil], [START, booked]);
    assert.deepEqual(after.effectiveFrom, booked);
    assert.deepEqual(linesOf(after), [PLAN_LINE, CALENDAR_LINE]);
    assert.equal(tenant.frozen.length, 1);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('books on a running subscription whose contract begins later: the contract names it from then', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, {
        trial: {
            status: 'ACTIVE',
            trialEndsAt: null,
            currentPeriodStart: utc('2026-10-16'),
            currentPeriodEnd: START,
        },
    });

    await tenant.book(ADD_ONS.calendar);

    const contract = await tenant.standing();
    assert.deepEqual(contract.effectiveFrom, START);
    assert.deepEqual(linesOf(contract), [PLAN_LINE, CALENDAR_LINE]);
    assert.deepEqual(tenant.frozen, []);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('books beside a contract concluded with an end: its successor ends then too', async (t) => {
    const until = utc('2027-11-16');
    const tenant = await aTenantWithAContractAhead(t, { until });

    await tenant.book(ADD_ONS.calendar);

    const contract = await tenant.standing();
    assert.deepEqual([contract.effectiveFrom, contract.effectiveUntil], [START, until]);
    assert.deepEqual(linesOf(contract), [PLAN_LINE, CALENDAR_LINE]);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a booking and its contract are one', () => {
    test('the booking is not made where the contract cannot be written', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const before = await tenant.all();
        contractsFail(tenant);

        await assert.rejects(tenant.book(ADD_ONS.calendar), /the contract store is down/);

        assert.deepEqual(tenant.account.bookings, []);
        assert.deepEqual(await tenant.all(), before);
        assert.equal(tenant.transactions.rolledBack, 1);
    });

    test('the add-on it would have ended runs on', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const calendar = await tenant.book(ADD_ONS.calendar);
        contractsFail(tenant);

        await assert.rejects(tenant.book(ADD_ONS.premium), /the contract store is down/);

        const [booking, ...others] = tenant.account.bookings;
        assert.deepEqual(
            [booking.id, booking.canceledEffectiveAt, others],
            [calendar.id, null, []],
        );
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, CALENDAR_LINE]);
    });

    test('the cancellation stands where taking it back cannot write the contract', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const booking = await tenant.book(ADD_ONS.calendar);
        endsBy(tenant, booking, utc('2026-11-14'));
        await tenant.cancel(booking);
        contractsFail(tenant);

        await assert.rejects(tenant.reactivate(booking), /the contract store is down/);

        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, utc('2026-11-14'));
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE]);
    });
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a booking the contract cannot take in is refused, with nothing written, and the preview says so', () => {
    const blockersOf = async (tenant, version, options) =>
        (await tenant.preview(version, options)).blockers.map((blocker) => blocker.code);

    async function refused(tenant, code, options) {
        const before = await tenant.all();
        await assert.rejects(tenant.book(ADD_ONS.calendar, options), refusedWith(code));
        assert.deepEqual(tenant.account.bookings, []);
        assert.deepEqual(await tenant.all(), before);
    }

    test('one nothing refuses is previewed as it is booked', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        assert.deepEqual(await blockersOf(tenant, ADD_ONS.calendar), []);
        await tenant.book(ADD_ONS.calendar);
    });

    test('without the customer the contract is between', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        tenant.customers.rows.splice(0);
        await refused(tenant, 'SUBSCRIBER_REQUIRED');
    });

    test('where the tax of the customer cannot be decided', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            taxes: taxesDeciding(),
            subscriber: { ...ADDRESS, country: 'DE' },
        });
        tenant.customers.rows[0].country = 'AT';
        assert.deepEqual(await blockersOf(tenant, ADD_ONS.calendar), [
            'TAX_TREATMENT_NOT_SUPPORTED',
        ]);
        await refused(tenant, 'TAX_TREATMENT_NOT_SUPPORTED');
    });

    test('where the tax of the year the contract opens with cannot be decided, though the first month of the add-on can', async (t) => {
        let decidedUntil = utc('2030-01-01');
        const adapter = {
            ...TEST_TAX_ADAPTER,
            decide: (asked) =>
                asked.period.until > decidedUntil
                    ? { supported: false, reason: 'No rate is known that far ahead.' }
                    : TEST_TAX_ADAPTER.decide(asked),
        };
        const tenant = await aTenantWithAContractAhead(t, {
            offer: { billingCycle: 'yearly' },
            trial: { billingCycle: 'YEARLY' },
            taxes: new TaxTreatments(TAX_SETTINGS, adapter),
            subscriber: { ...ADDRESS, country: 'DE' },
        });
        decidedUntil = utc('2027-06-01');
        const monthly = { billingCycle: 'MONTHLY' };

        const { blockers, tax } = await tenant.preview(ADD_ONS.calendar, monthly);

        assert.equal(tax.rate, 19);
        assert.deepEqual(
            blockers.map((blocker) => blocker.code),
            ['TAX_TREATMENT_NOT_SUPPORTED'],
        );
        await refused(tenant, 'TAX_TREATMENT_NOT_SUPPORTED', monthly);
    });

    const YEARLY = { billingCycle: 'YEARLY' };

    test('without a price in its rhythm', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            offer: { billingCycle: 'yearly' },
            trial: YEARLY,
            versions: [{ ...ADD_ONS.calendar, yearlyNet: null }],
        });
        assert.deepEqual(await blockersOf(tenant, ADD_ONS.calendar, YEARLY), [
            'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
        ]);
        await refused(tenant, 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN', YEARLY);
    });

    test('by the year, where the trial is yearly and the contract is by the month', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            trial: YEARLY,
            versions: [{ ...ADD_ONS.calendar, yearlyNet: '100.00' }],
        });
        assert.deepEqual(await blockersOf(tenant, ADD_ONS.calendar, YEARLY), [
            'BUNDLE_CYCLE_EXCEEDS_PLAN',
        ]);
        await refused(tenant, 'BUNDLE_CYCLE_EXCEEDS_PLAN', YEARLY);
    });

    test('where the plan of the contract holds the add-on already', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const [contract] = tenant.account.contracts.byId.values();
        contract.lineItems[0].featuresSnapshot = ['DASHBOARD', 'CALENDAR'];
        assert.deepEqual(await blockersOf(tenant, ADD_ONS.calendar), ['BUNDLE_ALREADY_COVERED']);
        await refused(tenant, 'BUNDLE_ALREADY_COVERED');
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('where the plan of the contract holds it under the name it had before', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, {
            names: namesWhere({ CALENDAR: 'OLD' }),
        });
        const [contract] = tenant.account.contracts.byId.values();
        contract.lineItems[0].featuresSnapshot = ['DASHBOARD', 'OLD'];

        await refused(tenant, 'BUNDLE_ALREADY_COVERED');

        assert.deepEqual(contract.lineItems[0].featuresSnapshot, ['DASHBOARD', 'OLD']);
    });
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('leaves the contract of another tenant alone', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    const [own] = await tenant.all();
    const { subscriberId, subscriber, issuer } = own;
    const theirs = await tenant.account.contracts.create({
        ...own,
        tenantId: 't2',
        parties: { subscriberId, subscriber, issuer },
    });
    const before = structuredClone(theirs);

    const booking = await tenant.book(ADD_ONS.calendar);
    await tenant.cancel(booking);

    assert.deepEqual(await tenant.account.contracts.list({ tenantId: 't2' }), [before]);
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
test('names the add-on at the tax rate of the day it is booked, as every line of the contract', async (t) => {
    let rate = 19;
    const tenant = await aTenantWithAContractAhead(t, { vatRate: () => rate });
    rate = 20;

    await tenant.book(ADD_ONS.calendar);

    const contract = await tenant.standing();
    assert.deepEqual(
        contract.lineItems.map((line) => [line.priceNet, line.taxRate, line.priceGross]),
        [
            [49, 20, 58.8],
            [10, 20, 12],
        ],
    );
    assert.deepEqual(
        [contract.priceSnapshot.vatRate, contract.priceSnapshot.totalGross],
        [20, 70.8],
    );
});

// @requirement SC-BUN-108 — An add-on booked before a contract begins is in that contract from its first day
describe('a newer version taken before the contract begins', () => {
    const versions = [...Object.values(ADD_ONS), LATER_VERSIONS.dms2];

    test('is the one the contract names', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, { versions });
        const booking = await tenant.book(ADD_ONS.dms);

        await tenant.switchTo(booking, LATER_VERSIONS.dms2);

        const contract = await tenant.standing();
        assert.deepEqual(
            contract.lineItems.map((line) => line.sourceVersionId),
            ['pv-1', 'bv-dms-2'],
        );
        assert.deepEqual(contract.entitlementSnapshot.features, ['DASHBOARD', 'DMS', 'CALENDAR']);
        await tenant.startsPaying();
        assert.deepEqual(chargedTo(tenant), [
            ['plan', '2026-11-16', 49],
            ['bundle', '2026-11-16', 15],
        ]);
    });

    test('is refused with its code where that contract cannot be written, and nothing of it stands', async (t) => {
        const tenant = await aTenantWithAContractAhead(t, { versions });
        const booking = await tenant.book(ADD_ONS.dms);
        contractsFail(tenant);

        await assert.rejects(
            tenant.switchTo(booking, LATER_VERSIONS.dms2),
            refusedWith('BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN'),
        );

        assert.equal(tenant.account.bookings[0].bundleVersionId, 'bv-dms');
        assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, DMS_LINE]);
    });

    // @requirement SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read
    for (const [what, happens] of [
        ['begins', (tenant) => tenant.at(START)],
        [
            'is ended by another request',
            async ({ standing, account: { contracts } }) => {
                const { id, tenantId, effectiveFrom } = await standing();
                await contracts.terminate(id, {
                    tenantId,
                    effectiveUntil: effectiveFrom,
                    status: 'superseded',
                });
            },
        ],
    ]) {
        test(`is refused as changed where that contract ${what} as it is written, and taken when it is asked for again`, async (t) => {
            const tenant = await aTenantWithAContractAhead(t, { versions });
            const booking = await tenant.book(ADD_ONS.dms);
            const { moveToVersion } = tenant.store;
            const moving = t.mock.method(
                tenant.store,
                'moveToVersion',
                async (...args) => {
                    const moved = await moveToVersion(...args);
                    await happens(tenant);
                    return moved;
                },
                { times: 1 },
            );

            await assert.rejects(
                tenant.switchTo(booking, LATER_VERSIONS.dms2),
                refusedWith('SUBSCRIPTION_CHANGED'),
            );

            assert.equal(moving.mock.callCount(), 1);
            assert.equal(tenant.account.bookings[0].bundleVersionId, 'bv-dms');
            assert.deepEqual(linesOf(await tenant.standing()), [PLAN_LINE, DMS_LINE]);
            await tenant.switchTo(booking, LATER_VERSIONS.dms2);
            assert.equal(tenant.account.bookings[0].bundleVersionId, 'bv-dms-2');
        });
    }
});

/** A minimum term of `booking` that ends on `day`: the earliest a cancellation takes effect. */
function endsBy(tenant, booking, day) {
    tenant.account.bookings.find((one) => one.id === booking.id).minimumTermEndsAt = day;
}

/** No contract can be written from here on, until the answer is called. */
function contractsFail(tenant) {
    const { contracts } = tenant.account;
    const { create } = contracts;
    contracts.create = () => Promise.reject(new Error('the contract store is down'));
    return () => {
        contracts.create = create;
    };
}
