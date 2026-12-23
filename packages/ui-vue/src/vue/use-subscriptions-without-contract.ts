// Which tenants of a list use a paid subscription under no contract, so that
// nobody charges them (`SC-ADM-073`).
//
// Asked for only where the manifest announces it, which the platform does only
// where it writes contracts: elsewhere every subscription runs without one, and
// the application charges them itself.

import { computed, type ComputedRef, type Ref } from 'vue';
import { SUBSCRIPTIONS_WITHOUT_CONTRACT_CAPABILITY, type AdminManifest } from '@saasicat/core';

import type { Bound } from '../client/resources/define-resource.js';
import type { tenantsResource } from '../client/resources/tenants.resource.js';
import { useAsyncData, type AsyncData } from './use-async-data.js';

export interface SubscriptionsWithoutContract extends AsyncData<ReadonlySet<string>> {
    /** Whether the platform says which subscriptions run without a contract at all. */
    available: ComputedRef<boolean>;
    /** Whether the tenant's subscription is paid for and under no contract. */
    has(tenantId: string | undefined): boolean;
}

const NONE: ReadonlySet<string> = new Set();

export function useSubscriptionsWithoutContract(
    tenantIds: Ref<readonly string[]>,
    manifest: Ref<AdminManifest | null>,
    tenants: Pick<Bound<(typeof tenantsResource)['ops']>, 'withoutContract'>,
): SubscriptionsWithoutContract {
    const available = computed(
        () => manifest.value?.capabilities?.[SUBSCRIPTIONS_WITHOUT_CONTRACT_CAPABILITY] === true,
    );
    const found = useAsyncData<ReadonlySet<string>>(
        async () => {
            if (!available.value || tenantIds.value.length === 0) return NONE;
            return new Set(await tenants.withoutContract(tenantIds.value));
        },
        { initial: NONE, watch: [tenantIds, available] },
    );
    return {
        ...found,
        available,
        has: (tenantId) => tenantId !== undefined && found.data.value.has(tenantId),
    };
}
