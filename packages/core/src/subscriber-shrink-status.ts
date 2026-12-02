// Where a subscriber's reduction stands, decided in one place for the run that
// reduces it and for the record that shows it, as a tenant's deletion is
// (`tenant-deletion-status.ts`).
//
// A begun reduction is its record's: halted by the installation's mark or an
// account the file no longer names, which the run asks before every gateway
// call, or under way. One not begun follows the verdict on the subscriber; the
// mark and the accounts halt it only where it would run, so a subscriber with
// a live tenant or with nothing left to forget says so in any database, and
// one already reduced says what it lost.

import type { InstallationMarkVerdict } from './installation-mark.types.js';
import type { SubscriberClaim, SubscriberShrinkVerdict } from './subscriber-claims.js';
import type {
    SubscriberShrinkFailure,
    SubscriberShrinkForgotten,
    SubscriberShrinkHalt,
    SubscriberShrinkRecord,
} from './subscriber-shrink.types.js';

/** Where a subscriber's reduction stands. */
export type SubscriberShrinkStatus =
    | { readonly kind: 'live' }
    /** Nothing is held, and it was never reduced, or its last reduction was abandoned. */
    | { readonly kind: 'nothing-held' }
    | { readonly kind: 'held'; readonly claims: readonly SubscriberClaim[] }
    | { readonly kind: 'due' }
    | { readonly kind: 'halted'; readonly halt: SubscriberShrinkHalt }
    | {
          readonly kind: 'running';
          readonly startedAt: Date;
          /** The gateway customers not yet confirmed gone. */
          readonly customersLeft: number;
          /** A failure a run met, which the next run retries. */
          readonly lastFailure: SubscriberShrinkFailure | null;
      }
    | {
          readonly kind: 'shrunk';
          readonly closedAt: Date;
          readonly forgotten: SubscriberShrinkForgotten;
      };

/** What decides where a subscriber's reduction stands. */
export interface SubscriberShrinkStatusInput {
    readonly verdict: SubscriberShrinkVerdict;
    /** The reduction under way, or `null`. */
    readonly open: SubscriberShrinkRecord | null;
    /** The reduction closed last, or `null`. */
    readonly latest: SubscriberShrinkRecord | null;
    /** Whether the database is the installation's own (`SC-PRIV-021`). */
    readonly mark: InstallationMarkVerdict;
    /** Whether a gateway customer of the subscriber's is at an account the file no longer names. */
    readonly unconfigured: boolean;
}

/** What halts a reduction that would run: the mark first, as the run asks it first. */
function haltOf(input: SubscriberShrinkStatusInput): SubscriberShrinkHalt | null {
    if (input.mark.kind === 'unmarked') return 'installation-unmarked';
    if (input.mark.kind === 'differs') return 'installation-differs';
    return input.unconfigured ? 'gateway-account-unconfigured' : null;
}

/** Where a subscriber's reduction stands. */
export function subscriberShrinkStatusOf(
    input: SubscriberShrinkStatusInput,
): SubscriberShrinkStatus {
    const { verdict, open, latest } = input;
    if (open) {
        const halt = haltOf(input);
        if (halt) return { kind: 'halted', halt };
        return {
            kind: 'running',
            startedAt: open.startedAt,
            customersLeft: open.customers.filter((customer) => customer.forgottenAt === null)
                .length,
            lastFailure: open.lastFailure,
        };
    }
    if (verdict.kind === 'live') return { kind: 'live' };
    if (verdict.kind === 'nothing-to-forget') {
        return latest?.outcome === 'shrunk' && latest.closedAt && latest.forgotten
            ? { kind: 'shrunk', closedAt: latest.closedAt, forgotten: latest.forgotten }
            : { kind: 'nothing-held' };
    }
    const halt = haltOf(input);
    if (halt) return { kind: 'halted', halt };
    return verdict.kind === 'held' ? { kind: 'held', claims: verdict.claims } : { kind: 'due' };
}
