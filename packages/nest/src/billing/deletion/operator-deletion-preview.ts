// What the operator is shown of a tenant before deleting it with their own hand
// (`SC-ADM-020`), composed from what was found of it, beside a transaction or
// under its locks: the same function says in both whether the tenant can be
// deleted, so a confirmation is weighed exactly as its preview was.

import { createHash } from 'node:crypto';

import {
    OPERATOR_DELETION_CATEGORIES,
    PLATFORM_DELETION_HOLDS,
    TENANT_ACCESS_ERROR_CODES,
    TENANT_DELETION_ERROR_CODES,
    actorRoleOf,
    canonicalJson,
    dayInZone,
    deletionDayHasCome,
    deletionHeldBy,
    deletionHeldByTheMark,
    operatorDeletionCategoryRefusal,
    operatorDeletionRefusal,
    type AdminTenantDeletionPreview,
    type AdminTenantDeletionPreviewAllowed,
    type AdminTenantDeletionPreviewRefused,
    type AdminTenantDetail,
    type CalendarDay,
    type DeletionHoldInputs,
    type InstallationMarkVerdict,
    type OperatorDeletionRefusal,
    type PlatformErrorBody,
    type SubscriberRecord,
    type TenantAccessHold,
    type TenantDeletionErrorCode,
    type TenantDeletionHeldPastDay,
    type TenantExportDownload,
    type TenantKeepLine,
    type TenantUncharged,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';
import type { ContractsBesideAnEnd } from '../../subscription-contract/contract-runs-from.js';
import type { DecidingEnd } from '../deciding-end.js';
import { heldPastDayAsText } from './held-past-day-as-text.js';
import { refusedByTheMark } from './operator-confirmation.js';
import { planChangeHolds, type PilotReading } from './pilots-among-ends.js';
import { isSuspended, suspendedBetween } from './tenant-deletion-beginning.js';

/**
 * A tenant as the application names it, found by whoever asks: its slug on a
 * route and on the command line. Its name is what the operator has to type, so
 * it comes from the application and never from the request.
 */
export type TenantToDelete = Pick<AdminTenantDetail, 'id' | 'slug' | 'name'>;

/** What the platform keeps of a tenant that decides its deletion, read beside a transaction or on one. */
export interface Standing {
    /** Whether its deletion has begun, a closed one included: its `deleting` reason is never lifted. */
    readonly begun: boolean;
    /** Every reason of the tenant, lifted ones included. */
    readonly reasons: readonly TenantAccessHold[];
    /** The end that decides its deletion, or null where no open `ended` reason names one. */
    readonly deciding: DecidingEnd | null;
    readonly subscriber: SubscriberRecord | null;
    /** The tenant's contracts beside that end, or null where there is no end. */
    readonly contracts: ContractsBesideAnEnd | null;
}

/** What is read beside every transaction. */
export interface ReadBeside {
    readonly verdict: InstallationMarkVerdict;
    /** Whether the subscription that ended is a pilot, and the change of plan still due on it. */
    readonly pilot: Pick<PilotReading, 'isPilot' | 'changeDueSince'>;
    /**
     * What the tenant's account comes to that nobody has charged yet
     * (`SC-ADM-079`); null where it cannot be worked out (`SC-PRIV-034`).
     */
    readonly uncharged: TenantUncharged | null;
    /** The downloads of the export offered for the deciding end, the oldest first. */
    readonly downloads: readonly TenantExportDownload[];
}

/** Everything a deletion is weighed from. */
export interface Found extends Standing, ReadBeside {
    readonly tenant: TenantToDelete;
}

/** The moment a deletion is weighed at, and the zone its days are read in. */
export interface At {
    readonly now: Date;
    readonly timeZone: string;
}

/** What `found` shows of the tenant, whether or not it can be deleted. */
function shownOf(
    { tenant, reasons, deciding, downloads, ...asked }: Found,
    at: At,
): Omit<AdminTenantDeletionPreviewRefused, 'refusal'> {
    const end = deciding?.end ?? null;
    return {
        tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name },
        deletesOn: end?.deletesOn ?? null,
        dayHasCome: end !== null && deletionDayHasCome(end, dayInZone(at.now, at.timeZone)),
        heldBy: deletionHeldBy(holdInputsOf({ reasons, ...asked })),
        heldPastDay: heldPastDayAsText(end?.deletionHeld ?? null, at.timeZone),
        exportOfferedFrom: end?.recordedAt.toISOString() ?? null,
        exportBlockedBySuspension: end !== null && suspendedBetween(reasons, end.endsAt, at.now),
        downloads: downloads.map((download) => ({
            at: download.downloadedAt.toISOString(),
            size: download.size,
            by: actorRoleOf(download.downloadedBy, 'download.downloadedBy'),
        })),
    };
}

function holdInputsOf(
    found: Pick<Found, 'verdict' | 'subscriber' | 'contracts' | 'pilot' | 'reasons' | 'uncharged'>,
): DeletionHoldInputs {
    return {
        verdict: found.verdict,
        hasSubscriber: found.subscriber !== null,
        contractRunsPastEnd: (found.contracts?.running ?? null) !== null,
        isPilot: found.pilot.isPilot,
        suspended: isSuspended(found.reasons),
        planChangeDue: planChangeHolds(found.pilot, found.contracts?.everContracted ?? false),
        accountUnreadable: found.uncharged === null,
    };
}

/** The preview of a deletion the operator cannot begin, or null where they can. */
export function refusedPreview(found: Found, at: At): AdminTenantDeletionPreviewRefused | null {
    const refusal = operatorDeletionRefusal({
        begun: found.begun,
        end: found.deciding?.end ?? null,
        holds: holdInputsOf(found),
        ...at,
    });
    return refusal && { ...shownOf(found, at), refusal: REFUSED[refusal](found) };
}

/** The preview of the deletion `found`, of a tenant that keeps `keep` itself. */
export function previewOf(
    found: Found,
    keep: readonly TenantKeepLine[],
    at: At,
): AdminTenantDeletionPreview {
    const refused = refusedPreview(found, at);
    if (refused) return refused;
    const end = found.deciding?.end;
    const shown = {
        ...shownOf(found, at),
        refusal: null,
        uncharged: found.uncharged,
        keep,
        categories: OPERATOR_DELETION_CATEGORIES.filter(
            (category) => end && operatorDeletionCategoryRefusal(category, { end, ...at }) === null,
        ),
    };
    return { ...shown, digest: digestOf(shown, found) };
}

/**
 * What held the deletion of `confirmed` past its day, as the operator found it
 * by confirming at `now`: the holds of the platform they were shown. Null before
 * the day, and where nothing holds it but what nobody can tell — whether the
 * subscription is a pilot, what the tenant owes —, since no hold was found then
 * (`SC-ADM-075`).
 */
export function heldPastDayAt(
    confirmed: AdminTenantDeletionPreviewAllowed,
    now: Date,
): TenantDeletionHeldPastDay | null {
    if (!confirmed.dayHasCome) return null;
    const by = PLATFORM_DELETION_HOLDS.filter((hold) =>
        confirmed.heldBy.some(({ reason }) => reason === hold),
    );
    return by.length > 0 ? { from: now, by } : null;
}

/**
 * The fingerprint of what the operator is shown: SHA-256 over its canonical
 * JSON, with the end and the subscriber the record would name. The moment it
 * was weighed at is not in it, so a confirmation a minute later is of the same
 * preview; nor is the order the application listed its lines in, which says
 * nothing.
 */
function digestOf(
    shown: Omit<AdminTenantDeletionPreviewAllowed, 'digest'>,
    { deciding, subscriber }: Found,
): string {
    const keep = [...shown.keep].sort((a, b) => (a.category < b.category ? -1 : 1));
    const held = {
        ...shown,
        keep,
        subscriptionEndId: deciding?.end.id,
        subscriberId: subscriber?.id,
    };
    return createHash('sha256').update(canonicalJson(held)).digest('hex');
}

/** A refusal that names the deletion day, which a page writes in its own format. */
export function namingTheDay(
    code: TenantDeletionErrorCode,
    deletesOn: CalendarDay | null,
): PlatformErrorBody {
    return { ...codedError(code, { deletesOn }), dayParams: ['deletesOn'] };
}

/** The refusal over the mark, for a deletion the rule refused over it. */
function ofTheMark({ verdict }: Found): PlatformErrorBody {
    const mark = deletionHeldByTheMark(verdict);
    if (!mark) throw new Error('A deletion was refused over a mark that holds none.');
    return refusedByTheMark(mark);
}

/** How each refusal of the rule is answered. */
const REFUSED: Readonly<Record<OperatorDeletionRefusal, (found: Found) => PlatformErrorBody>> = {
    'deletion-begun': ({ tenant }) =>
        codedError(TENANT_ACCESS_ERROR_CODES.TENANT_DELETION_BEGUN, { tenantId: tenant.id }),
    'no-end': () => codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_NO_END),
    'installation-unmarked': ofTheMark,
    'installation-differs': ofTheMark,
    'no-subscriber': () => codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_NO_SUBSCRIBER),
    'contract-runs-past-end': ({ contracts }) =>
        codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_CONTRACT_STILL_RUNNING, {
            contractId: contracts?.running?.id,
        }),
    'not-early': ({ deciding }) =>
        namingTheDay(
            TENANT_DELETION_ERROR_CODES.TENANT_DELETION_LEFT_TO_THE_RUN,
            deciding?.end.deletesOn ?? null,
        ),
};
