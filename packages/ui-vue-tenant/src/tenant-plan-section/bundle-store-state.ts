import type { BundleStanding } from '@saasicat/core';

import { messageParts } from '../message-parts.js';

/**
 * What a card of the tenant's add-on store says of its add-on.
 *
 * - `booked` — a version of it runs on the subscription.
 * - `covered` — the server says the plan booked and the add-ons running hold
 *   every feature of it; a booking would be refused.
 * - `missing-requires` — a feature it needs is not there.
 * - `not-priced-for-cycle` — it has no price in the rhythm chosen.
 * - `overlaps` — it can be booked, and some of its features would be paid for
 *   twice.
 * - `bookable` — it can be booked.
 */
export type BundleStoreState =
    'bookable' | 'booked' | 'covered' | 'missing-requires' | 'not-priced-for-cycle' | 'overlaps';

/** What a card's state is read from. */
export interface BundleStoreFacts {
    /** A version of the add-on runs on the subscription, cancelled for a day to come or not. */
    readonly held: boolean;
    /**
     * The server's judgement of what the tenant holds of it already; undefined
     * where the consumer has not wired the route that gives it. The preview
     * then says what the booking would meet.
     */
    readonly standing: BundleStanding | undefined;
    readonly missingRequires: readonly string[];
    /** Its price in the rhythm chosen; null where none is maintained. */
    readonly priceNet: number | null;
}

/**
 * The state of a card. A reason the booking would be refused for comes before
 * a hint that it would not: a booked or covered add-on keeps the reason that
 * explains it, whatever else holds, and an overlap is only said of an add-on
 * that can be booked.
 */
export function bundleStoreState(facts: BundleStoreFacts): BundleStoreState {
    if (facts.held) return 'booked';
    if (facts.standing?.state === 'covered') return 'covered';
    if (facts.missingRequires.length > 0) return 'missing-requires';
    if (facts.priceNet === null) return 'not-priced-for-cycle';
    if (facts.standing?.state === 'overlaps') return 'overlaps';
    return 'bookable';
}

/** Whether a card in `state` offers a booking. */
export function offersBooking(state: BundleStoreState): boolean {
    return state === 'bookable' || state === 'overlaps';
}

/**
 * The sentence a card in `standing` says of what holds the add-on's features
 * already, or null where nothing does. `covered` and `overlaps` are the two
 * templates; `{coveredBy}` is filled with what holds them, as the server names
 * it, and `{features}` with the labels of those an overlap would sell twice.
 * Filled in one pass, so a label that reads like a placeholder stays as it is.
 */
export function standingSentence(
    standing: BundleStanding | undefined,
    templates: { covered: string; overlaps: string },
    featureLabel: (key: string) => string,
): string | null {
    if (standing === undefined || standing.state === 'bookable') return null;
    const sentence =
        standing.state === 'covered'
            ? messageParts(templates.covered, { coveredBy: standing.coveredBy }, [])
            : messageParts(
                  templates.overlaps,
                  {
                      coveredBy: standing.coveredBy,
                      features: standing.features.map(featureLabel).join(', '),
                  },
                  [],
              );
    return sentence.map((part) => part.text).join('');
}
