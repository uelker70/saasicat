// What a contract grants beside the add-ons on its lines whose end is
// declared. Such an add-on keeps its line, since it is billed until its end,
// and is left out of the contract's entitlements and named there
// (`leftOutBundleVersionIds`): its booking grants it until that day, and
// nothing does after. Every contract the platform composes says so, which is
// also what tells such a line from one for an add-on agreed to beyond an
// earlier booking that ended.

import type {
    ContractLineItemRecord,
    EffectiveLimitsSnapshot,
    SubscriptionContractRecord,
} from '@saasicat/core';

import {
    aggregateContractLineItemEntitlements,
    contractLimits,
    type GrantingLine,
} from '../entitlement/aggregation.js';

type NamesAnAddOn = Pick<ContractLineItemRecord, 'kind' | 'sourceVersionId'>;

type Granting = Pick<SubscriptionContractRecord, 'entitlementSnapshot'> & {
    readonly lineItems: readonly (GrantingLine & NamesAnAddOn)[];
};

/** Whether `line` is for the add-on version `bundleVersionId`. */
export function names(line: NamesAnAddOn, bundleVersionId: string): boolean {
    return line.kind === 'bundle' && line.sourceVersionId === bundleVersionId;
}

/** The add-on versions `contract` names and does not grant, their end being declared. */
export function leftOutOf(
    contract: Pick<SubscriptionContractRecord, 'entitlementSnapshot'>,
): readonly string[] {
    return contract.entitlementSnapshot?.leftOutBundleVersionIds ?? [];
}

/** `lines` less those for one of `bundleVersionIds`. */
export function without<L extends NamesAnAddOn>(
    lines: readonly L[],
    bundleVersionIds: readonly string[],
): L[] {
    return lines.filter((line) => !bundleVersionIds.some((id) => names(line, id)));
}

/**
 * What `contract` grants once its lines are `lineItems` and it leaves
 * `leftOut` out: what it recorded, moved by what the lines grant more or less
 * than before. Not the sum of the lines alone — the application may have
 * recorded limits of the tenant's own, which no line says.
 */
export function grantMovedTo(
    contract: Granting,
    lineItems: Granting['lineItems'],
    leftOut: readonly string[],
): EffectiveLimitsSnapshot {
    const recorded = contractLimits(contract);
    const before = aggregateContractLineItemEntitlements(
        without(contract.lineItems, leftOutOf(contract)),
    );
    const after = aggregateContractLineItemEntitlements(without(lineItems, leftOut));

    const quotas: Record<string, number> = {};
    for (const key of new Set([...Object.keys(recorded.quotas), ...Object.keys(after.quotas)])) {
        quotas[key] = quotaMoved(
            recorded.quotas[key] ?? 0,
            before.quotas[key] ?? 0,
            after.quotas[key] ?? 0,
        );
    }
    const kept = [...recorded.features].filter(
        (key) => !before.features.has(key) || after.features.has(key),
    );
    const gained = [...after.features].filter((key) => !before.features.has(key));
    const snapshot: EffectiveLimitsSnapshot = {
        plan: recorded.plan,
        quotas,
        features: [...new Set([...kept, ...gained])],
    };
    if (leftOut.length > 0) snapshot.leftOutBundleVersionIds = [...leftOut];
    return snapshot;
}

const UNLIMITED = -1;

/**
 * The quota recorded, moved by the difference the lines make; `-1` is
 * unlimited. Never below what the record and the lines both grant: a record
 * that never counted an add-on's line has nothing to give up when it goes.
 */
function quotaMoved(recorded: number, linesBefore: number, linesAfter: number): number {
    if (recorded === UNLIMITED) return linesBefore === UNLIMITED ? linesAfter : UNLIMITED;
    if (linesAfter === UNLIMITED) return UNLIMITED;
    if (linesBefore === UNLIMITED) return recorded;
    return Math.max(recorded + linesAfter - linesBefore, Math.min(recorded, linesAfter));
}
