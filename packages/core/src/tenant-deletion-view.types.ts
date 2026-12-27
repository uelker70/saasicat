// What the operator reads of a tenant's deletion (`SC-ADM-063`): where it
// stands, and the record kept of it with the subscriber (`SC-PRIV-029`), as
// JSON carries them. The record names a role for whoever took the export and a
// number for whoever a reminder reached, never a person: it is read after the
// tenant is gone, and also while the rows it is read from still name people.

import type { WithDays } from './days-beside-moments.js';
import type { CalendarDay } from './zoned-day.js';
import type { PlatformErrorBody } from './error-codes.js';
import type { AdminTenantDetail } from './ports/admin-ports.types.js';
import type {
    TenantDeletionHeldBeforeBeginning,
    TenantDeletionStatus,
} from './tenant-deletion-status.js';
import type {
    CommercialRecordCounts,
    DeletionActorRole,
    OperatorDeletionCategory,
    TenantCount,
    TenantDeletionByOperator,
    TenantDeletionFailure,
    TenantDeletionHeldPastDay,
    TenantDeletionRecordHalt,
    TenantDeletionResumption,
    TenantKeepLine,
} from './tenant-deletion.types.js';

/** `T` as JSON carries it: every moment as its ISO 8601 text, the rest as it is. */
type MomentsAsText<T> = T extends Date
    ? string
    : T extends readonly (infer Item)[]
      ? readonly MomentsAsText<Item>[]
      : T extends object
        ? { readonly [Key in keyof T]: MomentsAsText<T[Key]> }
        : T;

/** Where a tenant's deletion stands (`TenantDeletionStatus`), every moment as ISO 8601 text. */
export type AdminTenantDeletionStatus = MomentsAsText<TenantDeletionStatus>;

/** The last failure a deletion met (`TenantDeletionFailure`), its moment as ISO 8601 text. */
export type AdminTenantDeletionFailure = MomentsAsText<TenantDeletionFailure>;

/**
 * What held a deletion past its day (`TenantDeletionHeldPastDay`), its moment
 * as ISO 8601 text with its days in the installation's zone beside it.
 */
export type AdminTenantDeletionHeldPastDay = WithDays<
    MomentsAsText<TenantDeletionHeldPastDay>,
    'from'
>;

/**
 * The operator's own deletion (`TenantDeletionByOperator`), the moment they
 * confirmed it as ISO 8601 text with its days beside it. Who confirmed it is in
 * the audit log alone.
 */
export type AdminTenantDeletionByOperator = WithDays<
    MomentsAsText<TenantDeletionByOperator>,
    'confirmedAt'
>;

/**
 * A halted deletion resumed (`TenantDeletionResumption`), its moment as ISO
 * 8601 text with its days beside it.
 */
export type AdminTenantDeletionResumption = WithDays<MomentsAsText<TenantDeletionResumption>, 'at'>;

/** One store's part in a deletion. */
export interface AdminTenantDeletionStore {
    store: string;
    /** Its place in the order the stores are erased in, from 0. */
    position: number;
    /** ISO 8601: when it counted what it held for the tenant; `null` before it did. */
    countedAt: string | null;
    counts: readonly TenantCount[];
    /** ISO 8601: when it confirmed it erased; `null` before it did. */
    erasedAt: string | null;
}

/** A reminder of the deletion sent to the tenant's administrators (`SC-CANC-038`). */
export interface AdminTenantDeletionReminder {
    /** The lead time it answers, in days before the deletion day. */
    daysBefore: number;
    /** ISO 8601: when it was recorded. */
    createdAt: string;
    /** ISO 8601: when the application confirmed it sent it; `null` while it has not. */
    deliveredAt: string | null;
    /** How many it reached — 0 where nobody could be told; `null` while it is not delivered. */
    recipientCount: number | null;
    /** The way it went, in the application's terms; `null` while it is not delivered. */
    channel: string | null;
}

/** A download of the tenant's full export, taken in the read-only period. */
export interface AdminTenantDeletionDownload {
    /** ISO 8601: when the application handed the export over. */
    at: string;
    /** The size of the file handed out, in bytes. */
    size: number;
    /** The role of whoever took it. */
    by: DeletionActorRole;
}

/** The record of a begun deletion, as the subscriber keeps it (`SC-PRIV-029`). */
export interface AdminTenantDeletionRecord {
    /** ISO 8601: when the export was first offered — when the end was recorded (`SC-PRIV-024`). */
    exportOfferedFrom: string;
    /** Whether a suspension kept the export from being taken at some moment before the deletion began. */
    exportBlockedBySuspension: boolean;
    /** The installation's day the tenant confirmed its cancellation and was told the deletion day; `null` where it was not told. */
    announcedOn: CalendarDay | null;
    /** What the tenant was told to keep itself, as the deletion began (`SC-PRIV-022`). */
    keep: readonly TenantKeepLine[];
    /** The stores in the order they are erased in. */
    stores: AdminTenantDeletionStore[];
    /** The subscriber's commercial record before the first store erased. */
    commercialBefore: CommercialRecordCounts | null;
    /** The subscriber's commercial record as the deletion closed, or as it was found short. */
    commercialAfter: CommercialRecordCounts | null;
    /** ISO 8601. */
    startedAt: string;
    /** ISO 8601: when every store had confirmed; `null` until then. */
    closedAt: string | null;
    /** How many times a run failed at it. */
    attempts: number;
    lastFailure: AdminTenantDeletionFailure | null;
    /** Why and when the operator deleted the tenant with their own hand; `null` where the day did. */
    byOperator: AdminTenantDeletionByOperator | null;
    /** What held it on its day or after it, as first found; `null` where nothing did. */
    heldPastDay: AdminTenantDeletionHeldPastDay | null;
    /** Each time it was resumed after it had halted, the oldest first. */
    resumptions: AdminTenantDeletionResumption[];
    /** The reminders of this end, the first recorded first. */
    reminders: AdminTenantDeletionReminder[];
    /** The downloads of the export offered for this end, the oldest first. */
    downloads: AdminTenantDeletionDownload[];
}

/** A tenant's deletion as the operator reads it. */
export interface AdminTenantDeletion {
    tenantId: string;
    status: AdminTenantDeletionStatus;
    /** The record kept of it; `null` before it began. */
    record: AdminTenantDeletionRecord | null;
}

/** The deletions of a subscriber's tenants, as its record shows them. */
export interface AdminSubscriberDeletions {
    /** Those still to begin first, then the begun ones, the most recently begun first. */
    deletions: AdminTenantDeletion[];
}

/** What the operator is shown of a tenant before deleting it with their own hand. */
interface TenantDeletionPreviewed {
    /** The tenant as the application names it; its name is what the operator types. */
    tenant: Pick<AdminTenantDetail, 'id' | 'slug' | 'name'>;
    /** The installation's day the end announced for the deletion; `null` where no end decides one. */
    deletesOn: CalendarDay | null;
    /** Whether that day has come, so that only what the platform holds is still the operator's to delete. */
    dayHasCome: boolean;
    /**
     * What holds the deletion, or would on its day, in the order the run asks;
     * a hold of the platform's own (`deletionHeldByThePlatform`) among them
     * refuses the operator nothing.
     */
    heldBy: readonly TenantDeletionHeldBeforeBeginning[];
    /**
     * What a run first found to hold the deletion on its day or after it, and
     * since when, as the record will carry it; `null` before the day and where
     * no run has found a hold. It need not be what holds it now (`heldBy`).
     */
    heldPastDay: AdminTenantDeletionHeldPastDay | null;
    /** ISO 8601: since when the tenant is offered its export; `null` where no end decides a deletion. */
    exportOfferedFrom: string | null;
    /** Whether a suspension kept the export from being taken at some moment since the end. */
    exportBlockedBySuspension: boolean;
    /** The downloads of the export offered for this end, the oldest first. */
    downloads: AdminTenantDeletionDownload[];
}

/** What charges of a tenant's account that nobody has written yet come to in one currency, net. */
export interface TenantUnchargedAmount {
    /** ISO 4217. */
    readonly currency: string;
    /** Above `0` where the tenant still owes it, below where it is owed to the tenant; never `0`. */
    readonly amountNet: number;
}

/**
 * What a tenant's account comes to that nobody has charged yet. The contracts
 * are read as they stand, though the next charging first writes what they lack,
 * so what it charges can differ from both amounts: more where the contract of an
 * add-on could not be written, less where the reduction for a withdrawn feature
 * could not.
 */
export interface TenantUncharged {
    /** What a charge of the account would write now, per currency; empty where nothing is open. */
    readonly due: readonly TenantUnchargedAmount[];
    /**
     * What is open beyond that, per currency, for periods no renewal has opened:
     * the subscription's row, or a booking's, still names an earlier one. Two
     * things charge it: a run of the charging once the renewal has caught up, and
     * the run that deletes the tenant, before it begins. Empty where every
     * period is open, and while a change of plan is due: the time before it is
     * charged whether a renewal opened it or not, and is in `due`.
     */
    readonly awaitingRenewal: readonly TenantUnchargedAmount[];
    /**
     * Whether a change of plan is due and not made. `due` is then what is open
     * for the time before it, and does not hold what is owed from its date on:
     * nothing is charged there until the change is made, so nobody can name it.
     */
    readonly upToPlanChange: boolean;
}

/** A preview of a deletion the operator can confirm. */
export interface AdminTenantDeletionPreviewAllowed extends TenantDeletionPreviewed {
    refusal: null;
    /**
     * What is not charged yet: the deletion takes it along, since nothing is
     * charged once the subscription is erased. Names nothing where the
     * installation keeps no accounts; `null` where it cannot be worked out,
     * which `heldBy` names as `account-unreadable`.
     */
    uncharged: TenantUncharged | null;
    /** What the tenant has to keep for obligations of its own, as the record will carry it. */
    keep: readonly TenantKeepLine[];
    /** The kinds of reason that can be given now. */
    categories: readonly OperatorDeletionCategory[];
    /**
     * The fingerprint of what is shown, which the confirmation names: what is
     * begun is then what the operator confirmed (`SC-UI-017`).
     */
    digest: string;
}

/** A preview of a deletion the operator cannot begin, with why. */
export interface AdminTenantDeletionPreviewRefused extends TenantDeletionPreviewed {
    /** As the confirmation is refused with it: the code, its sentence and its values. */
    refusal: PlatformErrorBody;
}

/** What the operator's own deletion of a tenant would do, or why it cannot be begun (`SC-ADM-020`). */
export type AdminTenantDeletionPreview =
    AdminTenantDeletionPreviewAllowed | AdminTenantDeletionPreviewRefused;

/**
 * A deletion the operator began: the tenant is closed from `startedAt` on, and
 * the next run erases its data.
 */
export interface AdminTenantDeletionBegun {
    tenantId: string;
    /** The day the end had announced. */
    deletesOn: CalendarDay;
    /** ISO 8601. */
    startedAt: string;
}

/** What the operator is shown of a halted deletion before resuming it, its halt as a run left it. */
interface TenantDeletionHalted {
    tenantId: string;
    /** The day the end had announced. */
    deletesOn: CalendarDay;
    halt: TenantDeletionRecordHalt;
    /** The store after whose erasing the record was found short. */
    store: string | null;
    /** ISO 8601: when a run halted it. */
    haltedAt: string | null;
}

/** A halted deletion as it stands now. */
interface TenantDeletionResumptionPreviewed extends WithDays<TenantDeletionHalted, 'haltedAt'> {
    /**
     * What the subscriber's commercial record is counted against: as it was
     * before the first store erased, or as the operator accepted it last.
     */
    before: CommercialRecordCounts;
    /** The commercial record as it is now, counted for this preview. */
    now: CommercialRecordCounts;
    /** The parts with fewer now than before; empty where it is whole again. */
    lost: readonly (keyof CommercialRecordCounts)[];
}

/** A preview of a halted deletion the operator can resume. */
export interface AdminTenantDeletionResumptionPreviewAllowed extends TenantDeletionResumptionPreviewed {
    refusal: null;
    /**
     * The fingerprint of what is shown, which the confirmation names: a loss is
     * then accepted only as the operator saw it.
     */
    digest: string;
}

/** A preview of a halted deletion the operator cannot resume, with why. */
export interface AdminTenantDeletionResumptionPreviewRefused extends TenantDeletionResumptionPreviewed {
    /** As the resumption is refused with it: the code, its sentence and its values. */
    refusal: PlatformErrorBody;
}

/** What is missing of a halted deletion's commercial record, or why it cannot be resumed (`SC-PRIV-031`). */
export type AdminTenantDeletionResumptionPreview =
    AdminTenantDeletionResumptionPreviewAllowed | AdminTenantDeletionResumptionPreviewRefused;

/** A halted deletion the operator resumed: the next run goes on with it. */
export interface AdminTenantDeletionResumed extends AdminTenantDeletionResumption {
    tenantId: string;
}
