// The discount lines of an offer: as the platform writes them, one for each
// thing they are on, and as one line over all of them, which contracts and
// offers written by an earlier version hold.

import { sumToCents } from '@saasicat/core';

import { line } from './charge-journal.js';
import {
    PLAN_VERSION,
    START10,
    buildOfferService,
    fakeBundleRepo,
    fakePlanRepo,
    fakePromoCodes,
    fakePromotionRepo,
    promotion,
} from './checkout-catalogue.js';
import { ADD_ONS } from './covered-add-ons.js';

/** DMS at 15 a month and 150 a year, Calendar at 10 and 100. */
export const DMS = { ...ADD_ONS.dms, yearlyNet: '150.00' };
export const CALENDAR = { ...ADD_ONS.calendar, yearlyNet: '100.00' };

/** Three months of the plan at `price`. */
export const planAt = (price, fields = {}) =>
    promotion({
        id: 'autumn',
        type: 'intro',
        value: { price, months: 3 },
        i18n: { de: { badge: 'Herbst' } },
        ...fields,
    });

/** Three months of the add-ons `keys` for nothing. */
export const freeAddOns = (keys, fields = {}) =>
    promotion({
        id: 'free',
        type: 'freeMonths',
        value: 3,
        targetType: 'BUNDLE',
        appliesTo: keys,
        i18n: { de: { badge: '3 Monate gratis' } },
        ...fields,
    });

/** Ten per cent off the plan for its first two billing periods. */
export const TEN_PERCENT = {
    ...START10,
    discount: { ...START10.discount, durationType: 'BILLING_CYCLES', durationValue: 2 },
};

/** The offer service over STANDARD at `plan` a month and the add-ons given. */
export function offersOf({
    plan = 49,
    addOns = [],
    promotions = [],
    code = TEN_PERCENT,
    ...overrides
}) {
    const version = { ...PLAN_VERSION, monthlyNet: plan.toFixed(2) };
    return buildOfferService({
        plans: fakePlanRepo({ versions: [version] }),
        bundles: fakeBundleRepo(addOns),
        promotions: fakePromotionRepo(promotions),
        promoCodes: fakePromoCodes([code]),
        ...overrides,
    });
}

/** What an offer of STANDARD with every one of `addOns` is made of. */
export const selecting = ({ addOns = [], withCode = false, billingCycle = 'monthly' }) => ({
    planKey: 'STANDARD',
    billingCycle,
    bundleVersionIds: addOns.map(({ id }) => id),
    promoCode: withCode ? START10.code : null,
});

/** The lines of that offer, as a contract records them. */
export async function offeredLines(given) {
    const { lineItems } = await offersOf(given).service.create(selecting(given));
    return lineItems.map((item) => ({
        ...line(item.kind, item.sourceKey, item.priceNet),
        ...item,
    }));
}

/**
 * `lines` with their discounts in one line, the plan's promotion first, under
 * the code or the first promotion and the badges of them all.
 */
export function asOneLine(lines) {
    const discounts = lines.filter(({ kind }) => kind === 'discount');
    if (discounts.length === 0) return lines;
    const promotions = discounts.flatMap(({ metadata }) => metadata.promotionSnapshots);
    const code = discounts[0].metadata.promoCodeSnapshot;
    const priceNet = sumToCents(...discounts.map((one) => one.priceNet));
    return [
        ...lines.filter(({ kind }) => kind !== 'discount'),
        {
            ...discounts[0],
            sourceKey: code?.code ?? promotions[0].id,
            titleSnapshot: [...new Set(promotions.map(({ label }) => label))].join(', '),
            priceNet,
            priceGross: sumToCents(...discounts.map((one) => one.priceGross)),
            metadata: {
                ...discounts[0].metadata,
                discountNet: -priceNet,
                promotionSnapshots: promotions,
            },
        },
    ];
}
