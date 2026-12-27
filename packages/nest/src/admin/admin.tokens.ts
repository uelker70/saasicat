// DI tokens for the admin ports.
//
// Consumers register implementations via `AdminModule.forRoot` or as custom
// providers. The tokens are Symbol-based and collision-free.

export const MFA_PORT_TOKEN = Symbol.for('saasicat/nest/MfaPort');
export const AUDIT_PORT_TOKEN = Symbol.for('saasicat/nest/AuditPort');
/**
 * Reads the audit log. The platform never asks it without a tenant and an
 * action: an application whose log no row-level policy guards may bind a port
 * that answers nothing else.
 */
export const ADMIN_AUDIT_QUERY_PORT_TOKEN = Symbol.for('saasicat/nest/AuditQueryPort');
export const RLS_BYPASS_PORT_TOKEN = Symbol.for('saasicat/nest/RlsBypassPort');
export const SECRET_SEALER_TOKEN = Symbol.for('saasicat/nest/SecretSealer');
