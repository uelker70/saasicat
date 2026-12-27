// CatalogEntriesService — discovery review workflow, feature-/quota-centric
// (#20).
//
// Three entities: CapabilityCatalogEntry (read-only code fact),
// FeatureCatalogEntry and QuotaCatalogEntry (approval lifecycle
// pending → approved ↔ outdated · obsolete). The code (`/admin/discovery`)
// is the actual state; these tables hold approval + translations.
//
// `syncFromSnapshot` upserts from the discovery snapshot: new keys land
// as `pending`, missing ones become `obsolete` (capabilities: `retired`), an
// existing approval status is preserved. For `approved` entries
// the sync compares the persisted approval signature against the
// snapshot — on drift the status flips to `outdated`. A snapshot of a part of
// the application only adds the new keys (`SyncScope`).

import {
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
    UnprocessableEntityException,
    type OnApplicationBootstrap,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { CATALOG_ERROR_CODES } from '@saasicat/core';
import type {
    CapabilityCatalogEntryRow,
    CapabilityCodeStatus,
    CatalogEntryI18n,
    CatalogEntryRepository,
    DiscoveredFeature,
    DiscoveredQuota,
    DiscoverySnapshot,
    DiscoveryStatus,
    FeatureCatalogEntryRow,
    FeatureUiRegistry,
    QuotaCatalogEntryRow,
    ReviewCatalogEntryData,
    SetCatalogEntryReviewData,
    SyncDiscoveryResult,
    UpdateCatalogEntryBaseData,
    UpsertCapabilityEntryData,
    UpsertFeatureEntryData,
    UpsertQuotaEntryData,
} from '@saasicat/core';

import {
    DISCOVERY_SNAPSHOT_TOKEN,
    WHOLE_APPLICATION_START_TOKEN,
} from '../discovery/discovery.tokens.js';
import { DiscoveryScanner } from '../discovery/discovery.scanner.js';
import { resolveDiscoverySnapshot } from '../core/discovery-snapshot-source.js';
import { startHoldsTheWholeApplication } from '../core/whole-application-start.js';
import { codedError } from '../errors/coded-error.js';
import { featureApprovalSignature, quotaApprovalSignature } from './approval-signature.js';
import type { CatalogServiceConfig } from './bundles.service.js';
import {
    CATALOG_ENTRY_REPOSITORY_TOKEN,
    CATALOG_SERVICE_CONFIG_TOKEN,
    CATALOG_FEATURE_UI_REGISTRY_TOKEN,
} from './catalog.tokens.js';

/**
 * How much of a snapshot the sync takes over. `whole` is the application's own:
 * what it lacks, the code no longer declares. `additions` may be the snapshot of
 * a part, so it says nothing about an entry that is there: neither that it is
 * gone, nor that its capabilities, `requires` or successor changed. The
 * repository decides what is there as it writes: the application may start
 * beside this one and enter it in between.
 */
type SyncScope = 'whole' | 'additions';

/**
 * Allowed transitions of the approval state machine (#20, design sim):
 * approve/re-approve → `approved`, revoke approval/reactivate
 * → `pending`, manually mark as outdated/obsolete → `outdated`/`obsolete`.
 */
const REVIEW_TRANSITIONS: Record<DiscoveryStatus, readonly DiscoveryStatus[]> = {
    pending: ['approved', 'obsolete'],
    approved: ['pending', 'outdated', 'obsolete'],
    outdated: ['approved', 'pending', 'obsolete'],
    obsolete: ['pending'],
};

/**
 * Resolves the approval status during sync: new entries start `pending`,
 * existing ones keep their status. `obsolete` deliberately stays put, even
 * when the key reappears in the code — reactivating is a SuperAdmin
 * decision, not a sync automatism.
 */
function resolveReviewStatus(existing: DiscoveryStatus | undefined): DiscoveryStatus {
    return existing ?? 'pending';
}

/**
 * Drift detection (#20): an `approved` entry whose approval signature
 * no longer matches the current snapshot flips to `outdated`. Manually
 * set statuses (incl. manual `outdated`) remain untouched.
 */
function withDrift(
    resolved: DiscoveryStatus,
    approvedSignature: string | null | undefined,
    currentSignature: string,
): DiscoveryStatus {
    if (resolved !== 'approved') return resolved;
    if (approvedSignature == null) return resolved;
    return approvedSignature === currentSignature ? resolved : 'outdated';
}

/**
 * Successor index (#39): old key → sorted list of snapshot keys that
 * claim it via `replaces`. Multiple claimants are a code error
 * — the sync deterministically takes the lexicographically first and logs.
 */
function buildSuccessorIndex(
    entries: readonly { key: string; replaces: string[] | null | undefined }[],
): Map<string, string[]> {
    const claimants = new Map<string, string[]>();
    for (const entry of entries) {
        for (const oldKey of entry.replaces ?? []) {
            if (oldKey === entry.key) continue;
            const list = claimants.get(oldKey) ?? [];
            list.push(entry.key);
            claimants.set(oldKey, list);
        }
    }
    for (const list of claimants.values()) list.sort((a, b) => a.localeCompare(b));
    return claimants;
}

@Injectable()
export class CatalogEntriesService implements OnApplicationBootstrap {
    private readonly logger = new Logger(CatalogEntriesService.name);
    private readonly autoSyncAtBoot: boolean;

    constructor(
        @Inject(CATALOG_ENTRY_REPOSITORY_TOKEN)
        private readonly repo: CatalogEntryRepository,
        @Optional()
        @Inject(DISCOVERY_SNAPSHOT_TOKEN)
        private readonly snapshot: DiscoverySnapshot | null = null,
        @Optional()
        @Inject(CATALOG_SERVICE_CONFIG_TOKEN)
        config: CatalogServiceConfig = {},
        @Optional()
        @Inject(DiscoveryScanner)
        private readonly scanner: DiscoveryScanner | null = null,
        @Optional()
        @Inject(CATALOG_FEATURE_UI_REGISTRY_TOKEN)
        private readonly featureUiRegistry: FeatureUiRegistry | null = null,
        @Inject(HttpAdapterHost)
        private readonly httpHost: HttpAdapterHost | null = null,
        @Optional()
        @Inject(WHOLE_APPLICATION_START_TOKEN)
        private readonly declaredWhole: boolean = false,
    ) {
        this.autoSyncAtBoot = config.autoSyncDiscoveryAtBoot ?? true;
    }

    /**
     * Mirrors the discovery snapshot into the catalog entries at boot
     * (discovery-as-SSOT, #12). Runs only when a snapshot is available and
     * the kill switch `autoSyncDiscoveryAtBoot` is not set to `false`. A
     * sync error deliberately does not abort the boot — the manual endpoint
     * `POST /admin/catalog/discovery/sync` remains as a fallback.
     *
     * A start that may hold only part of the application adds entries and
     * leaves the others alone. It still syncs, because a seed on an empty
     * database reads from the new rows what a feature requires.
     */
    async onApplicationBootstrap(): Promise<void> {
        if (!this.autoSyncAtBoot) return;
        // #25: resolve the snapshot via token (Symbol.for → cross-bundle stable),
        // DiscoveryScanner as same-entry fallback. Before the Symbol.for fix the
        // token was a different Symbol cross-entry → auto-sync silently no-op'd.
        const snapshot = resolveDiscoverySnapshot(this.snapshot, this.scanner);
        if (!snapshot) {
            this.logger.warn(
                'Discovery auto-sync skipped: no snapshot (neither token nor ' +
                    'DiscoveryScanner injected). Wire up DiscoveryModule (#25).',
            );
            return;
        }
        try {
            const scope = startHoldsTheWholeApplication(this.httpHost, this.declaredWhole)
                ? 'whole'
                : 'additions';
            const result = await this.syncFromSnapshot(snapshot, scope);
            if (scope === 'additions') {
                this.logger.log(
                    `Discovery-Auto-Sync (${snapshot.app.key}): started without HTTP, so only ` +
                        `new entries were added — ${result.features.discovered} features, ` +
                        `${result.quotas.discovered} quotas, ` +
                        `${result.capabilities.discovered} capabilities`,
                );
                return;
            }
            this.logger.log(
                `Discovery-Auto-Sync (${snapshot.app.key}): ` +
                    `Features ${result.features.discovered}↑/${result.features.retired}↓/${result.features.outdated}⚠, ` +
                    `Quotas ${result.quotas.discovered}↑/${result.quotas.retired}↓/${result.quotas.outdated}⚠, ` +
                    `Capabilities ${result.capabilities.discovered}↑/${result.capabilities.retired}↓`,
            );
        } catch (err) {
            this.logger.error(
                `Discovery auto-sync on boot failed (${snapshot.app.key}) — ` +
                    'the catalog may be stale; re-sync manually via POST /admin/catalog/discovery/sync',
                err instanceof Error ? err.stack : String(err),
            );
        }
    }

    listCapabilities(codeStatus?: string): Promise<CapabilityCatalogEntryRow[]> {
        return this.repo.listCapabilities({
            codeStatus: codeStatus as CapabilityCodeStatus | undefined,
        });
    }

    listFeatures(discoveryStatus?: string): Promise<FeatureCatalogEntryRow[]> {
        return this.repo.listFeatures({
            discoveryStatus: discoveryStatus as DiscoveryStatus | undefined,
        });
    }

    listQuotas(discoveryStatus?: string): Promise<QuotaCatalogEntryRow[]> {
        return this.repo.listQuotas({
            discoveryStatus: discoveryStatus as DiscoveryStatus | undefined,
        });
    }

    /**
     * Approval transition of a feature (#20). Validates the state machine;
     * `approved` persists the approval signature from the current
     * snapshot, `pending` (revoke/reactivate) deletes it, `outdated`/
     * `obsolete` keep the last approval as history.
     */
    async reviewFeature(
        featureKey: string,
        data: ReviewCatalogEntryData,
        reviewedBy: string | null,
    ): Promise<FeatureCatalogEntryRow> {
        const existing = await this.repo.findFeature(featureKey);
        if (!existing) {
            throw new NotFoundException({
                code: CATALOG_ERROR_CODES.FEATURE_NOT_FOUND,
                message: `Feature '${featureKey}' not found`,
                params: { featureKey },
            });
        }
        return this.repo.setFeatureReview(
            featureKey,
            this.resolveReviewUpdate(existing, data.discoveryStatus, reviewedBy, (snapshot) =>
                featureApprovalSignature(featureKey, snapshot),
            ),
        );
    }

    /** Approval transition of a quota — same state machine as features (#20). */
    async reviewQuota(
        quotaKey: string,
        data: ReviewCatalogEntryData,
        reviewedBy: string | null,
    ): Promise<QuotaCatalogEntryRow> {
        const existing = await this.repo.findQuota(quotaKey);
        if (!existing) {
            throw new NotFoundException({
                code: CATALOG_ERROR_CODES.QUOTA_NOT_FOUND,
                message: `Quota '${quotaKey}' not found`,
                params: { quotaKey },
            });
        }
        return this.repo.setQuotaReview(
            quotaKey,
            this.resolveReviewUpdate(existing, data.discoveryStatus, reviewedBy, (snapshot) => {
                const discovered = snapshot.quotas.find((q) => q.quotaKey === quotaKey);
                if (!discovered) {
                    throw new UnprocessableEntityException(
                        codedError(CATALOG_ERROR_CODES.QUOTA_NOT_IN_DISCOVERY_SNAPSHOT, {
                            quotaKey,
                        }),
                    );
                }
                return quotaApprovalSignature(discovered);
            }),
        );
    }

    private resolveReviewUpdate(
        existing: Pick<
            FeatureCatalogEntryRow,
            'discoveryStatus' | 'approvedAt' | 'approvedBy' | 'approvedSignature'
        >,
        target: DiscoveryStatus,
        reviewedBy: string | null,
        signatureOf: (snapshot: DiscoverySnapshot) => string,
    ): SetCatalogEntryReviewData {
        if (!REVIEW_TRANSITIONS[existing.discoveryStatus].includes(target)) {
            throw new UnprocessableEntityException({
                code: CATALOG_ERROR_CODES.DISCOVERY_STATUS_TRANSITION_INVALID,
                message: `Transition '${existing.discoveryStatus}' → '${target}' is not allowed`,
                params: { from: existing.discoveryStatus, to: target },
            });
        }
        if (target === 'approved') {
            const snapshot = resolveDiscoverySnapshot(this.snapshot, this.scanner);
            if (!snapshot) {
                throw new UnprocessableEntityException(
                    codedError(CATALOG_ERROR_CODES.DISCOVERY_NOT_INITIALIZED),
                );
            }
            return {
                discoveryStatus: 'approved',
                approvedAt: new Date().toISOString(),
                approvedBy: reviewedBy,
                approvedSignature: signatureOf(snapshot),
            };
        }
        // `pending` = revoke approval/reactivate → clear approval fields;
        // `outdated`/`obsolete` keep the last approval as history.
        const keepApproval = target !== 'pending';
        return {
            discoveryStatus: target,
            approvedAt: keepApproval ? existing.approvedAt : null,
            approvedBy: keepApproval ? existing.approvedBy : null,
            approvedSignature: keepApproval ? existing.approvedSignature : null,
        };
    }

    setFeatureI18n(featureKey: string, i18n: CatalogEntryI18n): Promise<FeatureCatalogEntryRow> {
        return this.repo.setFeatureI18n(featureKey, i18n);
    }

    setQuotaI18n(quotaKey: string, i18n: CatalogEntryI18n): Promise<QuotaCatalogEntryRow> {
        return this.repo.setQuotaI18n(quotaKey, i18n);
    }

    /** Sets the editable default-locale label/description of a feature. */
    setFeatureBase(
        featureKey: string,
        data: UpdateCatalogEntryBaseData,
    ): Promise<FeatureCatalogEntryRow> {
        return this.repo.setFeatureBase(featureKey, data);
    }

    /** Sets the editable default-locale label/description of a quota. */
    setQuotaBase(
        quotaKey: string,
        data: UpdateCatalogEntryBaseData,
    ): Promise<QuotaCatalogEntryRow> {
        return this.repo.setQuotaBase(quotaKey, data);
    }

    /**
     * Synchronizes the catalog entries from a discovery snapshot.
     * Idempotent — can run against the same snapshot any number of times.
     *
     * Without a `scope` the snapshot counts as the whole application's, as it
     * does where the operator asks for the sync.
     */
    async syncFromSnapshot(
        snapshot: DiscoverySnapshot,
        scope: SyncScope = 'whole',
    ): Promise<SyncDiscoveryResult> {
        const nowIso = new Date().toISOString();
        const onlyAdditions = scope === 'additions';

        // ─── Capabilities (read-only code facts, #20) ───
        const existingCaps = await this.repo.listCapabilities({});
        const capByKey = new Map(existingCaps.map((c) => [c.capabilityKey, c]));
        const presentCaps: string[] = [];
        let capDiscovered = 0;
        for (const cap of snapshot.capabilities) {
            if (cap.status === 'internal') continue;
            presentCaps.push(cap.capabilityKey);
            const existing = capByKey.get(cap.capabilityKey);
            if (existing && onlyAdditions) continue;
            const entry: UpsertCapabilityEntryData = {
                capabilityKey: cap.capabilityKey,
                label: cap.label ?? cap.capabilityKey,
                description: existing?.description ?? null,
                featureKey: cap.feature,
                bundleKey: existing?.bundleKey ?? null,
                codeStatus: cap.status,
                owner: cap.owner,
                kind: cap.kind,
                replacementKey: cap.replacementKey ?? existing?.replacementKey ?? null,
                deprecatedAt:
                    cap.status === 'deprecated'
                        ? (existing?.deprecatedAt ?? nowIso)
                        : (existing?.deprecatedAt ?? null),
                removalPlannedAt: cap.removalPlannedAt ?? existing?.removalPlannedAt ?? null,
                reason: cap.reason ?? existing?.reason ?? null,
            };
            if (onlyAdditions) {
                if (!(await this.repo.addCapability(entry))) continue;
            } else {
                await this.repo.upsertCapability(entry);
            }
            if (!existing || existing.codeStatus === 'retired') capDiscovered++;
        }
        const capRetired = onlyAdditions
            ? 0
            : await this.repo.retireMissing('capability', presentCaps);

        // ─── Features ───
        const existingFeatures = await this.repo.listFeatures({});
        const featureByKey = new Map(existingFeatures.map((f) => [f.featureKey, f]));
        const presentFeatures: string[] = [];
        let featureDiscovered = 0;
        let featureOutdated = 0;
        for (const feature of snapshot.features) {
            presentFeatures.push(feature.featureKey);
            const existing = featureByKey.get(feature.featureKey);
            if (existing && onlyAdditions) continue;
            const resolved = withDrift(
                resolveReviewStatus(existing?.discoveryStatus),
                existing?.approvedSignature,
                featureApprovalSignature(feature.featureKey, snapshot),
            );
            if (resolved === 'outdated' && existing?.discoveryStatus === 'approved') {
                featureOutdated++;
            }
            // #12: seed UI metadata from the curated registry — but ONLY into
            // empty fields; existing (SuperAdmin-maintained) values win, so that
            // FeatureCatalogEntry remains the editable SSOT.
            const meta = this.featureUiRegistry?.[feature.featureKey];
            // "Bare" = never curated: the label is the default (== key).
            // Only then seed from the registry — a real (≠ key) label counts as
            // SuperAdmin-/already-seeded and wins.
            const hasCuratedLabel = existing != null && existing.label !== feature.featureKey;
            const entry: UpsertFeatureEntryData = {
                featureKey: feature.featureKey,
                label: hasCuratedLabel ? existing.label : (meta?.label ?? feature.featureKey),
                description: existing?.description ?? meta?.description ?? null,
                discoveryStatus: resolved,
                requires: feature.requires ?? [],
                replaces: feature.replaces ?? [],
                core: meta?.core ?? false,
            };
            if (onlyAdditions) {
                if (!(await this.repo.addFeature(entry))) continue;
            } else {
                await this.repo.upsertFeature(entry);
            }
            if (!existing) featureDiscovered++;
            // Icon is not in the upsertFeature input → separate (partial
            // setFeatureBase), likewise only when the DB has no icon yet.
            if (meta?.icon && !existing?.icon) {
                await this.repo.setFeatureBase(feature.featureKey, { icon: meta.icon });
            }
        }
        let featureRetired = 0;
        let featureReplaced = 0;
        if (!onlyAdditions) {
            featureRetired = await this.repo.retireMissing('feature', presentFeatures);
            featureReplaced = await this.applySuccessorPointers(
                'feature',
                existingFeatures.map((f) => ({ key: f.featureKey, successorKey: f.successorKey })),
                new Set(presentFeatures),
                buildSuccessorIndex(
                    snapshot.features.map((f: DiscoveredFeature) => ({
                        key: f.featureKey,
                        replaces: f.replaces,
                    })),
                ),
            );
        }

        // ─── Quotas ───
        const existingQuotas = await this.repo.listQuotas({});
        const quotaByKey = new Map(existingQuotas.map((q) => [q.quotaKey, q]));
        const presentQuotas: string[] = [];
        let quotaDiscovered = 0;
        let quotaOutdated = 0;
        for (const quota of snapshot.quotas) {
            presentQuotas.push(quota.quotaKey);
            const existing = quotaByKey.get(quota.quotaKey);
            if (existing && onlyAdditions) continue;
            const resolved = withDrift(
                resolveReviewStatus(existing?.discoveryStatus),
                existing?.approvedSignature,
                quotaApprovalSignature(quota),
            );
            if (resolved === 'outdated' && existing?.discoveryStatus === 'approved') {
                quotaOutdated++;
            }
            const entry: UpsertQuotaEntryData = {
                quotaKey: quota.quotaKey,
                label: quota.label,
                description: existing?.description ?? null,
                unit: quota.unit,
                featureKey: quota.feature,
                usageProvider: quota.declaredAt || null,
                enforcementMode: quota.policy === 'hardCap' ? 'hard' : 'soft',
                discoveryStatus: resolved,
                replaces: quota.replaces ?? [],
            };
            if (onlyAdditions) {
                if (!(await this.repo.addQuota(entry))) continue;
            } else {
                await this.repo.upsertQuota(entry);
            }
            if (!existing) quotaDiscovered++;
        }
        let quotaRetired = 0;
        let quotaReplaced = 0;
        if (!onlyAdditions) {
            quotaRetired = await this.repo.retireMissing('quota', presentQuotas);
            quotaReplaced = await this.applySuccessorPointers(
                'quota',
                existingQuotas.map((q) => ({ key: q.quotaKey, successorKey: q.successorKey })),
                new Set(presentQuotas),
                buildSuccessorIndex(
                    snapshot.quotas.map((q: DiscoveredQuota) => ({
                        key: q.quotaKey,
                        replaces: q.replaces,
                    })),
                ),
            );
        }

        return {
            capabilities: {
                discovered: capDiscovered,
                retired: capRetired,
                total: presentCaps.length,
            },
            features: {
                discovered: featureDiscovered,
                retired: featureRetired,
                outdated: featureOutdated,
                replaced: featureReplaced,
                total: presentFeatures.length,
            },
            quotas: {
                discovered: quotaDiscovered,
                retired: quotaRetired,
                outdated: quotaOutdated,
                replaced: quotaReplaced,
                total: presentQuotas.length,
            },
        };
    }

    /**
     * `replaced` semantics (#39): if a key disappears from the snapshot AND
     * another snapshot key claims it via `replaces`, the old entry gets
     * the successor pointer — `obsolete` (from `retireMissing`)
     * + `successorKey` instead of a bare `obsolete`. If a key reappears in
     * the code, an existing pointer is deleted. A missing key
     * without a claimant remains untouched (deleted without replacement).
     */
    private async applySuccessorPointers(
        type: 'feature' | 'quota',
        existing: readonly { key: string; successorKey: string | null | undefined }[],
        presentKeys: ReadonlySet<string>,
        claimantsByOldKey: ReadonlyMap<string, string[]>,
    ): Promise<number> {
        const changes: { key: string; successorKey: string | null }[] = [];
        for (const entry of existing) {
            const current = entry.successorKey ?? null;
            let target = current;
            if (presentKeys.has(entry.key)) {
                target = null;
            } else {
                const claimants = claimantsByOldKey.get(entry.key);
                if (claimants && claimants.length > 0) {
                    if (claimants.length > 1) {
                        this.logger.warn(
                            `${type} '${entry.key}' is claimed by several replaces declarations ` +
                                `(${claimants.join(', ')}); '${claimants[0]}' wins — clean up the replaces in the code (#39)`,
                        );
                    }
                    target = claimants[0];
                }
            }
            if (target !== current) changes.push({ key: entry.key, successorKey: target });
        }
        if (changes.length === 0) return 0;

        const setSuccessor =
            type === 'feature'
                ? this.repo.setFeatureSuccessor?.bind(this.repo)
                : this.repo.setQuotaSuccessor?.bind(this.repo);
        if (!setSuccessor) {
            this.logger.warn(
                `CatalogEntryRepository does not implement set${type === 'feature' ? 'Feature' : 'Quota'}Successor ` +
                    ` — ${changes.length} successor pointers (#39) are not persisted`,
            );
            return 0;
        }
        let replaced = 0;
        for (const change of changes) {
            await setSuccessor(change.key, change.successorKey);
            if (change.successorKey !== null) replaced++;
        }
        return replaced;
    }
}
