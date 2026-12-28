import { computed, type ComputedRef } from 'vue';
import {
    CATALOG_ERROR_CODES,
    namesAsWritten,
    replacesCycleIn,
    standingNamesOfCatalogue,
    type DiscoveredFeature,
    type FeatureCatalogEntryRow,
    type StandingNames,
} from '@saasicat/core';

import { AdminError } from '../client/admin-error.js';
import { useSuperAdminManifest } from './use-super-admin-context.js';

export interface StandingNamesSources {
    /** The features the code declares. */
    declared: () => readonly Pick<DiscoveredFeature, 'featureKey' | 'replaces'>[];
    /** What the catalogue keeps of features, or `null` while that is not known. */
    catalogued: () => readonly Pick<FeatureCatalogEntryRow, 'featureKey' | 'plannedOnly'>[] | null;
}

export interface StandingNamesOfThePage {
    /** The names features go by today, by which the server weighs two versions as well. */
    names: ComputedRef<StandingNames>;
    /** Why no names of today can be said, or `null`. */
    refusal: ComputedRef<AdminError | null>;
}

/**
 * The names a page compares two versions by, as publishing does. Where they
 * cannot be said, the versions are compared as they were written: the page then
 * calls a rename a loss, and never a loss a rename.
 */
export function useStandingNames({
    declared,
    catalogued,
}: StandingNamesSources): StandingNamesOfThePage {
    const manifest = useSuperAdminManifest();
    const cycle = computed(() => replacesCycleIn(declared()));

    const names = computed(() => {
        const entries = catalogued();
        if (!entries || cycle.value) return namesAsWritten;
        return standingNamesOfCatalogue(
            declared(),
            entries,
            manifest?.planCatalogSnapshot.features,
        );
    });

    const refusal = computed(() => {
        if (!cycle.value) return null;
        const code = CATALOG_ERROR_CODES.FEATURE_REPLACES_CYCLE;
        return new AdminError({
            code,
            body: { code, params: { cycle: cycle.value.join(' → ') } },
        });
    });

    return { names, refusal };
}
