# Ports

Every seam between the platform and something it cannot own: a database, an
audit trail, an MFA secret, a tenant list. You implement the ones your
integration needs and bind them at module registration;
`@saasicat/adapter-prisma` and `@saasicat/adapter-drizzle` implement most of
them against the canonical schema already.

Why the seam is here, and what an adapter may and may not decide:
[ADR 0007](../explanation/adr/0007-ports-and-adapters.md).

Generated from `packages/core/src/ports` — 30 ports. Do not edit by hand:
`node scripts/gen-docs/index.mjs --write`.

## Administration

### `SubscriptionStatsPort`

Stats adapter for subscriptions.

| Member                                           | What it does |
| ------------------------------------------------ | ------------ |
| `getStats(): Promise<SubscriptionStatsSnapshot>` | —            |

### `PromoCodeStatsPort`

Stats adapter for promo codes.

| Member                                        | What it does |
| --------------------------------------------- | ------------ |
| `getStats(): Promise<PromoCodeStatsSnapshot>` | —            |

### `AuditStatsPort`

Stats adapter for the audit log.

| Member                                     | What it does                          |
| ------------------------------------------ | ------------------------------------- |
| `countSince(since: Date): Promise<number>` | Number of audit events since `since`. |

### `AuditPort`

Audit adapter: platform services write to the audit log through this interface.

| Member                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | What it does |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `write(input: { actor: AuditActor; entity: string; entityId: string; action: string; changes?: Record<string, unknown>; /** * The one tenant the entry concerns: where somebody acts in the * tenant, or the tenant's running state — its subscription, its * add-ons, its suspension — is what changes. Absent for an act on * no tenant, and for an operator's or a run's act on the subscriber's * commercial record. A tenant's data eraser finds its entries by it. */ tenantId?: string; }): Promise<void>` | —            |

### `AuditQueryPort`

Read/query adapter for audit logs.

| Member                                            | What it does |
| ------------------------------------------------- | ------------ |
| `list(filter: AuditQuery): Promise<AuditEntry[]>` | —            |

### `AdminTenantLookupPort`

The two ways the operator's billing pages find a tenant: by its slug and by its identifier.

| Member                                                                          | What it does                                                                                                                                                          |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getTenantDetail(slug: string): Promise<AdminTenantDetail \| null>`             | The tenant with this slug, or `null` when the application has none.                                                                                                   |
| `findTenantsByIds(tenantIds: readonly string[]): Promise<AdminTenantSummary[]>` | The tenants among `tenantIds` the application still has, soft-deleted ones included, in one read: what the subscriber's record names the tenants it was linked to by. |

### `AdminResourcesPort`

One narrow backend boundary for the generic Tenant/User/Audit/Subscription SuperAdmin pages.

| Member                                                                          | What it does                                                                                                                                                          |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getTenantDetail(slug: string): Promise<AdminTenantDetail \| null>`             | The tenant with this slug, or `null` when the application has none.                                                                                                   |
| `findTenantsByIds(tenantIds: readonly string[]): Promise<AdminTenantSummary[]>` | The tenants among `tenantIds` the application still has, soft-deleted ones included, in one read: what the subscriber's record names the tenants it was linked to by. |
| `listTenants(filter: AdminTenantListFilter): Promise<AdminTenantListRow[]>`     | —                                                                                                                                                                     |
| `listUsers(filter: AdminUserListFilter): Promise<AdminUserListRow[]>`           | —                                                                                                                                                                     |
| `listAudit(filter: AdminAuditListFilter): Promise<AuditEntry[]>`                | —                                                                                                                                                                     |
| `listSubscriptions(): Promise<AdminSubscriptionListRow[]>`                      | Every subscription of the installation.                                                                                                                               |

### `ManifestAccessPort`

Read adapter for the current AdminManifest.

| Member                                  | What it does                                            |
| --------------------------------------- | ------------------------------------------------------- |
| `getManifest(): Promise<AdminManifest>` | —                                                       |
| `rebuild?(): Promise<AdminManifest>`    | Optional: forces a rebuild from the contributions (e.g. |

### `RlsBypassPort`

Adapter for the RLS bypass context.

| Member                                               | What it does                      |
| ---------------------------------------------------- | --------------------------------- |
| `runWithBypass<T>(fn: () => Promise<T>): Promise<T>` | Runs `fn` with the policy lifted. |

## Billing

### `SubscriptionUsagePort`

| Member                                                                                                  | What it does                                                                                                                     |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `findForTenant( tenantId: string, tx?: TransactionContext, ): Promise<SubscriptionUsageRecord \| null>` | The tenant's subscription with the plan version it is bound to, or null where it has none.                                       |
| `listBoundToEarlierVersions?( planKey: string, version: number, ): Promise<TenantSubscriptionUsage[]>`  | Every subscription of `planKey`, in every tenant, bound to a version of that plan numbered below `version`.                      |
| `listBoundToVersion?(planVersionId: string): Promise<TenantSubscriptionUsage[]>`                        | Every subscription, in every tenant, bound to the plan version `planVersionId`, whatever its status.                             |
| `listByIds?(subscriptionIds: readonly string[]): Promise<TenantSubscriptionUsage[]>`                    | The subscriptions `subscriptionIds`, in whichever tenant, each with the tenant it belongs to; an id that names none is left out. |
| `listForTenants?(tenantIds: readonly string[]): Promise<TenantSubscriptionUsage[]>`                     | The subscription of each of `tenantIds`; a tenant without one is left out.                                                       |
| `listCancelled?(): Promise<CancelledSubscription[]>`                                                    | Every subscription, in every tenant, with a cancellation declared — either date set —, whether it has landed or not.             |

### `UsageSnapshotPort`

Returns the current usage for all quotaKeys of a tenant declared via `@DefinesQuota` (e.g.

| Member                                                        | What it does |
| ------------------------------------------------------------- | ------------ |
| `snapshot(tenantId: string): Promise<Record<string, number>>` | —            |

### `TenantSubscriptionWritePort`

| Member                                                                                                                                                                                                                                                                                                                                                              | What it does                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `readonly bindsPlanVersion?: boolean`                                                                                                                                                                                                                                                                                                                               | Whether the writes that change a plan — the immediate change and the onboarding selection — bind the subscription's `planVersionId` to the version they sell.                                                                                                                                                                                                                 |
| `changePlanImmediate( tenantId: string, input: ImmediatePlanChangeInput, tx?: TransactionContext, ): Promise<{ plan: string; billingCycle: string; /** * False when what the caller claimed moved since it read it — the * cancellation, and the binding where it passed one — or when the * version it required no longer takes bookings. */ claimed: boolean; }>` | Immediate change: set plan + cycle, clear pending fields, optionally reset the period.                                                                                                                                                                                                                                                                                        |
| `schedulePlanChange( tenantId: string, input: ScheduledPlanChangeInput, tx?: TransactionContext, ): Promise<{ claimed: boolean }>`                                                                                                                                                                                                                                  | Change at period end: set pending fields.                                                                                                                                                                                                                                                                                                                                     |
| `cancelSubscription( tenantId: string, input: CancelSubscriptionInput, tx?: TransactionContext, ): Promise<CancelSubscriptionResult>`                                                                                                                                                                                                                               | Record a cancellation.                                                                                                                                                                                                                                                                                                                                                        |
| `endNow?(tenantId: string, input: EndNowInput): Promise<EndSubscriptionNowResult>`                                                                                                                                                                                                                                                                                  | Ends at `input.at` a subscription whose cancellation was declared for a later date, provided its effective date is still `input.expectedCanceledEffectiveAt`: both cancellation fields become `input.at` and the status `CANCELED`.                                                                                                                                           |
| `endTrial?(tenantId: string, input: EndTrialInput): Promise<EndSubscriptionNowResult>`                                                                                                                                                                                                                                                                              | Ends the trial of `tenantId` that ran out at `input.trialEndsAt`, provided it is still that trial: status `TRIAL`, its end still `input.trialEndsAt`, and no cancellation declared.                                                                                                                                                                                           |
| `convertTrial?( tenantId: string, input: ConvertTrialInput, tx?: TransactionContext, ): Promise<ConvertTrialResult>`                                                                                                                                                                                                                                                | Converts the trial of `tenantId` that ran out at `input.trialEndsAt` into a paid subscription, provided it is still the trial read: status `TRIAL`, its end still `input.trialEndsAt`, neither cancellation date set, and bound to `input.expectedPlanVersionId`.                                                                                                             |
| `startAgain( tenantId: string, input: StartAgainInput, tx?: TransactionContext, ): Promise<StartAgainResult>`                                                                                                                                                                                                                                                       | Starts the subscription of `tenantId` again, whose cancellation landed at `input.expectedCanceledEffectiveAt`, provided that is still the cancellation stored: the plan, the rhythm, the first period and the day it is billed on are written, the status becomes `ACTIVE`, both cancellation dates and any change scheduled are emptied, and `input.planVersionId` is bound. |
| `applyOnboardingSelection?( tenantId: string, input: ApplyOnboardingSelectionInput, redeemPromo: RedeemPromoInTransactionCallback \| null, tx?: TransactionContext, ): Promise<ApplyOnboardingSelectionResult>`                                                                                                                                                     | Atomic onboarding creation: sets plan + cycle + period window AND optionally calls a promo-redeem callback — all in a single consumer transaction.                                                                                                                                                                                                                            |

### `ContractConfirmationArchivePort`

Keeps each contract's confirmation, unalterable, for as long as the contract is kept.

| Member                                                                    | What it does                                                                                           |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `store(confirmation: ContractConfirmationToArchive): Promise<void>`       | Stores the confirmation under its contract.                                                            |
| `read(contractId: string): Promise<ArchivedContractConfirmation \| null>` | The confirmation archived under the contract, or `null` where none is.                                 |
| `protectionProblem(): Promise<string \| null>`                            | Why the archive would let a confirmation it keeps be changed or removed, or `null` where it would not. |

## Core

### `TenantPort`

Adapter to the project's own tenant schema.

| Member                                                                  | What it does |
| ----------------------------------------------------------------------- | ------------ |
| `findById(id: string): Promise<TenantDto \| null>`                      | —            |
| `findBySlug(slug: string): Promise<TenantDto \| null>`                  | —            |
| `list(filter: TenantListFilter): Promise<Paginated<TenantDto>>`         | —            |
| `create(input: CreateTenantInput): Promise<TenantDto>`                  | —            |
| `setActive(id: string, active: boolean, reason: string): Promise<void>` | —            |
| `softDelete(id: string, reason: string): Promise<void>`                 | —            |

### `UserPort`

Adapter to the project's own user schema.

| Member                                                                                         | What it does |
| ---------------------------------------------------------------------------------------------- | ------------ |
| `findById(id: string): Promise<PlatformUserDto \| null>`                                       | —            |
| `findByEmail(email: string): Promise<PlatformUserDto \| null>`                                 | —            |
| `countActive(tenantId: string): Promise<number>`                                               | —            |
| `listForTenant(tenantId: string, filter: UserListFilter): Promise<Paginated<PlatformUserDto>>` | —            |
| `resetPassword(userId: string, newHash: string): Promise<void>`                                | —            |
| `hasRole(userId: string, role: PlatformRole): Promise<boolean>`                                | —            |

### `SuperAdminProvisioningPort`

Narrow port for the first-run setup (interface segregation): ONLY an existence check + creation of the first SUPER_ADMIN.

| Member                                                                        | What it does                                                                     |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `countSuperAdmins(): Promise<number>`                                         | Number of active SUPER_ADMIN users — basis for the first-run setup guard.        |
| `createSuperAdmin(input: CreateSuperAdminCliInput): Promise<PlatformUserDto>` | Creates a new SUPER_ADMIN; throws `PlatformUserExistsError` if the email exists. |

### `UserManagementPort`

| Member                                                                                          | What it does                                                                     |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `countSuperAdmins(): Promise<number>`                                                           | Number of active SUPER_ADMIN users — basis for the first-run setup guard.        |
| `createSuperAdmin(input: CreateSuperAdminCliInput): Promise<PlatformUserDto>`                   | Creates a new SUPER_ADMIN; throws `PlatformUserExistsError` if the email exists. |
| `reassignTenantAdmin(tenantSlug: string, email: string): Promise<ReassignTenantAdminCliResult>` | Promotes an existing user to TENANT_ADMIN or creates an emergency admin.         |
| `listTenantUsers(tenantSlug: string): Promise<CliUserRow[]>`                                    | Lists a tenant's users (by slug) for `<app> user list`.                          |
| `triggerPasswordReset(email: string): Promise<PasswordResetCliResult>`                          | Triggers the app's own password reset (one-time password or OTP email).          |
| `deactivate(email: string, reason: string): Promise<PlatformUserDto>`                           | Deactivates a user (app-specific status).                                        |

### `EmailPort`

Sends a plain-text mail to an operator.

| Member                                                                        | What it does                                                         |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `send(message: { to: string; subject: string; text: string }): Promise<void>` | Delivers one plain-text mail to one address; rejects when it cannot. |

### `MfaPort`

Adapter for MFA secret persistence.

| Member                                                             | What it does                                                  |
| ------------------------------------------------------------------ | ------------------------------------------------------------- |
| `getSecret(userId: string): Promise<string \| null>`               | Returns the stored secret or null.                            |
| `setSecret(userId: string, secret: string \| null): Promise<void>` | Persists or deletes (null) the sealed secret, as it is given. |
| `isEnabled(userId: string): Promise<boolean>`                      | The platform calls this during the mfa-setup command.         |

## Installation mark

### `InstallationMarkPort`

Keeps the one mark of the installation (`installation_marks`, a single row).

| Member                                                                                                                                    | What it does                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `find(): Promise<InstallationMark \| null>`                                                                                               | The mark, or `null` where nobody has marked the database yet.                                                                                                                                               |
| `markIfUnmarked(mark: InstallationMark): Promise<InstallationMark>`                                                                       | Writes `mark` where none stands; returns what stands after the call — the earlier one where one stood.                                                                                                      |
| `replace( current: Pick<InstallationMark, 'identifier' \| 'testOperation'>, mark: InstallationMark, ): Promise<InstallationMark \| null>` | Replaces the mark only while the identifier and the operation of `current` are the ones that stand; returns the new mark, or `null` where they no longer stand — or no mark does — and nothing was written. |

## Maintenance

### `MaintenanceWindowPort`

Keeps the maintenance windows, in the application's own database.

| Member                                                                                                                              | What it does                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `findOpen(): Promise<MaintenanceWindowRecord \| null>`                                                                              | The open window — announced or locked, not yet over — or null.                          |
| `listRecent(limit: number): Promise<MaintenanceWindowRecord[]>`                                                                     | The most recently recorded windows first, open or over; at most `limit` of them.        |
| `open(window: NewMaintenanceWindow): Promise<MaintenanceWindowRecord \| null>`                                                      | Records a new open window and returns it as stored — the id is the adapter's to assign. |
| `update( id: string, stage: MaintenanceWindowStage, changes: MaintenanceWindowChanges, ): Promise<MaintenanceWindowRecord \| null>` | Applies `changes` to window `id`, provided it is still open and at `stage`.             |

### `MaintenanceNotificationPort`

Hears when a window is announced, moved or cancelled, so the application can write to its users.

| Member                                                        | What it does |
| ------------------------------------------------------------- | ------------ |
| `windowChanged(event: MaintenanceWindowEvent): Promise<void>` | —            |

## Configuration

### `AppliedSettingsPort`

Stores what the installation applied and what changed between two boots.

| Member                                                                                                                                          | What it does                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `readApplied(): Promise<AppliedSettingsRecord \| null>`                                                                                         | The record, or null before the first boot that could write one.                                                                                                                                                |
| `writeApplied( record: AppliedSettingsRecord, expectedFingerprint: string \| null, ): Promise<boolean>`                                         | Replaces the installation's record — there is only ever the one row — provided the stored record still carries `expectedFingerprint`: the fingerprint the caller read, or `null` where it read no record.      |
| `recordChange( change: NewSettingsChange, record: AppliedSettingsRecord, expectedFingerprint: string, ): Promise<SettingsChangeRecord \| null>` | Appends a change a boot noticed and replaces the record it supersedes, in one step: both land, or neither does.                                                                                                |
| `listChanges(filter?: SettingsChangeFilter): Promise<SettingsChangeRecord[]>`                                                                   | Changes, the most recently recorded first: the order the record went through them, which the database numbers at each write — not the order of the moments they carry, which are the recording starts' clocks. |
| `acknowledgeChange( id: string, acknowledgedBy: string, acknowledgedAt: Date, ): Promise<SettingsChangeRecord \| null>`                         | Marks a change as seen.                                                                                                                                                                                        |

### `TermsArchivePort`

Where the versions of the terms are kept, unalterably: a contract names the version it was concluded under, and the subscriber is owed that file for as long as the contract is kept.

| Member                                                         | What it does                                                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `store(terms: TermsVersionToArchive): Promise<void>`           | Stores the version.                                                                               |
| `read(version: string): Promise<ArchivedTermsVersion \| null>` | The version as it was archived, or `null` where it was not.                                       |
| `protectionProblem(): Promise<string \| null>`                 | Why the archive would let a version it keeps be changed or removed, or `null` where it would not. |

## Subscription ends

### `SubscriptionEndPort`

Keeps the end of each subscription that ended, and the announcement of each subscription whose cancellation was confirmed with a deletion day, in the application's own database.

| Member                                                                                                                                                                                                                                                                                                                                                                                | What it does                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `record(end: NewSubscriptionEnd): Promise<SubscriptionEnd \| null>`                                                                                                                                                                                                                                                                                                                   | Records `end` and returns it as stored — the id is the adapter's to assign, and it is not lifted.                                                                                                                                                         |
| `listFor( subscriptionIds: readonly string[], tx?: TransactionContext, ): Promise<SubscriptionEnd[]>`                                                                                                                                                                                                                                                                                 | The end that is not lifted of those of `subscriptionIds` that have one, in one read; on `tx` where it is given, so an end lifted there stands no longer.                                                                                                  |
| `listDeletingAfter(day: CalendarDay): Promise<SubscriptionEnd[]>`                                                                                                                                                                                                                                                                                                                     | Every end not lifted whose deletion day is after `day`, whichever tenant it is of, in one read: the soonest deletion first, and by subscription where two share a day.                                                                                    |
| `announce( announcement: NewSubscriptionEndAnnouncement, ): Promise<SubscriptionEndAnnouncement \| null>`                                                                                                                                                                                                                                                                             | Records `announcement` and returns it as stored — the id is the adapter's to assign, and it is not lifted.                                                                                                                                                |
| `listAnnouncedFor(subscriptionIds: readonly string[]): Promise<SubscriptionEndAnnouncement[]>`                                                                                                                                                                                                                                                                                        | The announcement not lifted of those of `subscriptionIds` that have one, in one read.                                                                                                                                                                     |
| `lift(subscriptionId: string, liftedAt: Date, tx?: TransactionContext): Promise<boolean>`                                                                                                                                                                                                                                                                                             | Lifts, at `liftedAt`, the end of `subscriptionId` that is not lifted and the announcement beside it that is not, in the caller's transaction where one is given and in one of its own otherwise: a new subscription took the tenant back (`SC-CANC-039`). |
| `recordDeletionHeld( endId: string, held: TenantDeletionHeldPastDay, tx?: TransactionContext, ): Promise<boolean>`                                                                                                                                                                                                                                                                    | Records on the end `endId` what held its tenant's deletion on its day or after it (`SC-PRIV-030`), in the caller's transaction where one is given.                                                                                                        |
| `recordExportDownload(download: NewTenantExportDownload): Promise<TenantExportDownload>`                                                                                                                                                                                                                                                                                              | Records `download` and returns it as stored — the id is the adapter's to assign.                                                                                                                                                                          |
| `listExportDownloadsFor(subscriptionIds: readonly string[]): Promise<TenantExportDownload[]>`                                                                                                                                                                                                                                                                                         | The downloads of `subscriptionIds`, in one read, oldest first: by `downloadedAt`, and by id where two share a moment.                                                                                                                                     |
| `listEndsOfTenant(tenantId: string): Promise<SubscriptionEnd[]>`                                                                                                                                                                                                                                                                                                                      | Every end of `tenantId`, lifted ones included, whichever subscription it is of, the oldest first.                                                                                                                                                         |
| `listAnnouncedOfTenant(tenantId: string): Promise<SubscriptionEndAnnouncement[]>`                                                                                                                                                                                                                                                                                                     | Every announcement of `tenantId`, lifted ones included, whichever subscription it is of, the oldest first.                                                                                                                                                |
| `listExportDownloadsOfTenant(tenantId: string): Promise<TenantExportDownload[]>`                                                                                                                                                                                                                                                                                                      | Every download of `tenantId`'s export, whichever subscription it is of, the oldest first.                                                                                                                                                                 |
| `replaceActors( replacements: { readonly ends: readonly { readonly id: string; readonly recordedBy: string }[]; readonly announcements: readonly { readonly id: string; readonly announcedBy: string; }[]; readonly downloads: readonly { readonly id: string; readonly downloadedBy: string; readonly downloadedByUserId: string; }[]; }, tx?: TransactionContext, ): Promise<void>` | Writes who acted on each end, announcement and download named, as given, in the caller's transaction where one is given; changes nothing else.                                                                                                            |

### `TenantDataExportPort`

Hands over a tenant's full export: everything the application keeps for the tenant, every user's data included, as one file.

| Member                                                | What it does                                 |
| ----------------------------------------------------- | -------------------------------------------- |
| `export(tenantId: string): Promise<TenantDataExport>` | The full export of `tenantId`, produced now. |

## Subscriber notices

### `SubscriptionNoticePort`

Sends a notice to the administrators of the tenant it is for, in the application's words and through its channels.

| Member                                                                     | What it does |
| -------------------------------------------------------------------------- | ------------ |
| `deliver(notice: SubscriptionNotice): Promise<SubscriptionNoticeDelivery>` | —            |

## Tenant access

### `TenantAccessHoldPort`

Keeps the reasons a tenant is held back, in the application's own database.

| Member                                                                                                                                                                        | What it does                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `listOpen(tenantId: string, tx?: TransactionContext): Promise<TenantAccessHold[]>`                                                                                            | The open reasons of `tenantId`, oldest first; read on `tx` where it is given, so a tenant taken back in a transaction is decided from what that transaction sees, its own writes included. |
| `listOpenFor(tenantIds: readonly string[]): Promise<TenantAccessHold[]>`                                                                                                      | The open reasons of each of `tenantIds`, in one read; a tenant without any is absent.                                                                                                      |
| `listTenantIdsHeldBy(kinds: readonly TenantAccessHoldKind[]): Promise<string[]>`                                                                                              | Every tenant with an open reason of one of `kinds`, each once.                                                                                                                             |
| `record(hold: NewTenantAccessHold, tx?: TransactionContext): Promise<TenantAccessHold \| null>`                                                                               | Records `hold` and returns it as stored — the id is the adapter's to assign — in the caller's transaction where one is given.                                                              |
| `lift( id: string, liftedAt: Date, liftedBy: string, tx?: TransactionContext, ): Promise<TenantAccessHold \| null>`                                                           | Lifts the open reason `id` as of `liftedAt`, in the caller's transaction where one is given.                                                                                               |
| `listAllOf(tenantId: string): Promise<TenantAccessHold[]>`                                                                                                                    | Every reason of `tenantId`, lifted ones included, oldest first.                                                                                                                            |
| `lockOpen(id: string, tx: TransactionContext): Promise<TenantAccessHold \| null>`                                                                                             | Locks the open reason `id` for the rest of `tx` (`FOR UPDATE`) and returns it, or null where it is not open.                                                                               |
| `lockAllOf(tenantId: string, tx: TransactionContext): Promise<TenantAccessHold[]>`                                                                                            | Locks every reason of `tenantId`, lifted ones included, for the rest of `tx` (`FOR UPDATE`), and returns them as they stand once locked, oldest first.                                     |
| `replaceActors( replacements: readonly { readonly id: string; readonly recordedBy: string; readonly liftedBy: string \| null; }[], tx?: TransactionContext, ): Promise<void>` | Writes `recordedBy` and `liftedBy` of each reason named, as given, in the caller's transaction where one is given; changes nothing else.                                                   |
| `forgetNotes(tenantId: string, tx?: TransactionContext): Promise<void>`                                                                                                       | Empties the `note` of every reason of `tenantId`, lifted ones included, in the caller's transaction where one is given; changes nothing else.                                              |

## Tenant deletion

### `TenantKeepReportPort`

Reports what a tenant has to keep for obligations of its own, such as receipts under a retention period (`SC-PRIV-022`): one line per category, with a count and the category's words.

| Member                                                       | What it does |
| ------------------------------------------------------------ | ------------ |
| `keep(tenantId: string): Promise<readonly TenantKeepLine[]>` | —            |

### `TenantDeletionRecordPort`

Keeps the record of each tenant's deletion with its subscriber (`SC-PRIV-029`): one per tenant, with a part per store.

| Member                                                                                                                                     | What it does                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `begin( record: NewTenantDeletionRecord, tx?: TransactionContext, ): Promise<TenantDeletionRecord \| null>`                                | Writes `record` with its stores, unclaimed, where the tenant has none — in the caller's transaction where one is given — and returns it as stored.                             |
| `findForTenants(tenantIds: readonly string[]): Promise<TenantDeletionRecord[]>`                                                            | The records of those of `tenantIds` that have one, in one read.                                                                                                                |
| `findForSubscriber(subscriberId: string): Promise<TenantDeletionRecord[]>`                                                                 | Every record of `subscriberId`, the most recently begun first.                                                                                                                 |
| `claim(id: string, now: Date, staleBefore: Date): Promise<TenantDeletionRecord \| null>`                                                   | Claims the open record `id` for this run at `now`, where no halt is kept on it and no run holds it or the run that does took it on before `staleBefore`.                       |
| `renew(id: string, claimedAt: Date, now: Date): Promise<boolean>`                                                                          | Moves the claim taken at `claimedAt` to `now`.                                                                                                                                 |
| `release(id: string, claimedAt: Date): Promise<void>`                                                                                      | Lets go of the claim taken at `claimedAt`; does nothing where another holds the record.                                                                                        |
| `recordCounts( id: string, store: string, counts: readonly TenantCount[], at: Date, ): Promise<void>`                                      | Records what `store` counted at `at`, where it has not counted yet.                                                                                                            |
| `recordErased(id: string, store: string, at: Date): Promise<void>`                                                                         | Records that `store` confirmed at `at`, where it has not confirmed yet.                                                                                                        |
| `recordCommercial( id: string, which: 'before' \| 'after', counts: CommercialRecordCounts, ): Promise<void>`                               | Records the commercial record counted `before` the first store, or `after` the last — or after the store that took part of it along.                                           |
| `recordFailure( id: string, failure: TenantDeletionFailure, halt: TenantDeletionRecordHalt \| null, ): Promise<void>`                      | Records `failure` as the last one, counts one attempt more, and keeps `halt` where one is given.                                                                               |
| `resume( id: string, haltedAt: Date, at: Date, accepted: TenantDeletionLossAccepted \| null, tx?: TransactionContext, ): Promise<boolean>` | Takes the halt of the open record `id` away at `at` and keeps that the operator resumed it, after the resumptions already there, so that the next run goes on (`SC-PRIV-031`). |
| `close(id: string, at: Date, tx?: TransactionContext): Promise<boolean>`                                                                   | Closes the open record `id` at `at`, in the caller's transaction where one is given.                                                                                           |
| `countCommercialRecord(subscriberId: string): Promise<CommercialRecordCounts>`                                                             | Counts the commercial record of `subscriberId`: the subscriber itself, its contracts, charges, invoices, payments and credits.                                                 |
