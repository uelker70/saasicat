// DI tokens for the TenantBillingModule.
//
// Consumers register their app-specific implementations
// (auth guards, tenant/user resolvers, adapter ports) via `forRoot()` —
// platform code only references the tokens.

import type { CanActivate } from '@nestjs/common';

/**
 * List of all auth guards the platform controller should iterate in order
 * (analogous to `@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)`).
 * Provided via `forRoot.authGuards` — can be an array of existing instances
 * or a factory provider.
 */
export const TENANT_AUTH_GUARDS_TOKEN = Symbol.for('saasicat/nest/TenantAuthGuards');

/**
 * Optional guards deciding who holds the billing permission (`BillingPermissionGuard`).
 * Without them the tenant's administrator holds it.
 */
export const BILLING_PERMISSION_GUARDS_TOKEN = Symbol.for('saasicat/nest/BillingPermissionGuards');

/**
 * Resolver function `(req) => string` that extracts the `tenantId` from the
 * request. Default: `req.user.tenantId`.
 */
export const TENANT_ID_RESOLVER_TOKEN = Symbol.for('saasicat/nest/TenantIdResolver');

/**
 * The application's `SaaSiCatModule.forRoot({ userIdResolver })`: names the
 * user behind a request (`core/request-user.ts`). Default: `req.user.sub`,
 * then `req.user.id`.
 */
export const USER_ID_RESOLVER_TOKEN = Symbol.for('saasicat/nest/UserIdResolver');

/**
 * The application's `SaaSiCatModule.forRoot({ userEmailResolver })`: names the
 * e-mail of the user behind a request. Default: `req.user.email`; the audit log
 * says `'unknown'` where there is none.
 */
export const USER_EMAIL_RESOLVER_TOKEN = Symbol.for('saasicat/nest/UserEmailResolver');

/**
 * The application's `SaaSiCatModule.forRoot({ auditContextResolver })`: names
 * where a request came from (a session or trace id) for the audit log.
 * Default: the `x-session-id` header.
 */
export const AUDIT_CONTEXT_RESOLVER_TOKEN = Symbol.for('saasicat/nest/AuditContextResolver');

/** The context a tenant's own action is tagged with where no session names one. */
export const TENANT_SELF_SERVICE_CONTEXT = 'tenant-self-service';

/** Adapter token: consumer's `SubscriptionUsagePort` implementation. */
export const SUBSCRIPTION_USAGE_PORT_TOKEN = Symbol.for('saasicat/nest/SubscriptionUsagePort');

/** Adapter token: consumer's `UsageSnapshotPort` implementation. */
export const USAGE_SNAPSHOT_PORT_TOKEN = Symbol.for('saasicat/nest/UsageSnapshotPort');

/** Adapter token: consumer's `TenantSubscriptionWritePort` implementation. */
export const SUBSCRIPTION_WRITE_PORT_TOKEN = Symbol.for(
    'saasicat/nest/TenantSubscriptionWritePort',
);

export type TenantIdResolver = (req: unknown) => string | null | undefined;
export type UserIdResolver = (req: unknown) => string | null | undefined;
export type UserEmailResolver = (req: unknown) => string | null | undefined;
export type AuditContextResolver = (req: unknown) => string | null | undefined;
export type AuthGuardList = ReadonlyArray<CanActivate>;

/**
 * Optional adapter token: projects the new trial end of a change
 * (app-specific trial logic, e.g. carry-over of the remaining time). Without a
 * port, `PlanChangePreviewDto.projectedTrialEndsAt` stays `null` and the wizard
 * falls back to the current trial end.
 */
export const TRIAL_PROJECTION_PORT_TOKEN = Symbol.for('saasicat/nest/TrialProjectionPort');

export interface TrialProjectionInput {
    /** Current plan key of the subscription. */
    currentPlan: string;
    /** Target plan key of the change. */
    targetPlan: string;
    /** Current trial end (null = no trial). */
    currentTrialEndsAt: Date | null;
    /** Subscription status (e.g. 'TRIAL'/'ACTIVE'). */
    status: string;
    now: Date;
}

export interface TrialProjectionPort {
    /**
     * Projected new trial end after the change. `null` if nothing changes or
     * the target package does not support a trial.
     */
    projectTrialEndsAt(input: TrialProjectionInput): Promise<Date | null>;
}

/**
 * Optional adapter token: provides due scheduled plan changes for the
 * `PendingPlanMaterializationService`. Without a port, the service is not
 * registered (materialization is opt-in).
 */
export const PENDING_PLAN_QUERY_PORT_TOKEN = Symbol.for('saasicat/nest/PendingPlanQueryPort');

/**
 * A due scheduled plan change — minimal for materialization. Every field as
 * the subscription holds it: where a change is described so differently from
 * what the usage port reads that it cannot be made, it is recorded with both
 * readings, since the account waits for the one the subscription schedules.
 */
export interface DuePendingPlanChange {
    tenantId: string;
    /** Target plan key of the scheduled change (`pendingPlan`). */
    pendingPlan: string;
    /** Target cycle (`pendingBillingCycle`); `null` → default MONTHLY. */
    pendingBillingCycle: string | null;
    /**
     * The version of `pendingPlan` the change was quoted at
     * (`pendingChangeVersionId`), bound when it comes due. Required: a query
     * that leaves it out would bind whatever version is in effect that day,
     * which is the price the customer did not confirm.
     */
    pendingChangeVersionId: string | null;
    /**
     * The moment the change was scheduled for (`pendingEffectiveAt`). Its
     * price and the periods of its rhythm count from there, however late the
     * run that finds it comes: it is the date the subscriber was shown, and
     * every date shown in advance is counted from it. The subscription is left
     * in the one of those periods that runs as the change is made. Required: a
     * query that leaves it out leaves the run no moment to count from, and the
     * change is not made.
     */
    pendingEffectiveAt: Date;
    /**
     * The subscription's cancellation, so materialization can decline.
     *
     * A change scheduled before the customer cancelled comes due anyway. One
     * whose date the subscription does not live past is declined: no day of the
     * new plan is left. So is one into a longer rhythm where the subscription
     * ends before the first period of it would: nobody buys a year to leave
     * within it. Required, and required together, for the reason the same pair
     * is required on `SubscriptionRecord`: a record that omits them cannot
     * answer the question, and the silent answer is to go ahead.
     *
     * Any other cancellation declines nothing, whether or not it has taken
     * effect by the time of the run: the days from the change's date to the end
     * are the new plan's, and are charged at its price.
     */
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
}

export interface PendingPlanQueryPort {
    /**
     * Returns all subscriptions with a due scheduled plan change, each with
     * the moment it was scheduled for:
     * `pendingPlan != null AND pendingEffectiveAt <= now AND status != 'TRIAL'`.
     * TRIAL is excluded — there the trial lifecycle drives the transition.
     *
     * Cancelled subscriptions are NOT excluded by the query, those that have
     * ended by `now` included: whether a cancellation declines the change is a
     * decision, and it is taken above this port. A change left out because the
     * subscription is over is never made, and the days between its date and the
     * end are never charged.
     *
     * Where the platform writes the contracts, a change named of a tenant
     * without one writes its first, a pilot's included, and the tenant is charged
     * from the period that runs as the change is made. An application that does
     * not want that may leave out a running subscription without a contract in
     * force at `now`, and an ended one whose tenant never had a contract, in
     * whatever status. Ended is what `subscriptionHasEnded` answers from the two
     * cancellation dates: an ordinary cancellation leaves `status` as it was, so
     * a subscription may still read `ACTIVE` after its end. It does not ask for
     * a contract in force at the date of the change: that one is `superseded`
     * once an add-on booked since has replaced it.
     */
    findDuePendingPlanChanges(now: Date): Promise<DuePendingPlanChange[]>;
}

/**
 * Days before a term ends after which a cancellation lands one period later:
 * calendar days in the installation's zone, counted back from the term's last
 * day, and the last day to cancel counts in full (`lastDayToCancelFor`).
 *
 * Zero by default, and that is the value to leave it at unless someone asked
 * for otherwise: with no window there is no door to be shut out of, and a
 * customer who cancels on the last day of their year is out at the end of it.
 * Where a window is configured the cut is hard — four days late costs a year on
 * a yearly term — which is why `/plan` states the date before the confirmation
 * rather than after it.
 */
export const CANCELLATION_NOTICE_DAYS_TOKEN = Symbol.for('saasicat/nest/CancellationNoticeDays');

/**
 * What follows when a subscription ends, from `config/saas.yaml#tenantBilling`
 * (`EndOfSubscriptionSettings`): the days the tenant stays read-only before its
 * data is deleted, and the lead times its administrators are reminded at.
 */
export const END_OF_SUBSCRIPTION_TOKEN = Symbol.for('saasicat/nest/EndOfSubscription');

/** Adapter token: where the end of each subscription is kept (`SubscriptionEndPort`). */
export const SUBSCRIPTION_END_PORT_TOKEN = Symbol.for('saasicat/nest/SubscriptionEndPort');

/** Adapter token: the application's export of a tenant's data (`TenantDataExportPort`). */
export const TENANT_DATA_EXPORT_PORT_TOKEN = Symbol.for('saasicat/nest/TenantDataExportPort');

/** Adapter token: where the mark of the installation is kept (`InstallationMarkPort`). */
export const INSTALLATION_MARK_PORT_TOKEN = Symbol.for('saasicat/nest/InstallationMarkPort');

/**
 * The identifier the environment of this process names for its installation
 * (`SubscriptionDeletionOptions.installation`), which the mark of the database
 * is compared with.
 */
export const INSTALLATION_IDENTIFIER_TOKEN = Symbol.for('saasicat/nest/InstallationIdentifier');

/** The application's erasers, one per store, in the order a tenant is erased (`TenantEraser[]`). */
export const TENANT_ERASERS_TOKEN = Symbol.for('saasicat/nest/TenantErasers');

/** Adapter token: the application's report of what a tenant keeps itself (`TenantKeepReportPort`). */
export const TENANT_KEEP_REPORT_PORT_TOKEN = Symbol.for('saasicat/nest/TenantKeepReportPort');

/** Adapter token: where each tenant's deletion is recorded (`TenantDeletionRecordPort`). */
export const TENANT_DELETION_RECORD_PORT_TOKEN = Symbol.for(
    'saasicat/nest/TenantDeletionRecordPort',
);

/** Adapter token: where each reduction of a subscriber is recorded (`SubscriberShrinkRepository`). */
export const SUBSCRIBER_SHRINK_REPOSITORY_TOKEN = Symbol.for(
    'saasicat/nest/SubscriberShrinkRepository',
);

/** Begins a deletion — its record and the `deleting` reason — in one transaction (`TransactionRunner`). */
export const TENANT_DELETION_TRANSACTION_RUNNER_TOKEN = Symbol.for(
    'saasicat/nest/TenantDeletionTransactionRunner',
);

/**
 * Starts a tenant's subscription again, writes its contract and lifts its end
 * in one transaction, which locks the end's reason first
 * (`TransactionRunner`, `SC-CANC-039`). The deletion's runner: a deletion
 * locks the same reason.
 */
export const SUBSCRIPTION_RETURN_TRANSACTION_RUNNER_TOKEN = Symbol.for(
    'saasicat/nest/SubscriptionReturnTransactionRunner',
);

/** Finds the subscriber a tenant's deletion is recorded with (`SubscriberRepository`). */
export const TENANT_DELETION_SUBSCRIBERS_TOKEN = Symbol.for(
    'saasicat/nest/TenantDeletionSubscribers',
);

/**
 * Adapter token: where the record of each subscriber notice is kept
 * (`tenantBilling.notices.record`).
 */
export const SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN = Symbol.for(
    'saasicat/nest/SubscriptionNoticeRepository',
);

/**
 * Adapter token: the application's `SubscriptionNoticePort`, which sends a
 * notice (`tenantBilling.notices.port`).
 */
export const SUBSCRIPTION_NOTICE_PORT_TOKEN = Symbol.for('saasicat/nest/SubscriptionNoticePort');

/** Where retirement announcements are kept (`VersionRetirementRepository`). */
export const VERSION_RETIREMENT_REPOSITORY_TOKEN = Symbol.for(
    'saasicat/nest/VersionRetirementRepository',
);

/** Writes an announcement and its notices in one transaction (`TransactionRunner`). */
export const VERSION_RETIREMENT_TRANSACTION_RUNNER_TOKEN = Symbol.for(
    'saasicat/nest/VersionRetirementTransactionRunner',
);

/** Where feature withdrawals are kept (`FeatureWithdrawalRepository`). */
export const FEATURE_WITHDRAWAL_REPOSITORY_TOKEN = Symbol.for(
    'saasicat/nest/FeatureWithdrawalRepository',
);

/** Writes a withdrawal and its notices in one transaction (`TransactionRunner`). */
export const FEATURE_WITHDRAWAL_TRANSACTION_RUNNER_TOKEN = Symbol.for(
    'saasicat/nest/FeatureWithdrawalTransactionRunner',
);

/** Where add-on retirement announcements are kept (`BundleVersionRetirementRepository`). */
export const BUNDLE_VERSION_RETIREMENT_REPOSITORY_TOKEN = Symbol.for(
    'saasicat/nest/BundleVersionRetirementRepository',
);

/**
 * The plans a subscription is already set to move to (`PlansAhead`).
 *
 * Provided and exported by `TenantBillingModule`, which knows the scheduled
 * changes and the retirements, and read by the add-on booking, which must not
 * book an add-on that cannot run on any of them.
 */
export const PLANS_AHEAD_TOKEN = Symbol.for('saasicat/nest/PlansAhead');

/**
 * The bookings of a subscription told that their add-on version is being
 * retired, each with the version it continues on (`AddOnsAhead`).
 *
 * Provided by `TenantBillingModule` where add-on versions are retired, and read
 * by every plan change, which must not move a subscription beside a plan the
 * replacement cannot run beside (`SC-BUN-044`).
 */
export const ADD_ONS_AHEAD_TOKEN = Symbol.for('saasicat/nest/AddOnsAhead');
