// Which changes of a tenant's plan are due and were not made, as the operator
// reads them on the tenant's page (`SC-ADM-076`).
//
// Asked for only where the manifest announces it, and nothing to show for a
// tenant the application does not have — as `useTenantDeletion` asks where the
// tenant's deletion stands.

import { computed, type ComputedRef, type Ref } from 'vue';
import {
    BILLING_ERROR_CODES,
    CHANGES_NOT_MADE_CAPABILITY,
    type AdminChangeNotMade,
    type AdminManifest,
} from '@saasicat/core';

import { toAdminError } from '../client/admin-error.js';
import type { Bound } from '../client/resources/define-resource.js';
import type { tenantsResource } from '../client/resources/tenants.resource.js';
import { useAsyncData, type AsyncData } from './use-async-data.js';

export interface ChangesNotMade extends AsyncData<readonly AdminChangeNotMade[]> {
    /** Whether the platform serves the view; nothing is shown without it. */
    available: ComputedRef<boolean>;
}

export function useChangesNotMade(
    slug: Ref<string>,
    manifest: Ref<AdminManifest | null>,
    tenants: Pick<Bound<(typeof tenantsResource)['ops']>, 'changesNotMade'>,
): ChangesNotMade {
    const available = computed(
        () => manifest.value?.capabilities?.[CHANGES_NOT_MADE_CAPABILITY] === true,
    );
    const changes = useAsyncData<readonly AdminChangeNotMade[]>(
        async () => {
            if (!available.value || !slug.value) return [];
            try {
                return await tenants.changesNotMade(slug.value);
            } catch (err) {
                const refusal = toAdminError(err);
                if (refusal.code === BILLING_ERROR_CODES.TENANT_NOT_FOUND) return [];
                throw refusal;
            }
        },
        { initial: [], watch: [available], subject: slug },
    );
    return { ...changes, available };
}
