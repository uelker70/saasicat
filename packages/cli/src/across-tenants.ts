import type { RlsBypassPort } from '@saasicat/core';

/**
 * Runs `work` in the bypass frame where one is bound, and plainly where none is.
 * A command runs outside any request, so nothing else lifts the tenant policy
 * for it: where row-level security is on, a tenant reads as none without it.
 */
export function acrossTenants<T>(
    rlsBypass: RlsBypassPort | null,
    work: () => Promise<T>,
): Promise<T> {
    return rlsBypass ? rlsBypass.runWithBypass(work) : work();
}
