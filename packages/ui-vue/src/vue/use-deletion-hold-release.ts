// What the operator reads before they take away what holds a tenant's
// deletion: where the platform serves the deletion, it is read first
// (`SC-ADM-071`).
//
// A deletion that cannot be read is said rather than left out: silence would
// read as "nothing is deleted". That holds for a tenant the platform does not
// find too, whose deletion is as unknown.

import { getCurrentScope, onScopeDispose, readonly, ref, type Ref } from 'vue';
import {
    TENANT_DELETION_CAPABILITY,
    type AdminManifest,
    type PlatformDeletionHold,
} from '@saasicat/core';

import {
    deletionHoldReleaseText,
    type DeletionHoldReleaseSentences,
} from '../client/deletion-hold-release.js';
import type { Bound } from '../client/resources/define-resource.js';
import type { tenantsResource } from '../client/resources/tenants.resource.js';
import { useSaMessages } from './use-super-admin-i18n.js';
import { useTenantDeletionWriters } from './use-tenant-deletion-writers.js';

export interface DeletionHoldReleaseNotice {
    /** What to say; `null` where nothing is to be deleted, or the platform does not serve it. */
    readonly sentence: string | null;
}

export interface DeletionHoldRelease {
    /** Whether a tenant's deletion is being read. */
    readonly reading: Readonly<Ref<boolean>>;
    /**
     * What to say before `released` is taken from the tenant `slug`, once its
     * deletion is read or could not be; `null` where another was asked for
     * since, or the page was left, and this answer is no longer wanted.
     */
    read: (
        slug: string,
        released: PlatformDeletionHold,
    ) => Promise<DeletionHoldReleaseNotice | null>;
}

export function useDeletionHoldRelease(
    manifest: Ref<AdminManifest | null>,
    tenants: Pick<Bound<(typeof tenantsResource)['ops']>, 'deletion'>,
): DeletionHoldRelease {
    const pilotWords = useSaMessages('pilots');
    const tenantWords = useSaMessages('tenants');
    const write = useTenantDeletionWriters();
    const reading = ref(false);
    // The read that counts: the last one asked for.
    let latest = 0;

    const sentences: Record<PlatformDeletionHold, () => DeletionHoldReleaseSentences> = {
        pilot: () => pilotWords.value.list.revokeWithDeletion,
        suspended: () => tenantWords.value.actions.reactivateWithDeletion,
    };

    async function sentenceFor(
        slug: string,
        released: PlatformDeletionHold,
    ): Promise<string | null> {
        if (manifest.value?.capabilities?.[TENANT_DELETION_CAPABILITY] !== true) return null;
        try {
            const deletion = await tenants.deletion(slug);
            const words = {
                release: sentences[released](),
                deletion: tenantWords.value.detail.deletion,
            };
            return deletionHoldReleaseText(deletion, released, words, write.value);
        } catch {
            return sentences[released]().unreadable;
        }
    }

    async function read(
        slug: string,
        released: PlatformDeletionHold,
    ): Promise<DeletionHoldReleaseNotice | null> {
        const mine = ++latest;
        reading.value = true;
        const sentence = await sentenceFor(slug, released);
        if (mine !== latest) return null;
        reading.value = false;
        return { sentence };
    }

    if (getCurrentScope() !== undefined) {
        onScopeDispose(() => {
            latest += 1;
        });
    }

    return { reading: readonly(reading), read };
}
