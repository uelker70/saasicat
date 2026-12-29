// The line a contract carries for a booking that ended because something now
// holds every feature of it — a change of plan, or the booking of another
// add-on. Pure: the caller hands over what was recorded of those ends, the
// bookings as they stand and which lines any contract of the tenant records.
//
// The line is what the account credits the booking's unused rest under, so
// that the credit stands on the invoice of the change that ended it. It is
// part of the agreement, as a withdrawal's reduction is: generated, keyed by
// the booking and the moment it ended, recorded once — the journal reads it
// from the earliest contract that records it — and worth nothing in the
// contract's totals. What it credits is in the account.

import {
    neverInForce,
    type ContractLineItemRecord,
    type SubscriptionBundleRecord,
    type SubscriptionNoticeRecord,
} from '@saasicat/core';

import type { PricedContractLineItem } from '../subscription-contract/contract-line-item-money.js';
import { coveredAddOnTitle } from '../subscription-contract/generated-line-titles.js';
import { isRecord, type ContractCharged } from './charges/charge-entries.js';

/** What `metadata.source` says of a line a booking's end by a change generated. */
export const COVERED_ADD_ON_LINE_SOURCE = 'covered-add-on';

/** A booking's end by a change, as its record names it. */
export interface CoveredAddOnEnd {
    readonly subscriptionBundleId: string;
    readonly bundleVersionId: string;
    readonly bundleName: string;
    readonly coveredBy: string;
    readonly endedAt: Date;
}

/** What a line for a booking's end by a change records of that end. */
export interface CoveredAddOnMark {
    readonly subscriptionBundleId: string;
    readonly bundleVersionId: string;
    readonly endedAt: Date;
}

/** The key the line for one booking's end is recorded under: the booking and the moment. */
export function coveredAddOnSourceKeyOf(subscriptionBundleId: string, endedAt: Date): string {
    return `${COVERED_ADD_ON_LINE_SOURCE}:${subscriptionBundleId}:${endedAt.toISOString()}`;
}

/**
 * A booking's end by a change, read from what its record holds, or null where
 * the record holds something else: the account credits from it, and a value
 * that cannot be read must credit nothing rather than a guess.
 */
export function coveredAddOnEndOf(content: unknown): CoveredAddOnEnd | null {
    if (!isRecord(content) || content.kind !== 'add-on-ended-by-change') return null;
    const { subscriptionBundleId, bundleVersionId, bundleName, coveredBy } = content;
    if (
        typeof subscriptionBundleId !== 'string' ||
        typeof bundleVersionId !== 'string' ||
        typeof bundleName !== 'string' ||
        typeof coveredBy !== 'string'
    ) {
        return null;
    }
    const endedAt = dateOf(content.endedAt);
    if (!endedAt) return null;
    return { subscriptionBundleId, bundleVersionId, bundleName, coveredBy, endedAt };
}

/** The ends of bookings a change recorded among what the subscription was told, as they can be read. */
export function coveredAddOnEndsOf(
    told: readonly Pick<SubscriptionNoticeRecord, 'content'>[],
): CoveredAddOnEnd[] {
    return told.flatMap((record) => {
        const end = coveredAddOnEndOf(record.content);
        return end ? [end] : [];
    });
}

/**
 * The lines a contract taking effect at `effectiveFrom` adds: one for each
 * recorded end whose booking ended then (one that runs on did not), by that
 * moment, and that none of `contracts` — every one of the tenant — records yet.
 */
export function coveredAddOnLines(
    ends: readonly CoveredAddOnEnd[],
    bookings: readonly Pick<SubscriptionBundleRecord, 'id' | 'canceledEffectiveAt'>[],
    contracts: readonly ContractCharged[],
    effectiveFrom: Date,
    billingCycle: 'monthly' | 'yearly',
): PricedContractLineItem[] {
    const recorded = new Set(
        contracts.flatMap((contract) => contract.lineItems.map((line) => line.sourceKey)),
    );
    return ends
        .filter((end) => {
            const booking = bookings.find((one) => one.id === end.subscriptionBundleId);
            return (
                booking?.canceledEffectiveAt?.getTime() === end.endedAt.getTime() &&
                end.endedAt <= effectiveFrom &&
                !recorded.has(coveredAddOnSourceKeyOf(end.subscriptionBundleId, end.endedAt))
            );
        })
        .map((end) => coveredAddOnLine(end, billingCycle));
}

/**
 * The line for one booking's end, said as the subscriber gains from it: what
 * holds the add-on now, and that the rest they paid for is credited.
 */
function coveredAddOnLine(
    end: CoveredAddOnEnd,
    billingCycle: 'monthly' | 'yearly',
): PricedContractLineItem {
    return {
        kind: 'discount',
        sourceKey: coveredAddOnSourceKeyOf(end.subscriptionBundleId, end.endedAt),
        sourceVersionId: null,
        titleSnapshot: coveredAddOnTitle(end.bundleName, end.coveredBy),
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: 0,
        billingCycle,
        minimumTermUntil: null,
        featuresSnapshot: [],
        quotaEffectsSnapshot: {},
        metadata: {
            generated: true,
            source: COVERED_ADD_ON_LINE_SOURCE,
            subscriptionBundleId: end.subscriptionBundleId,
            bundleVersionId: end.bundleVersionId,
            endedAt: end.endedAt.toISOString(),
        },
    };
}

/** The mark a line for a booking's end carries, or null for any other line. */
export function coveredAddOnOf(line: {
    kind: string;
    metadata?: unknown;
}): CoveredAddOnMark | null {
    const metadata = line.metadata;
    if (line.kind !== 'discount' || !isRecord(metadata)) return null;
    if (metadata.generated !== true || metadata.source !== COVERED_ADD_ON_LINE_SOURCE) return null;
    const { subscriptionBundleId, bundleVersionId } = metadata;
    if (typeof subscriptionBundleId !== 'string' || typeof bundleVersionId !== 'string') {
        return null;
    }
    const endedAt = dateOf(metadata.endedAt);
    return endedAt ? { subscriptionBundleId, bundleVersionId, endedAt } : null;
}

/**
 * The earliest contract that records the line for a booking's end at
 * `endedAt`, and that line — where the account credits the end — or null
 * where no contract records it yet. A contract in force on some day goes
 * before one that was in force on none, whose successor carries the line.
 */
export function coveredAddOnLineOf(
    contracts: readonly ContractCharged[],
    subscriptionBundleId: string,
    endedAt: Date,
): { contract: ContractCharged; line: ContractLineItemRecord } | null {
    for (const contract of [...contracts].sort(
        (a, b) =>
            Number(neverInForce(a)) - Number(neverInForce(b)) ||
            a.effectiveFrom.getTime() - b.effectiveFrom.getTime(),
    )) {
        const line = contract.lineItems.find((item) => {
            const mark = coveredAddOnOf(item);
            return (
                mark !== null &&
                mark.subscriptionBundleId === subscriptionBundleId &&
                mark.endedAt.getTime() === endedAt.getTime()
            );
        });
        if (line) return { contract, line };
    }
    return null;
}

function dateOf(value: unknown): Date | null {
    if (typeof value !== 'string') return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}
