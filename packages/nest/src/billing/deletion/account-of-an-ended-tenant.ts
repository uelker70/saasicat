// Whether what a tenant still owes can be worked out before it is deleted
// (`SC-PRIV-033`), asked for everybody who decides on the deletion: the run, the
// operator's page and the operator's own deletion. The account is derived from
// the subscription the application erases, so a deletion past an account nobody
// can read would lose what is owed without anybody knowing how much.
//
// The question is answered by reading alone, so that a page may ask it. A charge
// that can be worked out and not be written is the run's to meet and to try
// again.

import type { Logger } from '@nestjs/common';
import { dayInZone } from '@saasicat/core';

import type { SubscriberChargeService } from '../charges/subscriber-charge.service.js';
import { DeletionLogThrottle } from './deletion-log-throttle.js';
import { failureCodeOf } from './failure-code.js';

/** The accounts, as far as whether they can be worked out is asked of them. */
export type AccountsWorkedOut = Pick<SubscriberChargeService, 'workOutDueCharges'>;

/** Why what a tenant still owes cannot be worked out. */
export interface UnreadableAccount {
    /** As a clause of a log's line. */
    readonly why: string;
    readonly error: unknown;
}

/**
 * Why what `tenantId` owes by `now` cannot be worked out, or null where it can
 * be, and where the installation keeps no accounts (`charges` null). Read
 * inside the caller's RLS bypass; never throws.
 */
export async function unreadableAccountOf(
    charges: AccountsWorkedOut | null,
    tenantId: string,
    now: Date,
): Promise<UnreadableAccount | null> {
    try {
        await charges?.workOutDueCharges(tenantId, now);
        return null;
    } catch (error) {
        return {
            why:
                `what it still owes cannot be worked out (${failureCodeOf(error)}), so the ` +
                'deletion would lose it unseen (SC-PRIV-033)',
            error,
        };
    }
}

/** Asks `unreadableAccountOf` for a page, and says in the server log why, once a day. */
export class AccountReader {
    private readonly said = new DeletionLogThrottle();

    constructor(
        private readonly charges: AccountsWorkedOut | null,
        private readonly logger: Pick<Logger, 'error'>,
    ) {}

    async isUnreadable(tenantId: string, now: Date): Promise<boolean> {
        const unreadable = await unreadableAccountOf(this.charges, tenantId, now);
        if (!unreadable) return false;
        const { why, error } = unreadable;
        // The day only paces the line, so it is read in UTC.
        if (this.said.shouldSay(tenantId, why, dayInZone(new Date(), 'UTC'))) {
            this.logger.error(
                `No run deletes tenant ${tenantId} while ${why}. This is said again when it ` +
                    'changes, and otherwise once a day.',
                error instanceof Error ? error.stack : undefined,
            );
        }
        return true;
    }
}
