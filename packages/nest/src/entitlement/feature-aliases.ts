// Feature aliases from `replaces` chains (#39, grandfathering).
//
// Active contracts reference feature keys as frozen snapshots. When a
// feature is replaced in code by a new one (`replaces` on the NEW feature,
// old code deleted), an existing contract with the old key would no longer
// deliver the new feature. These helpers expand the granted features along
// the replaces edges — transitively (A→B→C); cycles are rejected when the
// index is built.
//
// Pure functions, no NestJS DI — testable in isolation; the
// EntitlementService wires them against the DiscoverySnapshot.

import type { DiscoveredFeature } from '@saasicat/core';

/** Old feature key → direct successor keys (from their `replaces`). */
export type ReplacedByIndex = ReadonlyMap<string, readonly string[]>;

type FeatureReplacesSource = Pick<DiscoveredFeature, 'featureKey' | 'replaces'>;

/**
 * Builds the edge index `oldKey → [successorKeys]` from the snapshot's
 * `replaces` declarations. Multiple successors per old key are allowed
 * (feature split: the old key then delivers all successors).
 * Self-references are ignored; cycles (A replaces B, B replaces A) are a
 * code error and throw.
 */
export function buildReplacedByIndex(features: readonly FeatureReplacesSource[]): ReplacedByIndex {
    const index = new Map<string, string[]>();
    for (const feature of features) {
        for (const oldKey of feature.replaces ?? []) {
            if (oldKey === feature.featureKey) continue;
            const list = index.get(oldKey) ?? [];
            list.push(feature.featureKey);
            index.set(oldKey, list);
        }
    }
    for (const list of index.values()) list.sort((a, b) => a.localeCompare(b));
    assertNoReplacesCycle(index);
    return index;
}

/**
 * Expands granted feature keys along the replaces chains: every granted
 * old key transitively also grants its successors. The old keys remain
 * included (defense in depth — guards that still check the old key keep
 * working).
 */
export function expandReplacedFeatures(
    granted: ReadonlySet<string>,
    index: ReplacedByIndex,
): Set<string> {
    const expanded = new Set(granted);
    const worklist = [...granted];
    while (worklist.length > 0) {
        const key = worklist.pop() as string;
        for (const successor of index.get(key) ?? []) {
            if (expanded.has(successor)) continue;
            expanded.add(successor);
            worklist.push(successor);
        }
    }
    return expanded;
}

/**
 * The names `key` goes by today: its successors, followed to the end of their
 * chains, once every one of them has code or was itself replaced by ones that
 * have — and `key` itself until then. A split of which one part is not built yet leaves the old feature in place,
 * since `replaces` does not say which part its code still does.
 */
export function namesOfToday(
    key: string,
    index: ReplacedByIndex,
    hasCode: (key: string) => boolean,
): string[] {
    const isReplaced = (one: string): boolean => {
        const successors = index.get(one) ?? [];
        return (
            successors.length > 0 && successors.every((next) => hasCode(next) || isReplaced(next))
        );
    };
    if (!isReplaced(key)) return [key];
    const names = (index.get(key) ?? []).flatMap((next) => namesOfToday(next, index, hasCode));
    return [...new Set(names)];
}

/** How any feature reads as a grant. */
export interface FeaturesAsGranted {
    /** What holding `features` grants. */
    readonly asGranted: (features: ReadonlySet<string>) => ReadonlySet<string>;
    /** The features that do today what `key` did: `key` itself unless it is replaced. */
    readonly namesOfToday: (key: string) => readonly string[];
}

/**
 * How features read as grants where `index` says what replaced each: with their
 * successors, and without those that have no code yet. The successors come
 * first, since one that is built is granted by way of one that never was.
 */
export function featuresAsGranted(
    index: ReplacedByIndex,
    isPlannedOnly: (key: string) => boolean,
): FeaturesAsGranted {
    return {
        asGranted: (features) =>
            new Set(
                [...expandReplacedFeatures(features, index)].filter((key) => !isPlannedOnly(key)),
            ),
        namesOfToday: (key) => namesOfToday(key, index, (one) => !isPlannedOnly(one)),
    };
}

/**
 * The names a catalogue shows `features` by: those each goes by today and those
 * it grants beside them, each once, without any that was replaced. A split of
 * which one part is not built yet is shown as the old feature and the part that
 * is. A feature planned only stays, since it is advertised without being granted.
 */
export function standingNamesOf(features: readonly string[], granted: FeaturesAsGranted): string[] {
    const names = new Set([
        ...features.flatMap(granted.namesOfToday),
        ...granted.asGranted(new Set(features)),
    ]);
    return [...names].filter((name) => granted.namesOfToday(name).includes(name));
}

/**
 * The names by which the features of a plan or an add-on are weighed against
 * those of another: each list as `standingNamesOf` gives it.
 */
export type StandingNames = (features: readonly string[]) => string[];

/** Where nothing is replaced, a feature goes by the name its version was written with. */
export const namesAsWritten: StandingNames = (features) => [...features];

/** `StandingNames` where `index` says what replaced each feature, and `isPlannedOnly` which have no code yet. */
export function standingNamesBy(
    index: ReplacedByIndex,
    isPlannedOnly: (key: string) => boolean,
): StandingNames {
    if (index.size === 0) return namesAsWritten;
    const granted = featuresAsGranted(index, isPlannedOnly);
    return (features) => standingNamesOf(features, granted);
}

/**
 * DFS cycle detection over the replaces edges. A cycle means: two
 * features replace each other — the alias resolution could not be defined
 * to terminate, so a hard error with the concrete chain.
 */
function assertNoReplacesCycle(index: ReadonlyMap<string, readonly string[]>): void {
    const DONE = 2;
    const IN_PROGRESS = 1;
    const state = new Map<string, number>();

    const visit = (key: string, path: string[]): void => {
        const s = state.get(key);
        if (s === DONE) return;
        if (s === IN_PROGRESS) {
            const cycleStart = path.indexOf(key);
            const cycle = [...path.slice(cycleStart), key].join(' → ');
            throw new Error(
                `replaces cycle in the discovery metadata: ${cycle}. ` +
                    'Feature replacements must be acyclic — fix the replaces declarations in code (#39).',
            );
        }
        state.set(key, IN_PROGRESS);
        for (const successor of index.get(key) ?? []) {
            visit(successor, [...path, key]);
        }
        state.set(key, DONE);
    };

    for (const key of index.keys()) visit(key, []);
}
