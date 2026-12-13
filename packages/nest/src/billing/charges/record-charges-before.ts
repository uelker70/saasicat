import type { SubscriberChargeService } from './subscriber-charge.service.js';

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
 */
export async function recordChargesBefore(
    charges: SubscriberChargeService | null,
    tenantId: string,
    movesAt: Date,
): Promise<void> {
    await charges?.recordDueCharges(tenantId, new Date(movesAt.getTime() - 1));
}
