// The operator deletes a tenant with their own hand: where the page offers it,
// what its preview says in words, and what they have to give before it can be
// confirmed (`SC-ADM-020`, `SC-ADM-075`).
//
// Nothing is decided here. Whether the operator can delete a tenant is core's
// rule, asked of the view the page was answered; what the deletion would do,
// which kinds of reason can be given and why it is refused is the preview's to
// say. Only what the operator still has to give is checked before it is sent,
// with core's rules for it, so that a request the server would refuse is not a
// button that can be pressed.
//
// Framework-free, so it is tested without a browser.

import {
    OPERATOR_DELETION_REASON_MAX_LENGTH,
    TENANT_DELETION_ERROR_CODES,
    operatorDeletionRefusalOf,
    operatorReasonRefusal,
    type AdminTenantDeletion,
    type AdminTenantDeletionPreview,
    type AdminTenantDeletionPreviewAllowed,
    type OperatorDeletionCategory,
    type PlatformErrorBody,
} from '@saasicat/core';

import { AdminError, toAdminError } from './admin-error.js';
import { formatMessage } from './i18n/format.js';
import { keepLineLabel } from './keep-line-label.js';
import {
    deletionReasonText,
    type TenantDeletionMessages,
    type TenantDeletionPageWriters,
    type TenantDeletionRecordMessages,
} from './tenant-deletion-lines.js';

/**
 * How the operator's deletion is meant: before its day, or past it where only the platform holds
 * it.
 */
export type OperatorDeletionOffer = 'early' | 'held';

/** How the operator can delete the tenant whose deletion stands so, or `null` where they cannot. */
export function operatorDeletionOffer(
    deletion: Pick<AdminTenantDeletion, 'status' | 'record'> | null,
): OperatorDeletionOffer | null {
    if (!deletion || operatorDeletionRefusalOf(deletion) !== null) return null;
    return deletion.status.kind === 'scheduled' ? 'early' : 'held';
}

/** What the operator enters beside the tenant's name. */
export interface TenantDeletionDraft {
    category: OperatorDeletionCategory | null;
    reason: string;
}

export const emptyTenantDeletionDraft = (): TenantDeletionDraft => ({ category: null, reason: '' });

/** What the operator confirms the deletion with, as the server takes it. */
export interface TenantDeletionConfirmation {
    /** The digest of the preview they looked at (`SC-UI-017`). */
    previewDigest: string;
    /** The tenant's name as they typed it. */
    typedName: string;
    category: OperatorDeletionCategory;
    /** As they wrote it. */
    reason: string;
}

/**
 * The kind of reason that counts: the one chosen while `preview` still offers
 * it; the only one there is where no other could be chosen; else none.
 */
export function chosenDeletionCategory(
    draft: TenantDeletionDraft,
    preview: AdminTenantDeletionPreview | null,
): OperatorDeletionCategory | null {
    if (!preview || preview.refusal !== null) return null;
    const { categories } = preview;
    if (categories.length === 1) return categories[0] ?? null;
    return draft.category !== null && categories.includes(draft.category) ? draft.category : null;
}

/**
 * The request for what `preview` shows, or `null` while it cannot be made.
 * Whether `typedName` is the tenant's name is the dialog's to see
 * (`typedNameMatches`); everything is sent as it was given.
 */
export function tenantDeletionConfirmationOf(
    draft: TenantDeletionDraft,
    preview: AdminTenantDeletionPreview | null,
    typedName: string,
): TenantDeletionConfirmation | null {
    const category = chosenDeletionCategory(draft, preview);
    if (!preview || preview.refusal !== null || category === null) return null;
    if (operatorReasonRefusal(draft.reason) !== null) return null;
    return { previewDigest: preview.digest, typedName, category, reason: draft.reason };
}

/** The error a refusal the server words as a body stands for, to be worded as any other. */
export function tenantDeletionRefusalError(refusal: PlatformErrorBody): AdminError {
    return new AdminError({ code: refusal.code, detail: refusal.message, body: refusal });
}

/**
 * Why the reason as written so far cannot be kept, as the server would refuse
 * it, or `null`. One not written yet is no mistake to point at; the deletion
 * cannot be confirmed without it all the same.
 */
export function operatorReasonProblem(reason: string): AdminError | null {
    switch (operatorReasonRefusal(reason)) {
        case 'too-long':
            return new AdminError({
                code: TENANT_DELETION_ERROR_CODES.TENANT_DELETION_REASON_TOO_LONG,
                body: { params: { max: OPERATOR_DELETION_REASON_MAX_LENGTH } },
            });
        case 'invalid-character':
            return new AdminError({
                code: TENANT_DELETION_ERROR_CODES.TENANT_DELETION_REASON_INVALID_CHARACTER,
            });
        case 'empty':
        case null:
            return null;
    }
}

const CONFLICT = 409;

/**
 * What stands in place of `shown` after the server refused its confirmation
 * with `err`: the preview it computed anew, or the refusal where the tenant
 * cannot be deleted any more. `null` where the failure says nothing of it — an
 * input, a right, an answer that did not come —, so what is shown stays.
 */
export function standsAfterRefusal(
    err: unknown,
    shown: AdminTenantDeletionPreview,
): AdminTenantDeletionPreview | null {
    const failure = toAdminError(err);
    if (failure.status !== CONFLICT || failure.code === undefined) return null;
    if (failure.code === TENANT_DELETION_ERROR_CODES.TENANT_DELETION_PREVIEW_CHANGED) {
        // SAFETY: the platform refuses with this code only beside the preview
        // it computed for the same tenant, under `preview`.
        const body = failure.body as { preview?: AdminTenantDeletionPreview } | undefined;
        return body?.preview ?? null;
    }
    // SAFETY: a conflict that carries a code is one of the platform's own
    // refusals, whose body is the one its preview would name.
    const refusal = failure.body as PlatformErrorBody;
    const { tenant, deletesOn, dayHasCome, heldBy, heldPastDay, downloads } = shown;
    const { exportOfferedFrom, exportBlockedBySuspension } = shown;
    return {
        tenant,
        deletesOn,
        dayHasCome,
        heldBy,
        heldPastDay,
        exportOfferedFrom,
        exportBlockedBySuspension,
        downloads,
        refusal,
    };
}

/** One fact of the preview, in words. */
export interface TenantDeletionFact {
    label: string;
    lines: string[];
}

/** What deleting the tenant would do, in words. */
export interface TenantDeletionPreviewWording {
    /** What happens once it is confirmed. */
    what: string;
    /**
     * What is lost by it: what is not charged yet, and the export the tenant has not got and
     * cannot get afterwards.
     */
    warnings: string[];
    facts: TenantDeletionFact[];
}

/** The export: since when it is offered, who took it, and that a suspension kept it. */
function exportWordingOf(
    preview: AdminTenantDeletionPreviewAllowed,
    messages: TenantDeletionRecordMessages,
    write: TenantDeletionPageWriters,
): { lines: string[]; warnings: string[] } {
    const words = messages.deletion.byOperator;
    if (preview.exportOfferedFrom === null)
        return { lines: [words.exportNotOffered], warnings: [] };
    const offered = formatMessage(messages.record.exportOffered, {
        moment: write.moment(preview.exportOfferedFrom),
    });
    const blocked = preview.exportBlockedBySuspension ? [messages.record.exportBlocked] : [];
    if (preview.downloads.length === 0) {
        return { lines: [offered], warnings: [words.exportNotTaken, ...blocked] };
    }
    const taken = preview.downloads.map((download) =>
        formatMessage(words.exportTaken, {
            moment: write.moment(download.at),
            size: write.size(download.size),
            by: messages.record.roles[download.by],
        }),
    );
    return { lines: [offered, ...taken, ...blocked], warnings: [] };
}

/**
 * What the deletion takes along of the tenant's account, a sentence for each currency; empty
 * where nothing is open, and where nobody can tell, which the hold it is named by says
 * (`SC-ADM-077`). While a change of plan is due and not made it is not all of it, so it is said
 * of the time before the change, beside what is lost of the time since: the hold says that, and
 * where whether the tenant is a pilot is not known, which hides that hold, it is said here.
 */
function unchargedLinesOf(
    { uncharged, heldBy }: AdminTenantDeletionPreviewAllowed,
    messages: TenantDeletionMessages,
    write: TenantDeletionPageWriters,
): string[] {
    if (!uncharged) return [];
    const { due, awaitingRenewal, upToPlanChange } = uncharged;
    const words = messages.byOperator.uncharged;
    const owed = upToPlanChange ? words.owedBeforeChange : words.owed;
    const credit = upToPlanChange ? words.creditBeforeChange : words.credit;
    const notRenewed = upToPlanChange ? words.notRenewedBeforeChange : words.notRenewed;
    const holdSaysIt = heldBy.some(({ reason }) => reason === 'plan-change-due');
    return [
        ...(upToPlanChange && !holdSaysIt ? [messages.reasons['plan-change-due']] : []),
        ...due.map(({ currency, amountNet }) =>
            formatMessage(amountNet > 0 ? owed : credit, {
                amount: write.money(Math.abs(amountNet), currency),
            }),
        ),
        ...awaitingRenewal.map(({ currency, amountNet }) =>
            formatMessage(notRenewed, { amount: write.money(amountNet, currency) }),
        ),
    ];
}

/** What holds the deletion, or before its day would, and since when it has been held. */
function holdFactsOf(
    { tenant, dayHasCome, heldBy, heldPastDay }: AdminTenantDeletionPreviewAllowed,
    messages: TenantDeletionMessages,
    write: TenantDeletionPageWriters,
): TenantDeletionFact[] {
    const words = messages.byOperator;
    const facts: TenantDeletionFact[] = [];
    if (heldBy.length > 0) {
        facts.push({
            label: dayHasCome ? words.holds : words.wouldHold,
            lines: heldBy.map((held) =>
                deletionReasonText(held, { tenantId: tenant.id, record: null }, messages),
            ),
        });
    }
    if (heldPastDay) {
        facts.push({
            label: words.heldSince,
            lines: [
                formatMessage(words.heldSinceLine, {
                    moment: write.moment(heldPastDay.from),
                    by: heldPastDay.by.map((hold) => words.heldBy[hold]).join(', '),
                }),
            ],
        });
    }
    return facts;
}

/**
 * What `preview` says, in the words of `messages` and for a reader in `locale`:
 * what happens once it is confirmed, what would be lost by it, and the facts the
 * operator weighs.
 */
export function tenantDeletionPreviewWording(
    preview: AdminTenantDeletionPreviewAllowed,
    messages: TenantDeletionRecordMessages,
    write: TenantDeletionPageWriters,
    locale: string,
): TenantDeletionPreviewWording {
    const words = messages.deletion.byOperator;
    const { deletesOn, dayHasCome, keep } = preview;
    const exported = exportWordingOf(preview, messages, write);
    const facts: TenantDeletionFact[] = [];
    if (deletesOn !== null) {
        const day = write.day(deletesOn);
        facts.push({
            label: words.deletesOn,
            lines: [dayHasCome ? formatMessage(words.dayHasCome, { day }) : day],
        });
    }
    facts.push(
        ...holdFactsOf(preview, messages.deletion, write),
        { label: words.export, lines: exported.lines },
        {
            label: messages.record.keep,
            lines:
                keep.length > 0
                    ? keep.map(
                          ({ labels, count }) =>
                              `${keepLineLabel(labels, locale)}: ${write.count(count)}`,
                      )
                    : [messages.record.keepNone],
        },
    );
    return {
        what: dayHasCome ? words.what.held : words.what.early,
        warnings: [...unchargedLinesOf(preview, messages.deletion, write), ...exported.warnings],
        facts,
    };
}
