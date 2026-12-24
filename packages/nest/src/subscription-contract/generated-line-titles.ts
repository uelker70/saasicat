// translation-catalogue — the titles below are German on purpose, with English
// beside them.
//
// What the platform calls a contract line that it writes itself. A title is
// frozen with its line, and what shows the line later reads it from there; of a
// discount of which one part is over, the account and the invoices name the rest
// (`billing/charges/discount-titles.ts`). So a title carries both languages itself, as
// everything else the shipped documents state does (`SC-LANG-015`).
//
// The names in a title are the operator's and stay as the catalogue has them:
// a plan, an add-on, a feature, a promotion.

import { bilingual, dayOnDocument } from '@saasicat/core';
import type {
    CheckoutOfferPromoCodeSnapshot,
    CheckoutOfferPromotionSnapshot,
    DocumentText,
} from '@saasicat/core';

/** The line for an add-on that ended because `coveredBy` includes it now. */
export function coveredAddOnTitle(addOn: string, coveredBy: string): string {
    return bilingual({
        de: `${addOn} ist jetzt in ${coveredBy} enthalten: Den nicht genutzten Rest rechnen wir Ihnen an`,
        en: `${addOn} is now included in ${coveredBy}: we credit you the unused rest`,
    });
}

/** The line that reduces what `reduced` costs while `feature` is withdrawn. */
export function withdrawalReductionTitle(reduced: string, feature: string): string {
    return bilingual({
        de: `${reduced}: Minderung, solange ${feature} nicht zur Verfügung steht`,
        en: `${reduced}: reduction while ${feature} is not available`,
    });
}

/** The line that holds the plan's price until the last day it was promised for. */
export function priceHoldTitle(lastDay: string): string {
    const day = dayOnDocument(lastDay);
    return bilingual({ de: `Preis gehalten bis ${day}`, en: `Price held until ${day}` });
}

/** The line that holds an add-on's price until the last day it was promised for. */
export function addOnPriceHoldTitle(addOn: string, lastDay: string): string {
    const day = dayOnDocument(lastDay);
    return bilingual({
        de: `Preis von ${addOn} gehalten bis ${day}`,
        en: `Price of ${addOn} held until ${day}`,
    });
}

/**
 * The line for what promotions and a promo code take off one thing: each
 * promotion by its badge, once, then the code with what it grants. On an
 * add-on, its name stands before them, as it does before a reduction; a title
 * that names no add-on is the plan's. A promotion without a badge is named as
 * one all the same: the line takes off what it grants too, so a code named
 * alone would stand for both. A code that takes off an amount names none, since
 * the line's own amount says it, and in net, which the code's value may not be.
 * What was resolved to nothing, a code beside a plan that costs nothing any
 * more, takes nothing off the line and is not named.
 */
export function discountTitle(
    promotions: readonly Pick<CheckoutOfferPromotionSnapshot, 'label' | 'resolvedAmountNet'>[],
    promoCode: CheckoutOfferPromoCodeSnapshot | null,
    billingCycle: 'monthly' | 'yearly',
    addOn: string | null = null,
): string {
    const badges = new Set(promotions.filter(takesSomething).map(({ label }) => label));
    const parts = [...badges].map(promotionText);
    if (promoCode && takesSomething(promoCode)) parts.push(promoCodeText(promoCode, billingCycle));
    if (parts.length === 0) parts.push({ de: 'Rabatt', en: 'Discount' });
    const named = addOn === null ? '' : `${addOn}: `;
    const de = named + parts.map((part) => part.de).join(', ');
    const en = named + parts.map((part) => part.en).join(', ');
    return de === en ? de : bilingual({ de, en });
}

/** Whether a promotion or a code was resolved to an amount. */
export function takesSomething({ resolvedAmountNet }: { resolvedAmountNet: number }): boolean {
    return resolvedAmountNet !== 0;
}

function promotionText(badge: string): DocumentText {
    return badge === ''
        ? { de: 'Aktionsrabatt', en: 'Promotional discount' }
        : { de: badge, en: badge };
}

function promoCodeText(
    promoCode: CheckoutOfferPromoCodeSnapshot,
    billingCycle: 'monthly' | 'yearly',
): DocumentText {
    const percent = promoCode.valueType === 'PERCENT' ? String(promoCode.value) : null;
    const duration = durationText(promoCode, billingCycle);
    return {
        de: `Promo-Code ${promoCode.code}: ${percent ? `${percent.replace('.', ',')} % ` : ''}Rabatt${duration.de}`,
        en: `Promo code ${promoCode.code}: ${percent ? `${percent}% ` : ''}discount${duration.en}`,
    };
}

/** For how long a code takes something off; nothing where its snapshot does not say. */
function durationText(
    { durationType, durationValue }: CheckoutOfferPromoCodeSnapshot,
    billingCycle: 'monthly' | 'yearly',
): DocumentText {
    const count = durationType === 'ONCE' ? 1 : (durationValue ?? 0);
    if (!durationType || count < 1) return { de: '', en: '' };
    if (durationType !== 'MONTHS' && billingCycle === 'yearly') {
        return count === 1
            ? { de: ' für das erste Jahr', en: ' for the first year' }
            : { de: ` für die ersten ${count} Jahre`, en: ` for the first ${count} years` };
    }
    return count === 1
        ? { de: ' für den ersten Monat', en: ' for the first month' }
        : { de: ` für die ersten ${count} Monate`, en: ` for the first ${count} months` };
}
