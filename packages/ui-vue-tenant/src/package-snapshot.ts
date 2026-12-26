// What a package snapshot says, read for a person. The snapshot is JSON the
// application froze when the subscription was concluded: the fields
// `PackageSnapshotShape` names, or the checkout offer as a whole, which names
// its plan by `planKey`, writes its rhythm in lower case, keeps its price in
// `priceBreakdown` and carries the name each of its lines was offered under.

import type { PackageSnapshotShape } from '@saasicat/ui-vue';

/** The name under which the offer listed a line of `kind`, for the version `versionId` where given. */
function offeredTitle(
    snapshot: PackageSnapshotShape,
    kind: 'plan' | 'bundle',
    versionId?: string,
): string | undefined {
    const lines = snapshot.lineItems;
    if (!Array.isArray(lines)) return undefined;
    for (const line of lines) {
        if (typeof line !== 'object' || line === null) continue;
        if (!('kind' in line) || line.kind !== kind) continue;
        if (
            versionId !== undefined &&
            !('sourceVersionId' in line && line.sourceVersionId === versionId)
        ) {
            continue;
        }
        const title = 'titleSnapshot' in line ? line.titleSnapshot : undefined;
        if (typeof title === 'string' && title !== '') return title;
    }
    return undefined;
}

/** The plan concluded, by the name it was offered under, else by what `planName` calls its key. */
export function concludedPlanName(
    snapshot: PackageSnapshotShape,
    planName: (planKey: string) => string,
): string | null {
    const offered = snapshot.label || offeredTitle(snapshot, 'plan');
    if (offered) return offered;
    const key = snapshot.planId ?? snapshot.planKey;
    return typeof key === 'string' && key !== '' ? planName(key) : null;
}

export function concludedCycle(snapshot: PackageSnapshotShape): 'MONTHLY' | 'YEARLY' | null {
    const cycle = String(snapshot.billingCycle ?? '').toUpperCase();
    return cycle === 'MONTHLY' || cycle === 'YEARLY' ? cycle : null;
}

/** What a period costs in all, discounts taken off; `null` where the snapshot does not say. */
export function concludedTotalNet(snapshot: PackageSnapshotShape): number | null {
    if (snapshot.priceTotalNet != null) return snapshot.priceTotalNet;
    const breakdown = snapshot.priceBreakdown;
    if (typeof breakdown !== 'object' || breakdown === null) return null;
    const total = 'effectiveNet' in breakdown ? breakdown.effectiveNet : null;
    return typeof total === 'number' ? total : null;
}

export interface ConcludedAddOns {
    names: string[];
    /** How many neither the offer, the catalogue nor a booking names. */
    unnamed: number;
}

/** The add-ons concluded with the plan; `null` where the snapshot does not say. */
export function concludedAddOns(
    snapshot: PackageSnapshotShape,
    bundleName: (bundleVersionId: string) => string | null | undefined,
): ConcludedAddOns | null {
    if (!Array.isArray(snapshot.bundleVersionIds)) return null;
    const names: string[] = [];
    let unnamed = 0;
    for (const id of snapshot.bundleVersionIds) {
        const name = offeredTitle(snapshot, 'bundle', id) ?? bundleName(id);
        if (name) names.push(name);
        else unnamed += 1;
    }
    return { names, unnamed };
}
