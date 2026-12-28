import {
    BILLING_ERROR_CODES,
    type BundleRepository,
    type BundleVersionRow,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type TransactionContext,
} from '@saasicat/core';

import type { StandingNames } from '../entitlement/feature-aliases.js';
import type { AddOnAhead } from './add-on-fits-plan.js';
import { featuresKeptPast, versionIdAt } from './add-on-version-at.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';

/**
 * Whether two bundle versions belong to one add-on.
 *
 * Two versions of an add-on are one add-on to the tenant who books it: holding
 * both, they pay twice for what the two have in common. So the rule that an
 * add-on is booked once (`SC-BUN-027`) compares add-ons, never versions.
 */
export function sameAddOn(
    a: Pick<BundleVersionRow, 'bundleId'>,
    b: Pick<BundleVersionRow, 'bundleId'>,
): boolean {
    return a.bundleId === b.bundleId;
}

/**
 * The refusal for booking `version` on a subscription whose running bookings
 * name `running`, or `null` when none of them is a version of its add-on.
 *
 * One refusal for the booking and its preview, so the preview cannot let
 * through what the booking then refuses.
 */
export function addOnAlreadyBooked(
    subscriptionId: string,
    running: readonly Pick<BundleVersionRow, 'bundleId'>[],
    version: Pick<BundleVersionRow, 'bundleId'>,
): BundleBookingRefusal | null {
    if (!running.some((held) => sameAddOn(held, version))) return null;
    return {
        code: BILLING_ERROR_CODES.BUNDLE_ALREADY_SUBSCRIBED,
        message: 'This add-on is already booked on this subscription.',
        params: { subscriptionId },
    };
}

/**
 * The versions a subscription's running bookings name — what a new booking is
 * compared against, and what the preview reads the plan's neighbours from. A
 * booking whose version cannot be read is left out rather than refused for: a
 * booked version cannot be deleted from the catalogue, so the row is broken,
 * and the tenant cannot repair it. Read on `tx` where given: a booking judged
 * under the lock on its subscription reads there (`BookingLock`).
 */
export async function runningBundleVersions(
    bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription'>,
    bundles: Pick<BundleRepository, 'findVersionById'>,
    subscriptionId: string,
    tx?: TransactionContext,
): Promise<BundleVersionRow[]> {
    return versionsOf(
        bundles,
        await bookings.listActiveBySubscription(subscriptionId, undefined, tx),
        tx,
    );
}

/**
 * The version a booking that stays runs on, with what it holds for another
 * add-on: the features of it the booking keeps past the moment asked about
 * (`featuresKeptPast`, `RunningAddOn.keeps`).
 */
export interface StayingVersion extends BundleVersionRow {
    readonly keeps: readonly string[];
}

/**
 * The versions of a subscription's bookings running at `asOf` — now where it
 * is not given — that no cancellation is declared for, each read on the
 * version it runs on at that moment (`versionIdAt`): its own switch, or the
 * retirement among `told` it was told of, where either lands by then. What
 * still holds features beside a version a booking moves to — each only what
 * it keeps past that moment. One whose version on that day cannot
 * be read is left out, as `runningBundleVersions` leaves it out: holding
 * nothing, it never ends another add-on.
 */
export async function stayingBundleVersions(
    bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription'>,
    bundles: Pick<BundleRepository, 'findVersionById'>,
    subscriptionId: string,
    standingNames: StandingNames,
    asOf: Date = new Date(),
    told: readonly AddOnAhead[] = [],
): Promise<StayingVersion[]> {
    const running = await bookings.listActiveBySubscription(subscriptionId, asOf);
    const staying: StayingVersion[] = [];
    for (const booking of running.filter((one) => one.canceledAt === null)) {
        const version = await bundles.findVersionById(versionIdAt(booking, asOf, told));
        if (!version) continue;
        const keeps = await featuresKeptPast(bundles, booking, {
            at: asOf,
            told,
            features: version.features,
            standingNames,
        });
        staying.push({ ...version, keeps });
    }
    return staying;
}

/**
 * The versions of a subscription's bookings that no cancellation is declared
 * for, each on the version it runs on now and holding every feature of it:
 * what the refusal of a booking under a plan ahead counts beside that plan
 * (`WhatLiesAhead.staying`). That refusal asks of the day alone, as the
 * refusal of a booking held already does (`SC-BUN-082`) — it does not follow
 * a staying add-on onto the versions it is set to move to afterwards. Read
 * on `tx` where given, as `runningBundleVersions` is.
 */
export async function stayingBundleVersionsToday(
    bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription'>,
    bundles: Pick<BundleRepository, 'findVersionById'>,
    subscriptionId: string,
    tx?: TransactionContext,
): Promise<StayingVersion[]> {
    const now = new Date();
    const running = await bookings.listActiveBySubscription(subscriptionId, now, tx);
    const versions = await versionsOf(
        bundles,
        running
            .filter((one) => one.canceledAt === null)
            .map((booking) => ({ bundleVersionId: versionIdAt(booking, now, []) })),
        tx,
    );
    return versions.map((version) => ({ ...version, keeps: version.features }));
}

async function versionsOf(
    bundles: Pick<BundleRepository, 'findVersionById'>,
    bookings: readonly Pick<SubscriptionBundleRecord, 'bundleVersionId'>[],
    tx?: TransactionContext,
): Promise<BundleVersionRow[]> {
    const versions = await Promise.all(
        bookings.map((booking) => bundles.findVersionById(booking.bundleVersionId, tx)),
    );
    return versions.filter((version): version is BundleVersionRow => version !== null);
}
