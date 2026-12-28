# Extend your CLI

Optional but strongly recommended integration for ops workflows.

```ts
// cli/cli.module.ts
@Module({
    imports: [
        PrismaModule,
        // The settings of config/saas.yaml and your read sink (see below):
        PlanCatalogModule.forRoot({/* …settings, sink */}),
        // The application's ports, sealer and key (see below):
        AdminModule.forRoot({/* mfaPort, secretSealer, auditPort, rlsBypassPort */}),
        CliContextModule.forRoot({
            config: {
                adminEmailEnvVar: 'MYAPP_ADMIN_EMAIL',
                mfaSkipEnvVar: 'MYAPP_SKIP_MFA',
                isProductionEnvironment: () => process.env.MYAPP_ENV === 'production',
            },
            userPort: { useExisting: PrismaUserPortAdapter },
            auditQueryPort: { useExisting: PrismaAuditQueryAdapter },
            manifestAccessPort: { useExisting: AdminManifestService },
            doctorChecks: [
                // Platform defaults are NOT loaded automatically — list explicitly:
                new DatabaseReachableCheck(),
                new EmailServiceReachableCheck(),
            ],
        }),
    ],
    providers: [
        // App-specific commands:
        CatalogApplyCommand,
        PilotCreateCommand,
        // Platform flow wrappers, each family with its parent command:
        AdminCommands, // `admin`
        AdminMfaSetupCommand, // wraps MfaSetupFlow
        AdminWhoamiCommand, // wraps WhoAmIFlow
        AuditCommands, // `audit`
        AuditTailCommand, // wraps AuditTailFlow
        DoctorCommands, // wraps DoctorFlow
        ManifestCommands, // `manifest`
        ManifestDumpCommand, // wraps ManifestCliFlow.dump
        ManifestHashCommand, // wraps ManifestCliFlow.hash
        ManifestValidateCommand, // wraps ManifestCliFlow.validate
        ManifestCheckCommand, // wraps ManifestCliFlow.check
        // Where `maintenance` is on in SaaSiCatModule.forRoot:
        MaintenanceCliFlow,
        MaintenanceCommands,
        MaintenanceStatusCommand,
        MaintenanceAnnounceCommand,
        MaintenanceRescheduleCommand,
        MaintenanceCancelCommand,
        MaintenanceOnCommand,
        MaintenanceOffCommand,
        // Where tenant billing freezes contracts (`contractFreeze`):
        ContractRefreshCliFlow,
        ContractsCommands,
        ContractsRefreshCommand,
        // Where invoices are issued and `adminResources` is on (see below):
        InvoiceCancelCliFlow,
        InvoiceExportCliFlow,
        InvoicesCommands,
        InvoicesCancelCommand,
        InvoicesExportCommand,
        // Where the persistence keeps joins (`SubscriberJoin`):
        SubscriberJoinCliFlow,
        SubscribersCommands,
        SubscribersJoinCommand,
        // Where tenant billing keeps the ends of subscriptions (`subscriptionEnds`):
        InstallationCliFlow,
        InstallationCommands,
        InstallationStatusCommand,
        InstallationMarkCommand,
        // Where tenant billing keeps the ends and `adminResources` is on (see below):
        TenantDeleteNowCliFlow,
        TenantResumeDeletionCliFlow,
        TenantsCommands,
        TenantsDeleteNowCommand,
        TenantsResumeDeletionCommand,
    ],
})
export class CliModule {}
```

A command with sub-commands is registered as its parent (`…Commands`) and every sub-command beside
it. `nest-commander` offers none of a family whose parent is missing from `providers`, and leaves out
a sub-command that is missing, without a word; the notes app's
[CLI test](../../examples/notesapp/tests/the-notes-app-cli-marks-its-installation.test.mjs) reads
the commands it offers off the program for that reason.

Import the modules that declare your features as well, those with `@ImplementsCapability` and
`@DefinesQuota`. A command line withdraws nothing from the catalogue: it starts without HTTP, so it
only adds what the catalogue does not know yet, and leaves every entry that is there, and
`var/discovery-snapshot.json`, as it is. But `doctor` and `contracts refresh` compare your contracts
with the features the command line loaded, and take one whose module is missing for a feature your
application no longer has. A script that is to write the snapshot, or to withdraw what the code no
longer declares, calls `runHeadlessDiscoveryScan(AppModule)` of `@saasicat/nest` with your whole
application; `myapp discovery scan` writes the snapshot of the modules your CLI imports.

A process that serves HTTP counts as the whole application, whatever it imports. If one of yours
holds only part of your modules, such as a worker with a health endpoint, set both switches in its
options: `catalog.autoSyncDiscoveryAtBoot: false` keeps the catalogue from it, and
`discoverySnapshotPath: null` keeps `var/discovery-snapshot.json` from it.

`PlanCatalogModule` and `AdminModule` come from `@saasicat/nest`. The catalogue module takes the
settings [loaded at boot](wire-the-backend.md#loading-the-plan-catalog-at-boot) and the read sink
the catalogue is read from; the
[`@saasicat/cli` README](../../packages/cli/README.md#plugin-architecture) spells both modules out.

The invoice commands take their services from the platform's modules. `InvoiceCancelCliFlow`
injects `AdminResourcesService`, which `adminResources` composes, and `InvoiceCancellationService`;
`InvoiceExportCliFlow` injects `InvoiceExportService`. The tenant billing module provides those two
where `tenantBilling.chargeJournal.invoices` is wired. `SaaSiCatModule` exports both modules where
their options are on, so a CLI module that imports `SaaSiCatModule.forRoot(...)` with the
application's `adminResources` and `tenantBilling` has all three in scope. A CLI that composes the
platform's modules by hand imports the `AdminResourcesModule` (`@saasicat/nest/admin`) and the
`TenantBillingModule` (`@saasicat/nest/billing`) it built, with invoices wired; without either, the
CLI does not start. Where your tables carry a row-level policy, the cancellation reads the invoice
inside `RlsBypassPort`, which the admin module provides from its `rlsBypassPort`: without it, the
command reads the invoice's tenant as none. An application that cannot turn `adminResources` on
([what the operator's side needs](wire-the-backend.md#what-the-operators-side-needs)) has no
`invoices cancel` either.

The installation commands take `InstallationMarkService`, which the tenant billing module provides
where `tenantBilling.subscriptionEnds` is wired. The CLI process names the identifier of its
environment the way the application does, from the same variable: `installation mark` writes only
that identifier, so run it with the variables of the environment whose database it marks.
`--operation test` marks the installation as a test operation, whose every document says it is a
test, and `--operation live` as a live one; without it a new mark is live and one that stands keeps
its operation. Once a document exists the operation is fixed. See
[mark the installation before the first deletion](wire-the-backend.md#mark-the-installation-before-the-first-deletion)
and [a test installation](wire-the-backend.md#a-test-installation-marks-every-document-it-issues).

The tenants commands take their services from the same tenant billing module:
`TenantDeleteNowCliFlow` injects `TenantOperatorDeletionService` and, to find the tenant by its
slug, `AdminResourcesService`; `TenantResumeDeletionCliFlow` injects `TenantDeletionResumeService`.
Register them wherever tenants are deleted: a deletion that a run halted over the subscriber's
commercial record goes on only through `tenants resume-deletion`, which no page offers. Both read
across tenants inside the `RlsBypassPort` the admin module provides, as the invoice commands do.

The subscribers command takes `SubscriberJoinService`, which `SaaSiCatModule` exports where
`subscriberJoins` is on and the persistence keeps joins; it reads the installation's zone, for the
day an earlier join kept an invoice written off, from the plan catalogue's settings.

The admin module binds the same `secretSealer` as the application, under the same key:
`admin mfa-setup` seals a SuperAdmin's secret here, and the application opens it when the code is
checked. A CLI with a key of its own enrols secrets the application turns away. See
[the SuperAdmin's second factor](wire-the-backend.md#the-superadmins-second-factor-is-sealed).

With this your app has, for example:

```bash
myapp admin mfa-setup --as taci@example.com
myapp admin whoami    --as taci@example.com
myapp audit tail      --since "2026-05-01" --limit 50
myapp doctor
myapp manifest dump | jq .
myapp manifest hash                                          # for CI pinning
myapp manifest check                                         # drift detection
myapp maintenance on --until 2026-10-02T23:00+02:00 --yes    # before a migration
myapp maintenance off --yes                                  # after the health check
myapp contracts refresh --all                                # what a new vocabulary would change
myapp invoices cancel --invoice AHP-2026-000123 \
    --reason "The billing address was wrong."                # what a cancellation would write
myapp invoices export --from 2026-01 --until 2026-12 \
    --as-of 2027-01-15T10:00 --locale de --out ./handover    # the year for a tax advisor
myapp subscribers join --from 10234 --into 10045 \
    --reason "Returning customer, confirmed by phone"        # what a join would move
myapp subscribers join … \
    --keep-written-off R-2026-00412="Discharge granted"      # one that stays written off
myapp installation status                                    # whose database this is
myapp installation mark prod                                 # once per environment
myapp installation mark int --operation test                 # before its first document
myapp tenants delete-now weber                               # what deleting it would do
myapp tenants resume-deletion 3f2a9c1e-…                     # what a halted deletion misses
```

The `maintenance` commands ask for no second factor: a deploy script has nobody to type one. They
ask for the identity and, against production, `--yes`. See
[Take the application offline for a deploy](take-the-application-offline-for-a-deploy.md).

`contracts refresh` shows what carrying a changed feature vocabulary into the contracts in force
would change, and writes it only with `--apply`. See
[Change the feature vocabulary](change-the-feature-vocabulary.md).

`invoices cancel` shows the cancellation invoice and the replacement an issued invoice would be
corrected by, and writes them only with `--apply`, which asks for the second factor and, against
production, `--yes`. It names the invoice by the number on its document, which no other invoice of
the installation carries — an invoice of a tenant deleted since included —, and `--tenant acme` beside
it refuses an invoice issued for another tenant; `--correct
city=Bremen` corrects a detail the replacement names, `--deliver-to` gives the address both invoices
go to. `--line 2=not-owed` says that line 2 is not owed and `--line 2=24.50` that 24.50 of it is
still owed, net; repeat it for several lines. The amount takes a dot and at most two decimals — a
comma is refused rather than read as a locale would read it —, and the preview prints each line
that moves, from what to what, the replacement's lines, and what else of the account moves with them
— the credit of a rest, say, that stood on this invoice. After `--apply` it says what the replacement
took over as paid, what was credited and what else moved — a payment that arrived since the preview
counts there. Exit code 6 is an invoice cancelled already, 1 every other refusal. See
[Cancelling an invoice](wire-the-backend.md#cancelling-an-invoice).

`invoices export` writes the ZIP the invoices page downloads: the invoices of the months as of the
moment `--as-of` names on the installation's clock — five minutes ago where none is —, the tables in
English unless `--locale de` asks for German separators and decimal commas. It writes into `--out`
or the current directory, under a name that carries the months, the moment and the language, and
never over a file that is there: exit code 6 says one is. It is a read, so it asks for the identity
and no second factor; the audit log records the operator, the months, the moment and the archive's
SHA-256, which the command prints; where the log cannot record it, the command removes the file it
wrote and fails. Exit code 1 is every other refusal. See
[The export for a tax advisor](wire-the-backend.md#the-export-for-a-tax-advisor).

`subscribers join` joins a returning customer's new subscriber — `--from`, the one with the live
tenant — into the subscriber it had, `--into`, both named by their customer number. It shows what
moves and what the earlier record takes, and joins them only with `--apply`, which declares both
one legal entity, asks for the second factor and, against production, `--yes`; the audit log
records the operator and the reason. A join is not undone. The preview names each invoice of the
earlier subscriber with something written off — its amount in its currency, the day, what it owes
beside it, and the reason and the day in the installation's zone an earlier join kept it so — and
says that the join takes it back, owed again, unless `--keep-written-off <number>="<reason>"` keeps
it written off; repeat it for several. Without the option every one is taken back, and the preview
says so. An invoice the subscriber joined brings kept written off is named, and moves as it is. A
value that is not `<number>=<reason>`, an invoice named twice or of which nothing stands written
off, and a reason that is not one line are refused with exit code 1, before the second factor is
asked, with the code and the sentence the join itself refuses them with. Exit code 6 is a pair a
join cannot be made on — the earlier subscriber still has a live tenant, either was joined already,
a deletion of either's tenant is under way —, 1 every other refusal. See
[Joining a returning customer's subscriber](wire-the-backend.md#joining-a-returning-customers-subscriber).

`tenants delete-now` deletes a tenant whose subscription ended with the operator's own hand: before
its deletion day for a legal reason, or after it where only the platform holds the deletion — a
pilot, a suspension, not knowing whether it is a pilot, a change of plan that is due and not made,
or an account that cannot be read; for the last two it says what is lost. Named by its slug, it
shows what the deletion would do and the call that makes it: `--apply --preview <digest>` with the
tenant's name as `--name`, the kind of reason as `--category` and the reason, naming nobody, as
`--reason`. That call asks for the second factor and, against production, `--yes`, and is refused
where anything the preview showed has changed since. `tenants resume-deletion` lets a deletion go on
that a run halted because a store took part of the subscriber's commercial record. It is named by
the tenant's id, which the run's log line gives, since the tenant's row may be gone by then; it
shows each part before the first store erased and now, and `--apply --preview <digest>` resumes it,
with `--accept-loss --reason "…"` where a part stays missing. Neither command writes without
`--apply`, `-o json` prints the answer as it is, and a maintenance lock stops neither; it stops the
run, which erases the stores once the lock ends. Exit code 6 is a deletion that cannot be begun or
resumed now, or a preview that stands no longer, 4 the application not saying in time what the
tenant keeps, 1 every other refusal. See [Deleting a tenant with the operator's own
hand](wire-the-backend.md#deleting-a-tenant-with-the-operators-own-hand).

A refusal with a code and the status `503` — something the platform asked did not answer — ends
every one of these commands with exit code 4.

**Exit codes** are standardized (see `@saasicat/spec/cli-conventions.md`):
`0=ok`, `1=user-error`, `2=identity`, `3=mfa`, `4=connectivity`, `5=permission`,
`6=conflict`, `7=drift`, `99=internal`.
