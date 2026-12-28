import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
    missingRequiresFor,
    resolveBundleAvailability,
    selectChargeableBundles,
} from '@saasicat/core';

import {
    PublicCatalogController,
    SubscriptionBundlePreviewService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { PublicMarketingCatalogService } from '../dist/catalog/index.js';
import { CheckoutOfferPricing } from '../dist/checkout-offer/index.js';
import {
    FakeBundleRepository,
    FakeMarketingProjectionRepository,
    FakePlanRepository,
    FakeSubscriptionBundleRepository,
} from '../dist/testing/index.js';
import {
    catalogueWhere,
    discoveryWhere,
    planCatalogWhere,
} from './helpers/features-of-the-code.js';

// A prospect picks a plan and add-ons on the public catalogue and is shown what
// they cost. What it is shown is what a booking of the same choice writes into
// its contract: the checkout offer a sign-up concludes, and the booking a tenant
// already on that plan makes. Neither the catalogue nor these tests decide the
// price; they ask the one rule (`resolveBundlePriceNet`) and the one promotion
// choice (`promotionOnPrice`) each, and the tests hold the answers together.
//
// The combinations come from the catalogue itself, never from a list kept
// here, so an add-on, a plan or an override added to the fixture is checked
// without anybody adding a case for it.

const ASOF = new Date('2026-06-01T00:00:00Z');
const LOCALE = 'de';
const VAT = 19;

/** One rhythm, in the spelling each side of the comparison uses. */
const RHYTHMS = [
    {
        price: 'monthlyNet',
        discounted: 'discountedMonthlyNet',
        offer: 'monthly',
        booking: 'MONTHLY',
    },
    {
        price: 'yearlyNet',
        discounted: 'discountedYearlyNet',
        offer: 'yearly',
        booking: 'YEARLY',
    },
];

let planRepo;
let bundleRepo;
let marketingRepo;
let promotions;
/** What the features need, what the code replaces, and what has no code yet: nothing, unless a test says so. */
let catalogEntries;
let discovery;
let planned;
/** Whether the installation wires a plan catalogue, which says what has no code yet. */
let wiresAPlanCatalogue;

beforeEach(async () => {
    planRepo = new FakePlanRepository();
    bundleRepo = new FakeBundleRepository();
    marketingRepo = new FakeMarketingProjectionRepository();
    promotions = [];
    catalogEntries = null;
    discovery = null;
    planned = [];
    wiresAPlanCatalogue = true;

    // The catalogue lists plans by priority, highest first.
    await sellPlan({ planKey: 'BASIC', priority: 3, monthlyNet: '49.00', yearlyNet: '490.00' });
    await sellPlan({ planKey: 'PRO', priority: 2, monthlyNet: '99.00', yearlyNet: '990.00' });
    await sellPlan({ planKey: 'MONTHLY_ONLY', priority: 1, monthlyNet: '19.00', yearlyNet: null });
    // On sale, but not marketed: no prospect can choose it.
    await sellPlan({ planKey: 'LEGACY', marketed: false, monthlyNet: '9.00', yearlyNet: '90.00' });

    // #525: 10.00 net, and 15.00 net for BASIC.
    await sellAddOn({
        key: 'STORAGE',
        monthlyNet: '10.00',
        yearlyNet: '100.00',
        pricingOverrides: [{ planId: 'BASIC', monthlyNet: '15.00', yearlyNet: '150.00' }],
    });
    // Priced for one plan only, which `SC-BUN-019` allows.
    await sellAddOn({
        key: 'ONLY_PRO',
        monthlyNet: null,
        yearlyNet: null,
        pricingOverrides: [{ planId: 'PRO', monthlyNet: '3.00', yearlyNet: '30.00' }],
    });
    // An override that takes a rhythm away from one plan.
    await sellAddOn({
        key: 'NO_YEAR_ON_BASIC',
        monthlyNet: '5.00',
        yearlyNet: '50.00',
        pricingOverrides: [{ planId: 'BASIC', yearlyNet: null }],
    });
    // Restricted to a plan the catalogue offers and one it does not.
    await sellAddOn({
        key: 'RESTRICTED',
        monthlyNet: '7.00',
        yearlyNet: '70.00',
        compatibility: { planIds: ['PRO', 'LEGACY'] },
    });

    promotions.push(
        bundlePromotion({ id: 'storage-20', appliesTo: ['STORAGE'], type: 'percent', value: 20 }),
        bundlePromotion({ id: 'only-pro-1', appliesTo: ['ONLY_PRO'], type: 'amount', value: 1 }),
    );
});

async function sellPlan({
    planKey,
    priority = 0,
    monthlyNet,
    yearlyNet,
    marketed = true,
    features = ['CORE'],
}) {
    await planRepo.create({ planKey, label: planKey });
    const versionId = `pv-${planKey}`;
    // What a version on sale needs for pricing; the rest of the row is read by nothing here.
    planRepo.seedVersion({
        id: versionId,
        planId: planKey,
        version: 1,
        publishedAt: '2026-01-01T00:00:00Z',
        supersededAt: null,
        validFrom: '2026-01-01',
        validUntil: null,
        features,
        quotas: {},
        monthlyNet,
        yearlyNet,
        marketed,
    });
    if (!marketed) return;
    await marketingRepo.create({
        targetType: 'PLAN',
        targetVersionId: versionId,
        locale: LOCALE,
        displayLabel: planKey,
        description: '',
        priority,
    });
}

async function sellAddOn({
    key,
    monthlyNet,
    yearlyNet,
    pricingOverrides = [],
    compatibility,
    features = [`${key}_FEATURE`],
}) {
    const bundle = await bundleRepo.create({ bundleKey: key, label: key });
    const draft = await bundleRepo.createDraft({
        bundleId: bundle.id,
        features,
        monthlyNet,
        yearlyNet,
        pricingOverrides,
        compatibility: compatibility ?? {},
        marketed: true,
    });
    return bundleRepo.publishDraft(draft.id, {
        publishedByUserId: null,
        publishedChanges: [],
        nonRegressive: true,
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validUntil: null,
    });
}

function bundlePromotion({ id, appliesTo, type, value }) {
    return {
        id,
        internalLabel: id,
        type,
        value,
        appliesTo,
        targetType: 'BUNDLE',
        billingCycle: 'both',
        validFrom: '2026-01-01',
        validTo: '2099-12-31',
        priority: 1,
        onlyLocales: null,
        requiresCoupon: false,
        codes: [],
        color: '#000000',
        i18n: { [LOCALE]: { badge: id } },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
    };
}

/** The plan catalogue of the installation, which its page and its offers read alike. */
const planCatalogs = () =>
    wiresAPlanCatalogue ? givenPlanCatalogSource(planCatalogWhere(planned)) : null;

function catalogue() {
    return new PublicMarketingCatalogService(
        planRepo,
        marketingRepo,
        { list: async () => promotions },
        catalogEntries,
        bundleRepo,
        null,
        null,
        discovery,
        planCatalogs(),
    ).getCatalog(LOCALE, 'EUR', VAT, ASOF);
}

function offerPricing() {
    return new CheckoutOfferPricing(
        { vatRate: VAT, currency: 'EUR' },
        planRepo,
        bundleRepo,
        { list: async () => promotions },
        null,
        null,
        catalogEntries,
        discovery,
        planCatalogs(),
    );
}

function bookingPreview() {
    return new SubscriptionBundlePreviewService(new FakeSubscriptionBundleRepository(), bundleRepo);
}

/** What a sign-up choosing this add-on beside this plan concludes: its list price, and what is charged. */
async function offerFor(bundle, planKey, rhythm) {
    const priced = await offerPricing().price(
        {
            planKey,
            billingCycle: rhythm.offer,
            bundleVersionIds: [bundle.bundleVersionId],
            promoCode: null,
            locale: LOCALE,
        },
        ASOF,
    );
    const line = priced.lineItems.find((item) => item.sourceKey === bundle.bundleKey);
    const promotion = priced.promotionSnapshots.find((snapshot) =>
        snapshot.appliesTo.includes(bundle.bundleKey),
    );
    return {
        listNet: line.priceNet,
        discountedNet: promotion ? toCents(line.priceNet - promotion.resolvedAmountNet) : null,
    };
}

/** What a tenant already on this plan is quoted for booking the add-on. */
function bookingFor(bundle, planKey, rhythm) {
    return bookingPreview().previewAdd(
        {
            subscriptionId: 'sub-a',
            currentPlanKey: planKey,
            planFeatures: [],
            billingCycle: rhythm.booking,
            status: 'ACTIVE',
            startedAt: new Date('2026-01-01T00:00:00Z'),
            currentPeriodStart: new Date('2026-05-01T00:00:00Z'),
            currentPeriodEnd: new Date('2026-07-01T00:00:00Z'),
            parentEndsAt: null,
            planCalendar: { timeZone: 'UTC', anchorDay: null },
            plansAhead: [],
        },
        { bundleVersionId: bundle.bundleVersionId },
        ASOF,
    );
}

function toCents(amount) {
    return Math.round(amount * 100) / 100;
}

/** Every add-on × plan × rhythm the catalogue names a price for. */
function pricedCombinations(cat) {
    return cat.bundles.flatMap((bundle) =>
        bundle.planPrices.flatMap((planPrice) =>
            RHYTHMS.filter((rhythm) => planPrice[rhythm.price] !== null).map((rhythm) => ({
                bundle,
                planPrice,
                rhythm,
            })),
        ),
    );
}

/** Every add-on × plan × rhythm a prospect could choose that the catalogue names no price for. */
function unpricedCombinations(cat) {
    return cat.bundles.flatMap((bundle) =>
        cat.plans.flatMap((plan) =>
            RHYTHMS.filter((rhythm) => plan[rhythm.price] !== null)
                .filter((rhythm) => {
                    const planPrice = bundle.planPrices.find((p) => p.planKey === plan.planKey);
                    return !planPrice || planPrice[rhythm.price] === null;
                })
                .map((rhythm) => ({ bundle, planKey: plan.planKey, rhythm })),
        ),
    );
}

const named = ({ bundle, planKey, planPrice, rhythm }) =>
    `${bundle.bundleKey} on ${planKey ?? planPrice.planKey}, ${rhythm.offer}`;

// @requirement SC-MKT-030 — The public catalogue names an add-on's price per plan, as its contract takes it
// @requirement SC-BUN-006 — The price an add-on is advertised at is the price it is booked at
describe('every price the public catalogue names for an add-on', () => {
    test('is the list price a sign-up concluding that choice puts into its contract', async () => {
        const combinations = pricedCombinations(await catalogue());
        // STORAGE 5, ONLY_PRO 2, NO_YEAR_ON_BASIC 4, RESTRICTED 2: an entry the
        // catalogue drops would otherwise pass unnoticed.
        assert.equal(combinations.length, 13);
        for (const combination of combinations) {
            const { bundle, planPrice, rhythm } = combination;
            const offer = await offerFor(bundle, planPrice.planKey, rhythm);
            assert.equal(planPrice[rhythm.price], offer.listNet, named(combination));
        }
    });

    test('is, after its promotion, what that sign-up is charged', async () => {
        for (const combination of pricedCombinations(await catalogue())) {
            const { bundle, planPrice, rhythm } = combination;
            const offer = await offerFor(bundle, planPrice.planKey, rhythm);
            assert.equal(planPrice[rhythm.discounted], offer.discountedNet, named(combination));
        }
    });

    test('is what a tenant on that plan is quoted for booking it', async () => {
        for (const combination of pricedCombinations(await catalogue())) {
            const { bundle, planPrice, rhythm } = combination;
            const preview = await bookingFor(bundle, planPrice.planKey, rhythm);
            assert.deepEqual(preview.blockers, [], named(combination));
            assert.equal(planPrice[rhythm.price], preview.nextPeriodPriceNet, named(combination));
        }
    });

    test('is missing exactly where a sign-up and a booking are both refused', async () => {
        const combinations = unpricedCombinations(await catalogue());
        assert.ok(combinations.length > 0, 'the fixture offers no unpriced combination');
        for (const combination of combinations) {
            const { bundle, planKey, rhythm } = combination;
            await assert.rejects(
                offerFor(bundle, planKey, rhythm),
                (error) => error.status === 422,
                named(combination),
            );
            const preview = await bookingFor(bundle, planKey, rhythm);
            assert.notDeepEqual(preview.blockers, [], named(combination));
        }
    });
});

// @requirement SC-MKT-030 — The public catalogue names an add-on's price per plan, as its contract takes it
describe('what the catalogue names, case by case', () => {
    const addOn = async (key) => (await catalogue()).bundles.find((b) => b.bundleKey === key);
    const forPlan = (bundle, planKey) => bundle.planPrices.find((p) => p.planKey === planKey);

    test('an add-on priced for one plan names that price for it, and the base price beside it', async () => {
        const storage = await addOn('STORAGE');
        assert.deepEqual(forPlan(storage, 'BASIC'), {
            planKey: 'BASIC',
            monthlyNet: 15,
            yearlyNet: 150,
            discountedMonthlyNet: 12,
            discountedYearlyNet: 120,
        });
        assert.equal(forPlan(storage, 'PRO').monthlyNet, 10);
        // An application reading only the base price keeps reading it.
        assert.equal(storage.monthlyNet, 10);
        assert.equal(storage.yearlyNet, 100);
    });

    test('names the plans in the order the catalogue lists them', async () => {
        const storage = await addOn('STORAGE');
        const plans = (await catalogue()).plans.map((plan) => plan.planKey);
        assert.deepEqual(plans, ['BASIC', 'PRO', 'MONTHLY_ONLY']);
        assert.deepEqual(
            storage.planPrices.map((p) => p.planKey),
            plans,
        );
    });

    test('an add-on with no base price is still offered, for the plan that prices it', async () => {
        const onlyPro = await addOn('ONLY_PRO');
        assert.ok(onlyPro, 'the add-on vanished from the catalogue');
        assert.deepEqual(onlyPro.planPrices, [
            {
                planKey: 'PRO',
                monthlyNet: 3,
                yearlyNet: 30,
                discountedMonthlyNet: 2,
                discountedYearlyNet: 29,
            },
        ]);
        // Its promotion lowers a plan's price, so the card carries the badge.
        assert.equal(onlyPro.promo?.badge, 'only-pro-1');
        // There is no base price to lower.
        assert.equal(onlyPro.promo.discountedMonthlyNet, null);
    });

    test('an override that takes a rhythm away says so with null, never with 0', async () => {
        const noYear = await addOn('NO_YEAR_ON_BASIC');
        assert.deepEqual(forPlan(noYear, 'BASIC'), {
            planKey: 'BASIC',
            monthlyNet: 5,
            yearlyNet: null,
            discountedMonthlyNet: null,
            discountedYearlyNet: null,
        });
    });

    test('a plan not sold in a rhythm has no add-on price in it', async () => {
        const storage = await addOn('STORAGE');
        assert.equal(forPlan(storage, 'MONTHLY_ONLY').monthlyNet, 10);
        assert.equal(forPlan(storage, 'MONTHLY_ONLY').yearlyNet, null);
    });

    test('a restricted add-on names only the marketed plans it may be booked with', async () => {
        const restricted = await addOn('RESTRICTED');
        assert.deepEqual(
            restricted.planPrices.map((p) => p.planKey),
            ['PRO'],
        );
        assert.deepEqual(restricted.compatiblePlanKeys, ['PRO', 'LEGACY']);
    });
});

// A sign-up page marks an add-on as unavailable by what the catalogue says the
// add-on lacks, less what the plan and the add-ons chosen beside it hold
// (`resolveBundleAvailability`). The offer judges the same choice on the server.
// @requirement SC-MKT-040 — The public catalogue names a feature as it is granted today
// @requirement SC-MKT-039 — An offer whose selection is not granted what it needs is refused
describe('an add-on the catalogue marks as lacking a feature, and the offer of it', () => {
    const net = { monthlyNet: '10.00', yearlyNet: '100.00' };
    const MONTHLY = RHYTHMS[0];

    beforeEach(() => {
        // NEW replaces OLD, C replaces B replaces A, LEFT and RIGHT replace WHOLE,
        // of which RIGHT has no code yet.
        discovery = discoveryWhere({
            NEW: 'OLD',
            B: 'A',
            C: 'B',
            LEFT: 'WHOLE',
            RIGHT: 'WHOLE',
        });
        planned = ['P', 'RIGHT'];
        catalogEntries = catalogueWhere(
            {
                NEEDS_NEW: ['NEW'],
                NEEDS_OLD: ['OLD'],
                NEEDS_C: ['C'],
                NEEDS_WHOLE: ['WHOLE'],
                NEEDS_LEFT: ['LEFT'],
                NEEDS_P: ['P'],
                BRINGS_OLD_AND_NEEDS_NEW: ['NEW'],
                NEW: ['X'],
                // The entry of a feature whose code is gone keeps its needs.
                OLD: ['GONE'],
            },
            planned,
        );
    });

    /** The refusal of an offer of `chosen` beside `planKey` a month, or null where it is made. */
    async function refusalOf(planKey, chosen) {
        try {
            await offerPricing().price(
                {
                    planKey,
                    billingCycle: 'monthly',
                    bundleVersionIds: chosen.map((bundle) => bundle.bundleVersionId),
                    promoCode: null,
                    locale: LOCALE,
                },
                ASOF,
            );
            return null;
        } catch (error) {
            return error.getResponse();
        }
    }

    /** What the page shows for `bundle` beside `plan` and the others `chosen`. */
    function shownBeside(bundle, plan, chosen = []) {
        const held = new Set(plan.features);
        for (const other of chosen) {
            if (other !== bundle) other.features.forEach((feature) => held.add(feature));
        }
        return {
            state: resolveBundleAvailability(bundle, held),
            lacks: missingRequiresFor(bundle, held),
        };
    }

    /** Plans complete in themselves, and add-ons that need what some of them hold. */
    async function sellPlansAndWhatNeedsThem() {
        // Each plan holds what its own features need.
        await sellPlan({ planKey: 'HOLDS_OLD', features: ['OLD', 'X'], ...net });
        await sellPlan({ planKey: 'HOLDS_NEW', features: ['NEW', 'X'], ...net });
        await sellPlan({ planKey: 'HOLDS_A', features: ['A'], ...net });
        await sellPlan({ planKey: 'HOLDS_WHOLE', features: ['WHOLE'], ...net });
        // Each add-on brings a feature nothing else does, so none is held whole.
        for (const [key, ...beside] of [
            ['NEEDS_NEW'],
            ['NEEDS_OLD'],
            ['NEEDS_C'],
            ['NEEDS_WHOLE'],
            ['NEEDS_LEFT'],
            ['BRINGS_OLD', 'OLD'],
            ['BRINGS_B', 'B'],
            ['BRINGS_X', 'X'],
            ['BRINGS_OLD_AND_NEEDS_NEW', 'OLD'],
        ]) {
            await sellAddOn({ key, features: [key, ...beside], ...net });
        }
    }

    test('agree for every plan with every add-on, alone and beside another', async () => {
        await sellPlansAndWhatNeedsThem();
        const cat = await catalogue();
        const seen = { offered: 0, refused: 0 };
        for (const plan of cat.plans) {
            const beside = cat.bundles.filter(
                (bundle) =>
                    bundle.planPrices.find((p) => p.planKey === plan.planKey)?.[MONTHLY.price] !=
                    null,
            );
            const choices = beside.flatMap((one, at) => [
                [one],
                ...beside.slice(at + 1).map((other) => [one, other]),
            ]);
            for (const chosen of choices) {
                const what = `${chosen.map((b) => b.bundleKey).join(' and ')} on ${plan.planKey}`;
                const shown = chosen.map((bundle) => shownBeside(bundle, plan, chosen));
                const lacks = [...new Set(shown.flatMap((one) => one.lacks))].sort();
                const refusal = await refusalOf(plan.planKey, chosen);

                assert.ok(!shown.some((one) => one.state === 'covered'), `premise: ${what}`);
                assert.equal(
                    shown.some((one) => one.state === 'missing-requires'),
                    refusal !== null,
                    what,
                );
                assert.deepEqual(refusal?.missingRequires ?? [], lacks, what);
                seen[refusal ? 'refused' : 'offered'] += 1;
            }
        }
        assert.ok(seen.offered > 50 && seen.refused > 50, JSON.stringify(seen));
    });

    // A sign-up page may take its plans from `/billing/plans` and its add-ons
    // from the marketing catalogue, so what is said of one holds for the other.
    test('read alike in the marketing catalogue and in /billing/plans and /billing/bundles', async () => {
        await sellPlansAndWhatNeedsThem();
        await sellPlan({ planKey: 'NAMES_P', features: ['P'], ...net });
        await sellAddOn({ key: 'NAMES_AND_NEEDS_P', features: ['NEEDS_P', 'P'], ...net });
        const sold = (
            await Promise.all(
                (await planRepo.list({})).map((plan) => planRepo.listVersions(plan.planKey)),
            )
        ).flat();
        const billing = new PublicCatalogController(
            givenPlanCatalogSource(
                planCatalogWhere(
                    planned,
                    sold.map((version) => ({ ...version, id: version.planId })),
                ),
            ),
            {},
            null,
            bundleRepo,
            catalogEntries,
            null,
            null,
            discovery,
        );
        const namedBy = (key, rows) =>
            Object.fromEntries(
                rows.map((row) => [row[key], [row.features, row.requiresFeatures ?? []]]),
            );
        const cat = await catalogue();

        const plans = namedBy('id', await billing.listPlans());
        assert.deepEqual(plans, namedBy('planKey', cat.plans));
        assert.deepEqual(plans.HOLDS_WHOLE, [['WHOLE', 'LEFT'], []], 'premise: a split in part');
        const addOns = namedBy('bundleKey', await billing.listBundles());
        assert.deepEqual(addOns, namedBy('bundleKey', cat.bundles));
        assert.deepEqual(addOns.NAMES_AND_NEEDS_P, [['NEEDS_P', 'P'], ['P']]);
    });

    // NEW replaces OLD: with code, a plan that holds OLD brings it, and the
    // add-on that needs it can be booked beside the plan.
    for (const [who, { byCatalogue, byEntry, wired = true }, state] of [
        ['the plan catalogue alone', { byCatalogue: true }, 'missing-requires'],
        ['the operator’s entry alone', { byEntry: true }, 'bookable'],
        ['both', { byCatalogue: true, byEntry: true }, 'missing-requires'],
        ['nobody', {}, 'bookable'],
        [
            'the entry, with no plan catalogue wired',
            { byEntry: true, wired: false },
            'missing-requires',
        ],
        ['nobody, with no plan catalogue wired', { wired: false }, 'bookable'],
    ]) {
        test(`agree where the successor is marked as planned only by ${who}: ${state}`, async () => {
            planned = byCatalogue ? ['NEW'] : [];
            wiresAPlanCatalogue = wired;
            catalogEntries = catalogueWhere({ SIGN: ['NEW'] }, byEntry ? ['NEW'] : []);
            await sellPlan({ planKey: 'HOLDS_OLD', features: ['OLD'], ...net });
            await sellAddOn({ key: 'SIGNING', features: ['SIGN'], ...net });
            await sellAddOn({ key: 'RENAMED', features: ['NEW'], ...net });
            const cat = await catalogue();
            const plan = cat.plans.find((one) => one.planKey === 'HOLDS_OLD');
            const [signing, renamed] = ['SIGNING', 'RENAMED'].map((key) =>
                cat.bundles.find((one) => one.bundleKey === key),
            );

            assert.equal(shownBeside(signing, plan).state, state);
            const refusal = await refusalOf('HOLDS_OLD', [signing]);
            assert.deepEqual(refusal?.missingRequires ?? [], shownBeside(signing, plan).lacks);
            assert.equal(refusal !== null, state === 'missing-requires');

            // Built, it is what the plan holds already; the two agree on that too.
            const covered = state === 'bookable';
            assert.equal(shownBeside(renamed, plan).state === 'covered', covered);
            assert.equal(
                (await refusalOf('HOLDS_OLD', [renamed]))?.code === 'BUNDLE_ALREADY_COVERED',
                covered,
            );
        });
    }

    test('differ where the plan itself lacks something: no offer of it is made', async () => {
        await sellPlan({ planKey: 'INCOMPLETE', features: ['OLD'], ...net });
        const cat = await catalogue();
        const plan = cat.plans.find((one) => one.planKey === 'INCOMPLETE');
        const storage = cat.bundles.find((one) => one.bundleKey === 'STORAGE');

        assert.equal(shownBeside(storage, plan).state, 'bookable');
        for (const chosen of [[], [storage]]) {
            const refusal = await refusalOf('INCOMPLETE', chosen);
            assert.equal(refusal.code, 'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED');
            assert.deepEqual(refusal.missingRequires, ['X']);
        }
    });

    test('an add-on the plan holds whole is included on the page, and refused as covered', async () => {
        await sellPlan({ planKey: 'HOLDS_OLD', features: ['OLD', 'X'], ...net });
        await sellAddOn({ key: 'ONLY_OLD', features: ['OLD'], ...net });
        const cat = await catalogue();
        const plan = cat.plans.find((one) => one.planKey === 'HOLDS_OLD');
        const included = cat.bundles.find((one) => one.bundleKey === 'ONLY_OLD');

        assert.equal(shownBeside(included, plan).state, 'covered');
        const refusal = await refusalOf('HOLDS_OLD', [included]);
        assert.equal(refusal.code, 'BUNDLE_ALREADY_COVERED');
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('an add-on the plan holds under another name is included on the page, and refused as covered', async () => {
        const withNeeds = { OLD: ['OLD', 'X'], NEW: ['NEW', 'X'] };
        for (const [onPlan, onAddOn] of [
            ['OLD', 'NEW'],
            ['NEW', 'OLD'],
        ]) {
            const planKey = `NAMES_${onPlan}`;
            const key = `BRINGS_${onAddOn}`;
            await sellPlan({ planKey, features: withNeeds[onPlan], ...net });
            await sellAddOn({ key, features: [onAddOn], ...net });
            const cat = await catalogue();
            const plan = cat.plans.find((one) => one.planKey === planKey);
            const included = cat.bundles.find((one) => one.bundleKey === key);

            assert.equal(shownBeside(included, plan).state, 'covered', key);
            assert.equal((await refusalOf(planKey, [included])).code, 'BUNDLE_ALREADY_COVERED');
        }
    });

    // @requirement SC-BUN-102 — What an add-on duplicates is weighed by the names features go by today
    test('of two add-ons that bring one feature under two names, the page and the offer keep the same one', async () => {
        await sellPlan({ planKey: 'WITH_X', features: ['X'], ...net });
        await sellAddOn({ key: 'BRINGS_OLD', features: ['OLD'], ...net });
        await sellAddOn({ key: 'BRINGS_NEW', features: ['NEW'], ...net });
        const cat = await catalogue();
        const plan = cat.plans.find((one) => one.planKey === 'WITH_X');
        const both = cat.bundles.filter(({ bundleKey }) => bundleKey.startsWith('BRINGS_'));

        const [charged, ...more] = selectChargeableBundles(plan.features, both);
        assert.deepEqual([both.length, more], [2, []]);
        const leftOut = both.find((one) => one !== charged);
        for (const chosen of [both, both.toReversed()]) {
            const refusal = await refusalOf('WITH_X', chosen);
            assert.equal(refusal.code, 'BUNDLE_ALREADY_COVERED');
            assert.equal(refusal.params.bundleName, leftOut.label);
        }
        assert.equal(await refusalOf('WITH_X', [charged]), null);
    });

    test('differ over a feature a plan names as planned only: the offer alone refuses', async () => {
        await sellPlan({ planKey: 'NAMES_P', features: ['P'], ...net });
        await sellAddOn({ key: 'NEEDS_P', features: ['NEEDS_P'], ...net });
        const cat = await catalogue();
        const plan = cat.plans.find((one) => one.planKey === 'NAMES_P');
        const needsP = cat.bundles.find((one) => one.bundleKey === 'NEEDS_P');

        assert.deepEqual(plan.features, ['P']);
        assert.deepEqual(needsP.requiresFeatures, ['P']);
        assert.equal(shownBeside(needsP, plan).state, 'bookable');
        const refusal = await refusalOf('NAMES_P', [needsP]);
        assert.equal(refusal.code, 'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED');
        assert.deepEqual(refusal.missingRequires, ['P']);
    });

    test('differ over a feature an add-on names as planned only: the offer alone refuses', async () => {
        await sellAddOn({ key: 'NAMES_P', features: ['NAMES_P', 'P'], ...net });
        await sellAddOn({ key: 'NEEDS_P', features: ['NEEDS_P'], ...net });
        const cat = await catalogue();
        const plan = cat.plans.find((one) => one.planKey === 'BASIC');
        const namesP = cat.bundles.find((one) => one.bundleKey === 'NAMES_P');
        const needsP = cat.bundles.find((one) => one.bundleKey === 'NEEDS_P');

        assert.equal(shownBeside(needsP, plan).state, 'missing-requires');
        assert.equal(shownBeside(needsP, plan, [namesP]).state, 'bookable');
        const refusal = await refusalOf('BASIC', [namesP, needsP]);
        assert.equal(refusal.code, 'CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED');
        assert.deepEqual(refusal.missingRequires, ['P']);
    });
});
