import { ref, type Ref } from 'vue';
import type { AuditEntry, PlanRow, PlanVersionRow } from '@saasicat/core';

import { useResource } from './resource-registry.js';

/** How many entries of each kind to ask for before narrowing to one plan. */
const ENTRIES_ASKED_FOR = 200;

/** What the platform and an application write about a plan is kept under these. */
const ENTITIES = ['Plan', 'PlanVersion'] as const;

export interface PlanAudit {
    /** The entries about the plan and its versions, the newest first. */
    entries: Ref<AuditEntry[]>;
    loading: Ref<boolean>;
    /** The log could not be read, which is not the same as holding nothing. */
    unreadable: Ref<boolean>;
    load: (plan: PlanRow, versions: readonly PlanVersionRow[]) => Promise<void>;
    clear: () => void;
}

/**
 * What the audit log says about one plan.
 *
 * Narrowed here, because the endpoint filters by the kind of entity and not by
 * its identifier: `ENTRIES_ASKED_FOR` bounds the entries about all plans, so a
 * plan nobody touched for long may show none while others fill the window.
 */
export function usePlanAudit(): PlanAudit {
    const audit = useResource('audit');
    const entries = ref<AuditEntry[]>([]);
    const loading = ref(false);
    const unreadable = ref(false);
    let asked = 0;

    async function load(plan: PlanRow, versions: readonly PlanVersionRow[]): Promise<void> {
        asked += 1;
        const mine = asked;
        loading.value = true;
        unreadable.value = false;
        const about = new Set([plan.id, ...versions.map(({ id }) => id)]);
        try {
            const found = await Promise.all(
                ENTITIES.map((entity) => audit.list({ entity, limit: ENTRIES_ASKED_FOR })),
            );
            if (mine !== asked) return;
            entries.value = found
                .flat()
                .filter(({ entityId }) => entityId !== null && about.has(entityId))
                .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        } catch {
            // The log is beside the plan: a page without it still does its work.
            if (mine !== asked) return;
            entries.value = [];
            unreadable.value = true;
        } finally {
            if (mine === asked) loading.value = false;
        }
    }

    return {
        entries,
        loading,
        unreadable,
        load,
        clear() {
            asked += 1;
            entries.value = [];
            loading.value = false;
            unreadable.value = false;
        },
    };
}
