import type { RlsBypassPort } from '@saasicat/core';

import { readAcrossTenants } from '../admin/read-across-tenants.js';
import type { PendingPlanQueryPort } from './tenant-billing.tokens.js';

/** The tenants whose scheduled change the application's query names as due. */
export type NamedAsDue = () => Promise<ReadonlySet<string>>;

/**
 * Whose change of plan `query`, the application's, names as due by `now`: the
 * changes the run makes, and no other. Nobody waits for one it does not name.
 * Asked when first needed and once, for however many tenants one run comes to:
 * it answers for all of them, which is why it is asked inside the bypass. Empty
 * where no run makes scheduled changes.
 */
export function namedAsDueBy(
    query: PendingPlanQueryPort | null,
    rlsBypass: RlsBypassPort | null,
    now: Date,
): NamedAsDue {
    let asked: Promise<ReadonlySet<string>> | null = null;
    const ask = async (): Promise<ReadonlySet<string>> => {
        if (!query) return new Set();
        const due = await readAcrossTenants(rlsBypass, () => query.findDuePendingPlanChanges(now));
        return new Set(due.map(({ tenantId }) => tenantId));
    };
    return () => (asked ??= ask());
}
