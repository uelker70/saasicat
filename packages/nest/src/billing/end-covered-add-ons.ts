// Ending the add-ons a change holds whole, each booking and the record of its
// end written on one transaction: the bookings read on it, ended in the order
// of their ids, and only those that ended recorded after. The record is what
// the account credits the unused rest from, under the line the contract of
// the change writes for it, so it exists exactly where the end does, and names
// the version the booking ended on. A booking that moved before its end leaves
// no record; one that moves later is recorded as it then ends.
//
// A caller that holds a transaction of its own — a booking, a change of plan or
// an activation written under the lock on its subscription — ends them on it,
// and its commit or rollback is theirs too; it says by the method it calls what
// a booking that moved does to the rest: refuses the change as changed (a change
// is one whole), or leaves the others ended (an activation takes what it can).
// A run is given a transaction here, and every end of the call is undone where
// one booking moved. A store that fails rolls back every end of the call
// either way.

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
    type TransactionContext,
    type TransactionRunner,
} from '@saasicat/core';

import { TRANSACTION_RUNNER_TOKEN } from '../entitlement/entitlement.tokens.js';
import { compareBookingIds } from './booking-id-order.js';
import { SUBSCRIPTION_CHANGED, type UnderTheBookingLock } from './booking-lock.js';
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

/** An add-on asked for, and its booking as read, or null where none runs then. */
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

/** What ending them on a transaction wrote there: the bookings ended, as read before, and those that had moved. */
export interface CoveredAddOnsEndedOn {
    readonly ended: readonly EndedBooking[];
    /** Ids of the bookings not ended because their cancellation or version moved since the change was decided. */
    readonly changed: readonly string[];
}

/**
 * What ending them on a transaction of their own left standing once it
 * committed or rolled back, and the failure of a store that rolled it back.
 */
export interface CoveredAddOnsEnded extends CoveredAddOnsEndedOn {
    /** What a store threw, where it did: then nothing of the call stands, and both lists are empty. */
    readonly stoppedBy: { readonly error: unknown } | null;
}

const NOTHING_ENDED: CoveredAddOnsEnded = { ended: [], changed: [], stoppedBy: null };

/** Thrown on the transaction to roll back every end of the call, where one booking had moved. */
class OneOfThemMoved extends Error {
    constructor(readonly changed: readonly string[]) {
        super('An add-on to end moved since the change was decided; no end of it is written.');
    }
}

@Injectable()
export class CoveredAddOnEndService {
    private readonly logger = new Logger(CoveredAddOnEndService.name);

    constructor(
        // Required: an end and its record stand or fall together, and only a
        // transaction holds them so. Bound wherever bookings are, by the
        // entitlement module this one needs anyway.
        @Inject(TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner,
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
     * Ends each booking `asked` names at `at`, on `tx`, then records the end
     * of each that ended there: one cancelled for a later day by bringing that
     * day forward, only while it still lands then. One that began after `at`
     * ends when it began, never before (`endOf`). The bookings are read on
     * `tx` and ended in the order of their ids, so two transactions that end
     * the same ones in one call each do not wait for each other in a circle.
     *
     * A booking that no longer runs at `at`, can no longer be brought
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
        const recorded: FoundAddOn[] = [];
        const changed: string[] = [];
        for (const { addOn, booking } of await this.find(asked, subscriptionId, tx)) {
            if (booking && (await this.endsNow(booking, addOn, asked.at, tx))) {
                ended.push({
                    ...bookingCancellationOf(booking),
                    endedAt: endOf(booking, asked.at),
                });
                recorded.push({ addOn, booking });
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
     * Ends them as `end` does, on a transaction of their own, as one whole:
     * where one of them moved, no end of the call is written, and the ids of
     * those that moved are answered in `changed`; otherwise all of them end.
     * For a change that is taken back where it cannot end everything it
     * includes, and for a run that ends one at its date.
     *
     * Never throws for a store: one that fails rolls back every end of the
     * call, and its error is in `stoppedBy`.
     */
    async endAllOrNone(asked: CoveredAddOnsToEnd): Promise<CoveredAddOnsEnded> {
        if (!this.hasAnyToEnd(asked)) return NOTHING_ENDED;
        try {
            const ended = await this.transactions.run(async (tx) => {
                const written = await this.end(asked, tx);
                if (written.changed.length > 0) throw new OneOfThemMoved(written.changed);
                return written.ended;
            });
            return { ended, changed: [], stoppedBy: null };
        } catch (error) {
            if (error instanceof OneOfThemMoved)
                return { ...NOTHING_ENDED, changed: error.changed };
            return { ...NOTHING_ENDED, stoppedBy: { error } };
        }
    }

    /**
     * Puts every booking `ended` back on the cancellation it was read with,
     * because what had to follow their end — the contract of the change —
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

    private hasAnyToEnd(asked: CoveredAddOnsToEnd): boolean {
        return this.bookings !== null && asked.subscriptionId !== null && asked.addOns.length > 0;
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
     * Whether `booking` ended at `at` on `tx`: written only while it stands
     * where `addOn` was decided, or where it was read where nothing names that.
     */
    private async endsNow(
        booking: SubscriptionBundleRecord,
        addOn: CoveredAddOn,
        at: Date,
        tx: TransactionContext,
    ): Promise<boolean> {
        const whileOn = addOn.readOn ?? booking;
        if (!bookingIsStillOn(booking, whileOn)) return false;
        const endedAt = endOf(booking, at);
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
        ended: readonly FoundAddOn[],
        tx: TransactionContext,
    ): Promise<void> {
        if (!this.notices) return;
        const records = ended.flatMap(({ addOn, booking }) => {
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
function endOf(booking: SubscriptionBundleRecord, at: Date): Date {
    return booking.startedAt > at ? booking.startedAt : at;
}

/**
 * A change written now, as the ending of its add-ons takes it back: what it
 * is called in the log, and the write that takes it back — a plan change, a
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
 * all of them or none (`endAllOrNone`), and answers the bookings ended — to
 * put back with the change where its contract cannot be written. Where one of
 * them moved since the change was decided, or a store failed while ending
 * them, none ends, and the change is taken back: the caller is told to look
 * again for a booking that moved, and gets the store's own error for a
 * failure. Where the change cannot be taken back, it stands with every add-on
 * running, as a change that ended none, and its contract is written next.
 */
export async function endWithTheChange(
    service: CoveredAddOnEndService | null,
    ports: Pick<ContractOrTakeBackPorts, 'logger' | 'entitlements'>,
    asked: CoveredAddOnsToEnd,
    change: ChangeToPutBack,
): Promise<readonly EndedBooking[]> {
    if (!service) return [];
    const { ended, changed, stoppedBy } = await service.endAllOrNone(asked);
    if (!stoppedBy && changed.length === 0) return ended;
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
    if (stoppedBy) throw stoppedBy.error;
    throw new ConflictException({
        code: BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
        message: 'This subscription changed while the request was being decided. Reload it.',
    });
}
