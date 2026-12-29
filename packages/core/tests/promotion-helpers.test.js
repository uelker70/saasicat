// @requirement SC-PROMO-013 — A code works whatever case the customer typed it in
// @requirement SC-PROMO-014 — A code is 4 to 32 characters of upper-case letters, digits, hyphen and underscore

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { applyPromo, pickActivePromo, promoStatus, promotionValueOf } from '../dist/index.js';

// Promotion pure functions — shared between the public catalog
// backend and the UI preview.

const TODAY = new Date('2026-05-17T12:00:00Z');

function promo(over = {}) {
    return {
        id: 'p1',
        internalLabel: 'Test',
        type: 'percent',
        value: 20,
        appliesTo: ['STANDARD'],
        billingCycle: 'both',
        validFrom: '2026-05-01',
        validTo: '2026-06-30',
        priority: 10,
        onlyLocales: null,
        requiresCoupon: false,
        codes: [],
        color: '#10b981',
        i18n: {},
        createdAt: '',
        updatedAt: '',
        ...over,
    };
}

describe('promoStatus', () => {
    test('active within the window', () => {
        assert.equal(promoStatus(promo(), TODAY), 'active');
    });
    test('scheduled before validFrom', () => {
        assert.equal(promoStatus(promo({ validFrom: '2026-08-01' }), TODAY), 'scheduled');
    });
    test('expired after validTo', () => {
        assert.equal(promoStatus(promo({ validTo: '2026-05-10' }), TODAY), 'expired');
    });
});

// @requirement SC-MKT-010 — Exactly one promotion applies to a given plan, language and rhythm
describe('pickActivePromo', () => {
    test('highest priority wins on overlap', () => {
        const low = promo({ id: 'low', priority: 5 });
        const high = promo({ id: 'high', priority: 30 });
        const r = pickActivePromo([low, high], 'STANDARD', 'de', 'monthly', TODAY);
        assert.equal(r.id, 'high');
    });
    test('onlyLocales filters', () => {
        const trOnly = promo({ onlyLocales: ['tr'] });
        assert.equal(pickActivePromo([trOnly], 'STANDARD', 'de', 'monthly', TODAY), null);
        assert.ok(pickActivePromo([trOnly], 'STANDARD', 'tr', 'monthly', TODAY));
    });
    test('billingCycle filters', () => {
        const yearly = promo({ billingCycle: 'yearly' });
        assert.equal(pickActivePromo([yearly], 'STANDARD', 'de', 'monthly', TODAY), null);
    });
    test('requiresCoupon promotions are not selected automatically', () => {
        const coupon = promo({ requiresCoupon: true });
        assert.equal(pickActivePromo([coupon], 'STANDARD', 'de', 'monthly', TODAY), null);
    });
    test('non-matching plan → null', () => {
        assert.equal(pickActivePromo([promo()], 'PRO', 'de', 'monthly', TODAY), null);
    });
    test('targetType filters bundle promotions separately from plan promotions', () => {
        const bundlePromo = promo({
            id: 'bundle',
            appliesTo: ['FINANCE_PLUS'],
            targetType: 'BUNDLE',
        });
        assert.equal(pickActivePromo([bundlePromo], 'FINANCE_PLUS', 'de', 'monthly', TODAY), null);
        assert.equal(
            pickActivePromo([bundlePromo], 'FINANCE_PLUS', 'de', 'monthly', TODAY, 'BUNDLE').id,
            'bundle',
        );
    });
    // @requirement SC-MKT-041 — A promotion whose stored value is damaged applies to nothing and stops nothing else
    test('a damaged promotion is passed over, whatever its priority', () => {
        const damaged = promo({ id: 'damaged', value: null, priority: 99 });
        const whole = promo({ id: 'whole', priority: 1 });
        assert.equal(
            pickActivePromo([damaged, whole], 'STANDARD', 'de', 'monthly', TODAY).id,
            'whole',
        );
        assert.equal(pickActivePromo([damaged], 'STANDARD', 'de', 'monthly', TODAY), null);
    });
});

// @requirement SC-MKT-041 — A promotion whose stored value is damaged applies to nothing and stops nothing else
describe('promotionValueOf', () => {
    for (const [type, value, held] of [
        ['percent', 0.01, 0.01],
        ['percent', 100, 100],
        ['percent', 150, 150],
        ['amount', 0.01, 0.01],
        ['freeMonths', 1, 1],
        ['intro', { price: 9, months: 1 }, { price: 9, months: 1 }],
        ['intro', { price: 0, months: 3, note: 'x' }, { price: 0, months: 3 }],
    ]) {
        test(`${type} holds ${JSON.stringify(value)}`, () => {
            assert.deepEqual(promotionValueOf(type, value), held);
        });
    }
    for (const [type, value] of [
        ['percent', null],
        ['percent', undefined],
        ['percent', '20'],
        ['percent', 0],
        ['amount', 0],
        ['freeMonths', 0],
        ['freeMonths', 1.5],
        ['percent', Number.NaN],
        ['percent', [20]],
        ['amount', { price: 9, months: 3 }],
        ['freeMonths', true],
        ['intro', 9],
        ['intro', null],
        ['intro', []],
        ['intro', { price: 9 }],
        ['intro', { price: 'x', months: 3 }],
        ['intro', { price: '9', months: '3' }],
        ['intro', { price: -0.01, months: 3 }],
        ['intro', { price: 9, months: 0 }],
        ['unknown', 20],
        ['intro', { price: 9, months: null }],
    ]) {
        test(`${type} does not hold ${JSON.stringify(value) ?? value}`, () => {
            assert.equal(promotionValueOf(type, value), null);
        });
    }
});

describe('applyPromo', () => {
    test('percent', () => {
        const r = applyPromo(promo({ type: 'percent', value: 20 }), 100);
        assert.equal(r.kind, 'percent');
        assert.equal(r.discounted, 80);
        assert.equal(r.original, 100);
    });
    // @requirement SC-PRIC-061 — A derived amount is rounded the way a person computing it by hand rounds
    test('a percentage takes off its discount rounded, as a promo code does', () => {
        // 5 % of 20.10 is 1.005, a discount of 1.01. Rounding the reduced
        // price instead — 19.095 — gave 19.10, a cent less off than the same
        // percentage as a promo code.
        const r = applyPromo(promo({ type: 'percent', value: 5 }), 20.1);
        assert.equal(r.discounted, 19.09);
    });
    test('amount', () => {
        const r = applyPromo(promo({ type: 'amount', value: 15 }), 49);
        assert.equal(r.kind, 'amount');
        assert.equal(r.discounted, 34);
    });
    test('amount clamps at 0', () => {
        const r = applyPromo(promo({ type: 'amount', value: 999 }), 49);
        assert.equal(r.discounted, 0);
    });
    test('intro', () => {
        const r = applyPromo(promo({ type: 'intro', value: { price: 9, months: 3 } }), 49);
        assert.equal(r.kind, 'intro');
        assert.equal(r.discounted, 9);
        assert.equal(r.months, 3);
    });
    test('freeMonths', () => {
        const r = applyPromo(promo({ type: 'freeMonths', value: 2 }), 49);
        assert.equal(r.kind, 'free');
        assert.equal(r.discounted, 0);
        assert.equal(r.months, 2);
    });
    test('null when promotion is missing', () => {
        assert.equal(applyPromo(null, 100), null);
    });
});
