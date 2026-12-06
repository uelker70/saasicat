// Ending the add-ons a change holds whole: each end recorded first, then each
// booking ended at the change's moment, and every one put back where what has
// to follow cannot be written. The record is what the account credits the
// unused rest from, under the line the contract of the change writes for it,
// so it exists wherever the end does; one whose booking was put back credits
// nothing, because the booking no longer ends at its moment.

import { ConflictException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    addOnEndedByChangeSubjectOf,
    type AddOnEndedBy,
    type AddOnEndedByChangeNotice,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionNoticeRepository,
} from '@saasicat/core';

import {
    takeBackPlanChange,
    type ContractOrTakeBackPorts,
    type PlanChangeMade,
} from './contract-or-take-back.js';
import {
    bookingCancellationOf,
    canBringForward,
    declaredEndOf,
    endBookingAt,
    putBookingBack,
    type BookingCancellation,
} from './end-a-booking.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN } from './tenant-billing.tokens.js';

/** An add-on a change ends, as its preview named it. */
export interface CoveredAddOn {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    readonly coveredBy: string;
}

/** The ends a change asks for. */
export interface CoveredAddOnsToEnd {
    readonly tenantId: string;
    /** Null where the store names no subscription id: then no booking is read, and none ends. */
    readonly subscriptionId: string | null;
    readonly addOns: readonly CoveredAddOn[];
    readonly at: Date;
    readonly by: AddOnEndedBy;
    /**
     * Whether the ends are recorded for the account to credit: where the
     * change writes a contract. A trial was charged nothing, and its add-ons
     * end with nothing to credit.
     */
    readonly recorded: boolean;
}

/** What ending them did: the bookings ended, as read before, and those that had moved meanwhile. */
export interface CoveredAddOnsEnded {
    readonly ended: readonly BookingCancellation[];
    /** Ids of the bookings not ended because their cancellation moved since the change was decided. */
    readonly changed: readonly string[];
}

const NOTHING_ENDED: CoveredAddOnsEnded = { ended: [], changed: [] };

@Injectable()
export class CoveredAddOnEndService {
    private readonly logger = new Logger(CoveredAddOnEndService.name);

    constructor(
        // Optional: without bookings no add-on runs, and nothing ends.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        // Optional: without the record nothing is credited, and the add-ons
        // still end.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository | null = null,
    ) {}

    /**
     * Records each end, then ends each booking at `at`: one cancelled for a
     * later day by bringing that day forward, only while it still lands then.
     * A booking ended meanwhile, cancelled since, or no longer one the store
     * can bring forward is not ended and named in `changed`; what to do with
     * the ones that did end is the caller's — the change is one whole.
     */
    async end(asked: CoveredAddOnsToEnd): Promise<CoveredAddOnsEnded> {
        const { subscriptionId } = asked;
        if (!this.bookings || !subscriptionId || asked.addOns.length === 0) return NOTHING_ENDED;
        const bookings = await this.bookings.listBySubscription(subscriptionId);
        const found = asked.addOns.map((addOn) => ({
            addOn,
            booking: bookings.find((one) => one.id === addOn.subscriptionBundleId) ?? null,
        }));
        if (asked.recorded) await this.record({ ...asked, subscriptionId }, found);
        const ended: BookingCancellation[] = [];
        const changed: string[] = [];
        for (const { addOn, booking } of found) {
            // Read before it ends: what it is put back to.
            const read = booking ? bookingCancellationOf(booking) : null;
            const endedNow = booking !== null && (await this.endOne(booking, asked.at));
            if (read && endedNow) ended.push(read);
            else changed.push(addOn.subscriptionBundleId);
        }
        return { ended, changed };
    }

    /**
     * Puts every booking `ended` back on the cancellation it was read with,
     * because what had to follow their end — the change, or its contract —
     * was not written. One that cannot be put back stays ended, and the log
     * names it; its end is recorded, so the account credits it once a
     * contract names it.
     */
    async putBack(
        tenantId: string,
        ended: readonly BookingCancellation[],
        at: Date,
    ): Promise<void> {
        for (const read of ended) {
            const why = await putBookingBack(this.bookings, read, at);
            if (why === true) continue;
            this.logger.error(
                `Booking ${read.subscriptionBundleId} of tenant ${tenantId}, ended because a change ` +
                    `includes it, stays ended without that change, and could not be put back: ${why}.`,
            );
        }
    }

    private async endOne(booking: SubscriptionBundleRecord, at: Date): Promise<boolean> {
        if (booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= at) return false;
        const declared = declaredEndOf(booking);
        if (declared && !canBringForward(this.bookings!, booking)) return false;
        return endBookingAt(this.bookings!, booking, declared, at);
    }

    /** Records the end of each booking found, before any ends. */
    private async record(
        asked: CoveredAddOnsToEnd & { readonly subscriptionId: string },
        found: readonly { addOn: CoveredAddOn; booking: SubscriptionBundleRecord | null }[],
    ): Promise<void> {
        if (!this.notices) return;
        const records = found.flatMap(({ addOn, booking }) => {
            if (!booking) return [];
            const content: AddOnEndedByChangeNotice = {
                kind: 'add-on-ended-by-change',
                tenantId: asked.tenantId,
                subscriptionId: asked.subscriptionId,
                subscriptionBundleId: booking.id,
                bundleVersionId: booking.bundleVersionId,
                bundleName: addOn.bundleName,
                coveredBy: addOn.coveredBy,
                endedAt: asked.at.toISOString(),
                by: asked.by,
            };
            return [
                {
                    tenantId: asked.tenantId,
                    subscriptionId: asked.subscriptionId,
                    kind: content.kind,
                    subject: addOnEndedByChangeSubjectOf(booking.id, asked.at),
                    content,
                },
            ];
        });
        if (records.length > 0) await this.notices.record(records, asked.at);
    }
}

/**
 * Ends the add-ons a plan change made now holds whole, once the change is
 * written, and answers the bookings ended — to put back with the change where
 * its contract cannot be written. Where one of them moved since the change was
 * decided, the ones ended are put back and so is the change, and the caller is
 * told to look again; where the change cannot be put back, it stands with
 * every add-on running, as a change that ended none.
 */
export async function endWithThePlanChange(
    service: CoveredAddOnEndService | null,
    ports: Pick<ContractOrTakeBackPorts, 'writes' | 'logger' | 'entitlements'>,
    asked: CoveredAddOnsToEnd,
    change: PlanChangeMade,
): Promise<readonly BookingCancellation[]> {
    if (!service) return [];
    const { ended, changed } = await service.end(asked);
    if (changed.length === 0) return ended;
    await service.putBack(asked.tenantId, ended, asked.at);
    const takenBack = await takeBackPlanChange(ports, asked.tenantId, change);
    ports.entitlements.invalidateTenant(asked.tenantId);
    if (!takenBack) return [];
    throw new ConflictException({
        code: BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
        message: 'This subscription changed while the request was being decided. Reload it.',
    });
}
