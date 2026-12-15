// What the operator is shown of a halted deletion before resuming it, and what
// they give to resume it (`SC-PRIV-031`), composed from what was found.

import { createHash } from 'node:crypto';

import { ConflictException } from '@nestjs/common';
import {
    TENANT_DELETION_ERROR_CODES,
    canonicalJson,
    commercialBaselineOf,
    commercialRecordLost,
    deletionHeldByTheMark,
    withDays,
    type AdminTenantDeletionResumptionPreview,
    type AdminTenantDeletionResumptionPreviewAllowed,
    type CommercialRecordCounts,
    type InstallationMarkVerdict,
    type TenantDeletionFailure,
    type TenantDeletionLossAccepted,
    type TenantDeletionRecord,
    type TenantDeletionRecordHalt,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';
import { refusedByTheMark, textOf, writtenReason } from './operator-confirmation.js';

/**
 * The record of a deletion a run halted, which nothing but a resumption takes
 * up again, with the failure the halt was kept with.
 */
export type HaltedDeletion = TenantDeletionRecord & {
    readonly halt: TenantDeletionRecordHalt;
    readonly lastFailure: TenantDeletionFailure;
};

/**
 * What the operator resumes a deletion with. Judged here alone, so that whoever
 * asks is refused with the same codes: every part may arrive as any value, and
 * one that is not what it has to be counts as not given.
 */
export interface DeletionResumptionConfirmation {
    /** The `digest` of the preview the operator looked at. */
    readonly previewDigest?: unknown;
    /** True where the operator accepts the loss the preview showed. */
    readonly acceptLoss?: unknown;
    /** Why they accept it, in their words, which are asked to name nobody. */
    readonly reason?: unknown;
}

/** The preview of `deletion`, its subscriber's commercial record counted as `now`. */
export function resumptionPreviewOf(
    deletion: HaltedDeletion,
    now: CommercialRecordCounts,
    verdict: InstallationMarkVerdict,
    timeZone: string,
): AdminTenantDeletionResumptionPreview {
    const before = commercialBaselineOf(deletion);
    // A run halts a deletion over these counts alone, so it has them.
    if (!before) throw new Error('A halted deletion has no commercial record to count against.');
    const halted = {
        tenantId: deletion.tenantId,
        deletesOn: deletion.deletesOn,
        halt: deletion.halt,
        store: deletion.lastFailure.store,
        haltedAt: deletion.lastFailure.at.toISOString(),
    };
    const shown = {
        ...withDays(halted, ['haltedAt'], timeZone),
        before,
        now,
        lost: commercialRecordLost(before, now),
    };
    const mark = deletionHeldByTheMark(verdict);
    if (mark) return { ...shown, refusal: refusedByTheMark(mark) };
    return { ...shown, refusal: null, digest: digestOf(shown) };
}

/**
 * The fingerprint of what the operator is shown: SHA-256 over its canonical
 * JSON. The tenant and the moment of the halt are in it, so it is of this halt
 * alone; the moment it was counted at is not, so a resumption a minute later is
 * of the same preview.
 */
function digestOf(shown: object): string {
    return createHash('sha256').update(canonicalJson(shown)).digest('hex');
}

/**
 * The loss the operator accepts with the resumption of `preview`, which they
 * confirmed, or null where the commercial record is whole again and they accept
 * none.
 *
 * Refused with `409` where parts are missing and nobody accepts it, and where
 * a loss is accepted or a reason given although nothing is missing: the record
 * of the deletion would not keep their words. Refused with `422` where a loss
 * is accepted without a reason that can be kept.
 */
export function acceptedLoss(
    { now, lost }: AdminTenantDeletionResumptionPreviewAllowed,
    { acceptLoss, reason }: DeletionResumptionConfirmation,
): TenantDeletionLossAccepted | null {
    const accepts = acceptLoss === true;
    if (lost.length === 0) {
        if (!accepts && textOf(reason).trim() === '') return null;
        throw new ConflictException(
            codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_NO_LOSS_TO_ACCEPT),
        );
    }
    if (!accepts) {
        throw new ConflictException(
            codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_RECORD_STILL_SHORT, { lost }),
        );
    }
    return {
        reason: writtenReason(
            reason,
            TENANT_DELETION_ERROR_CODES.TENANT_DELETION_LOSS_REASON_REQUIRED,
        ),
        counts: now,
    };
}
