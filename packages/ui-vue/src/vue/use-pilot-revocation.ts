// The question a pilot's mark is taken off with: it names what becomes of the
// tenant's deletion, so where the platform serves that, it is read first
// (`SC-ADM-071`).
//
// A deletion that cannot be read is said in the question rather than left out:
// silence would read as "nothing is deleted". That holds for a tenant the
// platform does not find too, whose deletion is as unknown.

import { getCurrentScope, onScopeDispose, readonly, ref, type Ref } from 'vue';
import { TENANT_DELETION_CAPABILITY, type AdminManifest } from '@saasicat/core';

import { pilotRevocationText } from '../client/pilot-revocation.js';
import type { Bound } from '../client/resources/define-resource.js';
import type { tenantsResource } from '../client/resources/tenants.resource.js';
import { useSaMessages } from './use-super-admin-i18n.js';
import { useTenantDeletionWriters } from './use-tenant-deletion-writers.js';

export interface PilotRevocation {
    /** Whether a tenant's deletion is being read for the question. */
    readonly reading: Readonly<Ref<boolean>>;
    /**
     * The question for the tenant `slug`, once its deletion is read or could
     * not be; `null` where another was asked for since, or the page was left,
     * and this one is not to be put any more.
     */
    question: (slug: string) => Promise<string | null>;
}

export function usePilotRevocation(
    manifest: Ref<AdminManifest | null>,
    tenants: Pick<Bound<(typeof tenantsResource)['ops']>, 'deletion'>,
): PilotRevocation {
    const pilots = useSaMessages('pilots');
    const tenantWords = useSaMessages('tenants');
    const write = useTenantDeletionWriters();
    const reading = ref(false);
    // The request for a question that counts: the last one made.
    let latest = 0;

    async function textFor(slug: string): Promise<string> {
        const words = () => ({
            pilots: pilots.value.list,
            deletion: tenantWords.value.detail.deletion,
        });
        if (manifest.value?.capabilities?.[TENANT_DELETION_CAPABILITY] !== true) {
            return words().pilots.revokeMessage;
        }
        try {
            const deletion = await tenants.deletion(slug);
            return pilotRevocationText(deletion, words(), write.value);
        } catch {
            return words().pilots.revokeWithDeletion.unreadable;
        }
    }

    async function question(slug: string): Promise<string | null> {
        const mine = ++latest;
        reading.value = true;
        const text = await textFor(slug);
        if (mine !== latest) return null;
        reading.value = false;
        return text;
    }

    if (getCurrentScope() !== undefined) {
        onScopeDispose(() => {
            latest += 1;
        });
    }

    return { reading: readonly(reading), question };
}
