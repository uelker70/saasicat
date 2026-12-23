// What the lists of tenants and of subscriptions mark beside a tenant: that
// nobody charges its subscription, and that its subscriber is held back from
// its next contract. One reading for both lists, so they never mark the same
// tenant differently.

import type { SubscriberAttention } from '../../vue/use-subscriber-attention.js';
import type { SubscriptionsWithoutContract } from '../../vue/use-subscriptions-without-contract.js';
import { heldBackPill, type HeldBackMessages, type HeldBackPill } from './held-back.js';

export interface TenantListMarks {
    attention: Pick<SubscriberAttention, 'of'>;
    withoutContract: Pick<SubscriptionsWithoutContract, 'has'>;
}

export interface TenantListPillMessages {
    heldBack: HeldBackMessages;
    withoutContract: string;
}

/** The pills of the tenant `tenantId`, what is charged by nobody first; none where nothing is to mark. */
export function tenantListPills(
    tenantId: string | undefined,
    { attention, withoutContract }: TenantListMarks,
    messages: TenantListPillMessages,
): HeldBackPill[] {
    const heldBack = heldBackPill(attention.of(tenantId), messages.heldBack);
    return [
        ...(withoutContract.has(tenantId)
            ? [{ label: messages.withoutContract, tone: 'warning', icon: 'money_off' } as const]
            : []),
        ...(heldBack ? [heldBack] : []),
    ];
}
