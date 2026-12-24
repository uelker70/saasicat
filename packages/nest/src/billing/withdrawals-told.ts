// What a subscription was told of the features withdrawn, as its agreement
// counts it: what a withdrawal reduces and whether it opens an end at once are
// both read from here, so the two never answer differently.
//
// An agreement concluded after an end — a return, an offer taken then — was
// concluded with every withdrawal announced before it shown, at the price
// offered (`SC-CAT-018`). So those count for nothing in it, and one announced
// since it was concluded counts as it does for everybody.

import type {
    FeatureWithdrawalRecord,
    FeatureWithdrawalRepository,
    FeatureWithdrawnNotice,
    SubscriptionContractRecord,
    SubscriptionEndPort,
    SubscriptionNoticeRepository,
} from '@saasicat/core';

import type { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import { agreementAt } from './charges/agreements.js';

/** One withdrawal a subscription was told of, with the withdrawal as it stands. */
export interface ToldWithdrawal {
    readonly notice: FeatureWithdrawnNotice;
    readonly withdrawal: FeatureWithdrawalRecord;
}

/** Where it is read. Without `contracts` and `ends` nothing tells of an earlier agreement. */
export interface WithdrawalsToldSources {
    readonly withdrawals: Pick<FeatureWithdrawalRepository, 'list'>;
    readonly notices: Pick<SubscriptionNoticeRepository, 'listForSubscription'>;
    readonly contracts: Pick<SubscriptionContractService, 'list'> | null;
    readonly ends: Pick<SubscriptionEndPort, 'listEndsOfTenant'> | null;
}

/** What counts in an agreement, and the contracts it consists of so far. */
export interface WithdrawalsToldIn {
    readonly told: readonly ToldWithdrawal[];
    readonly contracts: readonly SubscriptionContractRecord[];
}

/**
 * The withdrawals `subscription` was told of that count in the agreement it is
 * under at `at`. An agreement is read only where it was told of any.
 */
export async function withdrawalsToldIn(
    { withdrawals, notices, contracts, ends }: WithdrawalsToldSources,
    { tenantId, id }: { readonly tenantId: string; readonly id: string },
    at: Date,
): Promise<WithdrawalsToldIn> {
    const received = (await notices.listForSubscription(id)).filter(
        (record) => record.kind === 'feature-withdrawn',
    );
    if (received.length === 0) return { told: [], contracts: [] };
    const [known, ofTenant, recordedEnds] = await Promise.all([
        withdrawals.list(),
        contracts?.list({ tenantId }) ?? [],
        ends?.listEndsOfTenant(tenantId) ?? [],
    ]);
    const ended = recordedEnds
        .filter(({ subscriptionId }) => subscriptionId === id)
        .map(({ endsAt }) => endsAt);
    const agreement = agreementAt(ofTenant, at, ended);
    const { concludedAt } = agreement;
    const counting = new Map(
        known
            .filter(({ announcedAt }) => concludedAt === null || announcedAt >= concludedAt)
            .map((withdrawal) => [withdrawal.id, withdrawal]),
    );
    const told = received.flatMap((record) => {
        // SAFETY: a record of this kind is written with the notice of that kind.
        const notice = record.content as FeatureWithdrawnNotice;
        const withdrawal = counting.get(notice.withdrawalId);
        return withdrawal ? [{ notice, withdrawal }] : [];
    });
    return { told, contracts: agreement.contracts };
}
