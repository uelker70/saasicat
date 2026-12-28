import { Inject, Injectable } from '@nestjs/common';
import type {
    CapabilityCatalogEntryRow,
    CapabilityCodeStatus,
    CapabilityKind,
    CatalogEntryFilter,
    CatalogEntryI18n,
    CatalogEntryRepository,
    DiscoveryStatus,
    FeatureCatalogEntryRow,
    QuotaCatalogEntryRow,
    QuotaEnforcementMode,
    SetCatalogEntryReviewData,
    UpdateCatalogEntryBaseData,
    UpsertCapabilityEntryData,
    UpsertFeatureEntryData,
    UpsertQuotaEntryData,
} from '@saasicat/core';
import { PRISMA_CLIENT_TOKEN, type PrismaModelDelegateLike } from './prisma-client-token.js';

/** DB columns this repository reads from `capability_catalog_entries`. */
interface CapabilityCatalogEntryDbRow {
    id: string;
    capabilityKey: string;
    label: string;
    description: string | null;
    featureKey: string | null;
    bundleKey: string | null;
    codeStatus: string;
    owner: string | null;
    kind: string;
    replacementKey: string | null;
    deprecatedAt: Date | null;
    removalPlannedAt: Date | null;
    reason: string | null;
    i18n: unknown;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
}

/** DB columns this repository reads from `feature_catalog_entries`. */
interface FeatureCatalogEntryDbRow {
    id: string;
    featureKey: string;
    label: string;
    description: string | null;
    marketingLabel: string | null;
    marketingDescription: string | null;
    icon: string | null;
    tier: string | null;
    core: boolean;
    requires: string[];
    replaces: string[];
    successorKey: string | null;
    discoveryStatus: string;
    approvedAt: Date | null;
    approvedBy: string | null;
    approvedSignature: string | null;
    plannedOnly: boolean;
    i18n: unknown;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
}

/** DB columns this repository reads from `quota_catalog_entries`. */
interface QuotaCatalogEntryDbRow {
    id: string;
    quotaKey: string;
    label: string;
    description: string | null;
    unit: string;
    featureKey: string | null;
    usageProvider: string | null;
    enforcementMode: string;
    discoveryStatus: string;
    replaces: string[];
    successorKey: string | null;
    approvedAt: Date | null;
    approvedBy: string | null;
    approvedSignature: string | null;
    i18n: unknown;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
}

/**
 * Narrow view of the injected client used by this repository. Independent of
 * the `featureCatalogEntry` delegate on `PrismaTxLike` (used by other slices) —
 * this repo owns its own row shapes for the three discovery tables.
 */
interface CatalogEntryPrisma {
    capabilityCatalogEntry: PrismaModelDelegateLike<CapabilityCatalogEntryDbRow>;
    featureCatalogEntry: PrismaModelDelegateLike<FeatureCatalogEntryDbRow>;
    quotaCatalogEntry: PrismaModelDelegateLike<QuotaCatalogEntryDbRow>;
}

interface CatalogEntryRepositoryClient {
    capabilityCatalogEntry: unknown;
    featureCatalogEntry: unknown;
    quotaCatalogEntry: unknown;
}

/**
 * `CatalogEntryRepository` against the canonical `capability_catalog_entries`,
 * `feature_catalog_entries` and `quota_catalog_entries` tables (
 * discovery review workflow).
 *
 * `upsert*` writes only the code-derived fields + the service-resolved status
 * and leaves `i18n`, `sortOrder`, `createdAt` and the approval fields untouched
 * on update (Prisma's `update` payload simply omits them). `add*` leaves the
 * refusal to the unique index on the key: `skipDuplicates` is `ON CONFLICT DO
 * NOTHING`, and a taken key counts no row. `retireMissing`
 * marks entries whose key vanished from the code snapshot.
 */
@Injectable()
export class PrismaCatalogEntryRepository implements CatalogEntryRepository {
    constructor(
        @Inject(PRISMA_CLIENT_TOKEN)
        private readonly prisma: CatalogEntryRepositoryClient,
    ) {}

    private get db(): CatalogEntryPrisma {
        return this.prisma as unknown as CatalogEntryPrisma;
    }

    async listCapabilities(filter: CatalogEntryFilter): Promise<CapabilityCatalogEntryRow[]> {
        const rows = await this.db.capabilityCatalogEntry.findMany({
            where: {
                deletedAt: null,
                ...(filter.codeStatus ? { codeStatus: filter.codeStatus } : {}),
            },
            orderBy: [{ sortOrder: 'asc' }, { capabilityKey: 'asc' }],
        });
        return rows.map(toCapabilityRow);
    }

    async listFeatures(filter: CatalogEntryFilter): Promise<FeatureCatalogEntryRow[]> {
        const rows = await this.db.featureCatalogEntry.findMany({
            where: {
                deletedAt: null,
                ...(filter.discoveryStatus ? { discoveryStatus: filter.discoveryStatus } : {}),
            },
            orderBy: [{ sortOrder: 'asc' }, { featureKey: 'asc' }],
        });
        return rows.map(toFeatureRow);
    }

    async listQuotas(filter: CatalogEntryFilter): Promise<QuotaCatalogEntryRow[]> {
        const rows = await this.db.quotaCatalogEntry.findMany({
            where: {
                deletedAt: null,
                ...(filter.discoveryStatus ? { discoveryStatus: filter.discoveryStatus } : {}),
            },
            orderBy: [{ sortOrder: 'asc' }, { quotaKey: 'asc' }],
        });
        return rows.map(toQuotaRow);
    }

    async upsertCapability(data: UpsertCapabilityEntryData): Promise<CapabilityCatalogEntryRow> {
        const codeFields = capabilityCodeFields(data);
        const row = await this.db.capabilityCatalogEntry.upsert({
            where: { capabilityKey: data.capabilityKey },
            create: { capabilityKey: data.capabilityKey, ...codeFields },
            update: codeFields,
        });
        return toCapabilityRow(row);
    }

    async upsertFeature(data: UpsertFeatureEntryData): Promise<FeatureCatalogEntryRow> {
        const codeFields = featureCodeFields(data);
        const row = await this.db.featureCatalogEntry.upsert({
            where: { featureKey: data.featureKey },
            create: { featureKey: data.featureKey, ...codeFields },
            update: codeFields,
        });
        return toFeatureRow(row);
    }

    async upsertQuota(data: UpsertQuotaEntryData): Promise<QuotaCatalogEntryRow> {
        const codeFields = quotaCodeFields(data);
        const row = await this.db.quotaCatalogEntry.upsert({
            where: { quotaKey: data.quotaKey },
            create: { quotaKey: data.quotaKey, ...codeFields },
            update: codeFields,
        });
        return toQuotaRow(row);
    }

    async addCapability(data: UpsertCapabilityEntryData): Promise<boolean> {
        const { count } = await this.db.capabilityCatalogEntry.createMany({
            data: [{ capabilityKey: data.capabilityKey, ...capabilityCodeFields(data) }],
            skipDuplicates: true,
        });
        return count === 1;
    }

    async addFeature(data: UpsertFeatureEntryData): Promise<boolean> {
        const { count } = await this.db.featureCatalogEntry.createMany({
            data: [{ featureKey: data.featureKey, ...featureCodeFields(data) }],
            skipDuplicates: true,
        });
        return count === 1;
    }

    async addQuota(data: UpsertQuotaEntryData): Promise<boolean> {
        const { count } = await this.db.quotaCatalogEntry.createMany({
            data: [{ quotaKey: data.quotaKey, ...quotaCodeFields(data) }],
            skipDuplicates: true,
        });
        return count === 1;
    }

    async retireMissing(
        type: 'capability' | 'feature' | 'quota',
        presentKeys: string[],
    ): Promise<number> {
        if (type === 'capability') {
            const res = await this.db.capabilityCatalogEntry.updateMany({
                where: {
                    deletedAt: null,
                    codeStatus: { not: 'retired' },
                    capabilityKey: { notIn: presentKeys },
                },
                data: { codeStatus: 'retired' },
            });
            return res.count;
        }
        if (type === 'feature') {
            const res = await this.db.featureCatalogEntry.updateMany({
                where: {
                    deletedAt: null,
                    discoveryStatus: { not: 'obsolete' },
                    featureKey: { notIn: presentKeys },
                },
                data: { discoveryStatus: 'obsolete' },
            });
            return res.count;
        }
        const res = await this.db.quotaCatalogEntry.updateMany({
            where: {
                deletedAt: null,
                discoveryStatus: { not: 'obsolete' },
                quotaKey: { notIn: presentKeys },
            },
            data: { discoveryStatus: 'obsolete' },
        });
        return res.count;
    }

    async setFeatureSuccessor(
        featureKey: string,
        successorKey: string | null,
    ): Promise<FeatureCatalogEntryRow> {
        const row = await this.db.featureCatalogEntry.update({
            where: { featureKey },
            data: { successorKey },
        });
        return toFeatureRow(row);
    }

    async setQuotaSuccessor(
        quotaKey: string,
        successorKey: string | null,
    ): Promise<QuotaCatalogEntryRow> {
        const row = await this.db.quotaCatalogEntry.update({
            where: { quotaKey },
            data: { successorKey },
        });
        return toQuotaRow(row);
    }

    async findFeature(featureKey: string): Promise<FeatureCatalogEntryRow | null> {
        const row = await this.db.featureCatalogEntry.findUnique({
            where: { featureKey },
        });
        return row ? toFeatureRow(row) : null;
    }

    async findQuota(quotaKey: string): Promise<QuotaCatalogEntryRow | null> {
        const row = await this.db.quotaCatalogEntry.findUnique({
            where: { quotaKey },
        });
        return row ? toQuotaRow(row) : null;
    }

    async setFeatureReview(
        featureKey: string,
        data: SetCatalogEntryReviewData,
    ): Promise<FeatureCatalogEntryRow> {
        const row = await this.db.featureCatalogEntry.update({
            where: { featureKey },
            data: {
                discoveryStatus: data.discoveryStatus,
                approvedAt: data.approvedAt ? new Date(data.approvedAt) : null,
                approvedBy: data.approvedBy,
                approvedSignature: data.approvedSignature,
            },
        });
        return toFeatureRow(row);
    }

    async setQuotaReview(
        quotaKey: string,
        data: SetCatalogEntryReviewData,
    ): Promise<QuotaCatalogEntryRow> {
        const row = await this.db.quotaCatalogEntry.update({
            where: { quotaKey },
            data: {
                discoveryStatus: data.discoveryStatus,
                approvedAt: data.approvedAt ? new Date(data.approvedAt) : null,
                approvedBy: data.approvedBy,
                approvedSignature: data.approvedSignature,
            },
        });
        return toQuotaRow(row);
    }

    async setFeatureI18n(
        featureKey: string,
        i18n: CatalogEntryI18n,
    ): Promise<FeatureCatalogEntryRow> {
        const row = await this.db.featureCatalogEntry.update({
            where: { featureKey },
            data: { i18n },
        });
        return toFeatureRow(row);
    }

    async setQuotaI18n(quotaKey: string, i18n: CatalogEntryI18n): Promise<QuotaCatalogEntryRow> {
        const row = await this.db.quotaCatalogEntry.update({
            where: { quotaKey },
            data: { i18n },
        });
        return toQuotaRow(row);
    }

    async setFeatureBase(
        featureKey: string,
        data: UpdateCatalogEntryBaseData,
    ): Promise<FeatureCatalogEntryRow> {
        const row = await this.db.featureCatalogEntry.update({
            where: { featureKey },
            data: {
                ...(data.label !== undefined ? { label: data.label } : {}),
                ...(data.description !== undefined ? { description: data.description } : {}),
                ...(data.icon !== undefined ? { icon: data.icon } : {}),
                ...(data.tier !== undefined ? { tier: data.tier } : {}),
            },
        });
        return toFeatureRow(row);
    }

    async setQuotaBase(
        quotaKey: string,
        data: UpdateCatalogEntryBaseData,
    ): Promise<QuotaCatalogEntryRow> {
        const row = await this.db.quotaCatalogEntry.update({
            where: { quotaKey },
            data: {
                ...(data.label !== undefined ? { label: data.label } : {}),
                ...(data.description !== undefined ? { description: data.description } : {}),
            },
        });
        return toQuotaRow(row);
    }
}

// The columns the discovery sync writes, on an insert and on an update alike.

function capabilityCodeFields(data: UpsertCapabilityEntryData) {
    return {
        label: data.label,
        description: data.description,
        featureKey: data.featureKey,
        bundleKey: data.bundleKey,
        codeStatus: data.codeStatus,
        owner: data.owner,
        kind: data.kind,
        replacementKey: data.replacementKey,
        deprecatedAt: data.deprecatedAt ? new Date(data.deprecatedAt) : null,
        removalPlannedAt: data.removalPlannedAt ? new Date(data.removalPlannedAt) : null,
        reason: data.reason,
    };
}

function featureCodeFields(data: UpsertFeatureEntryData) {
    const fields = {
        label: data.label,
        description: data.description,
        discoveryStatus: data.discoveryStatus,
        requires: data.requires,
        replaces: data.replaces,
    };
    return data.core === undefined ? fields : { ...fields, core: data.core };
}

function quotaCodeFields(data: UpsertQuotaEntryData) {
    return {
        label: data.label,
        description: data.description,
        unit: data.unit,
        featureKey: data.featureKey,
        usageProvider: data.usageProvider,
        enforcementMode: data.enforcementMode,
        discoveryStatus: data.discoveryStatus,
        replaces: data.replaces,
    };
}

/** Narrows an `i18n` JSON column to the locale-translation map; non-objects become {}. */
function toI18n(value: unknown): CatalogEntryI18n {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        return value as CatalogEntryI18n;
    }
    return {};
}

function toCapabilityRow(row: CapabilityCatalogEntryDbRow): CapabilityCatalogEntryRow {
    return {
        id: row.id,
        capabilityKey: row.capabilityKey,
        label: row.label,
        description: row.description,
        featureKey: row.featureKey,
        bundleKey: row.bundleKey,
        codeStatus: row.codeStatus as CapabilityCodeStatus,
        owner: row.owner,
        kind: row.kind as CapabilityKind,
        replacementKey: row.replacementKey,
        deprecatedAt: row.deprecatedAt ? row.deprecatedAt.toISOString() : null,
        removalPlannedAt: row.removalPlannedAt ? row.removalPlannedAt.toISOString() : null,
        reason: row.reason,
        i18n: toI18n(row.i18n),
        sortOrder: row.sortOrder,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    };
}

function toFeatureRow(row: FeatureCatalogEntryDbRow): FeatureCatalogEntryRow {
    return {
        id: row.id,
        featureKey: row.featureKey,
        label: row.label,
        description: row.description,
        marketingLabel: row.marketingLabel,
        marketingDescription: row.marketingDescription,
        icon: row.icon,
        tier: row.tier,
        discoveryStatus: row.discoveryStatus as DiscoveryStatus,
        requires: row.requires,
        replaces: row.replaces,
        successorKey: row.successorKey,
        approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
        approvedBy: row.approvedBy,
        approvedSignature: row.approvedSignature,
        plannedOnly: row.plannedOnly,
        core: row.core,
        i18n: toI18n(row.i18n),
        sortOrder: row.sortOrder,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    };
}

function toQuotaRow(row: QuotaCatalogEntryDbRow): QuotaCatalogEntryRow {
    return {
        id: row.id,
        quotaKey: row.quotaKey,
        label: row.label,
        description: row.description,
        unit: row.unit,
        featureKey: row.featureKey,
        usageProvider: row.usageProvider,
        enforcementMode: row.enforcementMode as QuotaEnforcementMode,
        discoveryStatus: row.discoveryStatus as DiscoveryStatus,
        replaces: row.replaces,
        successorKey: row.successorKey,
        approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
        approvedBy: row.approvedBy,
        approvedSignature: row.approvedSignature,
        i18n: toI18n(row.i18n),
        sortOrder: row.sortOrder,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    };
}
