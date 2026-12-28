// The names by which publishing weighs a version against the one before it.
//
// Read from the catalogue module and the plan catalogue, and not from
// `EntitlementService`: that one exists only where tenants are billed, and a
// catalogue is published without it as well.

import { UnprocessableEntityException } from '@nestjs/common';
import {
    CATALOG_ERROR_CODES,
    namesAsWritten,
    replacesCycleIn,
    standingNamesOfCatalogue,
    type CatalogEntryRepository,
    type DiscoverySnapshot,
    type StandingNames,
} from '@saasicat/core';

import type { PlanCatalogSource } from '../billing/plan-catalog-source.js';
import { codedError } from '../errors/coded-error.js';

/** Where it is said that a feature has no code yet; an installation may lack either. */
export interface PlannedFeatureSources {
    /** What an operator keeps of features. */
    entries: Pick<CatalogEntryRepository, 'listFeatures'> | null;
    /** What the grants are read from, so that publishing misses what a customer would. */
    catalogs: Pick<PlanCatalogSource, 'current'> | null;
}

/**
 * The names features go by today. Without a snapshot, or where the code replaces
 * none, they go by those they were written with, and neither source is read.
 */
export async function namesOfFeatures(
    snapshot: DiscoverySnapshot | null,
    { entries, catalogs }: PlannedFeatureSources,
): Promise<StandingNames> {
    const declared = snapshot?.features ?? [];
    if (!declared.some(({ replaces }) => replaces?.length)) return namesAsWritten;

    const cycle = replacesCycleIn(declared);
    if (cycle) {
        throw new UnprocessableEntityException(
            codedError(CATALOG_ERROR_CODES.FEATURE_REPLACES_CYCLE, { cycle: cycle.join(' → ') }),
        );
    }

    const [catalogued, catalog] = await Promise.all([
        entries?.listFeatures({}),
        catalogs?.current(),
    ]);
    return standingNamesOfCatalogue(declared, catalogued ?? [], catalog?.features);
}
