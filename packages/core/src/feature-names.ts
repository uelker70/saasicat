// The names a feature goes by, from the `replaces` declarations in the code.
//
// Active contracts reference feature keys as frozen snapshots, and so does
// every published version. When a feature is replaced in code by a new one
// (`replaces` on the NEW feature, old code deleted), a contract with the old
// key would no longer deliver the new feature. These helpers expand the granted
// features along the replaces edges — transitively (A→B→C); cycles are
// rejected when the index is built — and say which names a list of features
// goes by today.
//
// Pure functions in this package because the server and the administration
// both ask: the server grants, sells and publishes by these names, and the
// administration says beforehand what publishing will answer.

import type { FeatureCatalogEntryRow } from './catalog-entry.types.js';
import type { DiscoveredFeature } from './discovery.types.js';
import type { FeatureDef } from './plan-catalog.types.js';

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
    const index = successorsByKey(features);
    const cycle = cycleIn(index);
    if (cycle) {
        throw new Error(
            `replaces cycle in the discovery metadata: ${cycle.join(' → ')}. ` +
                'Feature replacements must be acyclic — fix the replaces declarations in code.',
        );
    }
    return index;
}

/**
 * The keys that replace each other in a circle, the first of them again at the
 * end; `null` where none do. Of features that do, no name of today can be said,
 * and `buildReplacedByIndex` throws: whoever has somebody to tell asks first.
 */
export function replacesCycleIn(features: readonly FeatureReplacesSource[]): string[] | null {
    return cycleIn(successorsByKey(features));
}

function successorsByKey(features: readonly FeatureReplacesSource[]): ReplacedByIndex {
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
    for (let key = worklist.pop(); key !== undefined; key = worklist.pop()) {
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
 * have — and `key` itself until then. A split of which one part is not built
 * yet leaves the old feature in place, since `replaces` does not say which part
 * its code still does.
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
 * `StandingNames` from what the code declares (`discovered`, the features of the
 * discovery snapshot) and what is said to have no code yet. That is said in two
 * places: in the entries of the catalogue an operator keeps (`catalogued`), and
 * in the plan catalogue the grants are read from (`granted`), which an
 * installation may hold in code, or without any entries. A feature either of
 * them marks counts as planned, since taking one for built hides a loss.
 *
 * What publishing a version asks to be confirmed is weighed by these names on
 * the server and in the administration alike. Where nothing is known of the
 * code, each feature goes by the name it was written with.
 */
export function standingNamesOfCatalogue(
    discovered: readonly FeatureReplacesSource[],
    catalogued: readonly Pick<FeatureCatalogEntryRow, 'featureKey' | 'plannedOnly'>[],
    granted: readonly Pick<FeatureDef, 'key' | 'plannedOnly'>[] = [],
): StandingNames {
    const planned = new Set([
        ...catalogued.filter((entry) => entry.plannedOnly).map((entry) => entry.featureKey),
        ...granted.filter((feature) => feature.plannedOnly).map((feature) => feature.key),
    ]);
    return standingNamesBy(buildReplacedByIndex(discovered), (key) => planned.has(key));
}

/** Follows every chain of successors to its end, and answers the first that comes back to itself. */
function cycleIn(index: ReplacedByIndex): string[] | null {
    const followed = new Set<string>();

    const follow = (key: string, path: readonly string[]): string[] | null => {
        if (path.includes(key)) return [...path.slice(path.indexOf(key)), key];
        if (followed.has(key)) return null;
        for (const successor of index.get(key) ?? []) {
            const cycle = follow(successor, [...path, key]);
            if (cycle) return cycle;
        }
        followed.add(key);
        return null;
    };

    for (const key of index.keys()) {
        const cycle = follow(key, []);
        if (cycle) return cycle;
    }
    return null;
}
