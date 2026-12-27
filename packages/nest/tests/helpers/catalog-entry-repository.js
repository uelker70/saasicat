function nowFields() {
    const iso = new Date().toISOString();
    return { createdAt: iso, updatedAt: iso };
}

/** A `CatalogEntryRepository` in memory; `_caps`, `_feats` and `_quotas` are its tables. */
export function catalogEntryRepository() {
    const caps = new Map();
    const feats = new Map();
    const quotas = new Map();
    const repository = {
        _caps: caps,
        _feats: feats,
        _quotas: quotas,
        async listCapabilities({ codeStatus }) {
            return [...caps.values()].filter((c) => !codeStatus || c.codeStatus === codeStatus);
        },
        async listFeatures({ discoveryStatus }) {
            return [...feats.values()].filter(
                (f) => !discoveryStatus || f.discoveryStatus === discoveryStatus,
            );
        },
        async listQuotas({ discoveryStatus }) {
            return [...quotas.values()].filter(
                (q) => !discoveryStatus || q.discoveryStatus === discoveryStatus,
            );
        },
        async upsertCapability(data) {
            const existing = caps.get(data.capabilityKey);
            const row = {
                id: existing?.id ?? `cap-${data.capabilityKey}`,
                ...data,
                i18n: existing?.i18n ?? {},
                sortOrder: existing?.sortOrder ?? 0,
                ...(existing
                    ? { createdAt: existing.createdAt, updatedAt: new Date().toISOString() }
                    : nowFields()),
                deletedAt: null,
            };
            caps.set(data.capabilityKey, row);
            return row;
        },
        async upsertFeature(data) {
            const existing = feats.get(data.featureKey);
            // Realistic like the real adapter: upsertFeature updates only
            // label/description/discoveryStatus (from `data`); UI fields and
            // approval fields remain untouched.
            const row = {
                id: existing?.id ?? `feat-${data.featureKey}`,
                ...data,
                marketingLabel: existing?.marketingLabel ?? null,
                marketingDescription: existing?.marketingDescription ?? null,
                icon: existing?.icon ?? null,
                tier: existing?.tier ?? null,
                successorKey: existing?.successorKey ?? null,
                approvedAt: existing?.approvedAt ?? null,
                approvedBy: existing?.approvedBy ?? null,
                approvedSignature: existing?.approvedSignature ?? null,
                plannedOnly: existing?.plannedOnly ?? false,
                i18n: existing?.i18n ?? {},
                sortOrder: existing?.sortOrder ?? 0,
                ...(existing ? { createdAt: existing.createdAt } : nowFields()),
                updatedAt: new Date().toISOString(),
                deletedAt: null,
            };
            feats.set(data.featureKey, row);
            return row;
        },
        async upsertQuota(data) {
            const existing = quotas.get(data.quotaKey);
            const row = {
                id: existing?.id ?? `quota-${data.quotaKey}`,
                ...data,
                successorKey: existing?.successorKey ?? null,
                approvedAt: existing?.approvedAt ?? null,
                approvedBy: existing?.approvedBy ?? null,
                approvedSignature: existing?.approvedSignature ?? null,
                i18n: existing?.i18n ?? {},
                sortOrder: 0,
                ...(existing ? { createdAt: existing.createdAt } : nowFields()),
                updatedAt: new Date().toISOString(),
                deletedAt: null,
            };
            quotas.set(data.quotaKey, row);
            return row;
        },
        // `ON CONFLICT DO NOTHING` on the key, as the tables do.
        async addCapability(data) {
            if (caps.has(data.capabilityKey)) return false;
            await repository.upsertCapability(data);
            return true;
        },
        async addFeature(data) {
            if (feats.has(data.featureKey)) return false;
            await repository.upsertFeature(data);
            return true;
        },
        async addQuota(data) {
            if (quotas.has(data.quotaKey)) return false;
            await repository.upsertQuota(data);
            return true;
        },
        async retireMissing(type, presentKeys) {
            const present = new Set(presentKeys);
            let n = 0;
            if (type === 'capability') {
                for (const row of caps.values()) {
                    if (!present.has(row.capabilityKey) && row.codeStatus !== 'retired') {
                        row.codeStatus = 'retired';
                        n++;
                    }
                }
                return n;
            }
            const map = type === 'feature' ? feats : quotas;
            for (const row of map.values()) {
                const key = type === 'feature' ? row.featureKey : row.quotaKey;
                if (!present.has(key) && row.discoveryStatus !== 'obsolete') {
                    row.discoveryStatus = 'obsolete';
                    n++;
                }
            }
            return n;
        },
        async setFeatureSuccessor(featureKey, successorKey) {
            const row = feats.get(featureKey);
            row.successorKey = successorKey;
            return row;
        },
        async setQuotaSuccessor(quotaKey, successorKey) {
            const row = quotas.get(quotaKey);
            row.successorKey = successorKey;
            return row;
        },
        async findFeature(featureKey) {
            return feats.get(featureKey) ?? null;
        },
        async findQuota(quotaKey) {
            return quotas.get(quotaKey) ?? null;
        },
        async setFeatureReview(featureKey, data) {
            const row = feats.get(featureKey);
            Object.assign(row, data, { updatedAt: new Date().toISOString() });
            return row;
        },
        async setQuotaReview(quotaKey, data) {
            const row = quotas.get(quotaKey);
            Object.assign(row, data, { updatedAt: new Date().toISOString() });
            return row;
        },
        async setFeatureI18n(featureKey, i18n) {
            const row = feats.get(featureKey);
            row.i18n = i18n;
            return row;
        },
        async setQuotaI18n(quotaKey, i18n) {
            const row = quotas.get(quotaKey);
            row.i18n = i18n;
            return row;
        },
        async setFeatureBase(featureKey, data) {
            const row = feats.get(featureKey);
            Object.assign(row, data);
            return row;
        },
        async setQuotaBase(quotaKey, data) {
            const row = quotas.get(quotaKey);
            Object.assign(row, data);
            return row;
        },
    };
    return repository;
}
