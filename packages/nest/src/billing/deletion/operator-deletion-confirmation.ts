// What the operator gives to confirm the deletion of a tenant, and what of it
// does not hold (`SC-ADM-019`, `SC-ADM-020`).

import { UnprocessableEntityException } from '@nestjs/common';
import {
    OPERATOR_DELETION_CATEGORIES,
    TENANT_DELETION_ERROR_CODES,
    typedNameMatches,
    type AdminTenantDeletionPreviewAllowed,
    type TenantDeletionByOperator,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';
import { textOf, writtenReason } from './operator-confirmation.js';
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
    const reason = writtenReason(
        confirmation.reason,
        TENANT_DELETION_ERROR_CODES.TENANT_DELETION_REASON_REQUIRED,
    );
    return { category, reason, confirmedAt };
}
