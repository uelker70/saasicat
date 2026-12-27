// What becomes of a tenant's deletion once the operator takes away what the
// platform holds it for, said before they confirm it (`SC-ADM-071`).
//
// A pilot's mark and a suspension hold the deletion of a tenant whose
// subscription has ended (`SC-PRIV-030`). Once the deletion day has come,
// taking the one away is what lets the next run delete the tenant, and nobody
// is reminded again. Where the deletion stands and what holds it is the
// platform's to decide (`tenantDeletionStatusOf` in core); this asks only what
// of it is left without that one hold.
//
// Taking one away takes all of it: a tenant has one subscription that is a
// pilot or none, and at most one open suspension, the operator's own. What an
// application keeps back by itself holds no deletion. Whether the subscription
// is a pilot not being known (`pilot-unknown`) is no pilot's mark, so it holds
// on without one, as does an account that cannot be read.
//
// Framework-free, so it is tested without a browser.

import type {
    AdminTenantDeletion,
    CalendarDay,
    PlatformDeletionHold,
    TenantDeletionHaltReason,
} from '@saasicat/core';

import { formatMessage } from './i18n/format.js';
import {
    deletionReasonPastDayText,
    type TenantDeletionMessages,
    type TenantDeletionWriters,
} from './tenant-deletion-lines.js';

/**
 * A hold the operator takes away at the tenant. A change of plan that is due and
 * not made is none: a run takes it away by making the change.
 */
export type ReleasedDeletionHold = Exclude<PlatformDeletionHold, 'plan-change-due'>;

/** What becomes of a tenant's deletion once one of the platform's holds is gone. */
export type DeletionHoldReleaseEffect =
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
    /** A begun deletion goes on whatever the platform held it for before. */
    | { readonly kind: 'begun' }
    | { readonly kind: 'deleted' };

/** What taking `released` away does to `deletion`, `null` where none is to come. */
export function deletionHoldReleaseEffect(
    deletion: AdminTenantDeletion | null,
    released: ReleasedDeletionHold,
): DeletionHoldReleaseEffect {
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
            const heldBy = status.heldBy.filter((held) => held.reason !== released);
            return heldBy.length > 0
                ? { kind: 'still-held', deletesOn: status.deletesOn, heldBy }
                : { kind: 'next-run', deletesOn: status.deletesOn };
        }
    }
}

/**
 * The hold the platform's tenant action `actionKey` takes away; `null` for
 * every other action, an application's own included.
 */
export function deletionHoldReleasedBy(actionKey: string): ReleasedDeletionHold | null {
    switch (actionKey) {
        case 'tenants.reactivate':
            return 'suspended';
        case 'pilots.revoke':
            return 'pilot';
        default:
            return null;
    }
}

/** One sentence per effect, in the words of the hold that is taken away. */
export interface DeletionHoldReleaseSentences {
    onItsDay: string;
    nextRun: string;
    stillHeld: string;
    begun: string;
    deleted: string;
    /** Where the deletion stands could not be read. */
    unreadable: string;
}

export interface DeletionHoldReleaseMessages {
    release: DeletionHoldReleaseSentences;
    deletion: TenantDeletionMessages;
}

/** What the operator is told before `released` goes, or `null` where nothing is to be deleted. */
export function deletionHoldReleaseText(
    deletion: AdminTenantDeletion | null,
    released: ReleasedDeletionHold,
    { release: sentences, deletion: words }: DeletionHoldReleaseMessages,
    write: Pick<TenantDeletionWriters, 'day'>,
): string | null {
    const effect = deletionHoldReleaseEffect(deletion, released);
    if (!deletion || effect.kind === 'none') return null;
    switch (effect.kind) {
        case 'on-its-day':
            return formatMessage(sentences.onItsDay, { day: write.day(effect.deletesOn) });
        case 'next-run':
            return formatMessage(sentences.nextRun, { day: write.day(effect.deletesOn) });
        case 'still-held':
            return formatMessage(sentences.stillHeld, {
                day: write.day(effect.deletesOn),
                reasons: effect.heldBy
                    .map((held) => deletionReasonPastDayText(held, deletion, words))
                    .join(' '),
            });
        case 'begun':
            return sentences.begun;
        case 'deleted':
            return sentences.deleted;
    }
}
