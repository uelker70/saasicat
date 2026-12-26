import { ref, type Ref } from 'vue';
import type { PlanRow, PlanVersionRow } from '@saasicat/core';

import type { UsePlanVersionsResult } from './use-plans.js';

type PlanId = Pick<PlanRow, 'id'>;

export interface PlanVersionReadings {
    /** The versions of each plan as they were last read; a plan without an entry was never read. */
    byPlanId: Ref<Record<string, PlanVersionRow[]>>;
    /** Why the versions of a plan could not be read the last time they were asked for. */
    unreadable: Ref<Record<string, Error>>;
    /** Whether the versions of all plans are being read. */
    readingAll: Ref<boolean>;
    /** Reads the versions of one plan; answers why it could not, or `null`. */
    read: (plan: PlanId) => Promise<Error | null>;
    readAll: (plans: readonly PlanId[]) => Promise<void>;
}

/**
 * The versions of every plan the page shows, kept under the plan they are of:
 * an answer that arrives after another plan was opened is never taken for the
 * versions of that one. One that cannot be read is told apart from a plan
 * without versions, and what was read before stays.
 */
export function usePlanVersionReadings(
    versionsOf: (planId: string) => Pick<UsePlanVersionsResult, 'load' | 'versions' | 'error'>,
): PlanVersionReadings {
    const byPlanId = ref<Record<string, PlanVersionRow[]>>({});
    const unreadable = ref<Record<string, Error>>({});
    const readingAll = ref(false);
    const latest = new Map<string, Promise<Error | null>>();

    function read({ id }: PlanId): Promise<Error | null> {
        const reading: Promise<Error | null> = readOnce();
        latest.set(id, reading);
        return reading;

        async function readOnce(): Promise<Error | null> {
            const { load, versions, error } = versionsOf(id);
            await load();
            // Asked again meanwhile: that answer is the newer one, whichever arrives first.
            const newer = latest.get(id);
            if (newer && newer !== reading) return newer;
            const { [id]: _before, ...others } = unreadable.value;
            unreadable.value = error.value ? { ...others, [id]: error.value } : others;
            if (!error.value) byPlanId.value = { ...byPlanId.value, [id]: versions.value };
            return error.value;
        }
    }

    async function readAll(plans: readonly PlanId[]): Promise<void> {
        readingAll.value = true;
        await Promise.all(plans.map(read));
        readingAll.value = false;
    }

    return { byPlanId, unreadable, readingAll, read, readAll };
}
