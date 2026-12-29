import type { AdminManifest } from '../admin-manifest.types.js';
import type { AuditEntry, AuditQuery } from '../audit-event.types.js';
import type { TenantAccessHoldKind, TenantAccessState } from '../tenant-access.types.js';
import type { CalendarDay } from '../zoned-day.js';

// -----------------------------------------------------------------------------
// Admin stats and platform operation ports
// -----------------------------------------------------------------------------

/** Aggregate snapshot of subscriptions, orchestrated by `AdminStatsService`. */
export interface SubscriptionStatsSnapshot {
    /** Sum of all non-soft-deleted subscriptions. */
    total: number;
    /** Sum of subscriptions with `isPilot: true`. */
    pilots: number;
    /** Sum of subscriptions with `status: 'TRIAL'`. */
    trialing: number;
    /** Map planId → count. */
    byPlan: Record<string, number>;
    /** Map status → count (ACTIVE / TRIAL / PAST_DUE / CANCELED / PENDING_SALES). */
    byStatus: Record<string, number>;
}

/**
 * Stats adapter for subscriptions. Consumers implement this based on their
 * Prisma `subscription.groupBy(...)` / `count(...)` calls.
 *
 * The figures span every tenant: the platform reads them, together with the
 * promo code and audit figures, inside `RlsBypassPort`, and an implementation
 * has to see every tenant's rows there — as for
 * `SubscriptionRepository.countByPlanVersionId`.
 */
export interface SubscriptionStatsPort {
    getStats(): Promise<SubscriptionStatsSnapshot>;
}

/** Top promo-code entry (highest redemption count). */
export interface TopPromoCode {
    code: string;
    redemptionsCount: number;
    status: string;
}

/** Aggregate snapshot of promo codes. */
export interface PromoCodeStatsSnapshot {
    /** Sum of all non-soft-deleted promo codes. */
    total: number;
    /** Map status → count (ACTIVE / PAUSED / EXPIRED / EXHAUSTED). */
    byStatus: Record<string, number>;
    /** Highest-redemption code; null when no codes exist. */
    top: TopPromoCode | null;
}

/** Stats adapter for promo codes. */
export interface PromoCodeStatsPort {
    getStats(): Promise<PromoCodeStatsSnapshot>;
}

/** Aggregate snapshot of the audit log. */
export interface AuditStatsSnapshot {
    /** Number of entries in the last N days. */
    countLastNDays: number;
    /** Default 7. Configurable via `forRoot.auditWindowDays`. */
    nDays: number;
}

/** Stats adapter for the audit log. */
export interface AuditStatsPort {
    /** Number of audit events since `since`. */
    countSince(since: Date): Promise<number>;
}

/**
 * Identifier of an admin actor for the audit log. `source` distinguishes
 * web UI (`'web'`) and CLI (`'cli'`); `context` is the session ID (web)
 * or the hostname (CLI).
 */
export interface AdminActor {
    userId: string;
    email: string;
    source: 'web' | 'cli';
    context: string;
}

/**
 * A platform job acting on its own schedule — no person behind it, so no user:
 * the canonical `audit_logs.userId` is nullable for exactly this. `context`
 * names the job, and the actor tag reads `job:platform:<job>`.
 */
export interface PlatformJobActor {
    userId: null;
    email: 'platform';
    source: 'job';
    context: string;
}

/** Whoever an audit entry names: a person, from the web or the CLI, or a platform job. */
export type AuditActor = AdminActor | PlatformJobActor;

/**
 * Audit adapter: platform services write to the audit log through this
 * interface. The consumer implementation persists the records (e.g.
 * Prisma `auditLog.create`, Django `AuditLog.objects.create`).
 *
 * `action` is SCREAMING_SNAKE_CASE (see `audit-event.schema.json`).
 * `changes` is a free-form object; platform services attach the `actor` tag
 * automatically.
 */
export interface AuditPort {
    write(input: {
        actor: AuditActor;
        entity: string;
        entityId: string;
        action: string;
        changes?: Record<string, unknown>;
        /**
         * The one tenant the entry concerns: where somebody acts in the
         * tenant, or the tenant's running state — its subscription, its
         * add-ons, its suspension — is what changes. Absent for an act on
         * no tenant, and for an operator's or a run's act on the subscriber's
         * commercial record. A tenant's data eraser finds its entries by it.
         */
        tenantId?: string;
    }): Promise<void>;
}

/**
 * Read/query adapter for audit logs. Used by the CLI `<app> audit tail`, UI
 * audit pages, and the tenant's page, which says why a change of plan was not
 * made (`SC-ADM-078`). The consumer implementation translates the filter object
 * (see `audit-event.types.ts.AuditQuery`) into the respective DB query. The
 * returned records follow `AuditEntry` from the same file.
 */
export interface AuditQueryPort {
    list(filter: AuditQuery): Promise<AuditEntry[]>;
}

// -----------------------------------------------------------------------------
// Standard SuperAdmin resource pages
// -----------------------------------------------------------------------------

export interface AdminTenantListFilter {
    /** A status of the application's own; the platform answers `ACTIVE`, `INACTIVE` and `SUSPENDED` itself. */
    status?: string;
    plan?: string;
    search?: string;
    /**
     * Only tenants that may act (`true`) or may not (`false`): the
     * application's own flag (`isActive`) and the platform's suspension
     * together. True asks for an active tenant not among `heldBackTenantIds`;
     * false for an inactive tenant or one among them. Applied in the query,
     * before the list is cut to a page.
     */
    mayAct?: boolean;
    /** The tenants the platform holds back, which `mayAct` takes into account. */
    heldBackTenantIds?: readonly string[];
}

export interface AdminUserListFilter {
    q?: string;
    tenant?: string;
}

export interface AdminAuditListFilter {
    actor?: string;
    action?: string;
    entity?: string;
    since?: string;
    limit?: number;
}

export interface AdminTenantListRow {
    id: string;
    slug: string;
    name: string;
    /**
     * Whether the application lets the tenant act. The platform's own reasons
     * — a suspension, a deletion under way — are kept by the platform and
     * added on top in the row the administration reads (`AdminTenantListEntry`).
     */
    isActive: boolean;
    deletedAt: string | null;
    plan: string | null;
    status: string | null;
    createdAt: string;
    /** App-selected counters, exposed as ordinary row fields for the UI. */
    [metric: string]: string | number | boolean | null;
}

export interface AdminTenantDetail {
    id: string;
    slug: string;
    name: string;
    isActive: boolean;
    subscription: {
        plan: string;
        status: string;
        billingCycle: string;
        isPilot: boolean;
        trialEndsAt: string | null;
        pilotEndsAt: string | null;
    } | null;
    users: Array<{
        id: string;
        email: string;
        firstName?: string;
        lastName?: string;
        createdAt: string;
    }>;
    counts: Record<string, number>;
}

export interface AdminUserListRow {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
    isActive: boolean;
    tenantSlug: string | null;
    lastLoginAt: string | null;
    createdAt: string;
    /** Apps may add columns without replacing the standard page contract. */
    [extra: string]: unknown;
}

export interface AdminSubscriptionListRow {
    id: string;
    /** The tenant by its id too: what the operator's lists ask a subscriber's standing by. */
    tenant: { id: string; slug: string; name: string };
    plan: string;
    status: string;
    billingCycle: string;
    periodEndsAt: string | null;
    monthlyNet: string | null;
    /** Apps may add columns without replacing the standard page contract. */
    [extra: string]: unknown;
}

/** A tenant as the application still knows it, named where the platform only holds its id. */
export interface AdminTenantSummary {
    id: string;
    slug: string;
    name: string;
    /** ISO 8601; where the application soft-deletes, the moment it did, otherwise `null`. */
    deletedAt: string | null;
}

/**
 * What a tenant's state is to the administration: the row the application
 * gives, with `isActive` narrowed to whether the tenant may act at all — false
 * where the application deactivated it, and false where the platform suspended
 * it or is deleting it — and the platform's state beside it (`SC-ADM-062`).
 */
export interface TenantAccessOverlay {
    access: TenantAccessState;
}

/** A tenant row as the administration's list reads it. */
export type AdminTenantListEntry = AdminTenantListRow & TenantAccessOverlay;

/** An invoice a reason names, as the administration shows it. */
export interface AdminTenantAccessInvoice {
    id: string;
    number: string;
    /** Whose record lists it, where the operator finds it. */
    subscriberId: string;
}

/** One reason a tenant is held back, as the administration's detail page shows it (`SC-ADM-053`). */
export interface AdminTenantAccessReason {
    /** The reason's own id: two reasons of one kind can begin at the same moment. */
    id: string;
    kind: TenantAccessHoldKind;
    /** ISO 8601: when it began to hold. */
    since: string;
    /** The operator's words for a suspension; `null` for every other kind. */
    note: string | null;
    /**
     * The invoice unpaid on its due date, for that kind; `null` for every
     * other kind, and where the installation cannot read invoices.
     */
    invoice: AdminTenantAccessInvoice | null;
    /** The subscription that ended, for that kind; `null` for every other kind. */
    subscriptionId: string | null;
    /**
     * The installation's day the tenant's data is deleted on, for an ended
     * subscription whose end is recorded (`SC-CANC-037`); `null` for every
     * other kind, and while the end is not recorded yet.
     */
    deletesOn: CalendarDay | null;
    /**
     * Every download of the tenant's full export taken for the subscription
     * that ended, whoever delivered it, the oldest first (`SC-PRIV-020`) —
     * empty where none was taken yet; `null` for every other kind, where there
     * is nothing to take.
     */
    exportDownloads: AdminTenantExportDownload[] | null;
}

/** One download of a tenant's full export, as the administration's detail page shows it. */
export interface AdminTenantExportDownload {
    /** ISO 8601: when the application handed the export over. */
    at: string;
    /** Who took it, as the audit log tags an actor: `web:<email>:<context>`. */
    by: string;
    /** The id of the tenant's user who took it, as their session named them. */
    userId: string;
    /** The size of the file handed out, in bytes. */
    size: number;
}

/** A tenant as the administration's detail page reads it: with every reason it is held back for, the oldest first. */
export type AdminTenantDetailEntry = AdminTenantDetail &
    TenantAccessOverlay & { accessReasons: AdminTenantAccessReason[] };

/** What suspending or reactivating a tenant answers: its state afterwards. */
export interface AdminTenantStateResult {
    ok: true;
    id: string;
    slug: string;
    access: TenantAccessState;
}

/**
 * The two ways the operator's billing pages find a tenant: by its slug and by
 * its identifier. An application that serves its own pages for tenants, users,
 * the audit log and subscriptions implements only this, and turns the
 * platform's administration on without its generic routes (`SC-ADM-057`).
 */
export interface AdminTenantLookupPort {
    /** The tenant with this slug, or `null` when the application has none. */
    getTenantDetail(slug: string): Promise<AdminTenantDetail | null>;
    /**
     * The tenants among `tenantIds` the application still has, soft-deleted
     * ones included, in one read: what the subscriber's record names the
     * tenants it was linked to by. A tenant the application no longer has is
     * left out, and the record says so rather than guessing (`SC-ADM-036`).
     */
    findTenantsByIds(tenantIds: readonly string[]): Promise<AdminTenantSummary[]>;
}

/**
 * One narrow backend boundary for the generic Tenant/User/Audit/Subscription
 * SuperAdmin pages. The canonical Prisma adapter implements it out of the box;
 * custom schemas replace only this port, while controllers and DTOs stay in
 * SaaSiCat.
 */
export interface AdminResourcesPort extends AdminTenantLookupPort {
    listTenants(filter: AdminTenantListFilter): Promise<AdminTenantListRow[]>;
    listUsers(filter: AdminUserListFilter): Promise<AdminUserListRow[]>;
    listAudit(filter: AdminAuditListFilter): Promise<AuditEntry[]>;
    /**
     * Every subscription of the installation. The page pages and sorts them
     * itself and says how many run without a contract (`SC-ADM-073`), so one
     * left out here is one nobody is told of.
     */
    listSubscriptions(): Promise<AdminSubscriptionListRow[]>;
}

/**
 * Read adapter for the current AdminManifest. The consumer implementation
 * delegates to its `AdminManifestService.getManifest()`, which reads the plan
 * catalogue on every call and therefore answers asynchronously. The platform
 * CLI uses this for `<app> manifest dump|hash|check` etc.
 */
export interface ManifestAccessPort {
    getManifest(): Promise<AdminManifest>;
    /** Optional: forces a rebuild from the contributions (e.g. after code reload). */
    rebuild?(): Promise<AdminManifest>;
}

/**
 * Adapter for the RLS bypass context. Platform code calls `runWithBypass`,
 * the consumer implementation triggers the Postgres session variable
 * (`set_config('app.bypass_rls', 'true', true)`) or the equivalent in
 * Django/other stacks. The execution context lives for the call it wraps
 * (AsyncLocalStorage / `contextvars` etc.).
 *
 * SuperAdmin operations are platform-wide without tenant scope — without
 * bypass, all RLS-protected reads would come back empty.
 *
 * **Not only inside a request.** The platform's boot checks read platform-wide
 * before anything is served: an implementation that reaches for a
 * request-scoped connection, or that asserts a request context is open, fails
 * at start rather than where it is called. Wrap the call the way it is given —
 * `AsyncLocalStorage.run` is the shape both shipped adapters use, and it is as
 * good at boot as it is in a request.
 *
 * **Not only inside a tenant's frame.** The checks of a tenant's request — its
 * access state, and the subscription behind what its plan allows — read
 * through it in guards and interceptors, before the application's interceptor
 * opens the tenant's frame, so an implementation must not assume that frame is
 * open.
 */
export interface RlsBypassPort {
    /**
     * Runs `fn` with the policy lifted. Where the installation keeps more than
     * the flag in the frame — the user, the tenant, an audit actor — the bypass
     * frame carries it over rather than replacing it: an operator's route runs
     * inside it, and what the request's own frame held is still read there.
     * `store.run({ ...store.getStore(), bypassRls: true }, fn)` rather than
     * `store.run({ bypassRls: true }, fn)`.
     */
    runWithBypass<T>(fn: () => Promise<T>): Promise<T>;
}
