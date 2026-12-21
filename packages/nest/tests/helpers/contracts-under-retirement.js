// Which tenants run under a contract, as a retirement asks it: the platform's
// own answer over contracts kept in memory.

import { ContractsUnderRetirementService } from '../../dist/billing/index.js';

/** A contract of `tenantId` in force since 2025, unless `overrides` say otherwise. */
export const contractOf = (tenantId, overrides = {}) => ({
    tenantId,
    status: 'active',
    effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
    effectiveUntil: null,
    ...overrides,
});

/**
 * The service over `contracts`, which a test may change while it runs, and the
 * reads it made. The store leaves out no contract by `runningFrom` or
 * `tenantIds`, as one of an application's own that does not know the filters. `frozen: false` is an
 * installation whose platform writes no contracts.
 */
export function contractsUnderRetirement(contracts, { frozen = true } = {}) {
    const reads = [];
    const store = {
        async list(filter) {
            reads.push(filter);
            return contracts.filter(
                (one) => filter.tenantId === undefined || one.tenantId === filter.tenantId,
            );
        },
    };
    return {
        reads,
        service: new ContractsUnderRetirementService(frozen ? {} : null, store),
    };
}
