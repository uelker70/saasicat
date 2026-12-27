// The bookings of a subscription running at a moment, as the rules that end
// add-ons weigh them (`@saasicat/core`, `add-ons-a-change-ends`): each on the
// version it runs on then, with what of it it keeps past that moment, priced
// beside one plan in its own rhythm. One
// reading for a change of plan, a booking made now and a booking's own move at
// its date, so each prices and orders the add-ons as the others do.

import type {
    BillingCycle,
    BundleRepository,
    BundleVersionRow,
    RunningAddOn,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
} from '@saasicat/core';

import { bookedAddOn } from '../entitlement/booked-add-on.js';
import type { SubscriptionBundleSnapshot } from '../entitlement/entitlement.types.js';
import type { StandingNames } from '../entitlement/feature-aliases.js';
import type { AddOnAhead, AddOnsAhead } from './add-on-fits-plan.js';
import { featuresKeptPast, versionIdAt } from './add-on-version-at.js';
import { resolveBundlePriceNet } from './bundle-price.js';

/** A booking as the rules weigh it, with the record it was read from and its name. */
export interface Running extends RunningAddOn {
    readonly booking: SubscriptionBundleRecord;
    /** The version it runs on at the moment asked about. */
    readonly version: BundleVersionRow;
    readonly label: string;
    /**
     * Whether it runs on another version at the moment than the one it is on:
     * a switch of its own, or a retirement it was told of, lands by then.
     */
    readonly moving: boolean;
}

/** The plan the add-ons are priced beside, by its key, and the rhythm a booking without its own follows. */
export interface PricedBeside {
    readonly id: string;
    readonly plan: string;
    readonly billingCycle: BillingCycle;
}

/** Where the bookings and their versions are read. */
export interface RunningAtSources {
    readonly bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription'>;
    readonly bundles: Pick<BundleRepository, 'findVersionById'> | null;
    /**
     * The retirements of their add-on versions the bookings were told of,
     * which move them by their date; absent where add-on versions are not
     * retired, so none moves a booking.
     */
    readonly addOnsAhead?: AddOnsAhead | null;
    /** The names what each keeps is read by. */
    readonly standingNames: StandingNames;
}

/**
 * The bookings of `subscription` running at `at`: the version each is on
 * then, what of it it keeps past that moment (`featuresKeptPast`), its price
 * beside `subscription.plan` in its own rhythm — what weighs it against the
 * others — and what it adds to quotas. One whose version then cannot be read
 * is left out: what it grants is unknown, so it neither ends nor holds
 * anything for another.
 */
export async function runningAt(
    sources: RunningAtSources,
    { subscription, at }: { readonly subscription: PricedBeside; readonly at: Date },
): Promise<Running[]> {
    const { bundles } = sources;
    if (!bundles) return [];
    const bookings = await sources.bookings.listActiveBySubscription(subscription.id, at);
    if (bookings.length === 0) return [];
    const told = await toldOf(sources, subscription.id);
    const running: Running[] = [];
    for (const booking of bookings) {
        const versionId = versionIdAt(booking, at, told);
        const version = await bundles.findVersionById(versionId);
        if (!version) continue;
        running.push({
            ...runningOf(booking, version, subscription),
            keeps: await featuresKeptPast(bundles, booking, {
                at,
                told,
                features: version.features,
                standingNames: sources.standingNames,
            }),
            moving: versionId !== booking.bundleVersionId,
        });
    }
    return running;
}

/** What `running` grants then, as the entitlements count it (`EntitlementService.computeLimitsAfter`). */
export function grantedBy(running: readonly Running[]): SubscriptionBundleSnapshot[] {
    return running.map(({ booking, version }) =>
        bookedAddOn({ ...booking, bundleVersionId: version.id }, version),
    );
}

/** The retirements of their add-on versions the bookings of `subscriptionId` were told of. */
export async function toldOf(
    sources: Pick<RunningAtSources, 'addOnsAhead'>,
    subscriptionId: string,
): Promise<readonly AddOnAhead[]> {
    return (await sources.addOnsAhead?.of(subscriptionId)) ?? [];
}

/** `booking` on `version`, priced beside `subscription.plan`, as the rules weigh it. */
export function runningOf(
    booking: SubscriptionBundleRecord,
    version: BundleVersionRow,
    subscription: Pick<PricedBeside, 'plan' | 'billingCycle'>,
): Omit<Running, 'moving'> {
    const billingCycle = booking.billingCycle ?? subscription.billingCycle;
    return {
        booking,
        version,
        subscriptionBundleId: booking.id,
        label: version.label,
        features: version.features,
        quotas: version.quotas,
        priceNet: resolveBundlePriceNet(version, subscription.plan, billingCycle) ?? 0,
        billingCycle,
        startedAt: booking.startedAt,
        cancelled: booking.canceledAt !== null,
    };
}
