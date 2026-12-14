// What held a deletion past its day, read back from the two columns that keep
// it: when it was first found, and by what. Shared by the mappings of the end
// and of the deletion's record, which both carry the pair.

import { oneOf, type ClosedValueSource } from './closed-value.js';
import {
    PLATFORM_DELETION_HOLDS,
    type TenantDeletionHeldPastDay,
} from './tenant-deletion.types.js';

/**
 * The hold two columns keep, or null where they keep none. `by` is null as
 * well as empty for none, since a list column without a default reads as either.
 * One column without the other, or a hold the platform does not keep, is
 * refused and names its row.
 */
export function heldPastDayOf(
    from: Date | null,
    by: readonly string[] | null,
    source: ClosedValueSource,
): TenantDeletionHeldPastDay | null {
    const holds = by ?? [];
    if (from === null && holds.length === 0) return null;
    if (from === null || holds.length === 0) {
        throw new Error(
            `${source.table} row '${source.id}' holds half of what held its deletion: ` +
                `${source.column} and the moment it was found belong together.`,
        );
    }
    return { from, by: holds.map((hold) => oneOf(PLATFORM_DELETION_HOLDS, hold, source)) };
}
