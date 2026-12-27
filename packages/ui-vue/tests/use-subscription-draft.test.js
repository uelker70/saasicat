// useSubscriptionDraft — reactive configuration state + derived prices.
// Tests against the built bundle (`dist/index.js`) without DOM/Vue Test Utils —
// the composable is HTTP-free and reactivity-only, so directly callable.

// @requirement SC-UI-039 — An editor with a button that saves writes nothing before it is pressed

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { useSubscriptionDraft } from '../dist/index.js';
import { ref } from 'vue';

const PLANS = [
    {
        id: 'STARTER',
        name: 'Allgemein',
        tagline: 'Verein, Förderverein, Stiftung',
        monthlyNet: 9.9,
        yearlyNet: 99,
        popular: false,
        quotas: { members: 100, storageGb: 5, admins: 3 },
        features: ['CORE_MEMBERS'],
    },
    {
        id: 'SPORT',
        name: 'Sportverein',
        tagline: 'Mit Mannschaften, Turnieren',
        monthlyNet: 19.9,
        yearlyNet: 199,
        popular: true,
        quotas: { members: 200, storageGb: 10, admins: 5 },
        features: ['CORE_MEMBERS', 'TEAMS'],
    },
];

/** The catalogue's price per plan: the same `monthlyNet`/`yearlyNet` beside each of `planKeys`. */
function pricedBeside(planKeys, monthlyNet, yearlyNet) {
    return planKeys.map((planKey) => ({
        planKey,
        monthlyNet,
        yearlyNet,
        discountedMonthlyNet: null,
        discountedYearlyNet: null,
    }));
}

const BUNDLES = [
    {
        bundleKey: 'SPORTPAKET',
        label: 'Sportpaket',
        bundleVersionId: 'bv-sport',
        monthlyNet: 16.9,
        yearlyNet: 169,
        planPrices: pricedBeside(['STARTER', 'SPORT'], 16.9, 169),
        description: '',
        features: ['TRAINING_PLANNER', 'TEAMS', 'TOURNAMENT'],
        quotas: {},
        promo: null,
        compatiblePlanKeys: [],
    },
    {
        bundleKey: 'NUR_SPORT',
        label: 'Nur für Sportvereine',
        bundleVersionId: 'bv-only-sport',
        monthlyNet: 5,
        yearlyNet: 50,
        planPrices: pricedBeside(['SPORT'], 5, 50),
        description: '',
        features: ['FIELD_MGMT'],
        quotas: {},
        promo: null,
        compatiblePlanKeys: ['SPORT'],
    },
];

function buildDraft(overrides = {}) {
    return useSubscriptionDraft({
        plans: ref(overrides.plans ?? PLANS),
        subscriptionBundles: ref(overrides.subscriptionBundles ?? BUNDLES),
        // explicit null must be allowed → don't default via `??`
        initialPlan: 'initialPlan' in overrides ? overrides.initialPlan : 'SPORT',
        initialCycle: overrides.initialCycle ?? 'MONTHLY',
        initialBundleVersionIds: overrides.initialBundleVersionIds,
    });
}

describe('useSubscriptionDraft — plan selection', () => {
    test('selectedPlan is null before selection', () => {
        const d = buildDraft({ initialPlan: null });
        assert.equal(d.selectedPlan.value, null);
        assert.equal(d.pricing.value.planNet, 0);
    });

    test('setPlan removes bundles incompatible with the new plan', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        d.toggleSubscriptionBundle('bv-only-sport');
        assert.equal(d.selectedBundleVersionIds.value.has('bv-only-sport'), true);

        d.setPlan('STARTER');
        assert.equal(
            d.selectedBundleVersionIds.value.has('bv-only-sport'),
            false,
            'NUR_SPORT is only compatible with SPORT → must be removed',
        );
        assert.equal(d.selectedPlan.value.id, 'STARTER');
    });

    test('setPlan keeps universally compatible bundles', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        d.toggleSubscriptionBundle('bv-sport');
        d.setPlan('STARTER');
        assert.equal(d.selectedBundleVersionIds.value.has('bv-sport'), true);
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('useSubscriptionDraft — the line of the plan', () => {
    test('counts what the plan includes and leaves the words to the page', () => {
        const counted = [0, 1, 3].map((count) => {
            const plan = { ...PLANS[0], id: 'X', features: Array(count).fill('F') };
            const d = buildDraft({ plans: [plan], initialPlan: 'X' });
            return d.pricing.value.breakdown.plan;
        });
        assert.deepEqual(
            counted.map((line) => line.featureCount),
            [0, 1, 3],
        );
        assert.ok(counted.every((line) => !('sublabel' in line)));
    });
});

// @requirement SC-PRIC-010 — A yearly price is a price per year, not a monthly price with a discount attached
describe('useSubscriptionDraft — cycle toggle', () => {
    test('Monthly uses monthlyNet, Yearly uses yearlyNet', () => {
        const d = buildDraft({ initialPlan: 'SPORT', initialCycle: 'MONTHLY' });
        assert.equal(d.pricing.value.planNet, 19.9);

        d.setCycle('YEARLY');
        assert.equal(d.pricing.value.planNet, 199);
    });

    test('yearSavings = 12*monthly − yearly', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        // SPORT: monthly 19.9 × 12 = 238.80, yearly 199 → savings 39.80
        assert.equal(Math.round(d.pricing.value.yearSavings * 100), 3980);
    });

    test('a plan without a yearly price is not sold yearly, and costs nothing to show', () => {
        const monthlyOnly = [{ ...PLANS[0], id: 'X', monthlyNet: 10, yearlyNet: null }];
        const d = buildDraft({ plans: monthlyOnly, initialPlan: 'X', initialCycle: 'YEARLY' });
        assert.equal(d.pricing.value.planPriced, false);
        assert.equal(d.pricing.value.planNet, 0, 'not ten monthly prices');
        assert.equal(d.pricing.value.breakdown.plan, null, 'no 0.00 line beside its name');
        assert.equal(d.pricing.value.yearSavings, 0);

        d.setCycle('MONTHLY');
        assert.equal(d.pricing.value.planPriced, true);
        assert.equal(d.pricing.value.planNet, 10);
        assert.equal(d.pricing.value.breakdown.plan.net, 10);
    });

    test('a bundle without a price for the cycle is neither charged nor sent, until its cycle is back', () => {
        const monthlyBundle = [
            {
                ...BUNDLES[0],
                yearlyNet: null,
                planPrices: pricedBeside(['STARTER', 'SPORT'], 16.9, null),
            },
        ];
        const d = buildDraft({ subscriptionBundles: monthlyBundle, initialPlan: 'STARTER' });
        d.toggleSubscriptionBundle('bv-sport');

        d.setCycle('YEARLY');
        assert.equal(d.pricing.value.bundlesNet, 0);
        assert.deepEqual(d.pricing.value.breakdown.bundles, []);
        assert.equal(d.toApiPayload().bundleVersionIds, undefined);
        assert.equal(d.activeFeatures.value.has('TRAINING_PLANNER'), false);

        d.setCycle('MONTHLY');
        assert.equal(d.pricing.value.bundlesNet, 16.9);
        assert.deepEqual(d.toApiPayload().bundleVersionIds, ['bv-sport']);
    });
});

describe('useSubscriptionDraft — Bundles', () => {
    test('Bundle toggle marks bundle + activates its features', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        d.toggleSubscriptionBundle('bv-sport');
        assert.equal(d.selectedBundleVersionIds.value.has('bv-sport'), true);
        assert.equal(d.activeFeatures.value.has('TRAINING_PLANNER'), true);
        assert.equal(d.activeFeatures.value.has('TOURNAMENT'), true);
        // TEAMS is also included in SPORT — no matter, the active set contains it only once
        assert.equal(d.activeFeatures.value.has('TEAMS'), true);
    });

    test('Bundle deselect removes activated features again', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        d.toggleSubscriptionBundle('bv-sport');
        d.toggleSubscriptionBundle('bv-sport');
        assert.equal(d.selectedBundleVersionIds.value.size, 0);
        assert.equal(d.activeFeatures.value.has('TRAINING_PLANNER'), false);
    });

    test('Bundle price flows into subtotalNet', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        const beforeNet = d.pricing.value.subtotalNet;
        d.toggleSubscriptionBundle('bv-sport');
        // SPORT 19.9 + bundle 16.9 = 36.80 (×100 because of FP drift)
        assert.equal(Math.round(d.pricing.value.subtotalNet * 100), 3680);
        assert.ok(d.pricing.value.subtotalNet > beforeNet);
        assert.equal(d.pricing.value.breakdown.bundles.length, 1);
        assert.equal(d.pricing.value.breakdown.bundles[0].key, 'subscription-bundle:bv-sport');
    });
});

// "More storage" from #525: 10.00 on its own, 15.00 beside STARTER.
const STORAGE = {
    bundleKey: 'STORAGE',
    label: 'More storage',
    bundleVersionId: 'bv-storage',
    monthlyNet: 10,
    yearlyNet: 100,
    planPrices: [...pricedBeside(['STARTER'], 15, null), ...pricedBeside(['SPORT'], 10, 100)],
    description: '',
    features: ['STORAGE'],
    quotas: {},
    promo: null,
    compatiblePlanKeys: [],
};

// An add-on priced only through SPORT's override, which the catalogue allows.
const SPORT_ONLY_PRICE = {
    ...STORAGE,
    bundleKey: 'VIDEO',
    label: 'Video',
    bundleVersionId: 'bv-video',
    monthlyNet: null,
    yearlyNet: null,
    planPrices: pricedBeside(['SPORT'], 8, 80),
    features: ['VIDEO'],
};

// @requirement SC-BUN-019 — What an add-on costs depends on the plan beside it and the rhythm it is billed in
// @requirement SC-PRIC-007 — An amount a tenant sees is the amount that is charged
describe("useSubscriptionDraft — an add-on costs the chosen plan's price", () => {
    function storageDraft(initialPlan, initialCycle = 'MONTHLY') {
        const d = buildDraft({
            subscriptionBundles: [STORAGE, SPORT_ONLY_PRICE],
            initialPlan,
            initialCycle,
        });
        d.toggleSubscriptionBundle('bv-storage');
        return d;
    }

    test("beside a plan with an override it is charged that plan's price", () => {
        const d = storageDraft('STARTER');
        assert.equal(d.pricing.value.bundlesNet, 15);
        assert.equal(d.pricing.value.breakdown.bundles[0].net, 15);
        assert.equal(Math.round(d.pricing.value.subtotalNet * 100), 2490);
    });

    test('follows the plan when the draft changes it', () => {
        const d = storageDraft('STARTER');
        d.setPlan('SPORT');
        assert.equal(d.pricing.value.bundlesNet, 10);
        d.setPlan('STARTER');
        assert.equal(d.pricing.value.bundlesNet, 15);
    });

    test('with no price beside the plan in the rhythm is neither charged nor sent, rather than 0', () => {
        const d = storageDraft('STARTER', 'YEARLY');
        assert.equal(d.pricing.value.bundlesNet, 0);
        assert.deepEqual(d.pricing.value.breakdown.bundles, [], 'no 0.00 line');
        assert.equal(d.toApiPayload().bundleVersionIds, undefined);

        d.setCycle('MONTHLY');
        assert.deepEqual(d.toApiPayload().bundleVersionIds, ['bv-storage']);
    });

    test('priced through one plan only is charged beside it, and dropped for a plan without it', () => {
        const d = storageDraft('SPORT');
        d.toggleSubscriptionBundle('bv-video');
        assert.equal(d.pricing.value.bundlesNet, 18);

        d.setPlan('STARTER');
        assert.equal(d.selectedBundleVersionIds.value.has('bv-video'), false);
        assert.equal(d.pricing.value.bundlesNet, 15);
    });

    test('is not charged while no plan is chosen, since its price depends on the plan', () => {
        const d = storageDraft(null);
        assert.equal(d.pricing.value.bundlesNet, 0);
        assert.deepEqual(d.pricing.value.breakdown.bundles, []);

        d.setPlan('STARTER');
        assert.equal(d.pricing.value.bundlesNet, 15);
    });
});

/** A valid preview whose server-side net discount is `discountNet`. */
function validPreview(discountNet) {
    return {
        status: 'valid',
        preview: {
            valid: true,
            code: 'TEST20',
            label: '20% Rabatt',
            discount: {
                valueType: 'PERCENT',
                value: '20',
                durationType: 'ONCE',
                durationValue: null,
            },
            price: {
                originalGross: '23.68',
                discountGross: '4.74',
                discountNet,
                discountedGross: '18.94',
                includedVat: '3.02',
                nextRegularAmountGross: '23.68',
                regularStartsAt: null,
            },
        },
        message: 'OK',
    };
}

// @requirement SC-PRIC-007 — An amount a tenant sees is the amount that is charged
describe('useSubscriptionDraft — Promo-Discount', () => {
    test('the discount is the net amount the server previewed, off the plan and not the bundles', () => {
        // 20 % of SPORT's 23.68 gross is 4.74, which the server converts to 3.98
        // net. A bundle beside it is not discounted, and a gross amount is not
        // taken off a net price.
        const d = buildDraft({ initialPlan: 'SPORT' });
        d.toggleSubscriptionBundle('bv-sport');
        d.setPromoCode('TEST20');
        d.setPromoState(validPreview('3.98'));
        assert.equal(d.pricing.value.discountNet, 3.98);
        assert.equal(Math.round(d.pricing.value.totalNet * 100), 3680 - 398);
    });

    test('a discount above the plan price stops at the plan price', () => {
        const d = buildDraft({ initialPlan: 'STARTER' });
        d.toggleSubscriptionBundle('bv-sport');
        d.setPromoCode('FREE100');
        d.setPromoState(validPreview('84.03'));
        assert.equal(d.pricing.value.discountNet, 9.9);
        assert.equal(Math.round(d.pricing.value.totalNet * 100), 1690);
    });

    test('changing the plan or the cycle forgets the preview, and keeps the code', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        d.setPromoCode('TEST20');

        d.setPromoState(validPreview('3.98'));
        d.setCycle('YEARLY');
        assert.equal(d.promoState.value.status, 'idle');
        assert.equal(d.pricing.value.discountNet, 0);
        assert.equal(d.promoCode.value, 'TEST20');

        d.setPromoState(validPreview('3.98'));
        d.setPlan('STARTER');
        assert.equal(d.promoState.value.status, 'idle');
        assert.equal(d.pricing.value.discountNet, 0);
    });

    test('choosing the plan and cycle already chosen keeps the preview', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        d.setPromoCode('TEST20');
        d.setPromoState(validPreview('3.98'));
        d.setCycle('MONTHLY');
        d.setPlan('SPORT');
        assert.equal(d.promoState.value.status, 'valid');
        assert.equal(d.pricing.value.discountNet, 3.98);
    });

    test('clearPromo removes discount + sets status idle', () => {
        const d = buildDraft();
        d.setPromoCode('X');
        d.setPromoState({ status: 'valid', preview: null, message: '' });
        d.clearPromo();
        assert.equal(d.promoCode.value, '');
        assert.equal(d.promoState.value.status, 'idle');
    });

    test('setPromoCode clears a previous valid status', () => {
        const d = buildDraft();
        d.setPromoCode('OLDCODE');
        d.setPromoState({ status: 'valid', preview: null, message: 'OK' });
        d.setPromoCode('NEWCODE');
        // Status must go back to idle because the tenant types a new code
        assert.equal(d.promoState.value.status, 'idle');
    });
});

describe('useSubscriptionDraft — toApiPayload', () => {
    test('serializes plan + cycle + bundle version IDs', () => {
        const d = buildDraft({ initialPlan: 'SPORT', initialCycle: 'YEARLY' });
        d.toggleSubscriptionBundle('bv-sport');

        const payload = d.toApiPayload();
        assert.equal(payload.plan, 'SPORT');
        assert.equal(payload.billingCycle, 'YEARLY');
        assert.deepEqual(payload.bundleVersionIds, ['bv-sport']);
    });

    test('without bundle selection bundleVersionIds is missing from the payload', () => {
        const d = buildDraft({ initialPlan: 'SPORT' });
        assert.equal(d.toApiPayload().bundleVersionIds, undefined);
    });

    test('serializes promoCode only when status is valid', () => {
        const d = buildDraft();
        d.setPromoCode('TEST20');
        // status idle → no promoCode
        assert.equal(d.toApiPayload().promoCode, undefined);

        d.setPromoState({ status: 'valid', preview: null, message: 'OK' });
        assert.equal(d.toApiPayload().promoCode, 'TEST20');
    });

    test('throws when plan is not set', () => {
        const d = buildDraft({ initialPlan: null });
        assert.throws(() => d.toApiPayload(), /plan is not set/);
    });
});

describe('useSubscriptionDraft — redundant (covered) bundles', () => {
    // Repro: plan STANDARD={features:[C]}-free; Y={C}, Z={C,D}. Y is fully
    // covered by plan ∪ Z → must be neither charged nor sent.
    const STANDARD = {
        id: 'STANDARD',
        name: 'Standard',
        tagline: '',
        monthlyNet: 10,
        yearlyNet: 100,
        popular: false,
        quotas: {},
        features: [],
    };
    const Y = {
        bundleKey: 'Y',
        label: 'Bundle Y',
        bundleVersionId: 'bv-y',
        monthlyNet: 4,
        yearlyNet: 40,
        planPrices: pricedBeside(['STANDARD'], 4, 40),
        description: '',
        features: ['C'],
        quotas: {},
        promo: null,
        compatiblePlanKeys: [],
    };
    const Z = {
        bundleKey: 'Z',
        label: 'Bundle Z',
        bundleVersionId: 'bv-z',
        monthlyNet: 7,
        yearlyNet: 70,
        planPrices: pricedBeside(['STANDARD'], 7, 70),
        description: '',
        features: ['C', 'D'],
        quotas: {},
        promo: null,
        compatiblePlanKeys: [],
    };

    function buildOverlapDraft() {
        return buildDraft({
            plans: [STANDARD],
            subscriptionBundles: [Y, Z],
            initialPlan: 'STANDARD',
        });
    }

    test('covered bundle does not flow into bundlesNet nor into the breakdown', () => {
        const d = buildOverlapDraft();
        d.toggleSubscriptionBundle('bv-y');
        d.toggleSubscriptionBundle('bv-z');
        // Only Z is charged (7), Y is covered by Z.
        assert.equal(d.pricing.value.bundlesNet, 7);
        assert.equal(d.pricing.value.subtotalNet, 17);
        const keys = d.pricing.value.breakdown.bundles.map((b) => b.key);
        assert.deepEqual(keys, ['subscription-bundle:bv-z']);
    });

    test('covered bundle is missing from toApiPayload().bundleVersionIds', () => {
        const d = buildOverlapDraft();
        d.toggleSubscriptionBundle('bv-y');
        d.toggleSubscriptionBundle('bv-z');
        assert.deepEqual(d.toApiPayload().bundleVersionIds, ['bv-z']);
    });

    test('deselecting the covering bundle charges the other one again', () => {
        const d = buildOverlapDraft();
        d.toggleSubscriptionBundle('bv-y');
        d.toggleSubscriptionBundle('bv-z');
        assert.equal(d.pricing.value.bundlesNet, 7);

        d.toggleSubscriptionBundle('bv-z');
        // Y stands alone → charged + sent again.
        assert.equal(d.pricing.value.bundlesNet, 4);
        assert.deepEqual(d.toApiPayload().bundleVersionIds, ['bv-y']);
    });

    // Mutual coverage: Y={C} and Z={C} cover each other. A
    // one-time filter would discard BOTH (under-charging + lost
    // entitlement for C). The iterative selection keeps exactly ONE.
    test('mutual coverage Y={C},Z={C} → exactly ONE bundle charged + sent', () => {
        const C_ONLY = {
            bundleKey: 'C2',
            label: 'Bundle C2',
            bundleVersionId: 'bv-z',
            monthlyNet: 7,
            yearlyNet: 70,
            planPrices: pricedBeside(['STANDARD'], 7, 70),
            description: '',
            features: ['C'],
            quotas: {},
            promo: null,
            compatiblePlanKeys: [],
        };
        const d = buildDraft({
            plans: [STANDARD],
            subscriptionBundles: [Y, C_ONLY],
            initialPlan: 'STANDARD',
        });
        d.toggleSubscriptionBundle('bv-y');
        d.toggleSubscriptionBundle('bv-z');

        // Exactly ONE bundle remains (not null) — deterministically bv-z
        // (bundleVersionId asc → bv-y checked first + discarded).
        const ids = d.toApiPayload().bundleVersionIds;
        assert.equal(ids.length, 1);
        assert.deepEqual(ids, ['bv-z']);
        assert.equal(d.pricing.value.bundlesNet, 7);
        assert.equal(d.pricing.value.breakdown.bundles.length, 1);
        // Feature C stays active (entitlement not lost).
        assert.equal(d.activeFeatures.value.has('C'), true);
    });
});

describe('useSubscriptionDraft — isDirty', () => {
    test('false with fresh state', () => {
        const d = buildDraft();
        assert.equal(d.isDirty.value, false);
    });

    test('true as soon as a bundle is added', () => {
        const d = buildDraft();
        d.toggleSubscriptionBundle('bv-sport');
        assert.equal(d.isDirty.value, true);
    });
});
