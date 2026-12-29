import type { BookingMoved, SubscriberChargeService } from './subscriber-charge.service.js';

/**
 * Charges what a tenant owes for the periods that began before `movesAt`, the
 * moment a change the platform writes opens a new billing window.
 *
 * Fatal, unlike the call after a change (`recordChargesAfter`): the journal
 * finds a period again only while the subscription's window, or whole cycles
 * back from it, lead there. Once the window has moved, a period nobody charged
 * is lost, and an upgrade into a longer rhythm is charged in full although the
 * tenant was shown it less the unused rest of that period. So a change waits
 * for this, as a renewal job moves no window before the call succeeded.
 *
 * A period that begins at `movesAt` is left: the change opens it, at its own
 * price.
 *
 * `onMoved` is told each booking moved on to the period charged for it, which a
 * change decided under the lock hands to the lock (`DecideABooking`).
 * `keepsVersion` says that the change is of the rhythm alone, and charges
 * nothing that waits for a retirement's move itself.
 */
export async function recordChargesBefore(
    charges: SubscriberChargeService | null,
    tenantId: string,
    movesAt: Date,
    onMoved?: BookingMoved,
    keepsVersion = false,
): Promise<void> {
    await charges?.recordChargesBefore(tenantId, movesAt, onMoved, keepsVersion);
}

/**
 * What the add-ons `addOns` still owe for the periods that began before
 * `endsAt`, charged before a change that opens no window ends them there. Every
 * later run finds the plan's periods and those of the add-ons that run on, but
 * none of an add-on that ended, so a journal that throws keeps this change from
 * being made as well.
 *
 * A contract composed before stands: it no longer names an add-on that ends, nor
 * a discount on one, and nothing else is charged here.
 */
export async function recordChargesOfAddOnsBefore(
    charges: SubscriberChargeService | null,
    tenantId: string,
    addOns: readonly { readonly subscriptionBundleId: string }[],
    endsAt: Date,
    onMoved?: BookingMoved,
): Promise<void> {
    const ids = addOns.map((addOn) => addOn.subscriptionBundleId);
    await charges?.recordChargesOfAddOnsBefore(tenantId, ids, endsAt, onMoved);
}
