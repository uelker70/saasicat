// StaticEntitlementService — lightweight entitlement from a static
// PlanCatalog. In the quickstart path this suffices, because no
// SubscriptionContracts exist yet.
//
// Path distinction:
//   - Quickstart (here):  plan catalog + PlanResolverPort → features/quotas
//   - Full V3 setup:      SubscriptionContract → EntitlementService
//     (a standalone service in the billing/entitlement sub-entry that
//      handles the full contract/bundle aggregation).
//

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    featuresWithdrawnAt,
    type DiscoverySnapshot,
    type FeatureWithdrawalRepository,
} from '@saasicat/core';
import { PLAN_CATALOG_SOURCE_TOKEN } from '../billing/plan-catalog.module.js';
import { FEATURE_WITHDRAWAL_REPOSITORY_TOKEN } from '../billing/tenant-billing.tokens.js';
import type { PlanCatalogSource } from '../billing/plan-catalog-source.js';
import { findPlan, isFeaturePlannedOnly } from '../billing/plan-helpers.js';
import { DISCOVERY_SNAPSHOT_TOKEN } from '../discovery/discovery.tokens.js';
import {
    buildReplacedByIndex,
    featuresAsGranted,
    type ReplacedByIndex,
} from '../entitlement/feature-aliases.js';
import { PLAN_RESOLVER_PORT_TOKEN, type PlanResolverPort } from './plan-resolver.port.js';

export interface StaticEntitlementSnapshot {
    planId: string | null;
    features: readonly string[];
    /** quotaKey → limit (`-1` = unlimited). */
    quotas: Readonly<Record<string, number>>;
}

@Injectable()
export class StaticEntitlementService {
    // Built on first use: the snapshot does not change while the process runs.
    private replacedByIndex: ReplacedByIndex | null = null;

    constructor(
        @Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly catalogs: PlanCatalogSource,
        @Inject(PLAN_RESOLVER_PORT_TOKEN) private readonly resolver: PlanResolverPort,
        // The same withdrawals `EntitlementService` takes out: two enforcement
        // paths that disagree about a withdrawn feature would grant it in half
        // the applications.
        @Optional()
        @Inject(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN)
        private readonly featureWithdrawals: FeatureWithdrawalRepository | null = null,
        // What the code replaces each feature by, so that a plan grants here what
        // the public catalogue names for it. Without it each counts as itself.
        @Optional()
        @Inject(DISCOVERY_SNAPSHOT_TOKEN)
        private readonly discovery: Pick<DiscoverySnapshot, 'features'> | null = null,
    ) {}

    /**
     * Returns the effective features + quotas of a tenant from the
     * plan catalog: the plan's features with the ones that replaced them, and
     * without those planned only or withdrawn. When the plan is missing: an
     * empty snapshot (no feature, all quotas at 0).
     */
    async snapshot(tenantId: string): Promise<StaticEntitlementSnapshot> {
        const planId = await this.resolver.getPlanIdForTenant(tenantId);
        if (!planId) {
            return { planId: null, features: [], quotas: {} };
        }
        const catalog = await this.catalogs.current();
        const plan = findPlan(catalog, planId);
        if (!plan) {
            return { planId, features: [], quotas: {} };
        }
        this.replacedByIndex ??= buildReplacedByIndex(this.discovery?.features ?? []);
        const granted = featuresAsGranted(this.replacedByIndex, (key) =>
            isFeaturePlannedOnly(catalog, key),
        ).asGranted(new Set(plan.features ?? []));
        const withdrawn = featuresWithdrawnAt(
            this.featureWithdrawals ? await this.featureWithdrawals.list() : [],
            new Date(),
        );
        return {
            planId,
            features: [...granted].filter((feature) => !withdrawn.has(feature)),
            quotas: plan.quotas ?? {},
        };
    }

    /** Convenience helper for tests / synchronous checks in the UI manifest. */
    async hasFeature(tenantId: string, featureKey: string): Promise<boolean> {
        const snap = await this.snapshot(tenantId);
        return snap.features.includes(featureKey);
    }

    async quotaLimit(tenantId: string, quotaKey: string): Promise<number | null> {
        const snap = await this.snapshot(tenantId);
        const value = snap.quotas[quotaKey];
        return value === undefined ? null : value;
    }
}
