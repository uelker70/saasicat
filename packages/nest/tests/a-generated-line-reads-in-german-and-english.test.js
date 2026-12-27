import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import {
    BUNDLE_VERSION,
    START10,
    buildOfferService,
    fakePromoCodes,
    fakePromotionRepo,
    promotion,
} from './helpers/checkout-catalogue.js';

// What the platform calls a contract line that it writes itself. The title is
// frozen with the line and shown by the confirmation, the account and every
// invoice, whose other texts are German with English beside them. The titles
// of a price hold and of an add-on a plan now includes are asserted where
// their lines are written (`subscription-contract-freeze-service.test.js`),
// the reduction's in `a-reduction-is-written-into-the-contract.test.js`.

/** The titles of the discount lines of an offer priced with `promoCode` and `promotions`. */
async function titlesOf({
    discount,
    promotions = [],
    billingCycle = 'monthly',
    bundleVersionIds = [],
} = {}) {
    const code = discount && { ...START10, discount: { ...START10.discount, ...discount } };
    const { service } = buildOfferService({
        promotions: fakePromotionRepo(promotions),
        promoCodes: fakePromoCodes(code ? [code] : []),
    });
    const offer = await service.create({
        planKey: 'STANDARD',
        billingCycle,
        bundleVersionIds,
        promoCode: code ? code.code : null,
    });
    return offer.lineItems
        .filter(({ kind }) => kind === 'discount')
        .map(({ titleSnapshot }) => titleSnapshot);
}

/** The title of that offer's one discount line, or nothing where it has none. */
async function titleOf(given) {
    const [title, ...others] = await titlesOf(given);
    assert.deepEqual(others, []);
    return title;
}

// @requirement SC-LANG-015 — A line the platform writes itself reads in German and in English
describe('the discount line of a promo code says what the code grants, in both languages', () => {
    const CASES = [
        {
            what: 'once, billed monthly',
            discount: { durationType: 'ONCE' },
            de: '10 % Rabatt für den ersten Monat',
            en: '10% discount for the first month',
        },
        {
            what: 'once, billed yearly',
            billingCycle: 'yearly',
            discount: { durationType: 'ONCE' },
            de: '10 % Rabatt für das erste Jahr',
            en: '10% discount for the first year',
        },
        {
            what: 'one month',
            discount: { durationType: 'MONTHS', durationValue: 1 },
            de: '10 % Rabatt für den ersten Monat',
            en: '10% discount for the first month',
        },
        {
            what: 'several months, billed yearly, which stay months',
            billingCycle: 'yearly',
            discount: { durationType: 'MONTHS', durationValue: 3 },
            de: '10 % Rabatt für die ersten 3 Monate',
            en: '10% discount for the first 3 months',
        },
        {
            what: 'several billing periods, monthly',
            discount: { durationType: 'BILLING_CYCLES', durationValue: 2 },
            de: '10 % Rabatt für die ersten 2 Monate',
            en: '10% discount for the first 2 months',
        },
        {
            what: 'several billing periods, yearly',
            billingCycle: 'yearly',
            discount: { durationType: 'BILLING_CYCLES', durationValue: 2 },
            de: '10 % Rabatt für die ersten 2 Jahre',
            en: '10% discount for the first 2 years',
        },
        {
            what: 'a percentage with a decimal, written as each language writes it',
            discount: { value: '12.50', durationType: 'ONCE' },
            de: '12,5 % Rabatt für den ersten Monat',
            en: '12.5% discount for the first month',
        },
        {
            what: 'an amount, which the line carries and its title does not name',
            discount: { valueType: 'ABSOLUTE', value: '5.00', durationType: 'ONCE' },
            de: 'Rabatt für den ersten Monat',
            en: 'discount for the first month',
        },
        {
            what: 'a time its record does not give, so none is named',
            discount: { durationType: 'MONTHS', durationValue: null },
            de: '10 % Rabatt',
            en: '10% discount',
        },
    ];
    for (const { what, discount, billingCycle, de, en } of CASES) {
        test(`a code for ${what}`, async () => {
            assert.equal(
                await titleOf({ discount, billingCycle }),
                `Promo-Code START10: ${de} / Promo code START10: ${en}`,
            );
        });
    }
});

// @requirement SC-LANG-015 — A line the platform writes itself reads in German and in English
describe('the discount line of a promotion', () => {
    test('is called what the operator calls the promotion, and nothing beside it', async () => {
        assert.equal(
            await titleOf({ promotions: [promotion({ i18n: { de: { badge: 'Frühjahr' } } })] }),
            'Frühjahr',
        );
    });

    const onTheAddOn = (badge) =>
        promotion({
            id: 'add-on',
            targetType: 'BUNDLE',
            appliesTo: ['FINANCE_PLUS'],
            i18n: { de: { badge } },
        });

    test('says which add-on it is on, beside the plan’s own under its badge alone', async () => {
        assert.deepEqual(
            await titlesOf({
                promotions: [
                    promotion({ i18n: { de: { badge: 'Frühjahr' } } }),
                    onTheAddOn('Messe'),
                ],
                bundleVersionIds: [BUNDLE_VERSION.id],
            }),
            ['Frühjahr', 'Finance Plus: Messe'],
        );
    });

    test('tells the two apart where both are called the same', async () => {
        assert.deepEqual(
            await titlesOf({
                promotions: [
                    promotion({ i18n: { de: { badge: 'Frühjahr' } } }),
                    onTheAddOn('Frühjahr'),
                ],
                bundleVersionIds: [BUNDLE_VERSION.id],
            }),
            ['Frühjahr', 'Finance Plus: Frühjahr'],
        );
    });

    test('names the promotion and the code in each language where both take something off', async () => {
        assert.equal(
            await titleOf({
                promotions: [promotion({ i18n: { de: { badge: 'Frühjahr' } } })],
                discount: { durationType: 'ONCE' },
            }),
            'Frühjahr, Promo-Code START10: 10 % Rabatt für den ersten Monat / ' +
                'Frühjahr, Promo code START10: 10% discount for the first month',
        );
    });
});

// @requirement SC-MKT-035 — A promotion's internal label is the operator's alone
describe('a promotion without a badge keeps its internal label from the customer', () => {
    const INTERNAL = 'Churn-save cohort B';
    const withoutBadge = (fields = {}) =>
        promotion({ internalLabel: INTERNAL, i18n: {}, ...fields });

    test('its line is a promotional discount, in both languages', async () => {
        assert.equal(
            await titleOf({ promotions: [withoutBadge()] }),
            'Aktionsrabatt / Promotional discount',
        );
    });

    test('beside a code the line names both, so neither stands for what the two take off', async () => {
        assert.equal(
            await titleOf({
                promotions: [withoutBadge()],
                discount: { durationType: 'ONCE' },
            }),
            'Aktionsrabatt, Promo-Code START10: 10 % Rabatt für den ersten Monat / ' +
                'Promotional discount, Promo code START10: 10% discount for the first month',
        );
    });

    test('a badge that was cleared is none', async () => {
        assert.equal(
            await titleOf({ promotions: [withoutBadge({ i18n: { de: { badge: '' } } })] }),
            'Aktionsrabatt / Promotional discount',
        );
    });

    test('the offer the customer is handed carries the internal label nowhere', async () => {
        const { service } = buildOfferService({ promotions: fakePromotionRepo([withoutBadge()]) });
        const offer = await service.create({ planKey: 'STANDARD', billingCycle: 'monthly' });
        assert.equal(offer.promotionSnapshots.length, 1, 'the promotion applied');
        assert.equal(offer.promotionSnapshots[0].label, '');
        assert.equal(JSON.stringify(offer).includes(INTERNAL), false);
    });
});

// @requirement SC-LANG-015 — A line the platform writes itself reads in German and in English
describe('no line is named where it is written', () => {
    const SOURCES = fileURLToPath(new URL('../src', import.meta.url));

    /** Every `titleSnapshot: …` of the sources, with whether its value holds a text of its own. */
    function titles() {
        const found = [];
        for (const entry of readdirSync(SOURCES, { recursive: true, withFileTypes: true })) {
            if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
            const path = join(entry.parentPath, entry.name);
            const file = ts.createSourceFile(
                path,
                readFileSync(path, 'utf8'),
                ts.ScriptTarget.Latest,
                true,
            );
            const visit = (node) => {
                if (ts.isPropertyAssignment(node) && node.name.getText(file) === 'titleSnapshot') {
                    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
                    found.push({
                        at: `${relative(SOURCES, path)}:${line + 1}`,
                        ownText: holdsText(node.initializer),
                    });
                }
                ts.forEachChild(node, visit);
            };
            visit(file);
        }
        return found;
    }

    /** Whether an expression writes a text itself: a literal, or a template around its values. */
    function holdsText(node) {
        if (ts.isStringLiteralLike(node)) return node.text !== '';
        if (ts.isTemplateExpression(node)) return true;
        return ts.forEachChild(node, (child) => holdsText(child) || undefined) ?? false;
    }

    test('the sources write titles, so the next test has something to read', () => {
        assert.ok(titles().length >= 6, `${titles().length} titles found`);
    });

    test('each is a name from the catalogue, or one of `generated-line-titles.ts`', () => {
        assert.deepEqual(
            titles()
                .filter(({ ownText }) => ownText)
                .map(({ at }) => at),
            [],
        );
    });
});

test('a customer whose language has only fine print reads the German badge', async () => {
    const i18n = { de: { badge: 'Frühjahr' }, en: { fineprint: 'New customers only' } };
    const { service } = buildOfferService({
        promotions: fakePromotionRepo([promotion({ i18n })]),
    });
    const offer = await service.create({
        planKey: 'STANDARD',
        billingCycle: 'monthly',
        locale: 'en',
    });
    assert.equal(offer.promotionSnapshots[0].label, 'Frühjahr');
});
