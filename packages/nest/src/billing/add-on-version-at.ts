// Which version of its add-on a booking runs on at a moment: the one it is on,
// or one it continues on by then — the replacement of a retirement it was told
// of, or a newer version a switch of its own moves it onto — and which of its
// features it keeps past that moment. One reading for every question asked of
// a day other than the one a booking is read on: a change that ends the
// add-ons it includes, and whether a version a booking moves to is held whole
// by the plan and the other add-ons of that day.

import type { BundleRepository, SubscriptionBundleRecord } from '@saasicat/core';

import type { StandingNames } from '../entitlement/feature-aliases.js';
import type { AddOnAhead } from './add-on-fits-plan.js';

/** The switch a booking has scheduled to a newer version, as what it continues on; null where none. */
export function scheduledSwitchOf(booking: SubscriptionBundleRecord): AddOnAhead | null {
    const to = booking.pendingBundleVersionId;
    const at = booking.pendingVersionEffectiveAt;
    if (!to || !at || to === booking.bundleVersionId) return null;
    return {
        subscriptionBundleId: booking.id,
        retiredBundleVersionId: booking.bundleVersionId,
        replacementBundleVersionId: to,
        effectiveAt: at.toISOString(),
    };
}

/**
 * The retirement of the version `booking` is on that it was told of, among
 * `ahead`; null where there is none. One told for a version it has left no
 * longer moves it.
 */
export function toldRetirementOf(
    booking: Pick<SubscriptionBundleRecord, 'id' | 'bundleVersionId'>,
    ahead: readonly AddOnAhead[],
): AddOnAhead | null {
    return (
        ahead.find(
            (one) =>
                one.subscriptionBundleId === booking.id &&
                one.retiredBundleVersionId === booking.bundleVersionId,
        ) ?? null
    );
}

/**
 * The versions a booking continues on, in the order it reaches them, each
 * with what takes it there: the replacement of a retirement it was told of,
 * and a newer version it took for the end of its term. A switch that lands
 * before the retirement's date moves the booking off the version retired, and
 * the retirement never reaches it. One that lands on that date or after it is
 * made from the replacement, since the quarter-hourly run moves a booking a
 * retirement reaches before it makes a switch (`SC-BUN-110`).
 */
export function versionsAheadOf(
    booking: SubscriptionBundleRecord,
    retirement: AddOnAhead | null,
): AddOnAhead[] {
    const switched = scheduledSwitchOf(booking);
    if (!retirement || !switched) {
        return [retirement, switched].filter((one): one is AddOnAhead => one !== null);
    }
    const switchesFirst =
        new Date(switched.effectiveAt).getTime() < new Date(retirement.effectiveAt).getTime();
    return switchesFirst ? [switched] : [retirement, switched];
}

/**
 * The version `booking` runs on at `at`: the last of those it continues on
 * that it reaches by that moment (`versionsAheadOf`) — the replacement of a
 * retirement it was told of among `told`, or a version a switch of its own
 * moves it onto — and otherwise the one it is on. Weighed by the version it is
 * leaving, an add-on would end for features it no longer brings, or hold for
 * another add-on features it no longer has on that day.
 */
export function versionIdAt(
    booking: SubscriptionBundleRecord,
    at: Date,
    told: readonly AddOnAhead[],
): string {
    const reached = versionsAheadOf(booking, toldRetirementOf(booking, told)).filter(
        (step) => new Date(step.effectiveAt) <= at,
    );
    return reached.at(-1)?.replacementBundleVersionId ?? booking.bundleVersionId;
}

/**
 * Those of `features` — the features of the version `booking` runs on at
 * `at` — that it keeps past that moment: every version it continues on
 * afterwards (`versionsAheadOf`) brings them too, by the names features go by
 * then and now (`standingNames`), so a version that renames a feature gives
 * none up. What it holds for another add-on (`RunningAddOn.keeps`): one it is
 * about to give up would be lost once it has moved, had another ended for it.
 * A version ahead that cannot be read keeps nothing, so the other add-on moves
 * rather than the tenant losing a feature.
 */
export async function featuresKeptPast(
    bundles: Pick<BundleRepository, 'findVersionById'>,
    booking: SubscriptionBundleRecord,
    {
        at,
        told,
        features,
        standingNames,
    }: {
        at: Date;
        told: readonly AddOnAhead[];
        features: readonly string[];
        standingNames: StandingNames;
    },
): Promise<string[]> {
    const ahead = versionsAheadOf(booking, toldRetirementOf(booking, told)).filter(
        (step) => new Date(step.effectiveAt) > at,
    );
    let kept = standingNames(features);
    for (const step of ahead) {
        const version = await bundles.findVersionById(step.replacementBundleVersionId);
        if (!version) return [];
        const brought = new Set(standingNames(version.features));
        kept = kept.filter((feature) => brought.has(feature));
    }
    return kept;
}
