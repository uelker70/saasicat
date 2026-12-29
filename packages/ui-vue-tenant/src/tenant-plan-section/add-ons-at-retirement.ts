import type { AddOnPriceHeld, AddOnsAtRetirement } from '@saasicat/core';
import type { AddOnsOfAChangeShape, BundleAddPreviewShape } from '@saasicat/ui-vue';

import { writeDay } from '../day-as-instant.js';
import type { TenantPlanSectionI18n } from '../default-i18n.js';
import { messageText } from '../message-parts.js';

/**
 * A retirement's notice, as far as the add-ons are concerned: the moment the
 * subscription moves, and what the move then does to the add-ons beside the
 * plan. The lists are optional because a server predating them answers
 * without; the card then says nothing of add-ons, as it did.
 */
export interface RetirementAddOnsShape extends Partial<AddOnsAtRetirement> {
    /** ISO 8601: when the subscription moves to the replacement. */
    readonly effectiveAt: string;
}

/**
 * What the move on a retirement's date does to the add-ons, in the shape the
 * add-on lines read a change in. The notice names no amount: a new period
 * begins on the date, and whether one is already charged by then — and
 * credited when the move ends the add-on — the notice cannot know. So the
 * card hands the lines the day (`endsOn`), and a line that names the day
 * reads no amount; `creditNet` is 0 because nothing is credited now.
 */
export function addOnsAtRetirement(notice: RetirementAddOnsShape): AddOnsOfAChangeShape {
    return {
        addOnsEnding: (notice.addOnsEnding ?? []).map((addOn) => ({
            subscriptionBundleId: addOn.subscriptionBundleId,
            bundleName: addOn.bundleName,
            coveredBy: addOn.coveredBy,
            endsAt: notice.effectiveAt,
            creditNet: 0,
        })),
        addOnsOverlapping: notice.addOnsOverlapping ?? [],
    };
}

/** How an amount and a day are written, and the words of a price in its rhythm. */
export interface PriceWording {
    readonly formatCurrency: (amount: number) => string;
    readonly formatDate: (iso: string) => string;
    readonly i18n: TenantPlanSectionI18n;
}

/** `amount` with the rhythm it is paid in, `€ 3.00 net/month`. */
export function pricePerCycle(
    amount: number,
    billingCycle: string | undefined,
    { formatCurrency, i18n }: Pick<PriceWording, 'formatCurrency' | 'i18n'>,
): string {
    const unit =
        billingCycle === 'YEARLY' ? i18n.wizardPriceUnitYearly : i18n.wizardPriceUnitMonthly;
    return `${formatCurrency(amount)} ${unit}`;
}

/**
 * What each add-on that costs another amount beside the replacement costs until
 * then and from when, a sentence each by the booking it is about. None where a
 * server predating them answers.
 */
export function addOnPricesAtRetirement(
    notice: RetirementAddOnsShape,
    wording: PriceWording,
): Array<{ readonly id: string; readonly sentence: string }> {
    return (notice.addOnsRepriced ?? []).map((addOn) => ({
        id: addOn.subscriptionBundleId,
        sentence: messageText(wording.i18n.versionRetiredAddOnPrice, {
            bundleName: addOn.bundleName,
            held: pricePerCycle(addOn.heldNet, addOn.billingCycle, wording),
            date: writeDay(wording.formatDate, addOn.fromDay),
            price: pricePerCycle(addOn.priceNet, addOn.billingCycle, wording),
        }),
    }));
}

/**
 * What each add-on goes on costing that the early switch holds the price of,
 * its last day, and what follows it, a sentence for each price held: two for an
 * add-on that moves to another version before the date. None where a server
 * predating them answers.
 */
export function addOnPricesHeld(
    held: readonly AddOnPriceHeld[] | undefined,
    wording: PriceWording,
): Array<{ readonly id: string; readonly sentence: string }> {
    return (held ?? []).map((addOn) => ({
        id: `${addOn.subscriptionBundleId} ${addOn.from}`,
        sentence: messageText(wording.i18n.versionRetiredSwitchAddOnHeld, {
            bundleName: addOn.bundleName,
            day: writeDay(wording.formatDate, addOn.held.lastDay),
            held: pricePerCycle(addOn.held.priceNet, addOn.billingCycle, wording),
            date: writeDay(wording.formatDate, addOn.from),
            price: pricePerCycle(addOn.priceNet, addOn.billingCycle, wording),
        }),
    }));
}

/**
 * What an add-on booked now costs once the subscription has moved to a
 * retirement's replacement, named `planName`; null where that changes nothing.
 */
export function bookingPriceSentence(
    preview: BundleAddPreviewShape,
    planName: (key: string) => string,
    wording: PriceWording,
): string | null {
    const next = preview.priceAtRetirement;
    if (!next) return null;
    return messageText(wording.i18n.bundlePreviewPriceAtRetirement, {
        from: writeDay(wording.formatDate, next.planDay),
        plan: planName(next.planKey),
        version: String(next.planVersion),
        bundleName: preview.bundle.label,
        date: writeDay(wording.formatDate, next.fromDay),
        price: pricePerCycle(next.priceNet, preview.billingCycle, wording),
    });
}
