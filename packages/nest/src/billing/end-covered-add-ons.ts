// Ending the add-ons a change holds whole: each end recorded first, then each
// booking ended at the change's moment, and every one put back where what has
// to follow cannot be written. The record is what the account credits the
// unused rest from, under the line the contract of the change writes for it,
// so it exists wherever the end does; one whose booking was put back credits
// nothing, because the booking no longer ends at its moment.
//
// The ending never throws: a store that fails stops it, and what it ended up
// to then is answered with the failure, so the caller can put those back with
// the change. Thrown out of it, they would be lost — the change written, some
// of its add-ons ended, and nothing left to say which.

import { ConflictException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    addOnEndedByChangeSubjectOf,
    bookingIsStillOn,
    type AddOnEndedBy,
    type BookingVersionRead,
    type AddOnEndedByChangeNotice,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionNoticeRepository,
} from '@saasicat/core';

import type { ContractOrTakeBackPorts } from './contract-or-take-back.js';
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
    /**
     * The version and the switch its booking was read with, where whether it
     * is held was decided for that version alone: a booking found on another,
     * or with another switch, has moved since, and is not ended.
     */
    readonly readOn?: BookingVersionRead;
}

/** An add-on asked for, and its booking as read, or null where the store holds none. */
interface FoundAddOn {
    readonly addOn: CoveredAddOn;
    readonly booking: SubscriptionBundleRecord | null;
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

/** A booking a change ended: its cancellation as read before, to put it back to, and when it ended. */
export interface EndedBooking extends BookingCancellation {
    readonly endedAt: Date;
}

/**
 * What ending them did: the bookings ended, as read before, those that had
 * moved meanwhile, and the failure that stopped the ending, if one did.
 */
export interface CoveredAddOnsEnded {
    readonly ended: readonly EndedBooking[];
    /** Ids of the bookings not ended because their cancellation moved since the change was decided. */
    readonly changed: readonly string[];
    /**
     * What a store threw that stopped the ending, or null where nothing did.
     * The bookings after it were not ended, and are in neither list.
     */
    readonly stoppedBy: { readonly error: unknown } | null;
}

const NOTHING_ENDED: CoveredAddOnsEnded = { ended: [], changed: [], stoppedBy: null };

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
     * One that began after `at` ends when it began, never before (`endOf`).
     * A booking ended meanwhile, cancelled or removed since, no longer one
     * the store can bring forward, or moved off the version it was decided on
     * (`CoveredAddOn.readOn`) is not ended and named in `changed`; what to do
     * with the ones that did end is the caller's — the change is one whole.
     * Where it had moved before the bookings were read, no end of it is
     * recorded; where it moves between that read and its end, the store
     * refuses the end (`whileOn`) and the record stays, crediting nothing:
     * the account credits an end only where the booking ends at its moment.
     *
     * Never throws for a store. Where reading the bookings or recording the
     * ends fails, nothing is ended; where ending one fails (`endBookingAt`
     * answers a booking that moved, and throws only otherwise), the ones after
     * it are not tried. Either way the failure is in `stoppedBy`, beside the
     * bookings ended up to then.
     */
    async end(asked: CoveredAddOnsToEnd): Promise<CoveredAddOnsEnded> {
        const { subscriptionId } = asked;
        if (!this.bookings || !subscriptionId || asked.addOns.length === 0) return NOTHING_ENDED;
        let found: readonly FoundAddOn[];
        const changed: string[] = [];
        try {
            // Read last before anything is written: a booking whose version
            // moved since the end was decided is left to be decided afresh,
            // with nothing recorded of it. A move landing after this read is
            // caught by the end itself, which the store writes only while the
            // booking stands where it was decided (`whileOn`).
            found = (await this.find(asked.addOns, subscriptionId)).filter((one) => {
                const { addOn, booking } = one;
                if (!booking || !addOn.readOn || bookingIsStillOn(booking, addOn.readOn))
                    return true;
                changed.push(addOn.subscriptionBundleId);
                return false;
            });
            if (asked.recorded) await this.record({ ...asked, subscriptionId }, found);
        } catch (error) {
            return { ...NOTHING_ENDED, stoppedBy: { error } };
        }
        const ended: EndedBooking[] = [];
        for (const { addOn, booking } of found) {
            // Read before it ends: what it is put back to.
            const read: EndedBooking | null = booking
                ? { ...bookingCancellationOf(booking), endedAt: endOf(booking, asked.at) }
                : null;
            let endedNow: boolean;
            try {
                endedNow =
                    booking !== null &&
                    read !== null &&
                    (await this.endOne(booking, read.endedAt, addOn.readOn));
            } catch (error) {
                return { ended, changed, stoppedBy: { error } };
            }
            if (read && endedNow) ended.push(read);
            else changed.push(addOn.subscriptionBundleId);
        }
        return { ended, changed, stoppedBy: null };
    }

    /**
     * Puts every booking `ended` back on the cancellation it was read with,
     * because what had to follow their end — the change, or its contract —
     * was not written. One that cannot be put back stays ended, and the log
     * names it; its end is recorded, so the account credits it once a
     * contract names it.
     */
    async putBack(tenantId: string, ended: readonly EndedBooking[]): Promise<void> {
        for (const { endedAt, ...read } of ended) {
            const why = await putBookingBack(this.bookings, read, endedAt);
            if (why === true) continue;
            this.logger.error(
                `Booking ${read.subscriptionBundleId} of tenant ${tenantId}, ended because a change ` +
                    `includes it, stays ended without that change, and could not be put back: ${why}.`,
            );
        }
    }

    /** Each add-on asked for, with its booking as the store holds it, or null where it holds none. */
    private async find(
        addOns: readonly CoveredAddOn[],
        subscriptionId: string,
    ): Promise<readonly FoundAddOn[]> {
        const bookings = await this.bookings!.listBySubscription(subscriptionId);
        return addOns.map((addOn) => ({
            addOn,
            booking: bookings.find((one) => one.id === addOn.subscriptionBundleId) ?? null,
        }));
    }

    private async endOne(
        booking: SubscriptionBundleRecord,
        at: Date,
        whileOn: BookingVersionRead | undefined,
    ): Promise<boolean> {
        if (booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= at) return false;
        const declared = declaredEndOf(booking);
        if (declared && !canBringForward(this.bookings!, booking)) return false;
        return endBookingAt(this.bookings!, booking, declared, at, { whileOn });
    }

    /** Records the end of each booking found, before any ends. */
    private async record(
        asked: CoveredAddOnsToEnd & { readonly subscriptionId: string },
        found: readonly FoundAddOn[],
    ): Promise<void> {
        if (!this.notices) return;
        const records = found.flatMap(({ addOn, booking }) => {
            if (!booking) return [];
            const endedAt = endOf(booking, asked.at);
            const content: AddOnEndedByChangeNotice = {
                kind: 'add-on-ended-by-change',
                tenantId: asked.tenantId,
                subscriptionId: asked.subscriptionId,
                subscriptionBundleId: booking.id,
                bundleVersionId: booking.bundleVersionId,
                bundleName: addOn.bundleName,
                coveredBy: addOn.coveredBy,
                endedAt: endedAt.toISOString(),
                by: asked.by,
            };
            return [
                {
                    tenantId: asked.tenantId,
                    subscriptionId: asked.subscriptionId,
                    kind: content.kind,
                    subject: addOnEndedByChangeSubjectOf(booking.id, endedAt),
                    content,
                },
            ];
        });
        if (records.length > 0) await this.notices.record(records, asked.at);
    }
}

/**
 * When `booking` ends with a change that takes effect at `at`: then, or when
 * it began where that is later. A change made late — a retirement's move, or
 * a scheduled change, made days after its moment — finds a booking made in
 * between running at that moment too, and a booking cannot end before it
 * began; ended when it began, it is never charged.
 */
function endOf(booking: SubscriptionBundleRecord, at: Date): Date {
    return booking.startedAt > at ? booking.startedAt : at;
}

/**
 * A change written now, as the ending of its add-ons puts it back: what it is
 * called in the log, and the write that takes it back — a plan change, a
 * version switch, or the switch to a retirement's replacement.
 */
export interface ChangeToPutBack {
    /** Named in the log, as `a plan change` or `a version switch`. */
    readonly what: string;
    /** Writes the subscription back as it was read; whether that was written. */
    readonly takeBack: () => Promise<boolean>;
}

/**
 * Ends the add-ons a change made now holds whole, once the change is written,
 * and answers the bookings ended — to put back with the change where its
 * contract cannot be written. Where one of them moved since the change was
 * decided, or a store failed while ending them, the ones ended are put back
 * and so is the change: the caller is told to look again for a booking that
 * moved, and gets the store's own error for a failure. Where the change cannot
 * be put back, it stands with every add-on running, as a change that ended
 * none, and its contract is written next.
 */
export async function endWithTheChange(
    service: CoveredAddOnEndService | null,
    ports: Pick<ContractOrTakeBackPorts, 'logger' | 'entitlements'>,
    asked: CoveredAddOnsToEnd,
    change: ChangeToPutBack,
): Promise<readonly EndedBooking[]> {
    if (!service) return [];
    const { ended, changed, stoppedBy } = await service.end(asked);
    if (!stoppedBy && changed.length === 0) return ended;
    await service.putBack(asked.tenantId, ended);
    const takenBack = await change.takeBack();
    ports.entitlements.invalidateTenant(asked.tenantId);
    if (stoppedBy) {
        ports.logger.error(
            `The add-ons ${change.what} of tenant ${asked.tenantId} includes could not all be ` +
                'ended' +
                (takenBack
                    ? ', and the change was taken back'
                    : '; the change stands with every add-on running') +
                `: ${String(stoppedBy.error)}`,
        );
    }
    if (!takenBack) return [];
    // A failure answers before a booking that moved: the ending stopped at
    // it, so whether the bookings after it moved is not known, and telling
    // the caller to look again would hide a store that is down.
    if (stoppedBy) throw stoppedBy.error;
    throw new ConflictException({
        code: BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
        message: 'This subscription changed while the request was being decided. Reload it.',
    });
}
