// useEntitlement — Vue composable over the tenant entitlement endpoint.
//
// **Endpoint is mandatory** and is supplied by the app consumer
// (e.g. `/api/billing/entitlement` or `/api/v1/billing/entitlement`).
//
// Returns a tenant's effective limits as a reactive Ref. The consumer
// backend exposes the endpoint via the platform `EntitlementService.computeLimits`
// (see @saasicat/nest).
//
// Output is the `EffectiveLimitsSnapshot` shape from @saasicat/nest —
// mapped here as a generic shape because the platform types package does not
// expose the snapshot (it lives in @saasicat/nest/entitlement).
//
// What a tenant may use moves with its subscription, so a change made on the
// page is read again at once (`rereadWhenTenantMoves`); until the answer is
// there, and where it fails, what was read stays.

import { ref, type Ref } from 'vue';
import { defaultHttpClient, type HttpClient } from '../client/types.js';
import { rereadWhenTenantMoves } from './reread-when-tenant-moves.js';

export interface EntitlementSnapshotShape {
    plan: string;
    quotas: Record<string, number>;
    features: string[];
}

export interface UseEntitlementOptions {
    /**
     * Fully-qualified entitlement endpoint including the app globalPrefix
     * (`/api/billing/entitlement`, `/api/v1/billing/entitlement`, …). Mandatory.
     */
    endpoint: string;
    http?: HttpClient;
    /** Default `true`. */
    autoLoad?: boolean;
}

export interface UseEntitlementResult {
    entitlement: Ref<EntitlementSnapshotShape | null>;
    loading: Ref<boolean>;
    error: Ref<Error | null>;
    load: () => Promise<void>;
    /** Convenience: checks whether a FeatureKey is in the set. */
    hasFeature: (key: string) => boolean;
}

export function useEntitlement(options: UseEntitlementOptions): UseEntitlementResult {
    if (!options?.endpoint) {
        throw new Error(
            'useEntitlement: `endpoint` is required (e.g. "/api/billing/entitlement" ' +
                'or "/api/v1/billing/entitlement"). The platform has no default because ' +
                'apps use different globalPrefix conventions.',
        );
    }
    const endpoint = options.endpoint;
    const http = options.http ?? defaultHttpClient();
    const entitlement = ref<EntitlementSnapshotShape | null>(null);
    const loading = ref(false);
    const error = ref<Error | null>(null);

    // Held for as long as the application runs where it is created outside an
    // effect scope, as it is at the application's start.
    const reads = rereadWhenTenantMoves(() => void read({ keepsShownOnFailure: true }), {
        forTheWholeApp: true,
    });

    async function read({ keepsShownOnFailure }: { keepsShownOnFailure: boolean }): Promise<void> {
        const isLatest = reads.begin();
        loading.value = true;
        error.value = null;
        try {
            const headers: Record<string, string> = {};
            const res = await http(endpoint, { method: 'GET', headers });
            if (res.status !== 200) {
                throw new Error(`Entitlement-Endpoint → HTTP ${res.status}`);
            }
            // SAFETY: the endpoint's 200 is the platform's entitlement snapshot.
            const answered = (await res.json()) as EntitlementSnapshotShape;
            if (isLatest()) entitlement.value = answered;
        } catch (err) {
            if (!isLatest()) return;
            error.value = err instanceof Error ? err : new Error(String(err));
            if (!keepsShownOnFailure) entitlement.value = null;
        } finally {
            if (isLatest()) loading.value = false;
        }
    }

    function load(): Promise<void> {
        return read({ keepsShownOnFailure: false });
    }

    function hasFeature(key: string): boolean {
        return entitlement.value?.features.includes(key) ?? false;
    }

    if (options.autoLoad !== false) {
        queueMicrotask(() => void load());
    }

    return { entitlement, loading, error, load, hasFeature };
}
