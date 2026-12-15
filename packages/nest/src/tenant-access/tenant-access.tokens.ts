// DI tokens of the store that keeps the reasons a tenant is held back, and of
// the transactions a suspension is recorded in. Reached from the platform's
// composition and from an application that binds its own, so they live in the
// global registry (CONTRIBUTING, "The `Symbol.for` rule for DI tokens").

export const TENANT_ACCESS_HOLDS_TOKEN = Symbol.for('saasicat/nest/TenantAccessHoldPort');

/**
 * Records a suspension under the lock a tenant's deletion begins under
 * (`TransactionRunner`, `SC-PRIV-030`); bound where tenants are billed.
 */
export const TENANT_ACCESS_TRANSACTION_RUNNER_TOKEN = Symbol.for(
    'saasicat/nest/TenantAccessTransactionRunner',
);
