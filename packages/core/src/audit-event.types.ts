// AuditEvent — format of an AuditLog entry.
// Schema source: @saasicat/spec/schemas/audit-event.schema.json

/**
 * Format: 'web:<email>:<sessionId>', 'cli:<email>:<host>', or
 * 'job:platform:<job>' for a platform job. `readActorTag` takes it apart.
 */
export type ActorTag = string;

export interface AuditEntry {
    id: string;
    /**
     * The one tenant the entry concerns, as `AuditPort.write` was handed it;
     * null where it concerns none, or records the operator's or a run's act on
     * the subscriber's commercial record.
     */
    tenantId: string | null;
    /** null = system / cron-triggered. */
    userId: string | null;
    /** Convenience field; backend resolves it from userId. */
    userEmail: string | null;
    /** e.g. 'Tenant', 'PromoCode', 'Subscription', 'PlanVersion', 'User'. */
    entity: string;
    entityId: string;
    /** SCREAMING_SNAKE_CASE; past-tense oriented. */
    action: string;
    /** Freely structured. Convention: { field: { old, new } } or { reason, ... }. */
    changes: Record<string, unknown> | null;
    actorTag: ActorTag | null;
    ipAddress: string | null;
    userAgent: string | null;
    createdAt: string;
}

export interface AuditQuery {
    tenantId?: string;
    userId?: string;
    entity?: string;
    entityId?: string;
    action?: string;
    /**
     * A tag, matched exactly, or a pattern with `*` at its start, its end or
     * both, matched without regard to case: `cli:*` is every entry from the
     * command line, `*:ops@example.com:*` every entry of one person, whatever
     * they acted through. Everything between the stars is literal. A tag reads
     * `<source>:<email>:<context>`.
     */
    actorTag?: string;
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
}
