// What the code and the catalogue say about features: which one replaces which,
// which one needs which, and which have no code yet.

import { givenPlanCatalogSource } from '../../dist/billing/index.js';
import { EntitlementService } from '../../dist/entitlement/index.js';

/** What the code says where each feature of `replacing` replaces the one named for it. */
export const discoveryWhere = (replacing) => ({
    features: Object.entries(replacing).map(([featureKey, old]) => ({
        featureKey,
        replaces: [old],
    })),
});

/** The catalogue in which each feature needs those `needs` names for it, and `planned` have no code. */
export const catalogueWhere = (needs, planned = []) => ({
    listFeatures: async () =>
        [...new Set([...Object.keys(needs), ...planned])].map((featureKey) => ({
            featureKey,
            requires: needs[featureKey] ?? [],
            plannedOnly: planned.includes(featureKey),
        })),
    listQuotas: async () => [],
});

/** The same features as the plan catalogue holds them, with `plans` beside them. */
export const planCatalogWhere = (planned = [], plans = []) => ({
    features: planned.map((key) => ({ key, plannedOnly: true })),
    plans,
});

/**
 * The names features go by today, as the entitlements answer them where each
 * feature of `replacing` replaces the one named for it and `planned` have no
 * code: what an entitlement stand-in of a test answers with.
 */
export function namesWhere(replacing = {}, planned = []) {
    const service = new EntitlementService(
        givenPlanCatalogSource(planCatalogWhere(planned)),
        ...Array(7).fill(null),
        discoveryWhere(replacing),
    );
    return { standingNames: () => service.standingNames() };
}

/** The same where no feature was ever replaced. */
export const NAMES_AS_WRITTEN = namesWhere();

/**
 * Names that change while a test runs, as with a release: as written until
 * `replace(replacing)`, from then as `namesWhere(replacing)` answers.
 */
export function namesUntilReplaced() {
    let names = NAMES_AS_WRITTEN;
    return {
        standingNames: () => names.standingNames(),
        replace(replacing) {
            names = namesWhere(replacing);
        },
    };
}
