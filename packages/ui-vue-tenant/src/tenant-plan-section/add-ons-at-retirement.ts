import type { AddOnsAtRetirement } from '@saasicat/core';
import type { AddOnsOfAChangeShape } from '@saasicat/ui-vue';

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
