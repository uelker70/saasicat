// The values of a refusal that are a word of the platform's own, or a key of
// the application's, written by the name a reader knows them by — and every
// other value left as the refusal carries it.

// @requirement SC-LANG-006 — Text a customer reads carries its values beside its code, not inside a sentence

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    BILLING_CYCLES,
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    REFUSAL_VALUE_NAMES_DE,
    REFUSAL_VALUE_NAMES_EN,
    catalogueSentenceFor,
    writeDayParams,
    writeValueParams,
} from '../dist/index.js';

const LANGUAGES = [
    ['German', ERROR_MESSAGES_DE, REFUSAL_VALUE_NAMES_DE],
    ['English', ERROR_MESSAGES_EN, REFUSAL_VALUE_NAMES_EN],
];

/** The refusal as a page says it. */
const said = (code, params, [, sentences, names]) =>
    catalogueSentenceFor({ code, params: writeValueParams(code, params, names) }, sentences);

const NOT_OFFERED = 'CHECKOUT_OFFER_PLAN_NOT_OFFERED';

describe('a word of the platform in a refusal', () => {
    for (const [cycle, german, english] of [
        ['MONTHLY', 'monatlich', 'monthly'],
        ['YEARLY', 'jährlich', 'yearly'],
        // An offer spells a rhythm in small letters.
        ['monthly', 'monatlich', 'monthly'],
        ['yearly', 'jährlich', 'yearly'],
    ]) {
        test(`the billing cycle ${cycle} reads as a word in both languages`, () => {
            const params = { planKey: 'PRO', billingCycle: cycle };
            assert.equal(
                writeValueParams(NOT_OFFERED, params, REFUSAL_VALUE_NAMES_DE).billingCycle,
                german,
            );
            assert.equal(
                writeValueParams(NOT_OFFERED, params, REFUSAL_VALUE_NAMES_EN).billingCycle,
                english,
            );
        });
    }

    test('a billing cycle is named in every refusal, also of a code of the application', () => {
        assert.deepEqual(
            writeValueParams('APP_OWN_CODE', { billingCycle: 'YEARLY' }, REFUSAL_VALUE_NAMES_EN),
            { billingCycle: 'yearly' },
        );
    });

    test('every rhythm a plan is billed in has a name', () => {
        for (const [language, , names] of LANGUAGES) {
            for (const cycle of BILLING_CYCLES) {
                assert.ok(names.billingCycle[cycle], `${language}: ${cycle}`);
            }
        }
    });

    // The compiler holds each table to the reasons the platform has
    // (`Record` over the union), so walking the table walks the reasons.
    for (const [code, kind] of [
        ['PROMO_CODE_NOT_REDEEMABLE', 'promoCodeRefusal'],
        ['CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED', 'promoCodeRefusal'],
        ['CHECKOUT_OFFER_BUNDLE_NOT_OFFERED', 'addOnRefusal'],
        ['MAINTENANCE_TIME_INVALID', 'maintenanceTime'],
    ]) {
        for (const language of LANGUAGES) {
            test(`${code} says each ${kind} in ${language[0]} words`, () => {
                const placeholder = kind === 'maintenanceTime' ? 'field' : 'reason';
                const values = Object.keys(language[2][kind]);
                assert.ok(values.length > 0);
                for (const value of values) {
                    const sentence = said(
                        code,
                        { bundleVersionId: 'bv-1', [placeholder]: value },
                        language,
                    );
                    assert.ok(sentence.includes(language[2][kind][value]), sentence);
                    assert.ok(!sentence.split(/\W+/).includes(value), sentence);
                }
            });
        }
    }

    test('a promo code reads the same before its first day as after its last', () => {
        assert.equal(
            REFUSAL_VALUE_NAMES_DE.promoCodeRefusal.EXPIRED,
            'der Code gilt zurzeit nicht',
        );
    });
});

describe('what a value means depends on the refusal that names it', () => {
    const names = { discoveryStatus: { pending: 'Pending', approved: 'Approved' } };

    test('from and to are states where a review is refused', () => {
        assert.deepEqual(
            writeValueParams(
                'DISCOVERY_STATUS_TRANSITION_INVALID',
                { from: 'pending', to: 'approved' },
                names,
            ),
            { from: 'Pending', to: 'Approved' },
        );
    });

    test('a type is the promotion’s where its value does not fit', () => {
        const types = { promotionType: { freeMonths: 'Gratis-Monate' } };
        const params = { type: 'freeMonths' };
        assert.deepEqual(writeValueParams('PROMOTION_VALUE_INVALID', params, types), {
            type: 'Gratis-Monate',
        });
        assert.deepEqual(writeValueParams('OWN_RULE', params, types), params);
    });

    test('from stays a day where a change comes on one', () => {
        const code = 'BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN';
        const params = { planKey: 'PRO', from: '2027-01-01' };
        const written = writeDayParams(
            writeValueParams(code, params, { ...names, plan: () => 'Professional' }),
            ['from'],
            (day) => `<${day}>`,
        );
        assert.deepEqual(written, { planKey: 'Professional', from: '<2027-01-01>' });
    });

    test('a reason and a field stay as they are where they are no word of the platform', () => {
        const reason = { adapter: 'tax-de', reason: 'NOT_FOUND' };
        assert.deepEqual(
            writeValueParams('TAX_TREATMENT_NOT_SUPPORTED', reason, REFUSAL_VALUE_NAMES_DE),
            reason,
        );
        const field = { field: 'startsAt' };
        assert.deepEqual(
            writeValueParams('SUBSCRIPTION_CONTRACT_INVALID_DATE', field, REFUSAL_VALUE_NAMES_DE),
            field,
        );
    });
});

describe('a key of the application', () => {
    const names = {
        plan: (key) => ({ PRO: 'Professional', BUSINESS: 'Business' })[key] ?? key,
        quota: (key) => ({ users: 'Benutzer' })[key] ?? key,
        feature: (key) => ({ DMS: 'Dokumente', API: 'Schnittstelle' })[key] ?? key,
    };

    test('is written by its name, one plan and several', () => {
        assert.deepEqual(
            writeValueParams(
                'BUNDLE_INCOMPATIBLE_WITH_PLAN',
                { planKey: 'PRO', allowedPlanKeys: 'PRO, BUSINESS, GONE' },
                names,
            ),
            { planKey: 'Professional', allowedPlanKeys: 'Professional, Business, GONE' },
        );
    });

    test('is written by its name, a quota', () => {
        assert.equal(
            writeValueParams('QUOTA_OVER_TARGET', { used: 7, quotaKey: 'users' }, names).quotaKey,
            'Benutzer',
        );
    });

    for (const code of ['LIMIT_EXCEEDED', 'QUOTA_DIMENSION_UNKNOWN']) {
        test(`is written by its name, the quota ${code} calls a dimension`, () => {
            // `LIMIT_EXCEEDED` is sent with its values beside the code.
            const body = { code, dimension: 'users', used: 5, max: 5 };
            assert.deepEqual(writeValueParams(code, body, names), {
                ...body,
                dimension: 'Benutzer',
            });
        });
    }

    test('is written by its name, a plan two refusals call otherwise', () => {
        assert.deepEqual(writeValueParams('PROMO_PLAN_NOT_DISCOUNTABLE', { plan: 'PRO' }, names), {
            plan: 'Professional',
        });
        assert.deepEqual(writeValueParams('NO_ACTIVE_PLAN_VERSION', { planId: 'PRO' }, names), {
            planId: 'Professional',
        });
    });

    test('stays the id where a refusal names the row of a plan', () => {
        const params = { planId: 'PRO' };
        assert.deepEqual(writeValueParams('PLAN_NOT_FOUND', params, names), params);
    });

    test('is written by its name in a list, sent as one or joined into a text', () => {
        for (const [code, params, expected] of [
            [
                'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
                { features: 'DMS, API' },
                { features: 'Dokumente, Schnittstelle' },
            ],
            [
                'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED',
                { missingRequires: ['DMS', 'API'] },
                { missingRequires: 'Dokumente, Schnittstelle' },
            ],
            ['FEATURE_NOT_LICENSED', { featureKeys: ['DMS'] }, { featureKeys: 'Dokumente' }],
        ]) {
            assert.deepEqual(writeValueParams(code, params, names), expected);
        }
    });

    test('stays where nobody names it', () => {
        const params = { planKey: 'PRO', featureKeys: ['DMS', 'API'] };
        assert.deepEqual(
            writeValueParams('FEATURE_NOT_LICENSED', params, REFUSAL_VALUE_NAMES_DE),
            params,
        );
    });
});

describe('a value without a name', () => {
    for (const [what, reason] of [
        ['a word the platform does not know', 'WEATHER'],
        ['what every object inherits', 'constructor'],
        ['an empty text', ''],
        ['a number', 7],
        ['nothing', null],
        ['an object', { reason: 'EXPIRED' }],
        ['a list with something else in it', ['EXPIRED', 7]],
    ]) {
        test(`stays as it came: ${what}`, () => {
            assert.deepEqual(
                writeValueParams('PROMO_CODE_NOT_REDEEMABLE', { reason }, REFUSAL_VALUE_NAMES_DE),
                { reason },
            );
        });
    }

    test('and one the refusal lacks is not invented', () => {
        assert.deepEqual(
            writeValueParams('PROMO_CODE_NOT_REDEEMABLE', {}, REFUSAL_VALUE_NAMES_DE),
            {},
        );
    });

    for (const code of [undefined, 7, 'constructor', '__proto__']) {
        test(`a refusal whose code is ${String(code)} names only what means one thing everywhere`, () => {
            assert.deepEqual(
                writeValueParams(
                    code,
                    { reason: 'EXPIRED', billingCycle: 'MONTHLY' },
                    REFUSAL_VALUE_NAMES_EN,
                ),
                { reason: 'EXPIRED', billingCycle: 'monthly' },
            );
        });
    }

    test('and the refusal it was read from stays as it was', () => {
        const params = { reason: 'EXPIRED' };
        writeValueParams('PROMO_CODE_NOT_REDEEMABLE', params, REFUSAL_VALUE_NAMES_DE);
        assert.deepEqual(params, { reason: 'EXPIRED' });
    });
});
