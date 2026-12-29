// Where a tenant's deletion stands (`SC-ADM-063`), decided in one place for
// the run that deletes it and for the pages that show it: a page that phrased
// the decision a second time would one day call a tenant due that the run
// keeps.
//
// The order is the run's. A begun deletion is its record's: closed, halted by
// what the record keeps, held by the installation's mark before its next store
// (`SC-PRIV-021`), or under way — retried where the last run failed and let it
// go. One not begun waits for its day in the installation's zone, and on it is
// held by every reason the run asks before it begins; before the day, the same
// reasons are the operator's forecast of what the day would bring.

import type { InstallationMarkVerdict } from './installation-mark.types.js';
import type { SubscriptionEnd } from './subscription-end.types.js';
import type { TenantAccessHold } from './tenant-access.types.js';
import {
    commercialBaselineOf,
    commercialRecordLost,
    type CommercialRecordCounts,
    PLATFORM_DELETION_HOLDS,
    type PlatformDeletionHold,
    type PlatformDeletionHoldReason,
    type TenantDeletionFailure,
    type TenantDeletionHalt,
    type TenantDeletionRecord,
} from './tenant-deletion.types.js';
import { dayInZone, type CalendarDay } from './zoned-day.js';

/**
 * The manifest capability that announces the operator's view of a tenant's
 * deletion. The platform sets it where it serves the view, and the admin UI
 * shows the view only where it is set.
 */
export const TENANT_DELETION_CAPABILITY = 'deletions.read';

/**
 * The manifest capability that announces that the operator can delete a tenant
 * with their own hand (`SC-ADM-020`). The platform sets it where it serves the
 * routes for it, and the admin UI offers it only where it is set.
 */
export const TENANT_DELETE_NOW_CAPABILITY = 'deletions.deleteNow';

/** Whether the day `end` names for its tenant's deletion has come by `today`. */
export function deletionDayHasCome(
    end: Pick<SubscriptionEnd, 'deletesOn'>,
    today: CalendarDay,
): boolean {
    // Days are `YYYY-MM-DD`, so the later day is also the larger text.
    return end.deletesOn <= today;
}

/** Whether a run goes on with a begun deletion: neither closed nor halted. */
export function deletionGoesOn(record: Pick<TenantDeletionRecord, 'closedAt' | 'halt'>): boolean {
    return record.closedAt === null && record.halt === null;
}

/** What the run asks before it begins a due deletion. */
export interface DeletionHoldInputs {
    /** Whether the database is the installation's own (`SC-PRIV-021`). */
    readonly verdict: InstallationMarkVerdict;
    /** Whether a subscriber keeps the record of the deletion (`SC-PRIV-029`). */
    readonly hasSubscriber: boolean;
    /** Whether a contract of the tenant runs past the end (`SC-PRIV-026`). */
    readonly contractRunsPastEnd: boolean;
    /**
     * Whether the subscription that ended is a pilot (`SC-PRIV-030`); null
     * where that cannot be told, because the application does not answer for
     * the subscription or no longer has it.
     */
    readonly isPilot: boolean | null;
    /** Whether a suspension of the tenant is open (`SC-PRIV-030`). */
    readonly suspended: boolean;
    /**
     * Whether a change of the tenant's plan is due and not made, where a run
     * makes such changes and the tenant has or had a contract to be charged
     * under (`SC-PRIV-034`): until it is made, nothing is charged from its date
     * on.
     */
    readonly planChangeDue: boolean;
    /**
     * Whether what the tenant still owes cannot be worked out from its account
     * (`SC-PRIV-034`), so that the deletion would lose it unseen.
     */
    readonly accountUnreadable: boolean;
}

/** A reason a deletion does not go on, with what it names. */
export type TenantDeletionHaltReason =
    | {
          readonly reason: Extract<TenantDeletionHalt, 'installation-unmarked'>;
          /** The identifier the process expects the database to be marked with. */
          readonly expected: string;
      }
    | {
          readonly reason: Extract<TenantDeletionHalt, 'installation-differs'>;
          readonly expected: string;
          /** The identifier the database is marked with. */
          readonly marked: string;
      }
    | { readonly reason: Extract<TenantDeletionHalt, 'no-subscriber'> }
    | { readonly reason: Extract<TenantDeletionHalt, 'contract-runs-past-end'> }
    | { readonly reason: Extract<TenantDeletionHalt, 'pilot'> }
    | { readonly reason: Extract<TenantDeletionHalt, 'pilot-unknown'> }
    | { readonly reason: Extract<TenantDeletionHalt, 'suspended'> }
    | { readonly reason: Extract<TenantDeletionHalt, 'plan-change-due'> }
    | { readonly reason: Extract<TenantDeletionHalt, 'account-unreadable'> }
    | {
          readonly reason: Extract<TenantDeletionHalt, 'commercial-record-lost'>;
          /** The store after whose erasing the record was found short. */
          readonly store: string | null;
          /** The parts missing beyond a loss the operator accepted (`commercialBaselineOf`). */
          readonly lost: readonly (keyof CommercialRecordCounts)[];
      };

/** A reason the installation's mark holds a deletion for. */
export type TenantDeletionMarkHalt = Extract<
    TenantDeletionHaltReason,
    { reason: 'installation-unmarked' | 'installation-differs' }
>;

/** A reason that holds a due deletion before it begins. */
export type TenantDeletionHeldBeforeBeginning = Exclude<
    TenantDeletionHaltReason,
    { reason: 'commercial-record-lost' }
>;

/**
 * The reason the installation's mark holds every deletion for, begun or not,
 * or null where the database is the installation's (`SC-PRIV-021`).
 */
export function deletionHeldByTheMark(
    verdict: InstallationMarkVerdict,
): TenantDeletionMarkHalt | null {
    switch (verdict.kind) {
        case 'matches':
            return null;
        case 'unmarked':
            return { reason: 'installation-unmarked', expected: verdict.expected };
        case 'differs':
            return {
                reason: 'installation-differs',
                expected: verdict.expected,
                marked: verdict.marked,
            };
    }
}

/**
 * What the platform itself holds a deletion for that has not begun
 * (`SC-PRIV-030`, `SC-PRIV-034`); empty where nothing does. The run and the
 * operator's page ask here.
 */
export function deletionHeldByThePlatform(
    inputs: Pick<
        DeletionHoldInputs,
        'isPilot' | 'suspended' | 'planChangeDue' | 'accountUnreadable'
    >,
): PlatformDeletionHoldReason[] {
    const reasons: PlatformDeletionHoldReason[] = [];
    if (inputs.isPilot === null) reasons.push('pilot-unknown');
    else if (inputs.isPilot) reasons.push('pilot');
    if (inputs.suspended) reasons.push('suspended');
    if (inputs.planChangeDue) reasons.push('plan-change-due');
    if (inputs.accountUnreadable) reasons.push('account-unreadable');
    return reasons;
}

/**
 * Whether the deletion of a tenant is held for as long as somebody decides it
 * is, so that it is told no day and sent no reminder: its subscription is a
 * pilot, or may be one, or the operator suspended it. The day would not come.
 *
 * A change of plan that is due and not made, and an account that cannot be read
 * (`SC-PRIV-034`), are not among them. A run finds either gone and deletes, with
 * nobody deciding anything in between: a tenant whose day was withheld for it
 * would be deleted without ever having been told one.
 */
export function deletionDayIsWithheld(
    inputs: Pick<DeletionHoldInputs, 'isPilot' | 'suspended'>,
): boolean {
    return inputs.isPilot !== false || inputs.suspended;
}

/**
 * Whether the deletion of a tenant with the reasons `holds`, whose subscription
 * that ended is a pilot as `isPilot` says, is held so that its day is not told
 * (`deletionDayIsWithheld`). One that has begun goes on whatever else holds the
 * tenant.
 */
export function platformHoldsDeletionOf(
    holds: readonly Pick<TenantAccessHold, 'kind' | 'liftedAt'>[],
    isPilot: boolean | null,
): boolean {
    const open = holds.filter((hold) => hold.liftedAt === null);
    if (open.some((hold) => hold.kind === 'deleting')) return false;
    const suspended = open.some((hold) => hold.kind === 'suspended');
    return deletionDayIsWithheld({ isPilot, suspended });
}

/**
 * Whether `reason` is a hold the platform found, which is kept with the end and
 * in the record of the deletion, rather than that it could not tell.
 */
export function isPlatformDeletionHold(
    reason: PlatformDeletionHoldReason,
): reason is PlatformDeletionHold {
    return PLATFORM_DELETION_HOLDS.some((hold) => hold === reason);
}

/**
 * Every reason that holds a due deletion before it begins, in the order the
 * run asks them; empty where nothing does. A tenant identifier that names no
 * single tenant holds it too, and is not among them: whoever asks here reads
 * the tenant by a valid identifier.
 */
export function deletionHeldBy(inputs: DeletionHoldInputs): TenantDeletionHeldBeforeBeginning[] {
    const reasons: TenantDeletionHeldBeforeBeginning[] = [];
    const mark = deletionHeldByTheMark(inputs.verdict);
    if (mark) reasons.push(mark);
    if (!inputs.hasSubscriber) reasons.push({ reason: 'no-subscriber' });
    if (inputs.contractRunsPastEnd) reasons.push({ reason: 'contract-runs-past-end' });
    for (const reason of deletionHeldByThePlatform(inputs)) reasons.push({ reason });
    return reasons;
}

/** Where a tenant's deletion stands. Every state names the day it is due on. */
export type TenantDeletionStatus =
    | {
          readonly kind: 'scheduled';
          readonly deletesOn: CalendarDay;
          /** What would hold it were its day today; empty where nothing would. */
          readonly wouldBeHeldBy: readonly TenantDeletionHaltReason[];
      }
    | { readonly kind: 'due'; readonly deletesOn: CalendarDay }
    | {
          readonly kind: 'halted';
          readonly deletesOn: CalendarDay;
          /** Never empty. */
          readonly heldBy: readonly TenantDeletionHaltReason[];
      }
    | {
          readonly kind: 'running';
          readonly deletesOn: CalendarDay;
          readonly startedAt: Date;
          readonly storesErased: number;
          readonly storesTotal: number;
          /** A failure the run holding it met, such as a call it stopped waiting for. */
          readonly lastFailure: TenantDeletionFailure | null;
      }
    | {
          readonly kind: 'retrying';
          readonly deletesOn: CalendarDay;
          readonly startedAt: Date;
          readonly attempts: number;
          readonly lastFailure: TenantDeletionFailure;
      }
    | { readonly kind: 'deleted'; readonly deletesOn: CalendarDay; readonly closedAt: Date };

/** What decides where a tenant's deletion stands. */
export interface TenantDeletionStatusInput {
    /** The end that decides the tenant's deletion, or null where no open `ended` reason names one. */
    readonly end: Pick<SubscriptionEnd, 'deletesOn'> | null;
    readonly record: TenantDeletionRecord | null;
    readonly holds: DeletionHoldInputs;
    readonly now: Date;
    /** The installation's zone, which its days are read in. */
    readonly timeZone: string;
    /** How long a run's claim on a deletion holds. */
    readonly leaseMs: number;
}

/** The reason a deletion's record keeps it halted for. */
function keptHalt(record: TenantDeletionRecord): TenantDeletionHaltReason {
    const before = commercialBaselineOf(record);
    const after = record.commercialAfter;
    return {
        reason: 'commercial-record-lost',
        store: record.lastFailure?.store ?? null,
        lost: before && after ? commercialRecordLost(before, after) : [],
    };
}

/** Where a begun deletion stands, decided by its record and the installation's mark. */
function statusOfBegun(
    record: TenantDeletionRecord,
    verdict: InstallationMarkVerdict,
    now: Date,
    leaseMs: number,
): TenantDeletionStatus {
    const { deletesOn, startedAt } = record;
    if (record.closedAt !== null) return { kind: 'deleted', deletesOn, closedAt: record.closedAt };
    // The run asks the mark before it reads any record, so a mark that holds
    // the installation also holds a deletion its record keeps halted: both
    // are named, the mark first, as the run would meet them.
    const mark = deletionHeldByTheMark(verdict);
    if (record.halt !== null) {
        const kept = keptHalt(record);
        return { kind: 'halted', deletesOn, heldBy: mark ? [mark, kept] : [kept] };
    }
    if (mark) return { kind: 'halted', deletesOn, heldBy: [mark] };
    // A claim is fresh up to and including the moment one lease after it was
    // taken, as the stores decide when a run may take it over.
    const claimed =
        record.claimedAt !== null && record.claimedAt.getTime() >= now.getTime() - leaseMs;
    if (!claimed && record.lastFailure !== null) {
        return {
            kind: 'retrying',
            deletesOn,
            startedAt,
            attempts: record.attempts,
            lastFailure: record.lastFailure,
        };
    }
    return {
        kind: 'running',
        deletesOn,
        startedAt,
        storesErased: record.stores.filter((store) => store.erasedAt !== null).length,
        storesTotal: record.stores.length,
        lastFailure: record.lastFailure,
    };
}

/**
 * Where a tenant's deletion stands at `now`, or null where nothing is to come:
 * no end decides a deletion and none has begun. A begun deletion is its
 * record's, whatever the end says.
 */
export function tenantDeletionStatusOf(
    input: TenantDeletionStatusInput,
): TenantDeletionStatus | null {
    const { end, record, holds } = input;
    if (record) return statusOfBegun(record, holds.verdict, input.now, input.leaseMs);
    if (!end) return null;
    const { deletesOn } = end;
    const heldBy = deletionHeldBy(holds);
    if (!deletionDayHasCome(end, dayInZone(input.now, input.timeZone))) {
        return { kind: 'scheduled', deletesOn, wouldBeHeldBy: heldBy };
    }
    if (heldBy.length > 0) return { kind: 'halted', deletesOn, heldBy };
    return { kind: 'due', deletesOn };
}
