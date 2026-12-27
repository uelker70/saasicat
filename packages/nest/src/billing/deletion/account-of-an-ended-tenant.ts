// What a tenant's account comes to that nobody has charged yet (`SC-ADM-077`),
// and whether it can be worked out at all before the tenant is deleted
// (`SC-PRIV-033`), asked for everybody who decides on the deletion: the run, the
// operator's page and the operator's own deletion. The account is derived from
// the subscription the application erases, so whatever is not charged by then is
// lost, and past an account nobody can read without anybody knowing how much.
//
// The question is answered by reading alone, so that a page may ask it. A charge
// that can be worked out and not be written is the run's to meet and to try
// again.

import type { Logger } from '@nestjs/common';
import {
    dayInZone,
    sumToCents,
    type NewSubscriberCharge,
    type TenantUncharged,
    type TenantUnchargedAmount,
} from '@saasicat/core';

import type { SubscriberChargeService } from '../charges/subscriber-charge.service.js';
import { DeletionLogThrottle } from './deletion-log-throttle.js';
import { failureCodeOf } from './failure-code.js';

/** The accounts, as far as what is not charged yet is asked of them. */
export type AccountsWorkedOut = Pick<SubscriberChargeService, 'workOutDueCharges'>;

/** Why what a tenant still owes cannot be worked out. */
export interface UnreadableAccount {
    /** As a clause of a log's line. */
    readonly why: string;
    readonly error: unknown;
}

/** What the account comes to that is not charged yet, or why nobody can tell. */
type UnchargedOrUnreadable =
    | { readonly uncharged: TenantUncharged; readonly unreadable: null }
    | { readonly uncharged: null; readonly unreadable: UnreadableAccount };

/** Of an account nothing is open of, and where there is none. */
export const NOTHING_UNCHARGED: TenantUncharged = {
    due: [],
    awaitingRenewal: [],
    upToPlanChange: false,
};

/**
 * What the account of `tenantId` comes to by `now` and nobody has charged yet,
 * or why that cannot be worked out; nothing where the installation keeps no
 * accounts (`charges` null). Read inside the caller's RLS bypass; never throws.
 */
async function unchargedOf(
    charges: AccountsWorkedOut | null,
    tenantId: string,
    now: Date,
): Promise<UnchargedOrUnreadable> {
    try {
        const due = await charges?.workOutDueCharges(tenantId, now);
        const uncharged = due
            ? {
                  due: amountsPerCurrency(due.charges),
                  awaitingRenewal: amountsPerCurrency(due.awaitingRenewal),
                  upToPlanChange: due.changeDueSince !== null,
              }
            : NOTHING_UNCHARGED;
        return { uncharged, unreadable: null };
    } catch (error) {
        const unreadable = {
            why:
                `what it still owes cannot be worked out (${failureCodeOf(error)}), so the ` +
                'deletion would lose it unseen (SC-PRIV-033)',
            error,
        };
        return { uncharged: null, unreadable };
    }
}

/**
 * The net sum of `charges` per currency, in the order of their codes, so that
 * the same account reads the same each time. A currency whose charges and
 * credits come to nothing is left out: nobody loses any money in it.
 */
function amountsPerCurrency(charges: readonly NewSubscriberCharge[]): TenantUnchargedAmount[] {
    return [...new Set(charges.map((charge) => charge.currency))]
        .sort()
        .map((currency) => ({
            currency,
            amountNet: sumToCents(
                ...charges
                    .filter((charge) => charge.currency === currency)
                    .map((charge) => charge.amountNet),
            ),
        }))
        .filter(({ amountNet }) => amountNet !== 0);
}

/** Why what `tenantId` owes by `now` cannot be worked out, or null where it can be (`unchargedOf`). */
export async function unreadableAccountOf(
    charges: AccountsWorkedOut | null,
    tenantId: string,
    now: Date,
): Promise<UnreadableAccount | null> {
    return (await unchargedOf(charges, tenantId, now)).unreadable;
}

/** Reads accounts for a page, and says in the server log why one cannot be read, once a day. */
export class AccountReader {
    private readonly said = new DeletionLogThrottle();

    constructor(
        private readonly charges: AccountsWorkedOut | null,
        private readonly logger: Pick<Logger, 'error'>,
    ) {}

    async isUnreadable(tenantId: string, now: Date): Promise<boolean> {
        return (await this.unchargedOf(tenantId, now)) === null;
    }

    /** What `tenantId`'s account comes to that nobody has charged yet; null where it cannot be read. */
    async unchargedOf(tenantId: string, now: Date): Promise<TenantUncharged | null> {
        const { uncharged, unreadable } = await unchargedOf(this.charges, tenantId, now);
        if (!unreadable) return uncharged;
        const { why, error } = unreadable;
        // The day only paces the line, so it is read in UTC.
        if (this.said.shouldSay(tenantId, why, dayInZone(new Date(), 'UTC'))) {
            this.logger.error(
                `No run deletes tenant ${tenantId} while ${why}. This is said again when it ` +
                    'changes, and otherwise once a day.',
                error instanceof Error ? error.stack : undefined,
            );
        }
        return null;
    }
}
