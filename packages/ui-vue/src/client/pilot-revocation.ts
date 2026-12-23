// What taking a pilot's mark off does to its tenant's deletion, said before it
// is confirmed (`SC-ADM-071`).
//
// The mark holds the deletion of a tenant whose subscription has ended
// (`SC-PRIV-030`). Once the deletion day has come, taking it off is what lets
// the next run delete the tenant, and nobody is reminded again. Where the
// deletion stands and what holds it is the platform's to decide
// (`tenantDeletionStatusOf` in core); this asks only what of it is left once
// the pilot is none.
//
// Framework-free, so it is tested without a browser.

import type { AdminTenantDeletion, CalendarDay, TenantDeletionHaltReason } from '@saasicat/core';

import { formatMessage } from './i18n/format.js';
import type { SaMessages } from './i18n/messages.js';
import {
    deletionReasonPastDayText,
    type TenantDeletionMessages,
    type TenantDeletionWriters,
} from './tenant-deletion-lines.js';

/** What becomes of a tenant's deletion once its subscription is a pilot no longer. */
export type PilotRevocationEffect =
    /** Nothing is to be deleted: the subscription runs. */
    | { readonly kind: 'none' }
    /** The day is still to come, and is kept to. */
    | { readonly kind: 'on-its-day'; readonly deletesOn: CalendarDay }
    /** The day has come, and nothing else holds the deletion. */
    | { readonly kind: 'next-run'; readonly deletesOn: CalendarDay }
    /** The day has come, and something else holds the deletion as well. */
    | {
          readonly kind: 'still-held';
          readonly deletesOn: CalendarDay;
          readonly heldBy: readonly TenantDeletionHaltReason[];
      }
    /** A begun deletion goes on whether or not the tenant is a pilot. */
    | { readonly kind: 'begun' }
    | { readonly kind: 'deleted' };

/** What taking the mark off does to `deletion`, `null` where none is to come. */
export function pilotRevocationEffect(deletion: AdminTenantDeletion | null): PilotRevocationEffect {
    if (!deletion) return { kind: 'none' };
    const { status, record } = deletion;
    switch (status.kind) {
        case 'deleted':
            return { kind: 'deleted' };
        case 'running':
        case 'retrying':
            return { kind: 'begun' };
        case 'scheduled':
            return { kind: 'on-its-day', deletesOn: status.deletesOn };
        case 'due':
            return { kind: 'next-run', deletesOn: status.deletesOn };
        case 'halted': {
            if (record) return { kind: 'begun' };
            const heldBy = status.heldBy.filter((held) => held.reason !== 'pilot');
            return heldBy.length > 0
                ? { kind: 'still-held', deletesOn: status.deletesOn, heldBy }
                : { kind: 'next-run', deletesOn: status.deletesOn };
        }
    }
}

/** The words a revocation is asked with. */
export interface PilotRevocationMessages {
    pilots: SaMessages['pilots']['list'];
    deletion: TenantDeletionMessages;
}

/** The question for a pilot whose tenant's deletion stands as `deletion`. */
export function pilotRevocationText(
    deletion: AdminTenantDeletion | null,
    { pilots, deletion: words }: PilotRevocationMessages,
    write: Pick<TenantDeletionWriters, 'day'>,
): string {
    const effect = pilotRevocationEffect(deletion);
    if (!deletion || effect.kind === 'none') return pilots.revokeMessage;
    const texts = pilots.revokeWithDeletion;
    switch (effect.kind) {
        case 'on-its-day':
            return formatMessage(texts.onItsDay, { day: write.day(effect.deletesOn) });
        case 'next-run':
            return formatMessage(texts.nextRun, { day: write.day(effect.deletesOn) });
        case 'still-held':
            return formatMessage(texts.stillHeld, {
                day: write.day(effect.deletesOn),
                reasons: effect.heldBy
                    .map((held) => deletionReasonPastDayText(held, deletion, words))
                    .join(' '),
            });
        case 'begun':
            return texts.begun;
        case 'deleted':
            return texts.deleted;
    }
}
