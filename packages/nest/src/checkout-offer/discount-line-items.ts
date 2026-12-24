import type {
    CheckoutOfferLineItem,
    CheckoutOfferPriceBreakdown,
    CheckoutOfferPromoCodeSnapshot,
    CheckoutOfferPromotionSnapshot,
} from '@saasicat/core';

import { addOnDiscountKeyOf, addOnOfPromotion } from '../billing/promotion-target.js';
import { grossSharesOf } from '../subscription-contract/contract-line-item-money.js';
import { discountTitle, takesSomething } from '../subscription-contract/generated-line-titles.js';
import { sumToCents } from '@saasicat/core';

type LineWithoutGross = Omit<CheckoutOfferLineItem, 'priceGross'>;

export interface AppendImplicitDiscountLineItemInput {
    billingCycle: 'monthly' | 'yearly';
    priceBreakdown: CheckoutOfferPriceBreakdown;
    lineItems: readonly CheckoutOfferLineItem[];
    promotionSnapshots?: readonly CheckoutOfferPromotionSnapshot[];
    promoCodeSnapshot?: CheckoutOfferPromoCodeSnapshot | null;
}

/**
 * The lines an offer is concluded with: its own lines, the discount its
 * breakdown implies as a line for each thing it is on, and every line's gross as
 * its share of the tax on the total — so the lines add up to `effectiveNet` and
 * `effectiveGross` to the cent.
 */
export function appendImplicitDiscountLineItem(
    input: AppendImplicitDiscountLineItemInput,
): CheckoutOfferLineItem[] {
    return withGrossShares(linesWithDiscount(input), input.priceBreakdown.vatRate);
}

function linesWithDiscount(input: AppendImplicitDiscountLineItemInput): LineWithoutGross[] {
    const lineItems = input.lineItems.map((item) => cloneCheckoutOfferLineItem(item));
    const discountNet = sumToCents(
        input.priceBreakdown.regularNet,
        -input.priceBreakdown.effectiveNet,
    );
    if (lineItems.some((item) => item.kind === 'discount' && !isGeneratedDiscount(item))) {
        return lineItems;
    }

    const lineItemsWithoutGeneratedDiscount = lineItems.filter(
        (item) => !isGeneratedDiscount(item),
    );
    if (discountNet <= 0) {
        return lineItemsWithoutGeneratedDiscount;
    }

    return [
        ...lineItemsWithoutGeneratedDiscount,
        ...generatedDiscountLines(input, lineItemsWithoutGeneratedDiscount, discountNet),
    ];
}

/**
 * `discountNet` by what it comes off: the plan's promotion and the code, which
 * is measured against the plan alone (`SC-PROMO-029`), and then the promotion on
 * each add-on of `lines`, no more than that add-on costs. What no add-on
 * explains is the plan's, so the lines come to `discountNet` whatever the offer
 * says of it.
 */
function generatedDiscountLines(
    input: AppendImplicitDiscountLineItemInput,
    lines: readonly LineWithoutGross[],
    discountNet: number,
): LineWithoutGross[] {
    const promotionsOn = (addOnKey: string | null) =>
        (input.promotionSnapshots ?? []).filter(
            (promotion) => addOnOfPromotion(promotion, lines) === addOnKey,
        );
    let left = discountNet;
    const onAddOns = lines.flatMap((line) => {
        if (line.kind !== 'bundle') return [];
        const promotionSnapshots = promotionsOn(line.sourceKey);
        const promised = sumToCents(...promotionSnapshots.map((one) => one.resolvedAmountNet));
        const takenOff = Math.min(promised, line.priceNet, left);
        if (takenOff <= 0) return [];
        left = sumToCents(left, -takenOff);
        const { billingCycle } = input;
        return [generatedDiscountLine({ billingCycle, promotionSnapshots }, takenOff, line)];
    });
    if (left <= 0) return onAddOns;
    const onPlan = { ...input, promotionSnapshots: promotionsOn(null) };
    return [generatedDiscountLine(onPlan, left), ...onAddOns];
}

export function cloneCheckoutOfferLineItem(item: CheckoutOfferLineItem): CheckoutOfferLineItem {
    return {
        ...item,
        featuresSnapshot: [...(item.featuresSnapshot ?? [])],
        quotaEffectsSnapshot: { ...item.quotaEffectsSnapshot },
        metadata: cloneRecord(item.metadata),
    };
}

function withGrossShares(lines: LineWithoutGross[], vatRate: number): CheckoutOfferLineItem[] {
    const shares = grossSharesOf(lines, vatRate);
    return lines.map((line, index) => {
        const priceGross = shares[index] as number;
        if (!isGeneratedDiscount(line)) return { ...line, priceGross };
        return { ...line, priceGross, metadata: { ...line.metadata, discountGross: -priceGross } };
    });
}

/**
 * The discount line a promo code or a promotion becomes, marked as generated
 * and carrying the snapshots it was built from — which say how long the
 * discount runs. One form, whether an offer or a contract freeze writes it. It
 * is on the plan, or on the add-on of the line `addOn`.
 */
export function generatedDiscountLine(
    input: Pick<
        AppendImplicitDiscountLineItemInput,
        'billingCycle' | 'promotionSnapshots' | 'promoCodeSnapshot'
    >,
    discountNet: number,
    addOn: Pick<CheckoutOfferLineItem, 'sourceKey' | 'titleSnapshot'> | null = null,
): Omit<CheckoutOfferLineItem, 'priceGross'> {
    const promoCode = input.promoCodeSnapshot ?? null;
    const firstPromotion = input.promotionSnapshots?.[0] ?? null;
    const sourceKey = promoCode?.code ?? firstPromotion?.id ?? 'price-discount';

    return {
        kind: 'discount',
        sourceKey: addOn ? addOnDiscountKeyOf(sourceKey, addOn.sourceKey) : sourceKey,
        sourceVersionId: null,
        titleSnapshot: discountTitle(
            input.promotionSnapshots ?? [],
            promoCode,
            input.billingCycle,
            addOn?.titleSnapshot,
        ),
        descriptionSnapshot:
            promoCode && takesSomething(promoCode) ? `Promo-Code ${promoCode.code}` : null,
        quantity: 1,
        unit: null,
        priceNet: -discountNet,
        billingCycle: input.billingCycle,
        featuresSnapshot: [],
        quotaEffectsSnapshot: {},
        metadata: {
            generated: true,
            source: promoCode ? 'promo_code' : firstPromotion ? 'promotion' : 'price_breakdown',
            discountNet,
            promotionSnapshots: cloneArray(input.promotionSnapshots ?? []),
            promoCodeSnapshot: cloneJsonValue(promoCode),
        },
    };
}

/** Whether the platform wrote `item`, from the totals, the promotions and the code of its offer. */
export function isGeneratedDiscount(item: LineWithoutGross): boolean {
    return item.kind === 'discount' && item.metadata?.generated === true;
}

function cloneRecord(
    value: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
    if (!value) return null;
    return cloneJsonValue(value);
}

function cloneArray<T>(value: readonly T[]): T[] {
    return cloneJsonValue(value as T[]);
}

function cloneJsonValue<T>(value: T): T {
    return value == null ? value : JSON.parse(JSON.stringify(value));
}
