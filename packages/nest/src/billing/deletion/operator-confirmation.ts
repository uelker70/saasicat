// What the operator's two acts on a deletion — deleting a tenant with their own
// hand (`SC-ADM-020`) and resuming a halted deletion (`SC-PRIV-031`) — are
// confirmed and refused with alike: the preview they looked at, the reason they
// wrote, and the installation's mark.

import {
    ConflictException,
    UnprocessableEntityException,
    type HttpException,
} from '@nestjs/common';
import {
    OPERATOR_DELETION_REASON_MAX_LENGTH,
    TENANT_DELETION_ERROR_CODES,
    operatorReasonRefusal,
    type PlatformErrorBody,
    type TenantDeletionErrorCode,
    type TenantDeletionMarkHalt,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';

/** A preview the operator can act on: its fingerprint is what they confirm. */
interface PreviewAllowed {
    readonly refusal: null;
    readonly digest: string;
}

/** A preview the operator cannot act on, with why. */
interface PreviewRefused {
    readonly refusal: PlatformErrorBody;
}

/**
 * `preview` where the operator can act on it and `previewDigest`, as they sent
 * it, names it. Refused otherwise: with why they cannot, or with `preview`
 * itself where they named another or none, so that what is done is what they
 * confirmed (`SC-UI-017`).
 */
export function confirmedPreview<Allowed extends PreviewAllowed>(
    preview: Allowed | PreviewRefused,
    previewDigest: unknown,
): Allowed {
    if (preview.refusal !== null) throw new ConflictException(preview.refusal);
    if (previewDigest !== preview.digest) throw previewChanged(preview);
    return preview;
}

export function previewChanged(preview: PreviewAllowed): HttpException {
    return new ConflictException({
        ...codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_PREVIEW_CHANGED),
        preview,
    });
}

/** `value` where it is text; anything else counts as nothing given. */
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * The reason the operator wrote, as they wrote it, or refused with `422`:
 * with `missing` where there is none.
 */
export function writtenReason(value: unknown, missing: TenantDeletionErrorCode): string {
    const reason = textOf(value);
    switch (operatorReasonRefusal(reason)) {
        case null:
            return reason;
        case 'empty':
            throw new UnprocessableEntityException(codedError(missing));
        case 'too-long':
            throw new UnprocessableEntityException(
                codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_REASON_TOO_LONG, {
                    max: OPERATOR_DELETION_REASON_MAX_LENGTH,
                }),
            );
        case 'invalid-character':
            throw new UnprocessableEntityException(
                codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_REASON_INVALID_CHARACTER),
            );
    }
}

/** The code each state of the installation's mark that holds every deletion is refused with. */
const MARK_REFUSED: Readonly<Record<TenantDeletionMarkHalt['reason'], TenantDeletionErrorCode>> = {
    'installation-unmarked': TENANT_DELETION_ERROR_CODES.TENANT_DELETION_INSTALLATION_UNMARKED,
    'installation-differs': TENANT_DELETION_ERROR_CODES.TENANT_DELETION_INSTALLATION_DIFFERS,
};

/** A refusal over the installation's mark: the identifier expected, and the one found where there is one. */
export function refusedByTheMark({ reason, ...identifiers }: TenantDeletionMarkHalt) {
    return codedError(MARK_REFUSED[reason], identifiers);
}
