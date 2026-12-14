// Whether the operator may delete a tenant with their own hand, decided in one
// place for the dialog, the command line and the server: before its day, for a
// legal reason (`SC-ADM-020`), or from its day on, where nothing but the
// platform's own hold — a pilot, a suspension — keeps the run from it
// (`SC-ADM-061`). The deletion cannot be taken back, so every refusal names
// the one condition that does not hold.
//
// What else holds a deletion refuses the operator as it holds the run: an
// unmarked database, a missing subscriber and a contract running past the end
// are each a fault to put right first, and deleting past one would erase the
// wrong tenant or leave its deletion without a record. A pilot or a suspension
// is no fault but the operator's own doing, so it refuses nothing.

import type { SubscriptionEnd } from './subscription-end.types.js';
import {
    deletionDayHasCome,
    deletionHeldBy,
    type DeletionHoldInputs,
    type TenantDeletionHeldBeforeBeginning,
} from './tenant-deletion-status.js';
import {
    PLATFORM_DELETION_HOLDS,
    type CommercialRecordCounts,
    type PlatformDeletionHold,
    type TenantDeletionRecord,
} from './tenant-deletion.types.js';
import { dayInZone } from './zoned-day.js';

/**
 * The kinds of reason an operator deletes a tenant for: abuse, an order from
 * an authority, the tenant's own request, another legal reason, or that the
 * deletion was due and only the platform held it — which is a reason from the
 * day on and not before (`operatorDeletionCategoryRefusal`).
 */
export const OPERATOR_DELETION_CATEGORIES = [
    'abuse',
    'authority-order',
    'tenant-request',
    'other-legal',
    'due',
] as const;

/** A kind of reason an operator deletes a tenant for. */
export type OperatorDeletionCategory = (typeof OPERATOR_DELETION_CATEGORIES)[number];

/** The longest reason an operator writes for deleting a tenant: a sentence or two, not a file. */
export const OPERATOR_DELETION_REASON_MAX_LENGTH = 500;

/** The operator's own deletion of a tenant, as its record keeps it (`SC-PRIV-029`). */
export interface TenantDeletionByOperator {
    readonly category: OperatorDeletionCategory;
    /**
     * As the operator wrote it. The platform cannot tell whether it names a
     * person, so whoever asks for it asks to name none.
     */
    readonly reason: string;
    /** When the operator confirmed the deletion against the day its end announced. */
    readonly confirmedAt: Date;
}

/** Why the operator cannot delete a tenant now. */
export type OperatorDeletionRefusal =
    /** Its deletion has begun, by a run or by an operator. */
    | 'deletion-begun'
    /** No end of its subscription is recorded, so no deletion day was announced. */
    | 'no-end'
    /** What holds the run and the operator alike. */
    | Exclude<TenantDeletionHeldBeforeBeginning['reason'], PlatformDeletionHold>
    /** Its day has come and nothing holds it: the next run deletes it. */
    | 'not-early';

/** What decides whether the operator may delete a tenant. */
export interface OperatorDeletionInput {
    /** Whether a deletion of the tenant has begun, closed ones included. */
    readonly begun: boolean;
    /** The end that decides the tenant's deletion, or null where no open `ended` reason names one. */
    readonly end: Pick<SubscriptionEnd, 'deletesOn'> | null;
    readonly holds: DeletionHoldInputs;
    readonly now: Date;
    /** The installation's zone, which its days are read in. */
    readonly timeZone: string;
}

function isPlatformHold(
    reason: TenantDeletionHeldBeforeBeginning['reason'],
): reason is PlatformDeletionHold {
    return PLATFORM_DELETION_HOLDS.some((hold) => hold === reason);
}

/**
 * Why the operator cannot delete the tenant at `now`, or null where they can.
 * Asked in a fixed order, and the first that fails is the answer.
 */
export function operatorDeletionRefusal(
    input: OperatorDeletionInput,
): OperatorDeletionRefusal | null {
    if (input.begun) return 'deletion-begun';
    if (!input.end) return 'no-end';
    const heldBy = deletionHeldBy(input.holds);
    for (const { reason } of heldBy) {
        if (!isPlatformHold(reason)) return reason;
    }
    // Only the platform's own holds are left here.
    const heldByThePlatform = heldBy.length > 0;
    const dayHasCome = deletionDayHasCome(input.end, dayInZone(input.now, input.timeZone));
    return dayHasCome && !heldByThePlatform ? 'not-early' : null;
}

/** Why a kind of reason cannot be given: the deletion was not due before its day. */
export type OperatorDeletionCategoryRefusal = 'not-due-yet';

/**
 * Why the operator cannot give `category` as the kind of reason at `now`, or
 * null where they can. A question of its own beside `operatorDeletionRefusal`:
 * whether a tenant can be deleted is shown before any reason is given, and the
 * kinds offered then are those this answers null for.
 */
export function operatorDeletionCategoryRefusal(
    category: OperatorDeletionCategory,
    at: {
        readonly end: Pick<SubscriptionEnd, 'deletesOn'>;
        readonly now: Date;
        readonly timeZone: string;
    },
): OperatorDeletionCategoryRefusal | null {
    if (category !== 'due') return null;
    return deletionDayHasCome(at.end, dayInZone(at.now, at.timeZone)) ? null : 'not-due-yet';
}

/**
 * A name as a page shows it: no space around it, every run of spaces inside it
 * — a tab and a no-break space among them — as one, and an accent composed one
 * way.
 */
function nameAsShown(name: string): string {
    return name.trim().split(/\s+/).join(' ').normalize('NFC');
}

/**
 * Whether `typed` is the name of the tenant to delete (`SC-ADM-019`): compared
 * as a page shows either, so that a name copied from there is taken whatever
 * spaces or composed accents the record keeps, but otherwise exactly — `Acme`
 * and `ACME` are two tenants, and the name is typed to prove which one is
 * meant. A name of nothing proves nothing, so it never matches.
 */
export function typedNameMatches(typed: string, name: string): boolean {
    const given = nameAsShown(typed);
    return given !== '' && given === nameAsShown(name);
}

/** The counts of a deletion its commercial record is held against. */
export interface TenantDeletionBaselineInput extends Pick<
    TenantDeletionRecord,
    'commercialBefore'
> {
    /** The loss the operator accepted, with the counts they accepted; null where they accepted none. */
    readonly lossAccepted: { readonly counts: CommercialRecordCounts } | null;
}

/**
 * What the subscriber's commercial record is counted against while a deletion
 * goes on (`SC-PRIV-031`): the counts the operator accepted, so that a further
 * loss halts it again, or those before the first store erased where they
 * accepted none. Null where no store has been asked to erase yet.
 */
export function commercialBaselineOf(
    deletion: TenantDeletionBaselineInput,
): CommercialRecordCounts | null {
    return deletion.lossAccepted?.counts ?? deletion.commercialBefore;
}
