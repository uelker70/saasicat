import type {
    AdminAccountEntry,
    AdminSubscriberAccount,
    SubscriberCharge,
    SubscriberChargeRecord,
    SubscriberChargeSource,
    SubscriberRecord,
    SubscriptionContractRecord,
} from '@saasicat/core';

import { chargeTitles } from './discount-titles.js';

/** Within one period, the order an invoice lists its lines in. */
const SOURCE_ORDER: Record<SubscriberChargeSource, number> = { plan: 0, bundle: 1, discount: 2 };

export interface AccountViewInput {
    subscriber: SubscriberRecord;
    charges: readonly SubscriberChargeRecord[];
    /** The subscriber's contracts, superseded ones included: a charge names the line it came from. */
    contracts: readonly SubscriptionContractRecord[];
    /** The installation's time zone, which says how long a discount runs. */
    timeZone: string;
}

function toWire(charge: SubscriberChargeRecord): SubscriberCharge {
    return {
        ...charge,
        periodStart: charge.periodStart.toISOString(),
        periodEnd: charge.periodEnd.toISOString(),
        bookedAt: charge.bookedAt.toISOString(),
        createdAt: charge.createdAt.toISOString(),
    };
}

function newestFirst(a: SubscriberChargeRecord, b: SubscriberChargeRecord): number {
    return (
        b.bookedAt.getTime() - a.bookedAt.getTime() ||
        b.periodStart.getTime() - a.periodStart.getTime() ||
        SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] ||
        a.id.localeCompare(b.id)
    );
}

/** The account the operator reads: each charge as its invoice calls it, newest first. */
export function accountViewOf(input: AccountViewInput): AdminSubscriberAccount {
    const titleOf = chargeTitles(input);
    const entries: AdminAccountEntry[] = [...input.charges].sort(newestFirst).map((charge) => ({
        charge: toWire(charge),
        title: titleOf(charge),
    }));
    const { subscriber } = input;
    return {
        holder: {
            id: subscriber.id,
            customerNumber: subscriber.customerNumber,
            legalName: subscriber.legalName,
        },
        entries,
    };
}
