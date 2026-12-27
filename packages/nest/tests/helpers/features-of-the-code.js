// What the code and the catalogue say about features: which one replaces which,
// which one needs which, and which have no code yet.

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
