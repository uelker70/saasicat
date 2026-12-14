// What the operator gives to confirm the deletion of a tenant, and what of it
// does not hold (`SC-ADM-019`, `SC-ADM-020`).

import {
    ConflictException,
    UnprocessableEntityException,
    type HttpException,
} from '@nestjs/common';
import {
    OPERATOR_DELETION_CATEGORIES,
    OPERATOR_DELETION_REASON_MAX_LENGTH,
    TENANT_DELETION_ERROR_CODES,
    operatorReasonRefusal,
    typedNameMatches,
    type AdminTenantDeletionPreview,
    type AdminTenantDeletionPreviewAllowed,
    type OperatorReasonRefusal,
    type PlatformErrorCode,
    type TenantDeletionByOperator,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';
import { namingTheDay } from './operator-deletion-preview.js';

/**
 * What the operator confirms a deletion with. Judged here alone, so a page and
 * the command line are refused with the same codes: every part may arrive as
 * any JSON value, and one that is no text is refused as a missing one.
 */
export interface OperatorDeletionConfirmation {
    /** The `digest` of the preview the operator looked at. */
    readonly previewDigest?: unknown;
    /** The tenant's name as the operator typed it. */
    readonly typedName?: unknown;
    /** One of the preview's `categories`. */
    readonly category?: unknown;
    /** The reason in the operator's words, which are asked to name nobody. */
    readonly reason?: unknown;
}

/**
 * `preview` where the operator can begin the deletion and `confirmation` names
 * it. Refused otherwise: with why it cannot be begun, or with `preview` itself
 * where the confirmation names another or none, so that what is begun is what
 * the operator confirmed (`SC-UI-017`).
 */
export function confirmedPreview(
    preview: AdminTenantDeletionPreview,
    confirmation: OperatorDeletionConfirmation,
): AdminTenantDeletionPreviewAllowed {
    if (preview.refusal !== null) throw new ConflictException(preview.refusal);
    if (confirmation.previewDigest !== preview.digest) throw previewChanged(preview);
    return preview;
}

export function previewChanged(preview: AdminTenantDeletionPreviewAllowed): HttpException {
    return new ConflictException({
        ...codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_PREVIEW_CHANGED),
        preview,
    });
}

/** The code each refusal of a written reason is answered with. */
const REASON_REFUSED: Readonly<Record<OperatorReasonRefusal, PlatformErrorCode>> = {
    empty: TENANT_DELETION_ERROR_CODES.TENANT_DELETION_REASON_REQUIRED,
    'too-long': TENANT_DELETION_ERROR_CODES.TENANT_DELETION_REASON_TOO_LONG,
    'invalid-character': TENANT_DELETION_ERROR_CODES.TENANT_DELETION_REASON_INVALID_CHARACTER,
};

/** `value` where it is text; anything else counts as nothing given. */
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * What the operator gave beside the digest of `preview`, as the record keeps it,
 * or refused with `422`: first the name, which says whether it is this tenant
 * that is meant, then the kind of reason, then its text.
 */
export function confirmedByOperator(
    preview: AdminTenantDeletionPreviewAllowed,
    confirmation: OperatorDeletionConfirmation,
    confirmedAt: Date,
): TenantDeletionByOperator {
    const { tenant, deletesOn, categories } = preview;
    if (!typedNameMatches(textOf(confirmation.typedName), tenant.name)) {
        throw new UnprocessableEntityException(
            codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_NAME_NOT_MATCHING, {
                name: tenant.name,
            }),
        );
    }
    const category = OPERATOR_DELETION_CATEGORIES.find((known) => known === confirmation.category);
    if (!category) {
        throw new UnprocessableEntityException(
            codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_CATEGORY_NOT_KNOWN, {
                categories,
            }),
        );
    }
    if (!categories.includes(category)) {
        throw new UnprocessableEntityException(
            namingTheDay(
                TENANT_DELETION_ERROR_CODES.TENANT_DELETION_CATEGORY_NOT_DUE_YET,
                deletesOn,
            ),
        );
    }
    const reason = textOf(confirmation.reason);
    const refused = operatorReasonRefusal(reason);
    if (refused) {
        throw new UnprocessableEntityException(
            codedError(
                REASON_REFUSED[refused],
                refused === 'too-long' ? { max: OPERATOR_DELETION_REASON_MAX_LENGTH } : undefined,
            ),
        );
    }
    return { category, reason, confirmedAt };
}
