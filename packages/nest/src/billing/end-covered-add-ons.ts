// Ending the add-ons a change holds whole, each booking and the record of its
// end written on one transaction: the bookings read on it, ended in the order
// of their ids, and only those that ended recorded after. The record is what
// the account credits the unused rest from, under the line the contract of
// the change writes for it, so it exists exactly where the end does, and names
// the version the booking ended on. A booking that moved before its end leaves
// no record; one that moves later is recorded as it then ends.
//
// The transaction is the caller's — a booking, a change of plan or an activation
// written under the lock on its subscription, or a run that makes a scheduled
// change, a retirement's move or a switch taken for the end of a term, of a plan
// or of an add-on, under it — and its commit or rollback is theirs too. The
// caller says by the method it calls what a booking that moved does to the rest:
// refuses the change as changed (a change is one whole), or leaves the others
// ended (an activation takes what it can). A store that fails rolls back every
// end of the call either way.

import { ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import {
    addOnEndedByChangeSubjectOf,
    bookingIsStillOn,
    type AddOnEndedBy,
    type BookingVersionRead,
    type AddOnEndedByChangeNotice,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionNoticeRepository,
    type TransactionContext,
} from '@saasicat/core';

import { compareBookingIds } from './booking-id-order.js';
import { SUBSCRIPTION_CHANGED, type UnderTheBookingLock } from './booking-lock.js';
import { canBringForward, declaredEndOf, endBookingAt } from './end-a-booking.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN } from './tenant-billing.tokens.js';

/** An add-on a change ends, as its preview named it. */
export interface CoveredAddOn {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    readonly coveredBy: string;
    /**
     * When it ends, where that is not the moment of the change: an add-on booked
     * since a scheduled change's date holds another from its booking on.
     */
    readonly endsAt?: Date;
    /**
     * The version and the switch its booking was read with, where whether it
     * is held was decided for that version alone: a booking found on another,
     * or with another switch, has moved since, and is not ended.
     */
    readonly readOn?: BookingVersionRead;
}

/** An add-on asked for, and its booking as read, or null where none runs then. */
interface FoundAddOn {
    readonly addOn: CoveredAddOn;
    readonly booking: SubscriptionBundleRecord | null;
}

/** A booking the change ended, as it was read, and when it ended. */
interface EndedAddOn {
    readonly addOn: CoveredAddOn;
    readonly booking: SubscriptionBundleRecord;
    readonly endedAt: Date;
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

/** A booking a change ended, and when it ended. */
export interface EndedBooking {
    readonly subscriptionBundleId: string;
    readonly endedAt: Date;
}

/** What ending them on a transaction wrote there: the bookings ended, and those that had moved. */
export interface CoveredAddOnsEndedOn {
    readonly ended: readonly EndedBooking[];
    /** Ids of the bookings not ended because their cancellation or version moved since the change was decided. */
    readonly changed: readonly string[];
}

const NOTHING_ENDED: CoveredAddOnsEndedOn = { ended: [], changed: [] };

@Injectable()
export class CoveredAddOnEndService {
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
     * Ends each booking `asked` names on `tx`, at `at` or where its add-on says
     * (`CoveredAddOn.endsAt`), then records the end of each that ended there:
     * one cancelled for a later day by bringing that day forward, only while it
     * still lands then. One that began after that moment ends when it began,
     * never before (`endOf`). The bookings are read on `tx` and ended in the
     * order of their ids, so two transactions that end the same ones in one
     * call each do not wait for each other in a circle.
     *
     * A booking that no longer runs at that moment, can no longer be brought
     * forward, or stands on another version or switch than the one it was
     * decided on (`CoveredAddOn.readOn`) — or, where none is named, than the
     * one it was read on here — is not ended, not recorded, and named in
     * `changed`; the store writes each end only while the booking still
     * stands where it was read (`whileOn`), so a move landing between the read
     * and the end is caught too. What to do with the others is the caller's.
     *
     * A store that fails throws: the transaction is broken by then, and the
     * caller rolls it back.
     */
    async end(asked: CoveredAddOnsToEnd, tx: TransactionContext): Promise<CoveredAddOnsEndedOn> {
        const { subscriptionId } = asked;
        if (!this.bookings || !subscriptionId || asked.addOns.length === 0) return NOTHING_ENDED;
        const ended: EndedBooking[] = [];
        const recorded: EndedAddOn[] = [];
        const changed: string[] = [];
        for (const { addOn, booking } of await this.find(asked, subscriptionId, tx)) {
            const endedAt = booking && endOf(booking, addOn.endsAt ?? asked.at);
            if (booking && endedAt && (await this.endsNow(booking, addOn, endedAt, tx))) {
                ended.push({ subscriptionBundleId: booking.id, endedAt });
                recorded.push({ addOn, booking, endedAt });
            } else {
                changed.push(addOn.subscriptionBundleId);
            }
        }
        if (asked.recorded) await this.record({ ...asked, subscriptionId }, recorded, tx);
        return { ended, changed };
    }

    /**
     * Ends them as `end` does, on the lock's transaction a change is written
     * on (`BookingLock`), each while it still stands where it ran as read
     * under the lock (`lock.running`) — which is where the change was decided
     * for, or the lock refused it before. Answers the bookings ended. Where
     * one of them moved since, this throws `SUBSCRIPTION_CHANGED`, and a store
     * that fails throws its own error: the change rolls back with every end
     * beside it.
     */
    async endUnderTheLock(
        asked: CoveredAddOnsToEnd,
        lock: UnderTheBookingLock,
    ): Promise<readonly EndedBooking[]> {
        const { ended, changed } = await this.endEachUnderTheLock(asked, lock);
        if (changed.length > 0) throw new ConflictException(SUBSCRIPTION_CHANGED);
        return ended;
    }

    /**
     * Ends them as `endUnderTheLock` does, each that still stands where it
     * ran as read under the lock: one that moved since keeps running and is
     * named in `changed`, and the others end. For an activation, which stands
     * whatever it could not end. A store that fails throws its own error, and
     * the activation rolls back with every end beside it.
     */
    async endEachUnderTheLock(
        asked: CoveredAddOnsToEnd,
        lock: UnderTheBookingLock,
    ): Promise<CoveredAddOnsEndedOn> {
        const addOns = asked.addOns.map((addOn) => ({
            ...addOn,
            readOn: lock.running.find((one) => one.id === addOn.subscriptionBundleId),
        }));
        return this.end({ ...asked, addOns }, lock.tx);
    }

    /**
     * Each add-on asked for, with its booking as it runs at `asked.at` on
     * `tx`, or null where none does — in the order of the booking ids.
     */
    private async find(
        asked: CoveredAddOnsToEnd,
        subscriptionId: string,
        tx: TransactionContext,
    ): Promise<readonly FoundAddOn[]> {
        const bookings = await this.bookings!.listActiveBySubscription(
            subscriptionId,
            asked.at,
            tx,
        );
        return [...asked.addOns]
            .sort((a, b) => compareBookingIds(a.subscriptionBundleId, b.subscriptionBundleId))
            .map((addOn) => ({
                addOn,
                booking: bookings.find((one) => one.id === addOn.subscriptionBundleId) ?? null,
            }));
    }

    /**
     * Whether `booking` ended at `endedAt` on `tx`: written only while it stands
     * where `addOn` was decided, or where it was read where nothing names that.
     */
    private async endsNow(
        booking: SubscriptionBundleRecord,
        addOn: CoveredAddOn,
        endedAt: Date,
        tx: TransactionContext,
    ): Promise<boolean> {
        const whileOn = addOn.readOn ?? booking;
        if (!bookingIsStillOn(booking, whileOn)) return false;
        if (booking.canceledEffectiveAt !== null && booking.canceledEffectiveAt <= endedAt) {
            return false;
        }
        const declared = declaredEndOf(booking);
        if (declared && !canBringForward(this.bookings!, booking)) return false;
        return endBookingAt(this.bookings!, booking, declared, endedAt, { whileOn, tx });
    }

    /** Records the end of each booking `ended`, on the transaction that ended it. */
    private async record(
        asked: CoveredAddOnsToEnd & { readonly subscriptionId: string },
        ended: readonly EndedAddOn[],
        tx: TransactionContext,
    ): Promise<void> {
        if (!this.notices) return;
        const records = ended.map(({ addOn, booking, endedAt }) => {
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
            return {
                tenantId: asked.tenantId,
                subscriptionId: asked.subscriptionId,
                kind: content.kind,
                subject: addOnEndedByChangeSubjectOf(booking.id, endedAt),
                content,
            };
        });
        if (records.length > 0) await this.notices.record(records, asked.at, tx);
    }
}

/**
 * When `booking` ends with a change that takes effect at `at`: then, or when
 * it began where that is later. A change made late — a retirement's move, or
 * a scheduled change, made days after its moment — finds a booking made in
 * between running at that moment too, and a booking cannot end before it
 * began; ended when it began, it is never charged.
 */
export function endOf(booking: SubscriptionBundleRecord, at: Date): Date {
    return booking.startedAt > at ? booking.startedAt : at;
}
