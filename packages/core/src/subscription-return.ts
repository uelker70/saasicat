// Whether a tenant whose subscription ended can come back (`SC-CANC-039`):
// take out a new subscription on the same subscription row, which lifts the
// end, its deletion day and the read-only state that end put it in.
//
// Decided here once, for the three that ask: the access check that lets the
// request through a read-only tenant, the tenant's view that offers it, and the
// service that writes it — the last asks again in its transaction, after it
// locked the end's reason against a deletion beginning beside it. The order is
// the strictness of what refuses: a deletion that has begun holds the tenant
// for good; a suspension is the operator's to lift, and comes before the
// read-only period it would otherwise leave; without a recorded end there is
// nothing to come back from; from the deletion day on, in the installation's
// days, the way back is a new tenant — but not for a pilot, whose deletion the
// platform holds (`SC-PRIV-030`) and whose data is all still there; and where a
// contract of the tenant still runs, the new subscription's would run beside
// it, until the operator ends it. Nothing else that holds a deletion on its day
// opens the way: a suspended tenant has none, and the rest the operator is to
// clear up, after which the tenant is deleted. An invoice still overdue refuses
// nothing: it keeps the tenant read-only once it is back, until it is paid.

import type { SubscriptionEnd } from './subscription-end.types.js';
import type { TenantAccessHold } from './tenant-access.types.js';
import { deletionDayHasCome } from './tenant-deletion-status.js';
import { dayInZone } from './zoned-day.js';

/** Why a tenant cannot take out a new subscription now. */
export type SubscriptionReturnRefusal =
    /** An open `deleting` reason: its deletion has begun. */
    | 'deletion-begun'
    /** An open suspension, which only the operator lifts. */
    | 'suspended'
    /** No open `ended` reason, or no end recorded for it yet. */
    | 'not-ended'
    /**
     * The installation's day has reached the deletion day the end names, and
     * the subscription is no pilot.
     */
    | 'deletion-day-reached'
    /**
     * The day has come, and it is not known whether the subscription is a
     * pilot: that the deletion is held for it opens no way back, and a tenant
     * the day may not apply to is not told that it has come.
     */
    | 'pilot-unknown'
    /**
     * A contract of the tenant runs although its subscription ended: the old
     * one, recorded without an end or with a later one, or one written beside
     * the end. It stays so until the operator ends that contract.
     */
    | 'contract-still-running';

/** What decides whether a tenant can come back. */
export interface SubscriptionReturnInput {
    /** The tenant's reasons; only the open ones count. */
    readonly holds: readonly TenantAccessHold[];
    /** The recorded end of the subscription the open `ended` reason names; null where none is. */
    readonly end: Pick<SubscriptionEnd, 'deletesOn'> | null;
    /**
     * Whether the subscription that ended is a pilot; null where that cannot be
     * told. Asked only from the deletion day on: before it every tenant can
     * come back alike.
     */
    readonly isPilot: boolean | null;
    /**
     * Whether a contract of the tenant runs at `now` or begins after it. Read
     * it before `end`: a conclusion beside this one writes its contract and
     * lifts the end in one transaction, so a contract read first and an end
     * that stands after it are not from the two sides of such a conclusion.
     * Left out by a path that writes the contract itself.
     */
    readonly contractRuns?: boolean;
    readonly now: Date;
    /** The installation's zone, which decides the day it is at `now`. */
    readonly timeZone: string;
}

/**
 * The open `ended` reason among `holds`, the one a return lifts; null where
 * none is open. A tenant has one subscription, so at most one is.
 */
export function openEndedHoldOf(holds: readonly TenantAccessHold[]): TenantAccessHold | null {
    return holds.find((hold) => hold.kind === 'ended' && hold.liftedAt === null) ?? null;
}

/** Why the tenant cannot come back now; null where it can. */
export function subscriptionReturnRefusal(
    input: SubscriptionReturnInput,
): SubscriptionReturnRefusal | null {
    const open = input.holds.filter((hold) => hold.liftedAt === null);
    if (open.some((hold) => hold.kind === 'deleting')) return 'deletion-begun';
    if (open.some((hold) => hold.kind === 'suspended')) return 'suspended';
    if (!openEndedHoldOf(open) || !input.end) return 'not-ended';
    if (deletionDayHasCome(input.end, dayInZone(input.now, input.timeZone))) {
        if (input.isPilot === null) return 'pilot-unknown';
        if (!input.isPilot) return 'deletion-day-reached';
    }
    if (input.contractRuns) return 'contract-still-running';
    return null;
}
