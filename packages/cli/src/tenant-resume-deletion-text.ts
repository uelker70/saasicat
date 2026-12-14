import {
    COMMERCIAL_RECORD_FIELDS,
    type AdminTenantDeletionResumed,
    type AdminTenantDeletionResumptionPreview,
    type AdminTenantDeletionResumptionPreviewAllowed,
} from '@saasicat/core';

import { nextCall } from './next-call.js';

/**
 * What is missing of a halted deletion's commercial record, for the terminal,
 * with the call that resumes it. The call names whom the operator acted `as`
 * where they said so. Where a part is missing it accepts the loss and leaves the
 * reason empty: the operator types it, or puts the part back and looks again.
 * Where the deletion cannot be resumed there is no call, and why is left to the
 * refusal the command ends with, so that it is said once.
 */
export function resumptionPreviewText(
    preview: AdminTenantDeletionResumptionPreview,
    as: string | undefined,
): string {
    const { tenantId, deletesOn, haltedDays, store, lost } = preview;
    const standing = [
        `The deletion of tenant ${tenantId} is halted — nothing is written yet.`,
        `Deletion day: ${deletesOn}`,
        `Halted${haltedDays ? ` since ${haltedDays.from}` : ''}` +
            `${store === null ? '' : `, after store ${store} erased`}`,
        "The subscriber's commercial record, as it has to be and as it is:",
        ...recordLines(preview),
    ];
    if (preview.refusal !== null) return standing.join('\n');
    return [
        ...standing,
        ...(lost.length === 0
            ? ['Nothing is missing any more. To let the deletion go on, run:']
            : [
                  'Put back what is missing and look again, or accept exactly this loss. The ' +
                      'reason stays with the record of the deletion; word it so that it names ' +
                      'nobody. To accept it and let the deletion go on, fill in and run:',
              ]),
        `  ${resumingCall(preview, as)}`,
        "The next run then erases what is left of the tenant's data. That cannot be undone.",
    ].join('\n');
}

/** What was resumed, for the terminal. */
export function deletionResumedText({
    tenantId,
    atDays,
    lossAccepted,
}: AdminTenantDeletionResumed): string {
    return (
        `The deletion of tenant ${tenantId} is resumed as of ${atDays.from}; ` +
        (lossAccepted === null ? '' : 'the loss is accepted and kept with its record; ') +
        'the next run goes on with it.'
    );
}

function recordLines({ before, now, lost }: AdminTenantDeletionResumptionPreview): string[] {
    return COMMERCIAL_RECORD_FIELDS.map(
        (part) =>
            `  ${part}: ${before[part]} before, ${now[part]} now` +
            (lost.includes(part) ? ` (${before[part] - now[part]} missing)` : ''),
    );
}

function resumingCall(preview: AdminTenantDeletionResumptionPreviewAllowed, as?: string): string {
    return nextCall([
        'tenants',
        'resume-deletion',
        preview.tenantId,
        ...(as === undefined ? [] : ['--as', as]),
        '--apply',
        '--preview',
        preview.digest,
        ...(preview.lost.length === 0 ? [] : ['--accept-loss', '--reason', '']),
    ]);
}
