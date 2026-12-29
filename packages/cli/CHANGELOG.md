# @saasicat/cli

## 1.0.0-rc.39

### Patch Changes

- Updated dependencies [2b8214d]
- Updated dependencies [2b8214d]
    - @saasicat/core@1.0.0-rc.39
    - @saasicat/nest@1.0.0-rc.39
    - @saasicat/spec@1.0.0-rc.39

## 1.0.0-rc.38

### Minor Changes

- df331e6: A tenant is not deleted while a change of its plan is due and not made

    **Your tenants:** a subscriber chose another plan, the change could not be made
    on its date, and the subscription ended. From that date on nothing is charged
    until the change is made, and the deletion took what was owed with it. The run
    now holds such a tenant from its deletion day on, says so in the server log once
    a day and keeps `plan-change-due` with the end (`SC-PRIV-035`). A run that makes
    the change takes the hold away, and the next one deletes the tenant. The day the
    tenant was told and its reminders stay as they are. An installation without
    `pendingPlanQueryPort` has nobody who makes such a change, and waits for none;
    nor is a tenant held that never had a contract, since it was charged nothing.

    **The deletion run charges first.** Before it begins a deletion it brings the
    tenant's account up to date, the periods included that your renewal never
    opened, and begins none where that fails: once the subscription is erased,
    nothing can be charged from it any more. An account that cannot be read holds the
    deletion as `account-unreadable`, which the operator sees and may delete past.
    While a change is due, `SubscriberChargeService.recordDueCharges` charges every
    period before its date as well, whether your renewal opened it or not.

    **A change into the year that the end settles** is never made (`SC-CANC-043`), yet it
    kept `computeNextPeriod` and `computeNextBundlePeriod` from opening the last months
    before that end, so a renewal that came late charged none of them. Pass
    `pendingBillingCycle` beside `pendingEffectiveAt`, and both open them.

    **The operator** reads the reason on the tenant's page and with
    `tenants delete-now`, together with what deleting the tenant loses, and can
    delete it all the same (`SC-ADM-075`, which supersedes `SC-ADM-061`). A deletion by
    hand charges nothing first, so its preview names what is not charged yet, per
    currency and net, and that it is lost (`uncharged`, `SC-ADM-080`): what a run of the
    charging before the deletion would still charge, and apart from it what your renewal
    has to open first. An amount that changed since the preview refuses the
    confirmation.

    **What you do** (each step in the upgrade guide's section "A tenant is not
    deleted while a change of its plan is due and not made"): apply
    `constraints.postgres.sql` before the new version starts, or widen the two checks
    where you keep them in migrations of your own; stop every older instance before
    the first new one starts, and do not go back without the guide's steps, since an
    older one cannot read `plan-change-due` and its deletion run then fails for every
    tenant; look for open
    `SCHEDULED_PLAN_CHANGE_FAILED` entries of tenants whose subscription ended; and
    name a due change in your `findDuePendingPlanChanges` after the subscription's
    end too, and the scheduled change in your `SubscriptionUsagePort.listByIds`,
    which the persistence contract now checks.

    **Breaking:** `PlatformDeletionHold`, `TenantDeletionHalt` and the `reason` of a
    held deletion have the new member `plan-change-due`, the last two
    `account-unreadable` as well, and `DeletionHoldInputs` the required fields
    `planChangeDue` and `accountUnreadable`, `AdminTenantDeletionPreviewAllowed` the
    required field `uncharged`; exhaustive `switch`es and code that
    builds the inputs add them. `deletionHoldReleaseEffect` and `deletionHoldReleaseText`
    (`@saasicat/ui-vue`) take only a hold the operator can take away at the tenant.

### Patch Changes

- 637a405: The manifest check accepts every capability of the platform

    An application that announced writing off invoices or mailing payment links was
    told by `manifest check` that `invoices.write-off` and `invoices.payment-link`
    violate the pattern: errors about keys the platform gave it. The check and the
    manifest's JSON Schema now take a hyphen inside a word, in a capability and in a
    tenant action's key (`SC-ADM-070`).

    The check reads the form from the schema, so the two accept the same keys. The
    schema takes underscores and more than three words now, as the check always did.

    An exception you made for these two keys can go.

- df331e6: The texts say what happens, in the words of the person reading them

    The texts of the administration, of the tenant's pages and of the refusals are worded anew, in
    English and in German. A tenant reads of an add-on, a plan and their provider, not of a bundle, a
    snapshot or a contract manager. An operator is asked for the code from the authenticator app, not for
    a TOTP code. A sentence with a number in it is right for one as well.

    **The English `message` of many refusals is another one.** The server takes it from the catalogue,
    where it often had words of its own. Codes, statuses and values are the same: a client that compares
    the text reads `code` instead.

    **The command line asks "One-time code from your authenticator app: "** where it asked "TOTP-Code: ".
    Change a script that waits for the old words.

    If you override texts of the platform, see "The texts of the administration are worded anew" and "The
    tenant's pages call a plan and an add-on by their names" in `docs/guides/upgrade-to-1.0.md`.

- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [e887883]
- Updated dependencies [df331e6]
- Updated dependencies [823e2f1]
- Updated dependencies [722451e]
- Updated dependencies [29101d3]
- Updated dependencies [ac4984f]
- Updated dependencies [ea69450]
- Updated dependencies [3454da5]
- Updated dependencies [4401c2c]
- Updated dependencies [b1751c0]
- Updated dependencies [637a405]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [6ef72db]
- Updated dependencies [203a3b3]
- Updated dependencies [203a3b3]
- Updated dependencies [203a3b3]
- Updated dependencies [ac4984f]
- Updated dependencies [57b2958]
- Updated dependencies [ed61a08]
- Updated dependencies [df331e6]
- Updated dependencies [d409fca]
- Updated dependencies [203a3b3]
- Updated dependencies [203a3b3]
- Updated dependencies [25aa149]
- Updated dependencies [25aa149]
- Updated dependencies [25aa149]
- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [4401c2c]
- Updated dependencies [9d294bb]
- Updated dependencies [df331e6]
- Updated dependencies [df331e6]
- Updated dependencies [c9b0572]
- Updated dependencies [637a405]
- Updated dependencies [9d294bb]
- Updated dependencies [df331e6]
- Updated dependencies [203a3b3]
- Updated dependencies [42f3d92]
- Updated dependencies [203a3b3]
    - @saasicat/core@1.0.0-rc.38
    - @saasicat/nest@1.0.0-rc.38
    - @saasicat/spec@1.0.0-rc.38

## 1.0.0-rc.37

### Minor Changes

- 5a989d5: A cancelled invoice takes back what was credited or set off of its period

    The unused rest of a period may stand on another invoice than the period
    itself: credited where the subscription or an add-on ended at once, or set off
    against the year an upgrade opened. Cancelling the period's invoice left that
    rest as it was, so the customer got the period back and kept the credit of it.
    The cancellation now takes back what it leaves the rest too high by
    (`SC-PRIC-119`), in its own transaction and without waiting for a later run:

    - April at 49, ended at once on 20 April, was credited 17.97. Cancelled in
      full, the April cost the customer −17.97; it now costs nothing. Cancelled to
      29, it takes back 7.33, and 10.64 of the credit stays.
    - April at 49, replaced on 16 April by a year at 990, set off 24.50 and charged
      965.50. With the April invoice cancelled in full, the year now asks for the
      24.50 as well: 990 for the year, where it was 965.50.
    - A return inside a paid period and an add-on that ended at once follow the
      same rule, and a replacement cancelled again takes back its own part.
    - The reductions of a withdrawn feature move in the same step. They used to
      wait for the account's next run, which after an end need not come.

    The cancellation's preview names each amount as `accountMoves`, the dialog
    shows them before the second factor and `<app> invoices cancel` prints them;
    the audit log records them. The next invoice run issues them, everything under
    one contract on one invoice. Such an invoice is cancelled like any other:
    what the operator says there is not owed stays waived.

    A run of the account and a cancellation of one subscriber take turns, so a
    rest credited while the invoice is being cancelled is credited at what the
    period still costs, or taken back.

    - Breaking for a `SubscriberLedgerRepository` of your own: it implements
      `holdAccount(subscriberId, tx)`, which locks the subscriber's row until the
      transaction ends. The shipped adapters do, and the persistence contract
      checks it.
    - `SubscriberChargeService.recordDueCharges` takes that lock in a transaction
      of its own: call it outside a transaction of yours that holds the
      subscriber's row.
    - New: the charge origin `restTakenBack`, `accountMoves` and `accountEntries`
      in the preview and the answer of a cancellation, `AdminAccountMove` and
      `movedChargeIdOf` in `@saasicat/core`.

    A cancellation made before this version is not corrected afterwards. The
    upgrade guide says what a store of your own does, in "A cancelled invoice takes
    back what was credited or set off of its period".

- 24116ef: A pilot and a suspended tenant are no longer deleted on their deletion day, and
  the operator deletes a tenant by hand

    **Your tenants:** the platform now holds the deletion of a tenant whose
    subscription is a pilot, or may be one because the `SubscriptionUsagePort` does
    not answer for it, and of one the operator suspended, on the day and after it,
    for as long as that lasts (`SC-PRIV-030`). It begins nothing, says so in the
    server log once a day, reminds the tenant of nothing and tells it no day
    (`SC-CANC-037`, `SC-CANC-038`); a held pilot can still come back after the day
    (`SC-CANC-039`). Once the hold falls away after the day, the next run deletes
    the tenant without another reminder. A suspension your application keeps
    itself holds nothing: only the platform's suspension does. On the first run
    after the upgrade, every pilot and suspended tenant past its day stays; decide
    for each whether it goes.

    **New:** the operator deletes a tenant whose subscription ended before its day
    for a legal reason, or after it where only the platform holds it, from the
    tenant's page or with `tenants delete-now` — the name typed, a kind and a
    reason, the second factor (`SC-ADM-019`, `SC-ADM-061`). With
    `tenants resume-deletion` a deletion goes on that a run halted over a lost
    commercial record, any loss accepted in writing (`SC-PRIV-031`). The
    subscriber's record names who moved a deletion off its day and why
    (`SC-PRIV-029`, `SC-ADM-063`). The users page keeps the confirming button of a
    password reset or a deactivation disabled until a reason is written; a confirm
    port of your own reads that from `UiConfirmPrompt.required`, `isWrittenAnswer()`
    is the rule, and a blank reason it lets through is refused with a notice
    (`SC-ADM-020`).

    **What you do** (each step, with its file and reason, in the upgrade guide's
    section "A pilot and a suspended tenant are not deleted on their day"): run
    `1.0-the-deletion-record-says-what-moved-its-day.postgres.sql` and adopt
    fragments 29 and 33; give ports of your own
    `SubscriptionEndPort.recordDeletionHeld`, `TenantDeletionRecordPort.resume` and
    `SubscriptionUsagePort.listByIds`, which the start now requires; register the
    two commands; complete exhaustive `switch`es over the new halts and refusal;
    pass `transactionRunner` to a hand-wired `TenantAccessModule`.

    **Breaking:** `returnDeletionLiftedUndated` is gone from `TenantPlanSectionI18n`
    (`@saasicat/ui-vue-tenant`). `AdminConfirmDialog` (`@saasicat/ui-vue`) compares
    the typed name as the server does, passes it to `confirm`, stays open where
    `confirm` resolves `null` and disables confirming for `confirm: null`. A
    platform command refused with a code and the status `503` exits with 4 instead
    of being thrown on. `user reset-password`, `user deactivate` and
    `user reassign-admin` refuse a `--reason` of nothing but blanks as they refuse
    none (`SC-ADM-020`).

- 997d2c4: An invoice nobody will pay is written off

    A tenant deleted with an invoice of 59.00 unpaid left its subscriber's invoice
    email, address and card kept for that invoice, and the invoice among the open
    items; the only way to close it was to cancel it, which says it was wrong. Now
    the operator writes off what such an invoice still owes (`SC-PRIC-125`).

    What the operator gets:

    - **Writing off**, from the subscriber's record, once the subscriber has no live
      tenant: with the second factor, a reason of one line and the amount the record
      showed (`SC-ADM-064`). The invoice stays as it was issued; the write-off is an
      entry of its own with the day, the amount and the reason. What stands written
      off is no longer collected, offered for payment, counted among the open items
      or held against the subscriber's data, and such an invoice is not cancelled.
    - **Money that comes after all** — a late payment, a reversal the gateway gives
      back — settles the invoice as far as it owes, and what goes beyond what is
      still pursued takes that much of the write-off back.
    - **A customer who returns**: the join's preview names each invoice written off
      with its amount, its day, what is owed beside it and the reason an earlier
      join kept it so. The join takes each back unless the operator keeps it written
      off with a reason (`SC-ADM-065`), in the dialog or with
      `<app> subscribers join … --keep-written-off <number>="<reason>"`. An invoice
      taken back is collected with the payment method the customer brought, and the
      tenant is read-only until it is paid.
    - **What the customer reads**: an invoice written off for all it owes is one for
      which there is nothing to pay. No amount, day or reason is named, since the
      claim stands in law and no waiver is explained.
    - **The export for the tax advisor** holds one file more, `write-offs.csv`, and
      `export.json` the same rows as `writeOffs`: every entry written off or taken
      back, recorded by the moment the export is as of (`SC-ADM-068`).

    Migrations, before this release goes onto any server, in this order; both are
    safe to run twice:

    1. `1.0-an-invoice-is-written-off.postgres.sql`, with the changed fragments 20
       and 24 — the model `SubscriptionInvoiceWriteOff`;
    2. `1.0-a-subscriber-join-keeps-what-is-written-off.postgres.sql`, where you
       join subscribers, with the changed fragment 27 — the column
       `SubscriberJoin.keptWriteOffs`.

    Write nothing off until every instance runs this release, and do not go back to
    an older one once anything is written off: it would collect the invoice again.

    New, and nothing to do for it: the route
    `POST admin/invoices/:invoiceId/write-off`, announced as `invoices.write-off`,
    which answers `502 PAYMENT_GATEWAY_FAILED` where the gateway does not say what
    became of a page the invoice could be paid on;
    `keepWrittenOff` on `POST admin/subscribers/:id/join`; the audit actions
    `SUBSCRIPTION_INVOICE_WRITTEN_OFF` and
    `SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK`; and the codes that refuse a
    write-off, a cancellation of an invoice written off and a list of invoices to
    keep that a join cannot follow, with their sentences in German and English.

    Breaking; the numbers are the steps of "An invoice nobody will pay is written
    off" in the upgrade guide:

    - A store of your own (2): `SubscriberPaymentRepository` gains
      `recordWriteOffEntry` and `listWriteOffs`; its reads of the open items, and
      those of `InvoiceCollectionRepository` of what is due or collectable, leave
      out what stands written off; `recordPayout` takes
      `NewSubscriberPayout.subscriberId` and may answer `another-subscriber`.
      `SubscriberJoinRepository.hold` takes its locks in the order the guide names
      and answers `writtenOff` and `writtenOffMoving`, and `join` writes what the
      join takes back and keeps.
      `SubscriberPaymentMethodRepository.completeSetup` holds the subscriber first.
      The persistence contract checks the entries, the reads, the payout and the
      join.
    - Code that reads an invoice's `payment` (3): the new kind `written-off` in the
      operator's record and `nothing-to-pay` in the tenant's list
      (`TenantInvoicePaymentStanding`). `owed` in the subscriber's record is what is
      still pursued.
    - Code that builds these types (4, 6): `writeOffs` is required on
      `AdminSubscriberInvoice`, `AdminInvoiceRegisterRow` and
      `InvoiceStandingSource`, `writtenOff` and `writtenOffMoving` on
      `AdminSubscriberJoinPreview`, `joinedOn` on `SubscriberJoinOutcome`, and
      `keepWrittenOff` on `SubscriberJoinInput` in `@saasicat/ui-vue`.
    - A catalogue you write whole (5): new keys under `subscribers.payments` and
      `subscribers.join`, `paymentWrittenOff` in `InvoicePaymentMessages`, and
      `invoicePaymentNothingToPay` in `TenantPlanSectionI18n`.
    - Code that reads the new preview out of a refused join (6):
      `409 SUBSCRIBER_JOIN_PREVIEW_CHANGED` carries it as `preview` beside `code`, as
      every other refusal of a changed preview does, and no longer in `params`. The
      type of that body is `AdminSubscriberJoinPreviewChanged` in `@saasicat/core`.
    - A script that joins with `--apply` (6) takes every invoice written off back
      unless it names the ones to keep.
    - Code that cancels invoices (7): `409 SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF`, and
      `409 SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED` where joins moved the
      invoice twice while it was cancelled.
    - Code that reads the export (9): `writeOffs` in `InvoiceExport`,
      `InvoiceExportSource`, `InvoiceExportManifest.counts` and
      `invoice-export.schema.json`. `formatVersion` stays `1`, but a schema of an
      earlier release refuses the new key, so validate an export against the schema
      of the release that wrote it.

    Fixed:

    - `SaaSiCatModule` exports `SubscriberJoinService` where `subscriberJoins` is
      on, so a command line that imports the module can register `subscribers join`;
      it could not before.
    - A payment, a reversal, a refund, a change of contract or a confirmed payment
      method running beside a join of the same subscriber could end in a deadlock,
      one of the two aborted with an unexplained database error. One now waits for
      the other.
    - A payout recorded from the record of a subscriber joined into another is
      refused with `409 SUBSCRIBER_JOINED` and writes nothing. It was recorded
      against the other subscriber's credit where the join came in between, and
      refused as one of a credit that does not exist where the join came first.
      `TenantBillingModule.forRoot` takes the optional `subscriberJoinRepository`
      for it, which `SaaSiCatModule` passes.
    - A direct debit was held back for good, with
      `SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD`, behind an earlier failure of the
      invoice that nobody was told of because a late payment had settled it by then,
      once that payment was reversed. It is now announced and collected.

    `SC-PRIC-126` supersedes `SC-PRIC-118`, `SC-ADM-066` supersedes `SC-ADM-044`,
    `SC-ADM-067` supersedes `SC-ADM-051`, `SC-ADM-068` supersedes `SC-ADM-047`, and
    `SC-PRIV-032` supersedes `SC-PRIV-028`.

### Patch Changes

- Updated dependencies [75b0cbb]
- Updated dependencies [5a989d5]
- Updated dependencies [5b8cdf3]
- Updated dependencies [b763467]
- Updated dependencies [4933672]
- Updated dependencies [fd66f77]
- Updated dependencies [24116ef]
- Updated dependencies [997d2c4]
- Updated dependencies [75b0cbb]
- Updated dependencies [bf9d5cb]
- Updated dependencies [75b0cbb]
- Updated dependencies [997d2c4]
    - @saasicat/core@1.0.0-rc.37
    - @saasicat/nest@1.0.0-rc.37
    - @saasicat/spec@1.0.0-rc.37

## 1.0.0-rc.36

### Patch Changes

- Updated dependencies [ed2f80e]
- Updated dependencies [0f9d14b]
    - @saasicat/core@1.0.0-rc.36
    - @saasicat/nest@1.0.0-rc.36
    - @saasicat/spec@1.0.0-rc.36

## 1.0.0-rc.35

### Patch Changes

- Updated dependencies [c4da4cd]
- Updated dependencies [df7afab]
- Updated dependencies [08866e5]
    - @saasicat/nest@1.0.0-rc.35
    - @saasicat/core@1.0.0-rc.35
    - @saasicat/spec@1.0.0-rc.35

## 1.0.0-rc.34

### Minor Changes

- 3be841c: A contract records the plan booked, and a trial is granted over it

    A contract written while a trial ran — re-frozen when an add-on was booked or
    cancelled, or by `<app> contracts refresh --full` — priced the plan booked but
    recorded the quotas and features of the trial's plan, so after the trial the
    tenant was granted less than it paid for. A contract now records the plan its
    plan line prices, during a trial, a pilot and a wait on sales alike
    (`SC-SPEC-011`, `SC-SPEC-012`). While one of them holds, the plan your
    installation names for it, where it is another than the contract in force
    records, is granted in place of that plan, beside the add-ons the contract
    records as they were agreed, and the contract applies in full from the moment it
    ends (`SC-SPEC-013`); one naming the plan the contract records grants the
    contract as agreed. See "A trial, a pilot
    or a wait on sales is granted over the contract in force" in
    `docs/guides/upgrade-to-1.0.md`.

    - An add-on booked, cancelled or reinstated in a trial with no contract in
      force writes no contract, as a plan change in a trial writes none: the
      contract is frozen when the trial converts.
    - **Breaking:** `ContractFreezePort` gains `hasContractInForce(tenantId, at)`;
      a port of your own, or a stand-in typed as one, implements it.
    - `resolveEntitlementPlan` takes `{ forContract: true }` as an optional fourth
      argument and then answers the plan a contract records rather than the plan
      named for a trial, a pilot or a wait on sales.
    - The contract freeze refuses a billing rhythm other than `MONTHLY` or
      `YEARLY`, spelled exactly so — `yearly` from a column of your own, an empty
      one — with a `RangeError` before anything is read, rather than writing a
      yearly subscription at its monthly price (`SC-PRIC-106`). The previews of a
      plan change and of an add-on booked or cancelled refuse it the same way
      (`SC-PRIC-107`). `@saasicat/core` exports `BILLING_CYCLES` and
      `assertBillingCycle`.
    - `contracts refresh --full` writes a successor only for a contract whose
      content would change. A contract whose parties the subscriber migration
      copied keeps its charges held with `SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED`
      where it comes out the same, and a successor does not release the period
      running when it is written: that period stays with the contract in force at
      its start. The upgrade guide, the guide to changing the feature vocabulary
      and the command's help say so.

- 55ef111: A subscriber without a tenant keeps only what its documents need

    Once a subscriber's last tenant is deleted and nothing is left between the
    subscriber and the operator, the platform forgets its invoice email, its
    address but the country, its payment methods and the recipients of the notices
    it was sent, and deletes its customer at the payment gateway first
    (`SC-PRIV-028`, which supersedes `SC-PRIV-013`). A claim keeps everything
    until then: a charge not yet on an invoice, an invoice that is open or still
    to be refunded, a credit still to be paid out, a refund the gateway has not
    settled yet, and every payment until the end of its own reversal period. The
    quarter-hourly run does it after the deletions, in a database marked as the
    installation's only, records each reduction with the subscriber in numbers,
    and goes on where a run stopped. The subscriber's record shows what is still
    kept, which claim keeps it — by the invoice, the amount and the day — and what
    was forgotten when.

    Breaking, each step in the upgrade guide under "A payment method needs its
    reversal period" and "A subscriber is reduced once no claim is left":

    - `config/saas.yaml#payments.reversalDays` is required for every payment
      method an account offers or an open collection uses; a start without it is
      refused, naming the key (`SC-CFG-039`).
    - Two migrations: `subscriber_payments."reversibleUntil"`, filled for earlier
      payments with the longest period there is, and the table
      `subscriber_shrinks`; the join's migration runs again after the second.
    - `PaymentGateway` gains `forgetCustomer`, which a gateway of your own
      implements; `@saasicat/payment-stripe` detaches each payment method that is
      still the customer's and deletes the customer.
    - `SubscriberPaymentRepository.recordPayment` takes `reversibleUntil`, and the
      payment and ledger repositories gain the reads the claims are decided from.
    - Wherever tenants are served, the start asks for a place to record the
      reductions: `persistence.core.subscriberShrinks`, which both shipped
      adapters provide, or `subscriptionEnds.deletion.shrinks`.
    - A scheduler of your own calls `SubscriberShrinkService.shrinkDue` after the
      deletions.
    - A join of two subscribers empties the contact data of the one joined into
      the other, and is refused with `SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY` while
      that one is being reduced.

    New for the administration: `GET admin/subscribers/:id/shrink` and the section
    "Personal data after the deletion" of the subscriber's record, under
    `deletions.read`; the audit actions `SUBSCRIBER_SHRUNK` and
    `SUBSCRIBER_SHRINK_ABANDONED`.

    A subscriber joined into another before this release keeps the contact data
    it had. A reversal that arrives after the period you named finds no contact
    data and is yours to reconcile.

### Patch Changes

- Updated dependencies [bcb77dc]
- Updated dependencies [bbc19b5]
- Updated dependencies [dc389bc]
- Updated dependencies [a16c1d7]
- Updated dependencies [b62a51e]
- Updated dependencies [3be841c]
- Updated dependencies [464bead]
- Updated dependencies [1b5fd30]
- Updated dependencies [55ef111]
- Updated dependencies [15cd505]
- Updated dependencies [6f3e23c]
- Updated dependencies [a98cf8a]
- Updated dependencies [f7f76b2]
- Updated dependencies [004d8d5]
- Updated dependencies [d89e6f1]
- Updated dependencies [7e30d55]
- Updated dependencies [eacd16e]
    - @saasicat/spec@1.0.0-rc.34
    - @saasicat/core@1.0.0-rc.34
    - @saasicat/nest@1.0.0-rc.34

## 1.0.0-rc.33

### Minor Changes

- 98e0497: A test installation marks every document it issues as a test

    An installation that tries invoicing out beside production issues documents
    that look like real ones, and a recipient, a tax advisor or an auditor could
    take one for a real invoice. Mark its database with
    `<app> installation mark <identifier> --operation test`, before its first
    document, and every invoice, cancellation invoice, replacement and contract
    confirmation it issues is titled as a test and states under its title and at
    the foot of every page that it is no invoice for VAT purposes, or confirms no
    contract; an invoice's XML states the same as its first note (`SC-AUD-024`).
    Amounts, tax and due date stay as they are. Every list of invoices and
    confirmations marks such a document "Test" (`SC-UI-029`). An installation that
    never tests changes nothing it configures.

    - Each invoice records the operation it was issued in, a cancellation invoice
      and its replacement the one of the invoice they correct, and a confirmation
      the one of its first rendering; every later rendering and mail read the
      record. The first document fixes the installation's operation: the command
      refuses another (`INSTALLATION_OPERATION_FIXED`) and any change where the
      documents cannot be read (`INSTALLATION_DOCUMENTS_NOT_READABLE`), and a start
      that issues invoices refuses where the documents recorded another operation
      than the mark (`SC-AUD-023`).
    - An operator's command line starts there all the same: `installation status`
      and the doctor name the disagreement, and marking the operation the documents
      recorded repairs it. Instead of its start, it refuses each invoice or first
      confirmation it would issue while the two disagree. `CliContextModule` imports
      `OperatorCommandLineModule` from `@saasicat/nest`, which declares the process
      one; a command line built without it imports that itself. Where the documents
      recorded both operations, nothing repairs the installation: it issues no
      further document.
    - `@saasicat/core` adds `TEST_OPERATION_TITLE` and `TEST_OPERATION_NOTICE`, the
      wording in German and English; it waits for a tax advisor's confirmation.
    - `@saasicat/invoice-zugferd` prints it on both renderers, and
      `@saasicat/tax-de` holds an invoice whose XML does not state the notice
      first, or a live one that states it.

    **Breaking:**

    - `@saasicat/spec` ships `1.0-the-test-operation-is-recorded.postgres.sql`,
      safe to run twice, and the column in fragments `20` and `26`. Run it before
      `db push` where invoices are issued.
    - `SubscriptionInvoiceRecord`, `NewSubscriptionInvoice`, `InvoiceDraftInput`,
      `ContractConfirmationRecord`, `NewContractConfirmationRendering`,
      `ContractToConfirm` and `ContractConfirmationMail` gain `testOperation`.
      `SubscriptionInvoiceRepository` gains `issuedOperations()`,
      `ContractConfirmationRepository` gains `recordedOperations()`, and its
      `replaceRendering` takes a `ContractConfirmationReplacement`. Both shipped
      adapters have them, held to the persistence contract.
    - A renderer of your own prints the title and the notice where `testOperation`
      is `true`; a mail port of yours says so.
    - `TenantInvoice`, `TenantContractConfirmation`, `AdminInvoiceRegisterRow`,
      `AdminSubscriberInvoice`, `AdminOpenInvoice`, `AdminContractInvoice` and
      `AdminSubscriberContract.confirmation` gain `testOperation`.
    - The export's `invoices.csv` and `export.json` gain `operation`, `test` or
      `live`, after `kind`: every later column moves by one.
    - `TenantBillingModule` wired by hand refuses invoices and confirmations without
      `subscriptionEnds.deletion.marks`, and takes
      `subscriptionEnds.deletion.documents` where invoicing is off.
    - `TenantPlanSectionI18n` gains `invoiceTestOperation`,
      `invoicesDownloadTestInvoice` and `confirmationDownloadTest`;
      `@saasicat/ui-vue` adds three messages, `invoiceDownloadLabelOf` and
      `TEST_OPERATION_TONE`.

    See `docs/guides/upgrade-to-1.0.md`.

- 6b43bf2: An audit entry names the tenant it concerns

    `AuditPort.write` takes `tenantId`, the one tenant an entry concerns
    (`SC-AUD-021`): where somebody acts in the tenant, or the tenant's running
    state — its subscription, its add-ons, its suspension — is what changes. An
    operator's or a run's act on the subscriber's commercial record names none.
    Both shipped audit adapters write it to `audit_logs."tenantId"`, which they
    left empty for every entry, so a tenant's data eraser finds the tenant's
    entries, and the e-mail addresses in their actor tags, by it.

    - An `AuditPort` of your own stores `tenantId`. The platform passes the key on
      every entry, `undefined` where the entry names no tenant.
    - **Breaking:** `ReassignTenantAdminCliResult` requires `tenantId`, the tenant
      whose administrator `reassignTenantAdmin` replaced; a `UserManagementPort` of
      your own answers it. `user reassign-admin` writes it into its audit entry;
      `user reset-password` and `user deactivate` act on a person by e-mail and name
      no tenant.
    - Entries written before carry no tenant, and nothing fills it in.

- 3aa07f6: The schema check names a model of your own under a platform model's name

    A model of the application's own that carries a platform model's name — its
    own `SubscriptionInvoice`, mapped to `invoices` — was reported as a diverging
    `@@map` and with every platform column missing. `saasicat schema check` now
    names it once, under "Your own model under a platform model's name", with both
    tables, and compares nothing else of it (`SC-SCOPE-013`). The table decides: a
    model with another `@@map`, or none, is the application's. The check still
    fails on it; rename the model, or map it to the platform's table where it was
    meant to be the platform's. The closing advice names only what was found.

    **Breaking** for code that reads the report of `checkSchema`: a diverging table
    is an entry in the new `nameClashes` (`model`, `platformTable`,
    `applicationTable`) rather than a `missingBlockAttributes` entry of kind `map`.
    `BlockAttributeKind` is `'index' | 'unique'`, and `MissingBlockAttribute.actual`
    is gone. Running the command needs no change.

- 9141b67: `schema migrate` carries every constraint, and names one it leaves out

    `saasicat schema migrate` took every word after "on" in the constraints file,
    comments included, for a table, and left six constraints out of the migration
    on a schema that has every table — among them two money checks and the one
    payment confirmation per gateway session. It now reads the table from each
    statement, and prints a line for each block it leaves out, with its constraint
    and the missing table (`SC-OPS-017`). A database set up through
    `schema migrate` alone applies `constraints.postgres.sql` once; see
    "`schema migrate` carries every constraint" in `docs/guides/upgrade-to-1.0.md`.

    - **Breaking:** `constraintsFor` is `selectConstraints` and returns
      `{ applicable, leftOut }` rather than the SQL alone. `readStatements` is new,
      and `tablesAddressedBy` reads statements rather than words.

- 3aa07f6: A tenant is deleted only from a database marked as its installation's

    A tenant's deletion erases what nobody can bring back, and the process that
    runs it finds its database through a connection string. So the database now
    carries the identifier of its installation, every process names the identifier
    of the environment it runs in, and a deletion runs only where both are the same
    (`SC-PRIV-021`). Until a database is marked, nothing is deleted in it.

    **Breaking:** `tenantBilling.subscriptionEnds.deletion` is required. Pass the
    identifier from the environment, with no fallback:

    ```ts
    subscriptionEnds: {
        export: myTenantDataExport,
        deletion: {
            installation: process.env.SAASICAT_INSTALLATION,
            // Required as well: the erasers that delete a tenant on its day.
            erasers: myTenantErasers,
            keep: myKeepReport,
        },
    },
    ```

    A start without an identifier, or with a value that is none — a blank, a space
    around it, a character outside letters, digits, `.`, `_` and `-` — is refused
    (`subscription-ends.requires-installation`), and so is a start with nowhere to
    read the mark from (`subscription-ends.requires-installation-marks`).
    `TenantBillingModule` wired by hand takes `installation` and `marks` in
    `deletion`.

    - `@saasicat/spec` ships the `InstallationMark` model
      (`32-installation-mark.prisma`, table `installation_marks`, one row) and
      `1.0-the-installation-is-marked.postgres.sql`, safe to apply twice.
    - `@saasicat/core` adds `InstallationMarkPort`,
      `installationIdentifierProblem`, `installationMarkVerdict` and the codes
      `INSTALLATION_IDENTIFIER_NOT_THIS_ENVIRONMENTS`,
      `INSTALLATION_MARKED_OTHERWISE` and `INSTALLATION_MARK_MOVED`.
    - Both adapters provide `persistence.core.installationMark`, held to the
      persistence contract; a harness of your own wires it or names it among its
      `gaps`.
    - `@saasicat/nest` adds `InstallationMarkService`; `@saasicat/nest/testing`
      adds `FakeInstallationMarkRepository`.
    - `@saasicat/cli` adds `<app> installation status` and
      `<app> installation mark <identifier>`, with `--replace` after restoring a
      backup into another environment. Marking takes the second factor and, against
      production, the confirmation, and is audited as `INSTALLATION_MARKED` or
      `INSTALLATION_MARK_REPLACED`. No start writes the mark. `<app> doctor` reports
      it as `platform.installation-mark`.
    - The mark also says how the installation operates:
      `<app> installation mark <identifier> --operation test|live`. Without the
      option a new mark is live and one that stands keeps its operation,
      `--replace` included; a database nobody marked is live. A change is audited
      as `INSTALLATION_OPERATION_CHANGED` with `from` and `to`, and
      `INSTALLATION_MARKED` records the operation beside the identifier.
      `installation status`, its `--output json` and the doctor name it.
      `@saasicat/core` adds `InstallationMark.testOperation`,
      `INSTALLATION_OPERATIONS`, `InstallationOperation`, `installationOperationOf`,
      `installationStatus` and `InstallationStatus`; `InstallationMarkPort.replace`
      takes the identifier and the operation that stand, and replaces only while
      both do. A contract harness seeds a mark written before marks said their
      operation with `markInstallationBeforeItsOperation`, or names
      `installationMarkBeforeOperationSeed` among its `gaps`.

    The brake stops a process meant for another environment. An environment copied
    from production with its identifier included passes it: give each environment
    its own. See `docs/guides/upgrade-to-1.0.md`.

### Patch Changes

- 51b735a: `doctor` no longer reports "0 feature(s)" for a catalogue that lists none

    `platform.plan-catalog` counts the features the catalogue file lists. A
    `config/saas.yaml` that lists none leaves the features to discovery, which
    `platform.discovery-snapshot` reports, so the check now says only how many
    plans it loaded rather than claiming there are no features.

- Updated dependencies [31290c0]
- Updated dependencies [35cd0bf]
- Updated dependencies [31290c0]
- Updated dependencies [6b43bf2]
- Updated dependencies [98e0497]
- Updated dependencies [31290c0]
- Updated dependencies [6b43bf2]
- Updated dependencies [9141b67]
- Updated dependencies [51b735a]
- Updated dependencies [35cd0bf]
- Updated dependencies [3aa07f6]
- Updated dependencies [a32ce34]
    - @saasicat/core@1.0.0-rc.33
    - @saasicat/spec@1.0.0-rc.33
    - @saasicat/nest@1.0.0-rc.33

## 1.0.0-rc.32

### Patch Changes

- c91b7a1: The schema check names what an application serving tenants cannot run without

    `saasicat schema check` no longer lists the models a start with `tenantBilling`
    on cannot do without under "Not adopted", as not an error. It names them in a
    section of their own, "Needed wherever tenantBilling is on", each with the start
    rule that refuses a start with nowhere to keep its records: `TenantAccessHold`,
    `SubscriptionEnd`, `SubscriptionEndAnnouncement`, `TenantExportDownload` and
    `SubscriptionNotice`, and `Subscription` and `PlanVersion` where a schema lacks
    them. Under each model it names the other options that need it as well —
    `TenantAccessHold` also wherever `adminResources` is on — and the option the
    rule accepts in its place where there is one, such as
    `tenantBilling.notices.record`. The `notAdopted` line it prints for the
    persistence bundle no longer offers `SubscriptionNotice`; the check offers it
    under the needed models, for where no option named for it is on.

    `--serves-tenants` says `tenantBilling` is on: with it, one of those models
    missing fails the check with exit 1. Without it, the check names them and exits
    as it did. The check reads only the schema, so the switch does not cover an
    application with only `adminResources` on, and it fails on a model whose records
    the application keeps through the option the rule accepts in its place.

    `@saasicat/core` exports `TENANT_SERVING_MEMBERS`: the persistence bundle
    members a start with `tenantBilling` on is refused without, each with the rule
    that refuses it, the options that rule answers to, the option it accepts in its
    place where it accepts one, and the canonical models the shipped bundles keep
    its records in.

- Updated dependencies [19e3b1a]
- Updated dependencies [4649257]
- Updated dependencies [cd7a85d]
- Updated dependencies [b3f8ef7]
- Updated dependencies [c91b7a1]
    - @saasicat/nest@1.0.0-rc.32
    - @saasicat/core@1.0.0-rc.32
    - @saasicat/spec@1.0.0-rc.32

## 1.0.0-rc.31

### Minor Changes

- 75a39ff: A tenant is reminded before its data is deleted

    **Breaking: wherever `tenantBilling` is on, the application no longer starts
    without `tenantBilling.notices.port`** (`subscription-notices.requires-port`).
    It is the application's `SubscriptionNoticePort`, and every notice the platform
    decides is due goes through it. The option is required in `SaaSiCatModule`'s
    types, so the compiler asks for it; a start without it, from code the compiler
    did not check, is refused.

    **Breaking: the notice port and its record move.** `versionNotices.port` is now
    `notices.port`, and `versionNotices.notices` is `notices.record`;
    `versionNotices: {}` keeps the version notices on.
    `chargeJournal.invoices.notices` is gone: what collecting an invoice tells its
    subscriber is kept in `notices.record` too. A start that still passes any of the
    three where it was is refused, naming where it moved
    (`subscription-notices.no-moved-options`), and so is `TenantBillingModule`
    wired by hand. The record defaults to the bundle's
    `persistence.tenantBilling.subscriptionNotices` and is now required wherever
    `tenantBilling` is on (`subscription-notices.requires-record`, which replaces
    `version-notices.requires-notice-record`), so adopt `SubscriptionNotice`
    (fragment 17) and run `1.0-a-subscriber-is-told-once.postgres.sql` where you
    have not. `TenantBillingModule` wired by hand takes `notices: { port, record }`
    and refuses `subscriptionEnds`, `versionNotices` or collected invoices without
    it.

    **Breaking: `config/saas.yaml` requires
    `tenantBilling.endOfSubscription.reminderDaysBefore`**, the days before the
    deletion day on which a tenant's administrators are reminded: whole numbers of
    at least 1, none twice, at least one, in any order, and no default. The loader
    refuses a file without it, or with a list that is empty, names a lead time
    twice or holds one below 1, naming the field. An in-code `planCatalog` is held
    to the schema for `tenantBilling.cancellationNoticeDays`,
    `selfServiceBlockedPlans` and `endOfSubscription` where tenant billing reads
    them, and a start with a malformed one is refused, naming the field.

    Once a tenant's subscription has ended, its administrators are reminded by your
    port before its data is deleted (`SC-CANC-022`), one new notice of kind
    `deletion-reminder` per end and lead time: `tenantId`, `subscriptionId`,
    `subscriptionEndId`, `daysBefore`, `readOnlyUntil` — the last day the tenant can
    read and take its export — and `deletesOn`, days in the installation's zone. A
    lead time of N days is due from the installation's day N days before the
    deletion day. A run reminds each end of one lead time at most, the smallest that
    is due and that no reminder already told covers, so lead times that passed
    before the end was recorded, or while no run ran, go out as one reminder at
    once; none goes twice, and from the deletion day on nothing is reminded. A
    reminder told to nobody is recorded and not tried again, and the next lead time
    still goes on its day; one the port throws for is tried again by the next run.
    While a run holds one reminder of an end, no other of that end goes out beside
    it. Of two instances that decide on different lead times for one end at once —
    one restarted with other lead times and one not, or clocks on either side of
    the installation's midnight — at most one sends: each reads the end's reminders
    again after claiming its own, and lets go where another is held or one was told
    since it decided; where each sees the other, neither sends, and the next run
    decides again. Two instances that keep running with different lead times — a
    canary, or a second slot kept warm — reach an end at the same moment every
    run, so they can keep letting go of the lead times they disagree on until one
    both name is due. A suspended tenant is reminded all the same. A change to the
    lead times applies once the application has restarted, to ends recorded earlier
    too, and repeats no reminder already sent. A port that switches over
    `notice.kind` exhaustively fails to compile until it handles the new kind; one
    with a catch-all branch sends the reminder as whatever that branch sends.

    The quarter-hourly `SubscriptionEndCron` records the ends and then reminds; its
    method is `recordAndRemind()`, which replaces `recordEnded()`. With
    `subscriptionEnds.includeCron: false` the application calls
    `SubscriptionEndService.recordEnded` and then the new
    `DeletionReminderService.remindDue` from its own scheduler. A
    `SubscriptionEndPort` of your own adds `listDeletingAfter(day)`, every end whose
    deletion day is after that day, soonest first; both shipped adapters, the
    persistence contract and `FakeSubscriptionEndRepository` have it.
    `deletionReminderDue` in `@saasicat/core` answers which reminder is due as a
    pure rule, and `calendarDaysBetween(from, to)`, new beside it, counts the
    calendar days from one day to another. The template `saasicat init` writes
    carries the lead times. Nothing is deleted on the deletion day by this release.

- 73c29da: A subscription that ended is recorded with the day its data goes

    Once a subscription's cancellation lands, a quarter-hourly run records its
    end with a deletion day and holds the tenant read-only until then
    (`SubscriptionEndService`, `SubscriptionEndCron`). The day is the first after
    `tenantBilling.endOfSubscription.readOnlyDays`, a new required setting in
    `config/saas.yaml` with no default, counted from the day the subscription
    ended — or from the day the end is recorded, where that is later — and never
    moved.

    Adopt the `SubscriptionEnd` model (fragment 29) and run
    `1.0-subscription-ends-are-kept.postgres.sql`; both shipped adapters provide
    `persistence.core.subscriptionEnds`, and a start without it is refused. A
    `SubscriptionUsagePort` of your own adds `listCancelled()`. The run needs
    `ScheduleModule`, or `tenantBilling.subscriptionEnds.includeCron: false` and
    your own call to `recordEnded`. The first run records every subscription that
    ended before, with its day counted from that run. Nothing is deleted on the
    day by this release. `saasicat init` writes the new setting into the
    `config/saas.yaml` it creates.

### Patch Changes

- Updated dependencies [9d4be08]
- Updated dependencies [c4debd0]
- Updated dependencies [4520e0c]
- Updated dependencies [a7801fb]
- Updated dependencies [a66fa81]
- Updated dependencies [75a39ff]
- Updated dependencies [5ba9bd0]
- Updated dependencies [637e832]
- Updated dependencies [d6d3551]
- Updated dependencies [68f5331]
- Updated dependencies [73c29da]
- Updated dependencies [c7a6941]
- Updated dependencies [0a6ac3f]
- Updated dependencies [ce81f60]
- Updated dependencies [155bdda]
    - @saasicat/core@1.0.0-rc.31
    - @saasicat/nest@1.0.0-rc.31
    - @saasicat/spec@1.0.0-rc.31

## 1.0.0-rc.30

### Patch Changes

- Updated dependencies [5908d34]
- Updated dependencies [f23a7b6]
- Updated dependencies [18a5ee7]
- Updated dependencies [10ded47]
- Updated dependencies [03eff6a]
- Updated dependencies [e788d90]
- Updated dependencies [119d101]
- Updated dependencies [89a3bde]
- Updated dependencies [41973a8]
- Updated dependencies [15cb07a]
- Updated dependencies [0d81914]
- Updated dependencies [ade14fa]
    - @saasicat/core@1.0.0-rc.30
    - @saasicat/nest@1.0.0-rc.30
    - @saasicat/spec@1.0.0-rc.30

## 1.0.0-rc.29

### Minor Changes

- c5e92a8: A returning customer's subscriber is joined into the one it had

    A customer whose tenant was deleted and who signs up again is joined by the
    operator: in the record of the new subscriber, "Belongs to an earlier
    subscriber …" finds the earlier one among those without a live tenant, shows
    both side by side with what moves and what the earlier record takes, and joins
    them behind the second factor once a reason is given and both are declared one
    legal entity, held to the preview shown — or with `<app> subscribers join
--from <customer number> --into <customer number> --reason … [--apply]`.
    Everything the new subscriber holds moves to the earlier one in one
    transaction; its record stays, names where everything went and takes no
    change, and a join is not undone.

    It is off until `SaaSiCatModule.forRoot({ subscriberJoins: true })` turns it
    on. `SubscriberJoin` is a new model in
    `prisma-fragments/27-subscriber-join.prisma`, with two relation fields on
    `Subscriber`. Run
    `sql/1.0-a-subscriber-is-joined.postgres.sql` after `db push`: its triggers
    refuse a row for a joined subscriber and a change of one, so a job that read the
    subscriber before a join writes at the earlier one when it runs again, and a
    tenant's change of its details made while the join ran is written there. A
    payment method confirmed on a gateway form opened before the join is recorded
    for the earlier one. With joins on, the start is refused where a table a join
    moves is missing — name it in `notAdopted` — or lacks its trigger. A CLI
    registers
    `SubscriberJoinCliFlow`, `SubscribersCommands` and `SubscribersJoinCommand`;
    `FakeSubscriberJoinRepository` joins in tests without a database.

- 307168c: A subscriber has a record of its own, reached without its tenant

    The administration gains a page of subscribers (`SubscribersPage`, at
    `subscribers`) — searched by a customer number, a legal name or a VAT number,
    and narrowed to those without a live tenant — and each subscriber's record
    (`SubscriberRecordPage`, at `subscribers/:id`): its master data and
    corrections, every tenant it was linked to, its charges, credits, invoices
    with their cancellation, and contracts. A subscriber whose tenant is gone stays
    reachable there. The tenant's page keeps a card naming its subscriber and
    leading into the record. Both pages appear where the manifest announces
    `subscribers.read`. The theme gains `.sa-link`, the accent for a link in a
    page's content that leads to another record, readable in both themes.

    **Breaking:** the routes that read a subscriber through its tenant's slug are
    gone. `admin/subscribers/:id/charges`, `…/credits`,
    `…/credits/:creditId/payouts`, `…/payments`, `…/contracts`, `…/history`,
    `…/identity`, `…/business-status` and `…/vat-id-check` take their place, and an
    invoice is read and cancelled at `admin/invoices/:invoiceId`,
    `…/cancellation/preview` and `…/cancellation`. `GET admin/subscribers` and
    `GET admin/subscribers/:id` are new. The `@saasicat/ui-vue` names follow:
    `subscribersResource` holds the subscriber's operations, `useTenantAccount`,
    `useTenantCredits`, `useTenantPayments`, `useTenantContracts` and
    `useTenantDownloads` are `useSubscriber…`, and `AdminTenantPayments`,
    `AdminTenantInvoice` and `AdminTenantContract(s)` are `AdminSubscriber…`.

    A subscriber has no live tenant only once its link is closed: an application
    that deletes a tenant closes its subscriber's link, and the record names a
    tenant the application no longer has as such. `AdminResourcesPort` gains
    `findTenantsByIds`, `SubscriberRepository` `search` and `listTenantLinks`,
    `SubscriberLedgerRepository` `listBySubscriber`, and the contracts' `list`
    filter `subscriberId`; the shipped adapters implement all of them, and the
    persistence contract holds them. A harness of your own adds the
    `closeTenantLink` seed or declares `closedTenantLinkSeed` among its gaps. A
    payout's audit entry names the subscriber beside its tenant.

- 3cec45b: The invoice register is exported for a tax advisor, as of a moment

    The invoices page gains an "Export" button, the platform
    `GET admin/invoice-export`, and the command line `<app> invoices export`:
    the invoices of the months picked, at most twelve, as of a moment on the
    installation's clock, with their lines, tax treatment and rate, and the
    settlements recorded against each by then, each with the moment it was
    recorded. The moment is at most five minutes before the request, and that
    where none is given; a later one is refused with
    `SUBSCRIPTION_INVOICE_EXPORT_AS_OF_TOO_LATE`.

    It is one ZIP: `invoices.csv`, `lines.csv`, `settlements.csv` in German or
    English notation, `export.json` with the same rows, and last a manifest with
    every file's size and SHA-256. `export.json` and the manifest follow
    `invoice-export.schema.json`, which `@saasicat/spec` exports as
    `invoiceExportSchema`. The files are stored and dated the moment the export is
    as of, so the same months as of the same moment in the same language are the
    same bytes. The audit log records each export with the operator, the months,
    the moment and the archive's SHA-256 (`SUBSCRIPTION_INVOICES_EXPORTED`) before
    it is handed over, and an export it cannot record is not handed over; the
    command line never writes over a file already there.

    Nothing is stored and nothing is migrated. `SubscriptionInvoiceRepository`
    gains `listCancellations` and `findDocuments`, `SubscriberPaymentRepository`
    gains `listSettlements`, in both adapters; a repository of your own adds them.
    A CLI module registers `InvoiceExportCliFlow` and `InvoicesExportCommand`.
    `isLocalMoment`, `LOCAL_MOMENT_PATTERN`, `localMomentInZone`,
    `firstMomentInZone` and the export's model and writers are new in
    `@saasicat/core`; `invoicesResource` gains `export`, and `useInvoiceExport`
    is new in `@saasicat/ui-vue`.

- 3853724: The administration lists every invoice of a span of months, with its sums

    A new standard page, `invoices`, lists every invoice issued in the months
    picked — the current month in the installation's time zone where none is, at
    most twelve at a time — whichever subscriber and tenant it was for, by issue
    date and then number, fifty to a page. Each row names what the invoice
    corrects, the cancellation invoice that cancelled it, the subscriber with the
    way into its record, its net, tax and gross, and whether its document is
    archived or still awaited; an invoice that stands is cancelled from its row as
    from the record. Beside the list stand the sums per month, currency, tax
    treatment and rate, and over the whole span: 0 % exempt and 0 % under the
    reverse charge are two sums, and a cancellation invoice counts with its own
    sign in the month it was issued.

    `GET admin/invoices` and `GET admin/invoice-totals` are new, under
    `invoices.read`, and refuse months reversed or more than twelve with
    `SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED` and
    `SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG`. `SubscriptionInvoiceRepository`
    gains `listIssued`, `listIssuedAmounts` and `findByNumber`, implemented by both
    adapters and held by the persistence contract; a repository of your own adds
    them.

    `<app> invoices cancel` names the invoice by its number alone, so an invoice of
    a tenant deleted since is cancelled too; `--tenant` stays and refuses an invoice
    issued for another tenant with `INVOICE_TENANT_MISMATCH`.
    `InvoiceCancellationService.invoiceIdNumbered(tenantId, number)` is
    `invoiceNumbered(number)`. The texts of a tax treatment moved from
    `subscribers.payments.cancelDialog.taxTreatment` to
    `subscribers.payments.taxTreatment`.

### Patch Changes

- Updated dependencies [42bcd7e]
- Updated dependencies [22a1ee7]
- Updated dependencies [c5e92a8]
- Updated dependencies [307168c]
- Updated dependencies [3cec45b]
- Updated dependencies [ae442f2]
- Updated dependencies [3853724]
- Updated dependencies [7ee72d2]
    - @saasicat/core@1.0.0-rc.29
    - @saasicat/nest@1.0.0-rc.29
    - @saasicat/spec@1.0.0-rc.29

## 1.0.0-rc.28

### Minor Changes

- b239fdd: An operator cancels an issued invoice, from the administration or the command
  line

    `POST admin/tenants/:slug/invoices/:invoiceId/cancellation/preview` answers
    what cancelling the invoice would write and writes nothing;
    `…/cancellation` writes it, with the second factor, and records
    `SUBSCRIPTION_INVOICE_CANCELLED` in the audit log with the reason, which
    details were corrected and whether an address to deliver to was given. The
    manifest announces both as `invoices.cancel`, served where the invoices'
    documents are. `<app> invoices cancel --tenant <slug> --invoice <number>
--reason "…"` previews the same, and cancels with `--apply`, the second factor
    and, against production, a confirmation.

    The reason is one line of at most 500 characters, refused otherwise with
    `SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID`; corrections are settled as
    the subscriber's record holds each detail; an address to deliver to is trimmed
    and refused with `SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID` where it is no
    email address. The cancellation invoice, its replacement and the replacement's
    collection notices are sent to that address where one was given, one address
    for all of it; nothing is written back onto the record. Corrections are held to
    300 characters each, and the route trims what it is given before checking its
    length, as the service does, so both paths accept the same.

    `SC-PRIC-091`, `SC-PRIC-092` and `SC-PRIC-093` supersede `SC-PRIC-025`,
    `SC-PRIC-026` and `SC-PRIC-077`: a replacement names the legal entity and the
    subscriber of the invoice it replaces, and carries the issuer's address,
    contact details and footer as `config/saas.yaml` names them on its own issue
    date, as it already did. `SC-PRIC-094` supersedes `SC-PRIC-047` with the one
    address to deliver to. `InvoiceCancellationPlan` names `reason` and
    `deliverTo`.

- 17ceb59: The operator says, line by line, what of a cancelled invoice is still owed

    `GET admin/tenants/:slug/invoices/:invoiceId` answers an invoice with its
    lines (`AdminInvoice`), each with what its charge stands at — an earlier
    cancellation's correction included — and whether a cancellation may name it
    as not owed, or owed in part (`correctable`); the cancellation accepts
    exactly the lines it offers, by one rule (`lineStandingsOf`). The
    cancellation routes take `lines`, `{ position, owed }` each:
    `CancelInvoiceDto` declares them as `InvoiceLineOwedDto`, so a
    `ValidationPipe` with `whitelist` keeps them, and a position or an amount
    that is no number is refused before the service reads it. The audit entry
    names each line that moved, from what to what.

    `lines` in `InvoiceCancellationPlan` and `CancelledInvoice` are now in the
    invoice's currency, as every other amount the administration reads, rather
    than in cents (`AdminCorrectedInvoiceLine`); the preview's replacement
    carries its lines (`AdminReplacementLine`).

    `<app> invoices cancel` takes `--line 2=not-owed` or `--line 2=24.50`,
    repeatable; the amount takes a dot and at most two decimals, and a comma is
    refused rather than read as a locale would read it. The preview prints each
    line that moves and the replacement's lines.

    The cancel dialog on the tenant page lists the invoice's lines with a choice
    at each one that may be corrected — owed, not owed, or owed in part with the
    amount — and says why the others offer none; the preview shows each line that
    moves, from what to what, and the replacement's lines, a correction naming the
    item it corrects (`SC-ADM-035`).

- f38362e: The tenant page cancels an invoice, and a cancellation is held to the preview
  the operator confirmed

    Each invoice on the tenant page says what it corrects and which cancellation
    invoice cancelled it — `AdminTenantPayments` carries `correction` and
    `cancelledBy` for each. One that stands offers the cancellation in two steps:
    the reason, an address to deliver to and the subscriber's details the
    replacement names corrected, then the server's preview, confirmed with the
    second factor.

    A preview answers a `digest` of everything the cancellation would write but
    the moment it issues the two invoices, and a cancellation may carry it back as
    `previewDigest`; where what it would write differs — a payment came in, the
    subscriber's legal identity was corrected meanwhile —, it is refused with
    `SUBSCRIPTION_INVOICE_CANCELLATION_PREVIEW_CHANGED` and the new preview, and
    nothing is written. `InvoiceCancellationRequest` moves from `@saasicat/nest` to
    `@saasicat/core`. After `--apply`, `<app> invoices cancel` says what was taken
    over as paid and what was credited.

### Patch Changes

- bea18a3: A cancellation corrects what was not owed, line by line

    `InvoiceCancellationService` takes `lines`, the lines of the cancelled
    invoice that are not owed or owed at a lower amount. Each moves by a
    counter-entry written in the cancellation's transaction, and each discount
    that reduced it in the share it fell: a held add-on price and a booking's
    feature withdrawal reduction with that booking, every other discount with the
    plan, to the cent. The replacement carries what is still owed, a
    counter-entry's line after the line it corrects; where nothing is owed any
    more there is no replacement and everything paid becomes a credit, and a
    replacement that would ask for less than nothing is refused. Five refusal
    codes say what a line may not be (`SUBSCRIPTION_INVOICE_LINE_UNKNOWN`,
    `…_LINE_NAMED_TWICE`, `…_LINE_NOT_CORRECTABLE`, `…_LINE_OWED_INVALID`,
    `…_CORRECTION_LEAVES_A_CREDIT`). A correction now moves its charge towards
    nothing, so a discount's counter-entry gives back.

    Invoice lines gain `correctsPosition`, the line of the same invoice a
    counter-entry's line corrects, with its foreign key and the check
    `subscription_invoice_lines_correction_names_its_line`, both in
    `1.0-an-invoice-is-cancelled.postgres.sql` and `constraints.postgres.sql`.
    `zugferdInvoiceRenderer()` names it on the line ("Korrektur zu Pos. 2").
    `SC-PRIC-095` supersedes `SC-PRIC-091`, `SC-PRIC-096` supersedes
    `SC-PRIC-022`.

- Updated dependencies [bea18a3]
- Updated dependencies [c9f2d68]
- Updated dependencies [4c9616d]
- Updated dependencies [64d7503]
- Updated dependencies [a2578d7]
- Updated dependencies [f8a9e97]
- Updated dependencies [63db610]
- Updated dependencies [254e643]
- Updated dependencies [5c1b1ff]
- Updated dependencies [b239fdd]
- Updated dependencies [17ceb59]
- Updated dependencies [d5fdbe8]
- Updated dependencies [d0892a6]
- Updated dependencies [9a5f892]
- Updated dependencies [f38362e]
- Updated dependencies [ba9ad8f]
    - @saasicat/core@1.0.0-rc.28
    - @saasicat/spec@1.0.0-rc.28
    - @saasicat/nest@1.0.0-rc.28

## 1.0.0-rc.27

### Patch Changes

- e183f06: No value without a text of its own reads "[object Object]" any more

    `formatErrorMessage` turned an object passed as a parameter into
    "[object Object]" in the message the user reads. It now leaves the placeholder
    visible, as it already did for a missing value; text, numbers, booleans,
    dates and lists of them read as before. A header the HTTP client reads that is neither text, a
    number, a boolean nor a list now reads as absent, and a tax reason that is not
    text reads as empty.

    The persistence contract suite took seed functions out of `harness.seed` and
    called them without their object. A harness whose seed is a class instance
    using `this` failed there; the suite now keeps the receiver.

    `saasicat manifest check` names an unexpected `schemaVersion` as JSON, so a
    version sent as text shows its quotes.

- Updated dependencies [5396ab6]
- Updated dependencies [3ab58af]
- Updated dependencies [3cca4f4]
- Updated dependencies [20c3991]
- Updated dependencies [5396ab6]
- Updated dependencies [72b322a]
- Updated dependencies [f453f75]
- Updated dependencies [9c9f624]
- Updated dependencies [e183f06]
    - @saasicat/core@1.0.0-rc.27
    - @saasicat/nest@1.0.0-rc.27
    - @saasicat/spec@1.0.0-rc.27

## 1.0.0-rc.26

### Patch Changes

- Updated dependencies [7a9b37b]
- Updated dependencies [c4ad49a]
- Updated dependencies [afbd3e4]
- Updated dependencies [5f9d90b]
- Updated dependencies [dd102b5]
- Updated dependencies [917b4dc]
    - @saasicat/spec@1.0.0-rc.26
    - @saasicat/core@1.0.0-rc.26
    - @saasicat/nest@1.0.0-rc.26

## 1.0.0-rc.25

### Minor Changes

- d34e3e5: A subscriber has a tax origin, and a contract records its tax treatment

    The first part of the tax adapter (ADR 0013): what an adapter decides a
    subscriber's tax from, and where its answers are kept. Nothing asks an
    adapter yet, so no amount changes; `@saasicat/tax-de` and the refusal of a
    case it cannot treat follow.

    - **The tax port** in `@saasicat/core`: `TaxAdapter` decides a
      `TaxTreatment` — its kind, rate and note, with the adapter's name and
      version — from the issuer, the period and the subscriber's
      `SubscriberTaxOrigin`, or answers that the case is not supported, and
      checks a VAT id (`VatIdCheckOutcome`). A check that cannot complete is no
      result. `taxOriginOf(subscriber, check)` counts a VAT id as validated only
      when the check that counts for it is of that very number and found it
      valid.
    - **Whether a subscriber is a business** is recorded, never derived from a
      tax identifier: `business` — `true`, `false`, or `null` for not stated —
      taken at creation and changed by `SubscriberService.changeBusinessStatus`.
      A contact change naming it is refused
      (`SUBSCRIBER_BUSINESS_STATUS_NOT_A_CONTACT`).
    - **Every check of a VAT id is kept as it was answered** and never
      rewritten (`SubscriberVatIdCheck`, `recordVatIdCheck`, `listVatIdChecks`):
      it is the evidence a reverse charge rests on. The one that counts is the
      latest completed check of the number the subscriber holds, completed since
      it holds it (`vatIdSince`), never an older one written later, and none once
      the number is corrected (`findCurrentVatIdCheck`, `keepsVatIdCheck`).
    - **Every change of the tax origin is recorded with who made it**
      (`SubscriberTaxOriginChange`, `listTaxOriginChanges`), whichever way it
      arrives — a contact change of the country, a correction of the VAT id, a
      change of the business status — in the transaction that makes it, dated
      while the write holds the subscriber's row lock and listed in the order
      the database numbered it, which the dates follow on one clock.
    - **A change of the contact details names who makes it**:
      `changeContact` and `changeContactOfTenant` take `changedBy`
      (`SUBSCRIBER_CHANGE_ACTOR_REQUIRED` without), and the tenant's
      `PATCH billing/details` passes the user behind the request.
    - **A VAT id is stored in one form**, upper case and without spaces, dots
      or hyphens, so the same number in another spelling moves nothing.
    - **A correction of the legal identity is dated by the write that makes
      it**, while it holds the row lock, numbered by the database (`seq` on
      `SubscriberCorrection`) and listed by that number. `SubscriberCorrectionData`
      no longer carries `correctedAt`; a correction that moves the VAT id and
      the change it records share one date.
    - **A contract records its tax treatment** (`taxTreatment`), null where no
      adapter was asked.
    - **`saasicat schema check` reports a fragment taken halfway** — one model
      of it adopted, another left out that the bundle cannot do without — as
      drift, rather than as a fragment not adopted.
    - The Prisma fragments `13-subscriber.prisma` and
      `08-subscription-contract.prisma`, both shipped adapters, the persistence
      contract, and two migrations:
      `1.0-a-subscriber-has-a-tax-origin.postgres.sql`, which backfills nothing,
      and `1.0-a-correction-carries-its-order.postgres.sql`, which numbers the
      corrections already recorded in the order they were listed.

    What an application does: adopt the fragment changes — both new models are
    required wherever the shipped subscriber repositories are used — run both
    migrations once, before `db push`, and give the two new tables the row-level
    policy its subscriber tables carry. Code that calls `changeContact` or
    `changeContactOfTenant` passes who it acts for. A hand-written
    `SubscriberRepository` takes `changedBy` in `updateContact`, dates a
    correction itself and lists corrections by `seq`, and adds
    `changeBusinessStatus`, `recordVatIdCheck`, `findCurrentVatIdCheck`,
    `listVatIdChecks` and `listTaxOriginChanges`; a hand-written
    `SubscriptionContractRepository` writes and reads `taxTreatment`; and code
    that builds a `SubscriberRecord`, `SubscriptionContractRecord` or
    `CreateSubscriberData` by hand adds `business` or `taxTreatment`. The
    upgrade guide has the steps.

    `SC-PRIC-038`, `SC-PRIC-040` and `SC-PRIC-043` stay decided, not yet
    delivered: this is where their answers are kept, and they are delivered once
    sign-up and the conclusion of a contract ask the adapter.

### Patch Changes

- Updated dependencies [5f7a41b]
- Updated dependencies [5a4e6ca]
- Updated dependencies [d34e3e5]
- Updated dependencies [b4a961d]
- Updated dependencies [3258251]
- Updated dependencies [5776198]
- Updated dependencies [8fe675c]
- Updated dependencies [8683c32]
- Updated dependencies [d5346ea]
- Updated dependencies [cf12963]
- Updated dependencies [808cd9f]
- Updated dependencies [3496864]
    - @saasicat/spec@1.0.0-rc.25
    - @saasicat/core@1.0.0-rc.25
    - @saasicat/nest@1.0.0-rc.25

## 1.0.0-rc.24

### Major Changes

- e99d6c0: Find a person's audit entries by their e-mail, through both adapters

    `<app> audit tail --actor <email>` passed the address on as an actor tag, and
    every tag the platform writes reads `<source>:<email>:<context>`, so the filter
    never matched anything. And the two shipped adapters read a pattern
    differently: Prisma took a star at either end, Drizzle only at the end and with
    case (`SC-AUD-018`).

    - `AuditQuery.actorTag` states its grammar: a tag, matched exactly, or a
      pattern with a star at its start, its end or both, matched without regard to
      case, everything between the stars literal. The Drizzle adapter reads it as
      the Prisma adapter already did.
    - `audit tail --actor` turns an address into `*:<email>:*`, so it lists that
      person's entries from the web and the command line alike. A value with a
      colon or a star is passed on as the tag or pattern it already is.
    - **If you implement `AuditQueryPort` yourself**, it now receives that
      pattern: read the grammar on `AuditQuery.actorTag`, or `--actor` answers
      with an empty list — no error, since nothing matched. An adapter that
      searched the address as a substring, or knew only a trailing star, finds
      nothing for `*:<email>:*`. The shipped adapters read it, and the persistence
      contract now holds any adapter to it.
    - The Prisma adapter matches `%` and `_` in a searched value literally. Prisma
      hands `contains`, `startsWith` and `endsWith` to `LIKE` as they are, so an
      underscore stood for any character: a search for the promo code `BLACK_25`
      also found `BLACKX25`, and the tenant, user and audit searches likewise. The
      Drizzle adapter already escaped them.
    - The persistence contract searches a promo code with an underscore and an
      audit log by a pattern, for any adapter.
    - The flow no longer promises a cap of 500 on `--limit`: the adapter sets it,
      and the shipped ones cap at 200.

### Minor Changes

- 4470181: Seal a SuperAdmin's second factor before it is stored

    The TOTP secret behind a SuperAdmin's second factor was stored as it is, so
    whoever held a dump, a backup or a replica of the database held the second
    factor of the accounts that can change every tenant's plan, codes and
    contracts (`SC-SEC-016`).

    - `MfaService` seals the secret before `MfaPort.setSecret` sees it and opens it
      after `getSecret`, through a `SecretSealer` — a new interface in
      `@saasicat/core`, bound as `adapters.secretSealer`.
    - `@saasicat/nest` ships two: `aesGcmSecretSealer(key)`, AES-256-GCM under a
      key of 32 bytes given as base64, and `storeSecretsInPlainText()` for an
      installation that means it. A key that is unset or of another length stops
      the boot with a message saying which; pass `process.env.…` as it is.
    - `SaaSiCatModule.forRoot` refuses to start without a sealer
      (`core.secret-sealer-bound`). The persistence bundle does not supply one: the
      key belongs to the installation, not to the database.
    - A stored secret the sealer cannot open — sealed under another key, or stored
      before this release — turns the code away rather than accepting it, and the
      log names the user, who enrols again with `<app> admin mfa-setup --force`.
    - `createSaaSiCatTestModule` binds `storeSecretsInPlainText()` unless
      `overrides.secretSealer` names another.
    - `saasicat init` wires `aesGcmSecretSealer(process.env.SECRET_SEALER_KEY)` and
      says how to generate the key.

    **After upgrading, each SuperAdmin enrols once more** with
    `<app> admin mfa-setup --force`, since secrets stored before are plain text. An
    `MfaPort` of your own that already encrypts the secret moves that encryption
    into a `SecretSealer` instead: what it wrote stays readable and nobody enrols
    again. `MfaService` takes the sealer as its second constructor argument.

- b152580: Wire a schema that leaves canonical models out, without a cast and without a
  failure at the first request

    An application that keeps its SuperAdmins in its own user table leaves the
    SuperAdmin fragment out, as the fragment itself recommends, and its client
    then has no `superAdminUser` or `superAdminMfa`. Six Prisma adapters that
    never touch those tables still demanded the whole client type, so wiring one
    needed `as unknown as PrismaLike`. They now ask only for the delegates they
    use: the subscription contract repository, the four promo code repositories
    and the promo subscription lookup. The two audit adapters ask only for the
    reads they make, so a generated client whose audit `create` types `changes`
    as its own JSON input — Prisma 7 does — no longer fails to compile against
    them.

    `prismaPersistence()` and `drizzlePersistence()` built every member whatever
    the schema held, so a schema without `promo_code_holds` failed in the middle
    of a redemption. Both now take `notAdopted`, in the model names
    `saasicat schema check` prints under "Not adopted" — which now hands over the
    list for the models the bundle can leave out — and leave out the members that
    need them.
    A ready Prisma client passed to `prismaPersistence()` needs no delegate of a
    model named there.

    - `OPTIONAL_CANONICAL_MODELS` and `membersLeftOut` are new in
      `@saasicat/core`. A name the bundle cannot do without is refused with the
      ones it can.
    - `SaaSiCatPersistenceCore.mfa` is optional: a bundle for a schema without
      `SuperAdminMfa` has none, and a start without an `MfaPort` of your own in
      `adapters` is refused.
    - `passwordHasher` together with `notAdopted: ['SuperAdminUser']` is refused,
      since the hasher provisions into that table.
    - `RegistrationModule` does not start beside checkout offers and promo
      codes without a `PromoCodeHoldRepository`, and says what to wire: a sign-up
      that names an offer holds its code from step 4 on, and an operator can put
      a code on an offer at any time. This stops an installation that starts
      today: one that wires `PromoCodesModule` by hand without `holdRepository`
      beside checkout offers and self-registration, and until now failed only at
      the first checkout of an offer carrying a code. Pass `holdRepository`, or
      drop `'PromoCodeHold'` from `notAdopted`, before you upgrade.

- 7cd9d27: Let an operator retire a plan version for the subscriptions on it

    A subscription keeps its version (`SC-SUB-024`). Retiring one is the orderly
    way out: an operator names a replacement on sale, of the same plan or another,
    and every subscription on the version is told that it continues on it at the
    end of one of its terms at least three calendar months after its notice
    reached an administrator (`SC-SUB-035`). Until then it may cancel without
    notice (`SC-CANC-023`). A price increase is a
    retirement whose replacement costs more.

    - **`config/saas.yaml` needs `tenantBilling.orderlyRetirement.termsConfirmed`.**
      It is required, like the notice periods beside it, and a file without it no
      longer loads. `true` states that your terms carry the clause a retirement
      rests on; without it the administration does not offer the action and the
      server refuses it with `RETIREMENT_TERMS_NOT_CONFIRMED` (`SC-SUB-025`).
      The loader names the field it is missing; `saasicat init` writes `false`.
    - Only a version no longer on sale can be retired, for a replacement priced in
      the rhythm each subscription is billed in by then; a retirement that reaches
      nobody is refused, and a subscription is reached at most once in twelve
      months (`SC-SUB-028`) and hears of a version's retirement once. The operator
      sees every subscription it reaches with its date, and every one it does not
      with the reason, before announcing; the announcement names them and is
      refused with `RETIREMENT_PREVIEW_CHANGED` where they changed meanwhile
      (`SC-SUB-026`).
    - Routes: `GET` and `POST /admin/catalog/plan-versions/:id/retirement`, the
      second behind the second factor and audited as `PLAN_VERSION_RETIRE`, and
      `GET /admin/catalog/version-retirements`. The manifest carries
      `planVersions.retire` (`VERSION_RETIREMENT_CAPABILITY`) where they are
      served and the terms are confirmed.
    - Each announcement is kept in the new `version_retirements` table, and each
      subscription it reaches gets a `version-retired` notice in the same
      transaction (`SC-SUB-029`). Adopt
      `prisma-fragments/18-version-retirement.prisma` and run
      `sql/1.0-a-retirement-is-announced.postgres.sql`; both bundles provide
      `tenantBilling.versionRetirements`, which
      `notAdopted: ['VersionRetirement']` leaves out. Confirmed terms with nowhere
      to keep an announcement refuse the start.
    - `SubscriptionNotice` is `version-offered` or `version-retired`. A retirement
      notice carries both versions with their prices (`retired`, `replacement`,
      `changes`), the `billingCycle` it is billed in when the retirement takes
      effect, `effectiveAt` and `lastDayToCancel`. A `SubscriptionNoticePort`
      narrows on `kind`. A notice the port could not send, or the platform could
      not take on, is sent by the quarter-hourly run.
    - `SubscriptionUsagePort.listBoundToVersion` is new and optional; both shipped
      adapters have it, and confirmed terms over a port without it refuse to
      start. A port of your own returns each subscription's
      `pendingChangeVersionId` (new, optional on `SubscriptionUsageRecord`) with
      it, or a subscriber who took a newer version's offer is reached as if they
      stayed.
      `SubscriptionNoticeRepository` gains `record`, `listOfKindSince` and
      `listUndelivered`. The persistence contract holds both; a harness gains the
      `versionRetirements` and `subscriptionUsage` members, or declares
      `gaps: ['versionRetirements', 'boundSubscriptions']`.
    - `versionSale`, `versionOnSale` and `versionOnSaleOrNext` move to
      `@saasicat/core`, where the server decides by them; `@saasicat/ui-vue`
      re-exports them unchanged.
    - `@saasicat/ui-vue`: the plan cockpit offers "Retire…" on a version no
      longer on sale, with a dialog that shows the replacement's prices, the
      dates, the subscriptions not reached and every blocker before anything is
      sent, and marks a retired version with its replacement. New:
      `useVersionRetirement`, the `versionRetirements` resource, and the catalogue
      keys `planDetail.versions.retire*`/`retired*` and `planDetail.retireDialog`.
      The tenant usage carries `retirement`.
    - `@saasicat/ui-vue-tenant`: the plan section shows a retirement beside the
      plan — when the subscription continues on which version, at what price, and
      until when it may cancel without notice — and says the last again in the
      cancellation confirmation (`SC-SUB-030`). New wording keys
      `versionRetired*` and `cancelConfirmRetirement`.

### Patch Changes

- Updated dependencies [05b9e78]
- Updated dependencies [f7839c2]
- Updated dependencies [ce7241e]
- Updated dependencies [49e93ab]
- Updated dependencies [109fcce]
- Updated dependencies [f78c15d]
- Updated dependencies [b17333a]
- Updated dependencies [fe07088]
- Updated dependencies [f905b7f]
- Updated dependencies [21ba667]
- Updated dependencies [c69e2af]
- Updated dependencies [381c516]
- Updated dependencies [60e875d]
- Updated dependencies [d556622]
- Updated dependencies [c3b87c8]
- Updated dependencies [4470181]
- Updated dependencies [edb496b]
- Updated dependencies [8a3ee1d]
- Updated dependencies [2cafe45]
- Updated dependencies [b152580]
- Updated dependencies [7063891]
- Updated dependencies [a576414]
- Updated dependencies [e444a9b]
- Updated dependencies [7cd9d27]
- Updated dependencies [34cb4d4]
- Updated dependencies [e99d6c0]
- Updated dependencies [71937ba]
- Updated dependencies [42b21ab]
- Updated dependencies [c25f062]
- Updated dependencies [5a6b34a]
- Updated dependencies [d050e42]
- Updated dependencies [536982d]
    - @saasicat/core@1.0.0-rc.24
    - @saasicat/nest@1.0.0-rc.24
    - @saasicat/spec@1.0.0-rc.24

## 1.0.0-rc.23

### Minor Changes

- a748f74: An operator can carry a changed feature vocabulary into running contracts

    A contract keeps the feature keys it was frozen with, so a key renamed, added
    or dropped in a plan version afterwards does not reach it. `<app> doctor` now
    names each contract in force whose frozen features hold a key neither the code
    nor the catalogue knows, or lack one the versions it covers grant today and no
    `replaces` declaration carries it to (`SC-ENTL-022`). It changes nothing.

    `<app> contracts refresh --all` (or `--contract <id>`) shows, per contract,
    what carrying the vocabulary over would change — features, quotas, price, tax
    rate, currency — and writes only with `--apply` (`SC-ENTL-023`). By default it
    replaces the frozen features alone and copies the lines, prices, terms and the
    parties agreed. `--full` re-freezes the contract the way a plan change does,
    which also leaves out an add-on whose cancellation is declared, and refuses
    every contract whose price, tax rate or currency would change. Either way the
    contract in force is kept, superseded, beside its successor, and the audit log
    records it. Guide: "Change the feature vocabulary".

    - `ContractRefreshService` (tenant billing, where `contractFreeze` is on) and,
      in `@saasicat/cli`, `ContractRefreshCliFlow`, `ContractsCommands`,
      `ContractsRefreshCommand` and `ContractFeaturesDoctorCheck`, which joins
      `PLATFORM_DOCTOR_CHECK_PROVIDERS` and passes where contracts are not frozen.
    - `SubscriptionContractRepository.supersede` ends a contract only while it is
      still as the caller read it — its status and its `effectiveUntil` — in one
      conditional statement, on the caller's transaction where it passes one. A
      repository of your own adds it; both shipped adapters have it, and the
      persistence contract holds it to two concurrent writers. `create` writes
      `partiesMigrated`.
    - A plan change now writes its successor and the end of the contract it
      replaces on one transaction, and refuses with `SUBSCRIPTION_CONTRACT_CHANGED`
      rather than leave two contracts in force: where the contract moved twice in
      between, or where, with none in force at its moment, a contract of the tenant
      begins after it. `SaaSiCatModule.forRoot` passes its transaction runner;
      `contractFreeze.transactionRunner` and the `SubscriptionContractModule`
      option of the same name take one where the modules are wired by hand —
      without one the two writes are separate, and that guarantee does not hold.
    - `EntitlementService.computeContractLimits` no longer reads the contract in
      force: it answers what a contract frozen now records.

- da4b3b3: An operator announces a maintenance window and locks the application for a
  deploy

    For a migration that transforms data or removes what the running version
    reads, an operator announces a window to the tenants, locks the application
    for the length of the deploy, and unlocks once the new version is healthy
    (`SC-OPS-012` to `SC-OPS-015`). Optional: `maintenance: true` in
    `SaaSiCatModule.forRoot`.

    - While the lock holds, every tenant request is refused with `503`, the code
      `MAINTENANCE`, a `Retry-After` and the announced end, by a global guard
      registered ahead of the feature guard. The administration, the status route
      `GET /public/maintenance`, routes marked `@AllowDuringMaintenance()` and a
      signed-in platform administrator pass; payment callbacks are refused and
      retried by the provider. SaaSiCat's two scheduled jobs skip their run, and
      `MaintenanceService.isLocked()` is what an application's own jobs ask.
    - The lock begins and ends only on command. The announced times are what
      tenants are told; a lock past its end says it is taking longer. Locking what
      is locked and unlocking what is not change nothing and say so.
    - `maintenance_windows` keeps one row per window, at most one open, in both
      shipped adapters (`persistence.core.maintenanceWindows`), with the Prisma
      fragment `16-maintenance-window.prisma` and the migration
      `1.0-maintenance-windows-are-kept.postgres.sql`. The persistence contract
      holds an adapter to it (`maintenanceWindows`).
    - The administration gains a **Maintenance** page, and a strip on every page
      while tenants are locked out. Locking and unlocking there need a
      confirmation and the second factor (`SC-ADM-029`, `SC-ADM-030`).
    - `@saasicat/cli` adds `maintenance status|announce|reschedule|cancel|on|off`
      — `on` returns once every process has had time to see the lock — and a
      `doctor` check that reports a lock and a lapsed announcement.
    - `@saasicat/ui-vue-tenant` adds `MaintenanceGate`: the announcement above the
      application and its sign-in page, one maintenance page while the lock holds,
      and the application again once it is lifted (`SC-UI-026`).
      `reportMaintenanceRefusal` switches it at once from an HTTP interceptor.
    - An optional `MaintenanceNotificationPort` hears of a window announced, moved
      or cancelled, so the application can mail its users.

### Patch Changes

- Updated dependencies [a748f74]
- Updated dependencies [da4b3b3]
    - @saasicat/core@1.0.0-rc.23
    - @saasicat/nest@1.0.0-rc.23
    - @saasicat/spec@1.0.0-rc.23

## 1.0.0-rc.22

### Patch Changes

- Updated dependencies [82c5ab6]
- Updated dependencies [2792605]
- Updated dependencies [3663719]
- Updated dependencies [e87c321]
- Updated dependencies [37899b2]
- Updated dependencies [8fec046]
- Updated dependencies [89ee3f4]
- Updated dependencies [123ea4d]
    - @saasicat/core@1.0.0-rc.22
    - @saasicat/nest@1.0.0-rc.22
    - @saasicat/spec@1.0.0-rc.22

## 1.0.0-rc.21

### Major Changes

- 6a83734: Read the plans when an operation asks for them, not when the application starts

    On the database path the plan catalogue was read once, at start, and every
    service kept that reading. A plan the operator published afterwards was unknown
    until the next restart: a promo code for it was refused with `PLAN_MISMATCH`, a
    plan change to it with `PLAN_NOT_IN_CATALOG`, and a contract frozen after a
    price change named the new version while recording the old one's price,
    features and quotas. `SC-PLAN-026` is the promise that replaces it.

    - Breaking: `PLAN_CATALOG_TOKEN` is gone. `PLAN_CATALOG_SETTINGS_TOKEN` carries
      the settings of `config/saas.yaml`, which are fixed while the process runs.
      `PLAN_CATALOG_SOURCE_TOKEN` carries a `PlanCatalogSource`, whose `current()`
      reads the plans and features as they stand. Read it once per operation and
      hand the value on. The token was removed rather than narrowed, because Nest
      does not type an injection: a token that kept its name and lost its plans
      would have compiled and answered every `catalog.plans ?? []` with an empty
      list.
    - Every platform service that reads plans reads them per operation: promo code
      preview, creation and redemption, the plan change preview, the contract
      freeze, the entitlement computation (for `plannedOnly`), the static
      entitlements, the public plan list and the admin manifest. `enforceLimit`
      reads before it opens its transaction, so the lock it holds on the
      subscription row does not wait for a second connection.
    - Breaking: `AdminManifestConfig` has no `planCatalogSnapshot`. The service
      fills it on every request, with a hash over what it carries, so the ETag
      moves when a plan is published. `AdminManifestService.getManifest()` and
      `rebuild()` return a `Promise`, and the service needs a `PlanCatalogModule`
      in scope — `SaaSiCatModule.forRoot` provides one globally; an
      `AdminManifestModule` wired by hand imports one beside it.
    - Breaking: `ManifestAccessPort.getManifest()` and `rebuild()` return a
      `Promise`, and `ManifestCliFlow.dump()`, `hash()`, `validate()` and `diff()`
      are asynchronous. A `manifestAccessPort` that delegates to
      `AdminManifestService` needs no change: the flow awaits it.
    - Breaking: `PlanCatalogDoctorCheck` takes a `PlanCatalogSource` and reports
      a catalogue that cannot be read as an error.
    - Plans and features that share a `sortOrder` are ordered by their key. The
      catalogue is read for every operation now, and a tie the database breaks
      differently from one read to the next would reorder the plans between a
      preview and the change it describes. Where two of yours share a value, the
      order you see may change once.
    - Breaking: a contract records the plan version its subscription is bound to.
      The freeze priced the plan line from the version on sale, so a tenant on v1
      who booked an add-on after v2 was published got a contract at v2's price
      with v1's entitlements (`SC-SUB-012`). `ContractFreezeSourcePort` replaces
      `findLivePlanVersionId(planId)` with `findBoundPlanVersion(tenantId)`, and
      the freeze refuses a plan the subscription is not bound to before it closes
      the contract in force. That relies on the write binding `planVersionId` on a
      plan change: `TenantSubscriptionWritePort.bindsPlanVersion` says whether it
      does, and a freeze beside a write that says `false` stops the start.
    - Breaking: `@saasicat/adapter-prisma` binds the plan version on a plan change
      by default — `tenantSubscription.synchronizePlanVersion` defaults to `true`,
      as the Drizzle adapter has always behaved, and `false` opts out. A
      subscription's `planVersionId` then follows the plan it was changed to, so
      an upgraded tenant's entitlements come from the version they bought rather
      than the one they left. The default needs a schema that carries it: a
      `planVersionId` column on the subscription model, the plan-version model,
      and a live version for every plan a tenant can change to. The adapter checks
      the model when it is constructed, so a schema without one stops the start,
      and a plan change that cannot write the column says which option to set.
      `false` opts out, but then a contract freeze refuses to start beside it — an
      installation whose schema cannot bind the version cannot freeze contracts.
      The persistence contract holds each adapter's `bindsPlanVersion` to what
      both of its plan-changing writes do.
    - `EntitlementService.computeLimits` takes an optional catalogue. With it, the
      answer is computed from that reading and kept out of the cache both ways;
      the freeze passes its reading. A tenant's cached entitlements may otherwise
      be up to a minute old, which is the one lag `SC-PLAN-026` allows.
    - `listPriceNet(plan, cycle)` states the list-price rule `getPlanPriceNet`
      applies, for a plan already in hand. A price a version row does not carry —
      a nullable column in an installation's own schema — reads as no price rather
      than `NaN`.
    - The promo preview reads the catalogue only once the code itself has passed,
      so trying codes that do not exist costs no read of the plan tables.
    - `settingsSubtreeOf` accepts `PlanCatalogSettings` as well as a whole
      catalogue.
    - `givenPlanCatalogSource(catalog)` builds a source over a fixed catalogue, for
      a test that constructs a service by hand. `forRootWithCatalog` uses it.

    What it costs: one read of the three catalogue tables for each operation that
    needs plans. The start still reads once, so a sink that cannot read stops the
    boot rather than the first customer. The catalogue is now read inside tenant
    requests: a row-level security policy on `plans`, `plan_versions` or
    `feature_catalog_entries` — none ships — would shrink it there.

    `docs/guides/upgrade-to-1.0.md` has the migration, with a before and after.

### Patch Changes

- Updated dependencies [07c30c6]
- Updated dependencies [877faa4]
- Updated dependencies [4264bfd]
- Updated dependencies [6a83734]
- Updated dependencies [d64bf82]
- Updated dependencies [abbd6ec]
    - @saasicat/nest@1.0.0-rc.21
    - @saasicat/core@1.0.0-rc.21
    - @saasicat/spec@1.0.0-rc.21

## 1.0.0-rc.20

### Patch Changes

- f82dcd0: `saasicat schema check` no longer makes an optional fragment compulsory

    A relation field whose type names a model the consumer did not adopt was
    reported as a missing field — `Subscriber.paymentMethods` pointing at
    `SubscriberPaymentMethod`, in the same run that listed `SubscriberPaymentMethod`
    under "Not adopted — not an error". Prisma cannot express a relation to a model
    that is not there, so the only way to satisfy the missing field was to adopt the
    fragment the run called optional. `Subscriber.contracts` from
    `08-subscription-contract.prisma` had it too.

    A spec field whose type is a **model** the consumer does not have now belongs to
    that decision and is not drift. Models only, because the argument is Prisma's:
    it is Prisma that refuses to load the schema. An enum field is satisfied by
    copying the enum, so a model adopted without an enum one of its fields names is a
    fragment taken halfway — still drift, still reported.

    The exemption is bounded by what the fragments declare: a field naming something
    the consumer owns and has not written is still reported, and the field is
    required again the moment its model is adopted, which is also when Prisma starts
    requiring it. `schema check --fragments=…` behaves the same way, against every
    model the fragments ship rather than only the selected ones.

    Adopting every fragment except `14-payments.prisma` reports three models as not
    adopted and exits 0.
    - @saasicat/spec@1.0.0-rc.20
    - @saasicat/core@1.0.0-rc.20
    - @saasicat/nest@1.0.0-rc.20

## 1.0.0-rc.19

### Major Changes

- 99cbb89: An operator corrects its own details, and the running contracts follow

    `config/saas.yaml#issuer` names the legal entity on the operator's side of every
    contract, and a contract copies it the day it is concluded. Its address and
    contact details move freely and take effect at the next start, for contracts
    already running too. Its `legalName`, `vatId` and `taxNumber` are the party a
    contract names, so a start that finds one of them different from the one the
    installation recorded refuses — unless the file declares the change a correction
    of that same legal entity.

    - `issuer.correctionOf` is new: it names, for each identity field that moves, the
      value the installation recorded before it — `null` where it recorded none,
      which is how a tax number assigned later is declared — plus a `reason`. It
      carries no date of its own: the settings record dates the start that applied
      it. It is needed only for the start that carries the change, and a later deploy
      may drop it; left in, it changes nothing and does not cover the next change.
    - Taking the `issuer` block away once an identity is recorded is refused the same
      way, and it is the one shape a declaration cannot rescue: `correctionOf` lives
      inside the block. That refusal prints the issuer as the installation recorded
      it, address included, to write back.
    - The refusal names the contracts still running and what each was concluded
      under, and prints the declaration to paste. It applies whichever way the
      identity moves, so during a rolling deploy an old replica restarting on the
      previous file is refused too: two replicas concluding contracts under two
      different legal entities is what this prevents. Moving a contract to another
      legal entity is a transfer, not an edit of a setting.
    - `<app> doctor` gains `platform.issuer-identity`, which asks the same question
      without acting on it, and says what changing the identity would cost while
      nothing has moved.
    - **`SubscriptionContractRepository` gains `listRunningIssuers(limit, asOf?)`**:
      how many contracts are concluded and not yet over, and the first `limit` of
      them, oldest first, each with the legal name on its issuer copy or `null` where
      it names none. Running means `active` or `scheduled` and not ended at `asOf`;
      status alone would not do, because an ordinary cancellation writes only
      `effectiveUntil`. Both shipped adapters implement it and the persistence
      contract covers it; an implementation of your own adds it.
    - `issuer.legalName`, `issuer.vatId`, `issuer.taxNumber` and
      `issuer.correctionOf.reason` are compared with the surrounding whitespace taken
      off, and the schema now refuses a value that is only whitespace: `vatId: "   "`
      validated before and now fails at schema validation. Both sides are settled the
      same way, so a stray space cannot make a value differ from itself — and a
      contract's issuer copy stores the address settled like the identity beside it,
      so party rows written from the next start carry trimmed values.
    - **The boot checks read platform-wide through `RlsBypassPort`.** They always
      should have: without the frame, an installation with a policy on
      `subscription_contracts` was told "No contract is running." where hundreds do,
      and — the one that matters — `StoredPaymentReferencesCheck` read
      `subscriber_payment_methods` as empty and **passed**, so a start went ahead with
      payment methods held at an account the file no longer names. That check now
      sees those rows and refuses such a start at the first restart after this
      upgrade, on an installation where neither the file nor the database changed:
      list the account again with its gateway bound, until its subscribers have a
      payment method at another one. The port's contract says so too — it is now
      called outside a request pipeline, so an implementation that reaches for a
      request-scoped connection fails at start rather than where it is called.
    - **`SUBSCRIBER_IDENTITY_FIELDS` is now `LEGAL_IDENTITY_FIELDS`, and
      `SubscriberIdentityField` is `LegalIdentityField`** — the same three fields,
      named for what they are: both parties to a contract have a legal identity, and
      the issuer is not a subscriber.
    - `IssuerIdentityInspector` and `IssuerIdentityCheck` are exported from
      `@saasicat/nest` and `@saasicat/nest/platform` and registered for every
      configuration. The inspector answers the question and acts on nothing —
      `inspect()` is what `<app> doctor` and a health endpoint of your own call; the
      check is the module hook that turns a refusing answer into a boot that does not
      happen. A CLI that mounts the platform is refused by that hook like any other
      start, so `doctor` reports the state a start would accept rather than printing
      a refusal.

    One consequence to know before it bites: every start records what it applied, and
    a CLI process is a start. Booting your application against the production
    database with a _newer_ `config/saas.yaml` applies that file to the record, a
    declared correction included — and the replicas still on the previous file are
    then the undeclared change, refused at the next restart. Run one-off commands
    with the file the installation is running.

    Three limits, stated rather than left to be found. The comparison needs the
    `core.appliedSettings` port, which both shipped persistence bundles provide;
    without it the boot log says once that the issuer is compared with nothing. A
    contract whose party copy the subscriber migration made names no issuer at all —
    those neither block a change nor are blocked by one, and are confirmed against
    the contract before they are invoiced. And "a later deploy may drop the
    declaration" holds once the start that carried it has recorded it: that write is
    best-effort, so check `GET /admin/settings` before dropping the block.

### Patch Changes

- Updated dependencies [99cbb89]
    - @saasicat/core@1.0.0-rc.19
    - @saasicat/nest@1.0.0-rc.19
    - @saasicat/spec@1.0.0-rc.19

## 1.0.0-rc.18

### Patch Changes

- @saasicat/spec@1.0.0-rc.18
- @saasicat/core@1.0.0-rc.18
- @saasicat/nest@1.0.0-rc.18

## 1.0.0-rc.17

### Patch Changes

- Updated dependencies [79ec7c4]
    - @saasicat/core@1.0.0-rc.17
    - @saasicat/nest@1.0.0-rc.17
    - @saasicat/spec@1.0.0-rc.17

## 1.0.0-rc.16

### Major Changes

- 6009a93: Conclude every contract with its subscriber, and copy both parties onto it

    A tenant holds the application's data; the subscriber is the party a contract
    is concluded with: a customer number and the master data a contract names.
    Every contract names its subscriber and copies the subscriber and the issuer
    from `config/saas.yaml` when it is concluded, and a later change to either
    leaves the copy alone. A contract belongs to its subscriber, and its `tenantId`
    is kept as a trace without a relation to the tenant.

    - New `Subscriber`, `SubscriberTenant` and `SubscriberCorrection` fragments,
      and `subscriberId`, `subscriberSnapshot`, `issuerSnapshot` and
      `partiesMigrated` on `SubscriptionContract`. Remove the relation from
      `SubscriptionContract` to your `Tenant` model: `saasicat schema check` fails
      while it cascades.
    - Run `sql/1.0-a-contract-names-its-subscriber.postgres.sql` before `db push`.
      It gives every tenant with a subscription or a contract a subscriber named
      from your tenant table's `name`, attaches its contracts with copies marked
      `partiesMigrated`, and makes the link required; it stops, naming the tenants,
      where it cannot name one or row-level security hides their rows. Once the
      link is required, a later run by a role that owns the tables does nothing,
      under row-level security too.
    - `SubscriberService` in the new `@saasicat/nest/subscriber` entry creates the
      subscriber where your application creates a tenant, on the same transaction,
      with only the legal name required. Customer numbers count from 10001 behind
      `subscribers.customerNumberPrefix`. Contact details change at any time; the
      legal name and tax identifiers change only as a declared correction of the
      same legal entity, recorded with the values replaced, the reason and who made
      it.
    - `SubscriptionContractService.create`, `replaceActiveContract`, the contract
      freeze and `CheckoutOfferService.conclude` refuse a tenant without a
      subscriber with `SUBSCRIBER_REQUIRED`, and so do a plan change and booking an
      add-on where contracts are frozen, before anything is written. `conclude`
      takes `subscriber` to create a sign-up's subscriber on its transaction, and
      `FinalActivationResult` carries `subscriberId`.
    - `SubscriptionContractModule`, the `conclusion` of `CheckoutOfferModule` and
      `tenantBilling.contractFreeze` require `subscriberRepository`; both shipped
      persistence bundles supply it. `SubscriberService` reads the plan catalogue,
      so `SubscriptionContractModule` wired by hand needs `PlanCatalogModule` in
      scope, as `SaaSiCatModule` provides it.
    - `ContractFreezePort` gains `assertPartyFor(tenantId)`; an implementation of
      your own adds it.
    - `config/saas.yaml` takes an optional `issuer`. A database catalogue now
      carries every settings block of the file, this one included.
    - `persistenceAdapterContract` checks the subscriber port under the new gap
      `subscribers`, and the contract scenarios need the seed writer
      `createSubscriber`.

### Patch Changes

- Updated dependencies [6009a93]
    - @saasicat/core@1.0.0-rc.16
    - @saasicat/nest@1.0.0-rc.16
    - @saasicat/spec@1.0.0-rc.16

## 1.0.0-rc.15

### Patch Changes

- Updated dependencies [b328b35]
    - @saasicat/core@1.0.0-rc.15
    - @saasicat/nest@1.0.0-rc.15
    - @saasicat/spec@1.0.0-rc.15

## 1.0.0-rc.14

### Patch Changes

- Updated dependencies [a87cc4e]
- Updated dependencies [bf2728c]
- Updated dependencies [cd89334]
- Updated dependencies [a87cc4e]
    - @saasicat/core@1.0.0-rc.14
    - @saasicat/nest@1.0.0-rc.14
    - @saasicat/spec@1.0.0-rc.14

## 1.0.0-rc.13

### Patch Changes

- Updated dependencies [f582840]
    - @saasicat/core@1.0.0-rc.13
    - @saasicat/nest@1.0.0-rc.13
    - @saasicat/spec@1.0.0-rc.13

## 1.0.0-rc.12

### Patch Changes

- Updated dependencies [d8721ab]
- Updated dependencies [d8721ab]
    - @saasicat/nest@1.0.0-rc.12
    - @saasicat/spec@1.0.0-rc.12
    - @saasicat/core@1.0.0-rc.12

## 1.0.0-rc.11

### Patch Changes

- Updated dependencies [6da5d86]
    - @saasicat/nest@1.0.0-rc.11
    - @saasicat/spec@1.0.0-rc.11
    - @saasicat/core@1.0.0-rc.11

## 1.0.0-rc.10

### Minor Changes

- a512a48: `dbCatalog` names the file; it no longer takes the settings as values

    On the database path — plans and features from the read sink, managed in the
    SuperAdmin UI — `dbCatalog` used to take `app`, `currency`, `vatRate`,
    `tenantBilling`, `marketing` and `notifications` as values. Every application
    forwarded them from the `config/saas.yaml` it had loaded anyway, so "the file
    defines, nothing else does" held by agreement: nothing stopped one from typing a
    notice period straight into the block, and the record of the applied settings
    had no file to name on this path.

    `dbCatalog` takes the path of that file now, and the platform reads it:

    ```ts
    // before
    dbCatalog: {
        app: SAAS_CONFIG.app,
        currency: SAAS_CONFIG.currency,
        vatRate: SAAS_CONFIG.vatRate,
        tenantBilling: SAAS_CONFIG.tenantBilling,
        marketing: SAAS_CONFIG.marketing,
    },
    // after
    dbCatalog: { path: 'config/saas.yaml' },
    ```

    - The settings come from the file, the plans and the features from the sink. A
      `plans:` block still in the file — the seed for `saasicat catalog import` —
      is not read on this path.
    - `${NAME}` references resolve from `process.env` unless `dbCatalog` passes an
      `env` of its own, as `loadPlanCatalogFromFile` does.
    - The record of the applied settings names the file on both paths now; the
      sentence saying the values came in as code is left for an object handed to
      `planCatalog`.
    - **A `dbCatalog` that still carries the values refuses the boot**
      (`catalog.db-catalog-names-the-file`), naming what the option takes, rather
      than being read: the values it carries are the ones an operator believes are
      running. A path with a value left beside it is refused the same way, and the
      refusal names the value.
    - A file the platform cannot read is a boot finding like any other
      (`catalog.db-catalog-file-loads`), reported beside whatever else is wrong
      rather than ending the boot ahead of it. The message names the option, the
      path as written, and that a relative one is resolved against the directory
      the process was started in — none of which the loader's own error can say
      when the platform is the caller.
    - `saasicat codemod v1` names every such block with its file and line. It does
      not rewrite it: which file the values were forwarded from is a variable in
      another module more often than a literal, and a guess would be wrong
      quietly.

    `PlanCatalogModule.forRoot()` is unchanged for applications that wire the
    low-level modules themselves.

### Patch Changes

- Updated dependencies [7c7b06c]
- Updated dependencies [d4b294e]
- Updated dependencies [e95b629]
- Updated dependencies [5936288]
- Updated dependencies [6d9a238]
- Updated dependencies [c351b6b]
- Updated dependencies [ed7cee4]
- Updated dependencies [a512a48]
- Updated dependencies [3a700a4]
    - @saasicat/spec@1.0.0-rc.10
    - @saasicat/core@1.0.0-rc.10
    - @saasicat/nest@1.0.0-rc.10

## 1.0.0-rc.9

### Minor Changes

- 16a8542: The notice period and the self-service plan blocks move into `config/saas.yaml`

    Changing a cancellation notice period meant editing `main.ts` and redeploying.
    Changing the VAT rate meant editing a YAML file. Two settings of the same kind,
    two homes, and nobody had decided which home is for what.

    `config/saas.yaml` gains a required `tenantBilling:` section, and
    `TenantBillingModule.forRoot()` **loses** `cancellationNoticeDays` and
    `selfServiceBlockedPlans`. They are removed rather than deprecated: a fallback
    would be a second place the value can come from, which is the thing this change
    exists to end — an operator reading the file has to be reading the value that is
    running, with no "unless somebody passed it in code" attached.

    ```yaml
    # config/saas.yaml
    tenantBilling:
        cancellationNoticeDays:
            monthly: 30
            yearly: 30
        selfServiceBlockedPlans:
            asTarget: [ENTERPRISE]
            asSource: []
    ```

    **Every existing `config/saas.yaml` stops loading until the block is added.**
    The loader names the field it is missing — `tenantBilling.cancellationNoticeDays`
    — rather than the schema path Ajv reports, because that message is the first
    thing every installation meets on upgrade.

    **Both members of each setting are required, and neither has a default.** A
    silent `0` is a commercial decision too, just an invisible one, and so is a
    missing `asTarget`, which would quietly say that self-service reaches every
    plan. Write `0` and `[]` where that is what you mean: spelled out they are a
    decision rather than an omission.

    **Still passing either option refuses the boot**, with a sentence naming the
    file. Silently ignoring it is the one outcome worth preventing loudly — the
    value an operator set is the one they believe is running, so the application
    would not fail, it would work differently until a customer's cancellation landed
    a period late. The check stays for one minor release. An explicit `undefined`
    is not a passed value and is accepted, so an application that builds its options
    with a spread is not refused for a value it never set.

    On the database-hydration path the settings are not in the database and never
    will be, so `dbCatalog` forwards them from the same file it already forwards
    `currency` from: `tenantBilling: SAAS_CONFIG.tenantBilling`.

    `saasicat init` writes the block with defaults and prints what it wrote, the
    values and the path — read off the document it generated rather than a list
    beside the template.

    `saasicat codemod v1` gains a step that names every place a moved option is
    still passed, with its file and line. It does **not** remove them: the value is
    a term somebody agreed, and deleting it from the code without writing it into
    the file would leave the installation running on whatever the file happens to
    say. The boot refusal is what makes reporting safe rather than lax.

    `CancellationNoticePeriods` and `SelfServiceBlockedPlans` now come from
    `@saasicat/core` and their members are required. `noticeDaysFor` takes the
    object rather than `object | undefined` and no longer falls back to zero: the
    rule moved from "infer zero when reading" to "refuse when loading".

### Patch Changes

- Updated dependencies [16a8542]
    - @saasicat/spec@1.0.0-rc.9
    - @saasicat/core@1.0.0-rc.9
    - @saasicat/nest@1.0.0-rc.9

## 1.0.0-rc.8

### Patch Changes

- Updated dependencies [1e9b842]
- Updated dependencies [a3a298e]
    - @saasicat/core@1.0.0-rc.8
    - @saasicat/nest@1.0.0-rc.8
    - @saasicat/spec@1.0.0-rc.8

## 1.0.0-rc.7

### Major Changes

- 89eed2b: **`projectKey` leaves the data model.** One installation serves one application,
  so a plan key, a bundle key, a feature key and a quota key are unique for the
  whole installation — and nothing carries a project above them any more.

    The column never had a second value to hold. `config/saas.yaml` named one
    project, the module resolved it once at boot, and there was no per-request
    switch; `subscriptions.tenantId` is unique installation-wide, so a customer of
    two applications in one database could not exist. What it did do was contradict
    the schema beside it: `plan_versions.planId` holds the plan **key** and no
    project, so two plans sharing a key shared one version lineage, and
    `plan_versions_draft_per_plan` then stopped the second one from opening a draft
    at all.

    **Ten tables lose the column** — `plans`, `bundles`,
    `capability_/feature_/quota_catalog_entries`, `marketing_projections`,
    `marketing_settings`, `promotions`, `checkout_offers`,
    `subscription_contracts` — and every `(projectKey, <key>)` unique index becomes
    `(<key>)`. `marketing_settings` becomes a singleton, capped by a constant
    primary key rather than by its project.

    **Run one SQL file against an existing database:**

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-remove-project-key.postgres.sql
    ```

    It starts with a guard. Where the catalogue holds rows under more than one
    project key — in one table or spread across several — it stops and names which
    table held which, rather than merging rows that would then collide on the new
    unique index. It is a one-way door, and safe to run again: a table whose column
    has already gone is skipped.

    Each table's changes are made only where that table exists, so an app that
    adopted a subset of the Prisma fragments migrates what it has. The file also
    adds a `CHECK` keeping `marketing_settings` to one row — that was a convention
    resting on a column default, and a default does not apply to a caller that
    supplies the value.

    If your dev setup uses `prisma db push`, run the file **before** it. `db push`
    refuses to drop a column that still holds data, and adding `--accept-data-loss`
    would arm every future change to discard data unasked.

    The codemod reads your `schema.prisma` as well and reports what it finds there:
    a schema you copied the platform's models into still declares the columns, and
    a client generated from it would query them.

    **For your code**, `saasicat codemod v1` gained a third pass —
    `v1-project-key`. It removes the `?projectKey=` query part from a `/catalog/`
    URL and the key from `config/saas.yaml`, and it _reports_ every object member
    by file and line rather than removing it: in TypeScript an object literal and a
    type literal are the same tokens, so a scan that rewrote members would sometimes
    delete one of your own declarations. The upgrade guide's table says what each
    reported shape becomes.

    **What changes at the surface:**

    - `app.name` is **required** in `config/saas.yaml`; it is the one place the
      application names itself, and what the manifest and login page display.
      `dbCatalog` takes `{ app, currency, vatRate }`.
    - `SuperAdminEndpoints`, every catalogue composable and every admin resource
      drop the field; the catalogue endpoints no longer read `?projectKey=`.
    - `PlanRow`, `BundleRow`, `PromotionRow`, the catalog-entry rows,
      `MarketingProjectionRow`, `MarketingSettingsRow`, `CheckoutOfferRow`,
      `SubscriptionContractRecord` and their create/filter DTOs lose it;
      `findByKey`, `retireMissing`, `findFeature`/`findQuota`, the review, i18n and
      base setters, `countActiveByPlanKey` and `loadSnapshot` lose their first
      argument. `PromotionFilter` and `unambiguousPlanKeys` are gone.
    - Four error messages drop the phrase — `Plan 'STANDARD' already exists` — and
      the `params` entry with it. Nothing read that parameter.
    - `saasicat init --project-key` and `pnpm create saasicat-admin --project-key`
      are `--app-key`: the slug of the application, which is what they always were.

    **Three new guards, because a removal leaves no trace.** The persistence
    contract now proves a key is taken once for the installation, and that retiring
    a plan does not free it — a rule `adapter-drizzle` did not follow, and now does.
    `tests/a-key-belongs-to-the-installation.test.js` fails on the identifier coming
    back anywhere in the repository. And the migration refuses ambiguous data rather
    than merging it.

    Migration guide: [`docs/guides/upgrade-to-1.0.md`](https://github.com/uelker70/saasicat/blob/main/docs/guides/upgrade-to-1.0.md).

### Patch Changes

- Updated dependencies [2754055]
- Updated dependencies [d492281]
- Updated dependencies [89eed2b]
- Updated dependencies [9e42ff1]
- Updated dependencies [9b5ca2f]
    - @saasicat/nest@1.0.0-rc.7
    - @saasicat/spec@1.0.0-rc.7
    - @saasicat/core@1.0.0-rc.7

## 1.0.0-rc.6

### Patch Changes

- Updated dependencies [a56af36]
    - @saasicat/core@1.0.0-rc.6
    - @saasicat/nest@1.0.0-rc.6
    - @saasicat/spec@1.0.0-rc.6

## 1.0.0-rc.5

### Patch Changes

- @saasicat/spec@1.0.0-rc.5
- @saasicat/core@1.0.0-rc.5
- @saasicat/nest@1.0.0-rc.5

## 1.0.0-rc.4

### Patch Changes

- ed230d3: The README's CLI module example wired `PlanCatalogModule.forRoot({ path })`, an
  option the module has not taken since the catalogue moved into the database. It
  now shows the four options it actually requires, with the Prisma read sink.
- ed230d3: The handbook is gone, and its twelve chapters are documents you can enter
  directly: guides for a task, reference for a name, explanation for a why.
  [`docs/README.md`](https://github.com/uelker70/saasicat/blob/main/docs/README.md)
  is the map.

    If you linked to a numbered section — `handbook.md#87-ui-language-i18n` and its
    kin — the sections carry names now. The comments in the scaffolded files and in
    `examples/notesapp` point at the new documents, and the numbered references they
    used to carry are gone: a number was exactly what broke every time a section was
    inserted.

    Two contradictions the split removed, both of which sent readers the wrong way:
    the architecture chapter presented seven individual `forRoot` calls as the way to
    wire the backend while the quickstart used `SaaSiCatModule.forRoot`, and the
    sub-entry rule said "never import the root" while the platform composition is
    exported from there deliberately.

- ed230d3: Every package README now answers the same three questions in the same order:
  what this is, what this is **not**, and where to go next.

    The middle one is the addition. `@saasicat/core` is not a types-only package,
    `@saasicat/spec` does not run your migrations, `@saasicat/cli` has no binary of
    its own for the flows it ships, and `@saasicat/ui-vue-tenant` renders in your
    application rather than in the admin — each of those was a question rather than
    a sentence.

    `@saasicat/nest` and `@saasicat/ui-vue` list all twelve and thirteen of their
    entry points with what is in each and when to take it; the previous tables
    covered one and four. A repository test checks those tables against the export
    map in both directions.

- ed230d3: `schema apply`'s own header comment said it does not carry enums. It has since
  `1.0.0-rc.2`, and the sentence sent readers looking for a step that no longer
  exists.
- Updated dependencies [ed230d3]
- Updated dependencies [ed230d3]
- Updated dependencies [09fa5f1]
- Updated dependencies [ed230d3]
- Updated dependencies [ed230d3]
    - @saasicat/nest@1.0.0-rc.4
    - @saasicat/spec@1.0.0-rc.4
    - @saasicat/core@1.0.0-rc.4

## 1.0.0-rc.3

### Patch Changes

- @saasicat/spec@1.0.0-rc.3
- @saasicat/core@1.0.0-rc.3
- @saasicat/nest@1.0.0-rc.3

## 1.0.0-rc.2

### Patch Changes

- 3ebc363: **`saasicat schema apply` now appends the enums a fragment declares, above the models that use
  them.** It used to copy models only, so a fresh schema ended up with `Subscription.billingCycle`
  and no `BillingCycle` — twenty Prisma validation errors at quickstart step 3 for anyone who had
  not pasted the enums in by hand. An enum the schema already declares is left untouched, as models
  are. Found by installing the 1.0 candidate from npm into an empty project; the example app had
  carried the enums since before the command existed, so nothing in the repository saw the gap.

    **Every package with an exports map now exports `./package.json`.** Seven did not, and a bundler
    plugin, `vue-tsc` or pnpm reading the manifest got `ERR_PACKAGE_PATH_NOT_EXPORTED`.
    **`saasicat init` names two more things the generated wiring needs.** The `forRoot` block now
    carries `imports: [YourPrismaModule, YourAuthModule]` the way it carries `YourAuthGuard` — it does
    not compile until you name them — because `prismaPersistence({ client: PrismaService })` is
    resolved inside the platform module, which sees only what that list holds or what is `@Global`.
    Left out, the generated app compiled and stopped on its first boot with "Nest can't resolve
    dependencies of … (PrismaService)". And `init` now refuses a `tsconfig.json` whose
    `moduleResolution` is `node`: the files it writes import subpath exports, which only `node16`,
    `nodenext` or `bundler` resolve. The quickstart says so too.

    **`create-saasicat-admin` scaffolds an app that type-checks.** Its `platform-loaders.ts` still
    passed `getAuthToken` to `createPlatformLoaders`, an option the 1.0 line no longer has, so every
    fresh admin failed `vue-tsc` on its first run. The scaffolder's tests now type-check a scaffolded
    app against the `@saasicat/ui-vue` it was scaffolded for.

- Updated dependencies [3ebc363]
    - @saasicat/nest@1.0.0-rc.2
    - @saasicat/spec@1.0.0-rc.2
    - @saasicat/core@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- Updated dependencies [8aced6f]
    - @saasicat/core@1.0.0-rc.1
    - @saasicat/spec@1.0.0-rc.1
    - @saasicat/nest@1.0.0-rc.1

## 1.0.0-rc.0

### Major Changes

- 9449492: **One name for everything — and a codemod that applies it.** Phase 5 of the 1.0 cut.

    `npx @saasicat/cli@latest codemod v1 --dir=.` does the surface cut from the previous
    candidates and everything below in one run. `docs/migrating-to-1.0.md` is the written
    form, with before/after for each change.

    **`SaasPlatformModule` is gone; `SaaSiCatModule` is the class**, not an alias of it.
    The thirteen `SaasPlatform*` option types are `SaaSiCat*` — `SaaSiCatModuleOptions`,
    `SaaSiCatAdapters`, `SaaSiCatCatalogOptions` and so on. `createSaasPlatformTestModule`
    is `createSaaSiCatTestModule`; `SaasicatPersistenceAdapter` and its six slice types are
    `SaaSiCatPersistenceAdapter` and `SaaSiCatPersistence*`. There is one spelling of the
    product name left: `SaaSiCat` in types and prose, `saasicat` in packages and files,
    `SAASICAT_` in constants.

    **Every registry key is `saasicat/<package>/<Name>`.** Four prefixes —
    `saas-platform/`, `saas-platform-nest/`, `saas-platform-cli/`, and `@saasicat/ui-vue/` for
    the Vue injection keys — became one. This matters only if your code calls `Symbol.for`
    with one of those strings itself; the exported token constants are unchanged in name and
    resolve as before. The keys will not be renamed again: the rule in `CONTRIBUTING.md` says
    why, and a repository test refuses any other prefix.

    **`FEATURE_UI_REGISTRY_TOKEN` has two names now**, because it meant two registries:
    `BILLING_FEATURE_UI_REGISTRY_TOKEN` from `@saasicat/nest/billing` and
    `CATALOG_FEATURE_UI_REGISTRY_TOKEN` from `@saasicat/nest/catalog`. The codemod picks by
    the entry you imported from and reports an import it cannot decide.

    **`@saasicat/ui-vue/testing-e2e/*` is `@saasicat/ui-vue/testing/*`** — the Playwright
    helper consumers run their admin pages through. Nothing else about it changed.

    Inside the repository, for anyone who reads it: the package directories are the package
    names (`packages/nest`, not `packages/saas-platform-nest`), Nest files follow
    `<area>/<name>.module.ts`, adapter files end in `.repository.ts` or `.adapter.ts`, and test
    directories are `tests/{integration,component,e2e}`. None of that reaches a consumer's
    imports.

### Minor Changes

- 9449492: **Every standard page reads its own data.** Twelve pages took sixty-one callback
  props between them — `loadTenants`, `submitCreate`, `reviewFeature`,
  `classifyDiff` — and every consumer app wrote them all again. They now ask the
  platform's resource registry by name. Function props in pages: **64 → 2**, and
  `tests/pages-take-no-callbacks.test.js` now holds that number: it resolves each
  prop's type through the compiler, so a callback reached through a type alias
  fails the build the same way an inline one does.

    An app that mounted a standard page with the standard wiring can delete that
    wiring. An app that needs one call diverted passes `:resources` to that page,
    or `resourceOverrides` to `createSuperAdminApp()`, and keeps the rest — the
    property
    a prop-based page cannot offer, because its props are all or nothing.

    The example's glue shows the size of it: `AdminBundlesPage` went from 145 lines
    to 16, `AdminDiscoveryPage` from 72 to 16.

    The two remaining function props are on `AdminManifestErrorPage`, deliberately:
    that page renders when the manifest failed to load, so pointing it at the
    registry would point it at the thing whose absence put it on screen. Each says
    so in its own JSDoc, which is what the guard reads — an exception is declared
    where the prop is, not collected in a list somewhere else.

    **`DashboardPage` joins them.** It kept `loadManifest`, `http` and `formatKpi`
    after the other twelve moved. The manifest comes from the shell's guard, the
    client from the registry, and the third is now a resource:

    ```diff
    -<DashboardPage :manifest="m" :load-manifest="load" :http="client"
    -                :format-kpi="myFormat" :distributions="rows" />
    +<DashboardPage :options="{ distributions: rows }" />
    ```

    An app whose KPI endpoints answer in a shape the default reader does not
    recognise overrides `dashboard.kpi` once, instead of threading a formatter to
    the one page that took it. `subtitle`, `distributions`, `shortcuts` and
    `shortcutDescriptions` moved into `options`.

    **Pages no longer take `adminEndpoint`, `projectKey`, `http` or
    `getAuthToken`.** They come from the shell, which already knew them.
    `BundlesPage` in particular
    took a `projectKey` prop while its resources read a different one from the
    context — two answers to one question.

    **Four resources are new**, and none of them invents an endpoint. The platform
    ships pages for pilots, SMTP providers and the send log but serves no route for
    any of them: those belong to your backend. The descriptors record the paths
    every consumer already calls, so the pages need no callbacks and you override
    an operation instead of supplying one.

    **Fixed: five defects the route split left behind.** The plan editor and the
    review became child routes, and the page that hosts them kept state and
    operations written for the modes they used to be:

    - Publishing from the review wrote nothing. The operation read the page's copy
      of the draft, which only a _save_ had ever written, so a publish before a save
      returned at its first guard while the step cleared the form and navigated
      away. `publishDraft` now takes the draft — and the checklist's force flags,
      which were dropped on the way out.
    - A rejected save looked exactly like a successful one: the error was recorded,
      but the step had already cleared the form and left. `saveDraft` and
      `publishDraft` answer `boolean`; a step leaves only on `true`.
    - The plans page drew its own hero and body underneath the step, putting two
      complete plan views on one screen. It reads the route now.
    - `PromoCodeDetailPage` read `route.params.id` while its route declares
      `promo-codes/:code`, so every navigation asked for `/promo-codes/` — the list.
    - `UsersPage`'s one-time-password dialog sat in a row slot and opened once per
      rendered user, stacking overlays and focus traps.

    **Fixed: three defaults that grouping the props into `options` dropped.**
    `withDefaults` carried them; `props.options?.x` reads `undefined` as "off", and
    an optional boolean makes that a legal value rather than a type error. Every app
    that had never named the option lost the surface:

    | Page               | Option           | What went missing                |
    | ------------------ | ---------------- | -------------------------------- |
    | `TenantsPage`      | `showPlanColumn` | the plan column                  |
    | `TenantDetailPage` | `showUsers`      | the users section                |
    | `PromoCodesPage`   | `statusOptions`  | the status filter's four choices |

    **Fixed: the status pill had lost its shape.** Promoting `StatusPill` onto the
    roster moved its tones into the theme and left the base rule behind, so
    `.sa-pill` had no radius, no padding and no weight — every status marker in the
    admin rendered as plain body text while its colours stayed correct. Its vertical
    padding now sits on the spacing scale (2px, from 3px) and its radius has a token
    of its own, so a pill is one pixel shorter than it was in 0.27.

    **Fixed: two standard pages crashed while mounting in an assembled app.**
    `PromoCodeDetailPage` threw on a code that does not exist — its title read
    `data?.promo.code`, and a response without a `promo` is still truthy — and
    `EmailHistoryPage` handed its table `rows=undefined` when the body was not the
    paginated envelope. Both render their empty state now.

    **Fixed: the shell header overflowed on a phone.** Eleven pixels, and the same
    eleven at 320px, 390px and 600px: Quasar pads the toolbar title 12px per side
    and padding does not shrink, so the title was already down to nothing while
    those 24px pushed a `position: fixed` row past its box. The locale and theme
    switchers also drop their labels one breakpoint earlier — at the `sm` lower edge
    the badge, both labels and the identity block all came back at once.

    **Fixed: `auditResource` sent parameters the endpoint ignores.** It spoke
    `AuditQuery` (`actorTag`, `from`, `to`, paginated) at `GET /admin/audit`, which
    accepts `actor`, `action`, `entity`, `since`, `limit` and answers with a bare
    array. Filtering the audit list by actor would have returned an unfiltered list
    that looked filtered. `AuditListFilter` is now `AdminAuditListFilter`, and
    `useResourceList('audit')` no longer compiles — call
    `useResource('audit').list(filter)`.

    **A fully redeemed promo code no longer renders red.** Both copies of the page's
    status-to-colour function fell through to `negative` for `EXHAUSTED`, so the
    campaign that worked best looked like a fault.

    ***

    **The plan editor and review are their own routes.**
    `/admin/plans/version/edit` and `/admin/plans/version/review` — deep-linkable,
    and children of the plans route so the unsaved draft survives moving between
    them. Nothing is written to the server until you publish or save, which is the
    point of the review step.

    ***

    **`pages-tenant/*` moved to `@saasicat/ui-vue-tenant`.**

    ```diff
    -import TenantPlanSection from '@saasicat/ui-vue/pages-tenant/TenantPlanSection.vue';
    +import TenantPlanSection from '@saasicat/ui-vue-tenant/TenantPlanSection.vue';
    ```

    `saasicat codemod v1-imports` rewrites these for you along with the rest of the
    1.0 import moves.

    **Fixed while splitting it: the package's export map answered no `.ts` file.**
    It read `"./*": "./src/*"`, and the package ships source, so
    `import { … } from '@saasicat/ui-vue-tenant/tenant-i18n.js'` resolved to a
    `.js` that is not there. `./*.js` now maps to `./src/*.ts`, `./*.vue` to
    `./src/*.vue`.

    Why: different audience, different release schedule. Those components render
    inside your customers' product under their branding and in their language, and
    folding them into the admin package meant every breaking change in the admin
    forced a migration in the middle of a customer-facing product. It also shipped
    4,300 lines to every admin consumer who never renders a tenant page.

    Add the package alongside the platform one:

    ```bash
    pnpm add @saasicat/ui-vue-tenant
    ```

    It takes `@saasicat/ui-vue` as a peer and reads the same design tokens, so
    `import '@saasicat/ui-vue/theme.css'` still covers both.

    ***

    **Breaking: the default UI locale is English.** `DEFAULT_SA_LOCALE` was `'de'`.
    It is also the fallback for `Intl`, so an app that names no locale now formats
    dates and currency the English way. German remains a complete catalog — pass
    `createSuperAdminApp({ i18n: { locale: 'de' } })`.

### Patch Changes

- Updated dependencies [9449492]
    - @saasicat/nest@1.0.0-rc.0
    - @saasicat/types@1.0.0-rc.0
    - @saasicat/spec@1.0.0-rc.0

## 0.27.0

### Minor Changes

- 0a46f7f: Backend integration: a generator, a boot that refuses a broken licence chain,
  and configuration errors that arrive all at once.

    **`saasicat init`** scaffolds the platform wiring — app config, persistence
    bundle, feature-UI registry, manifest contribution, admin module, one provider
    per `--quota=key:Model`, a password hasher — and adds
    `SaaSiCatModule.forRoot(...)` to an existing `src/app.module.ts`. What was
    thirteen files to create by hand is now none: what stays yours is what each
    quota counts, the hasher if scrypt is not enough, and your auth guard. The
    command prints all three as next steps and refuses to overwrite an existing
    file. A value flag written without `=` is a usage error rather than an internal
    one, `--app-name="My App"` produces `MyAppAdminModule` while the catalogue keeps
    the words, and a root module whose last import spans several lines is no longer
    cut open at its opening brace.

    The generated module does not compile until you name that guard — it writes
    `controller: { guards: [YourAuthGuard] }`, a symbol that does not exist, and
    `tsc` says so once. An empty array would have compiled, and `[]` is this
    platform's word for _deliberately_ unauthenticated: the discovery and manifest
    endpoints would have answered to anyone.

    **`saasicat init` refuses what the platform would refuse, before it writes
    anything.** Everything in `config/saas.yaml` is validated against the catalogue
    schema at boot, so every rule the generator skipped was one the integrator met
    after every file had been written and `app.module.ts` patched. Three of them
    each produced an application that could not start: a project key outside
    `^[a-z][a-z0-9-]{1,30}$`, a quota key with a separator (`active-seats` — the
    plan's `quotas` object forbids additional properties), and no `--quota` at all,
    which wrote `quotas: {}` where the schema requires at least one. `--quota` is
    therefore required now. All three rules are read off the schema rather than
    restated, and the suite loads the generated catalogue with the platform's own
    loader.

    **A broken enforcement chain no longer boots.** `@RequireFeature` and
    `@EnforceQuota` with nothing able to resolve a tenant to a plan used to be
    silent — the routes answered, the quotas read as unlimited, and the first signal
    was a customer using something they never bought. `EnforcementChainCheck` now
    refuses the boot, after bootstrap where the annotated routes are visible, and
    names them. Same for `globalFeatureGuard: false` with a route that has no
    feature guard in front of it. An application with no annotations at all still
    boots: a catalogue without enforcement is a real shape.

    **Breaking:** an application in any of those states will stop starting. Neither
    known consumer is affected: every `@RequireFeature` in both sits in a file that
    also binds a feature guard, and neither has a single `@EnforceQuota` route, so
    the quota branch cannot fire for them. `FeatureGuardCoverageCheck` is renamed to
    `EnforcementChainCheck`.

    Quotas are asked about separately from features, because only the static stack
    registers `EnforceQuotaInterceptor`: an application on the V3 entitlement path
    with no plan resolver enforces `@RequireFeature` correctly and cannot enforce
    `@EnforceQuota` at all. That combination used to boot with every quota reading
    as unlimited.

    Two shapes the check cannot recognise and correctly enforces anyway: a feature
    guard of your own that wraps ours without carrying `FEATURE_GUARD_MARKER`, and
    one bound globally as an `APP_GUARD` rather than per controller. Set
    `enforcementChainCheck: false` if that is you — it turns off this check and
    nothing else.

    **Configuration problems arrive together.** The fifteen checks in `forRoot` are
    a rule table now: a misconfigured application gets the complete numbered list on
    the first boot, each entry with its rule id and a link to
    `docs/reference/options.md` — which is generated from that table. Five missing
    bindings used to cost five restarts.

    **`saasicat schema migrate`** writes the migration with `--create-only`,
    appends the constraints Prisma's DSL cannot express, and then applies it — or
    stops before applying, if appending failed, because the advice it prints then
    (add the SQL by hand first) is only followable while the migration is unapplied
    —
    instead of asking you to paste them in. Only the constraints whose tables that
    migration creates, so a run scoped with `--fragments` is not failed by an index
    on a table it never made.

    And `schema apply`/`schema migrate` take `--tenant-model` / `--user-model` to
    enable the foreign keys from the platform tables to your own models. A name your
    schema does not declare is refused, with the list of names it does; a relation
    whose opposite field your model does not carry stays commented and the command
    prints the exact line to add, because writing it would produce a schema Prisma
    refuses.

    **`PrismaAdminResourcesAdapter` takes a mapping.** `adminResources: { delegates:
{ tenant: 'organization' }, fields: { tenant: { isActive: 'enabled' } } }` — an
    application whose models are named differently no longer has to set
    `adminResources: false` and lose every SuperAdmin endpoint. A mapped delegate
    the client does not have fails at construction and lists the ones it does. The
    shape is still the boundary: an m:n tenant/user relation implements
    `AdminResourcesPort` itself.

    **`@saasicat/ui-vue`** completes the resource descriptors: bundles, bundle
    versions, catalogue entries, discovery, marketing, promo codes, promotions,
    users, subscriptions, and the by-slug tenant operations — 13 descriptors over 54
    operations, each held to the same request as the composable or admin client it
    mirrors.

    Internal: `saas-platform.module.ts` is 244 lines instead of 1,240, with one
    composer file per feature; two redundant port barrels are gone from
    `@saasicat/types`; and ESLint now enforces the nest domain boundaries with no
    exemptions.

- 40e270c: **The license changes from Apache-2.0 to PolyForm Shield 1.0.0.** SaaSiCat is
  source-available from this release on, not OSI open source.

    What stays permitted, and it is nearly everything: reading the code, running it,
    changing it, redistributing it, and building and selling your own SaaS product on
    top of it. What is not permitted is offering a product that competes with
    SaaSiCat itself, or with a product its author provides using it. There is no time
    limit and no reversion to a permissive license.

    **Versions up to and including 0.26.1 remain Apache-2.0.** Rights granted with a
    published version cannot be withdrawn, and npm versions are immutable — if you
    depend on 0.26.1 or earlier, nothing about your terms changes until you upgrade.

    Practically: if you use SaaSiCat to build an application, this changes nothing
    for you. If you were planning to repackage SaaSiCat itself as a product, it does.

    The reasoning, the alternatives that were weighed, and the consequences are in
    [ADR 0001](https://github.com/uelker70/saasicat/blob/main/docs/adr/0001-source-available-licensing.md).

### Patch Changes

- Updated dependencies [0a46f7f]
- Updated dependencies [40e270c]
    - @saasicat/nest@0.27.0
    - @saasicat/types@0.27.0
    - @saasicat/spec@0.27.0

## 0.26.1

### Patch Changes

- @saasicat/spec@0.26.1
- @saasicat/types@0.26.1
- @saasicat/nest@0.26.1

## 0.26.0

### Patch Changes

- Updated dependencies [bea2423]
    - @saasicat/nest@0.26.0
    - @saasicat/spec@0.26.0
    - @saasicat/types@0.26.0

## 0.25.0

### Patch Changes

- @saasicat/spec@0.25.0
- @saasicat/types@0.25.0
- @saasicat/nest@0.25.0

## 0.24.2

### Patch Changes

- @saasicat/spec@0.24.2
- @saasicat/types@0.24.2
- @saasicat/nest@0.24.2

## 0.24.1

### Patch Changes

- @saasicat/spec@0.24.1
- @saasicat/types@0.24.1
- @saasicat/nest@0.24.1

## 0.24.0

### Patch Changes

- @saasicat/spec@0.24.0
- @saasicat/types@0.24.0
- @saasicat/nest@0.24.0

## 0.23.0

### Patch Changes

- @saasicat/spec@0.23.0
- @saasicat/types@0.23.0
- @saasicat/nest@0.23.0

## 0.22.2

### Patch Changes

- Updated dependencies [4a0b534]
    - @saasicat/nest@0.22.2
    - @saasicat/spec@0.22.2
    - @saasicat/types@0.22.2

## 0.22.1

### Patch Changes

- Updated dependencies [2348568]
- Updated dependencies [854fb16]
    - @saasicat/nest@0.22.1
    - @saasicat/spec@0.22.1
    - @saasicat/types@0.22.1

## 0.22.0

### Minor Changes

- 9599214: Fix four defects that only showed up in a running admin

    **A route-mounted page cannot require props.** `AdminManifestErrorPage`
    declared `onRetry` and `onLogout` as required, but `createAdminRoutes()`
    mounts it as a plain route record and Vue Router passes nothing to such a
    component. The props were unsatisfiable by construction, and this is the
    fail-closed screen — it renders precisely when the app is already in
    trouble, and both of its buttons called `undefined`. They are now optional
    with defaults that work standalone.

    **An expired session is not a broken manifest.** A 401/403 from the
    manifest load sent the operator to the error page — "the manifest could not
    be loaded" — when the truth was "log in again". This is the normal path
    after a token expires, because `isAuthenticated()` in practice only checks
    that a token exists. The guard now separates the two, and offers the
    re-login exactly once: a consumer's `onUnauthenticated` typically clears the
    session, so a manifest that keeps rejecting for a reason logging in cannot
    fix would otherwise produce an unbreakable login loop.

    **Signing out did not sign anyone out.** Both platform affordances are
    reached through components every consumer mounts as bare route records:
    `AdminLayout` at `/admin` and `AdminManifestErrorPage` at `/admin-error`.
    A route record attaches no props and no listeners, so the layout's
    `emit('logout')` reached nobody at all, and the error page's fallback only
    called `router.replace('/login')`. Since `isAuthenticated()` reads a token
    out of storage, the session survived and the next navigation to `/admin`
    walked straight back in — the operator saw a login form and was still
    signed in. `SuperAdminLoginAdapter` gained an optional `logout()`, and both
    components now end the session through it before navigating; apps that pass
    `@logout` or `onLogout` keep full control, and an app that supplies neither
    gets a console warning rather than silence.

    **The fail-closed page was a dead end.** Its retry reloaded `/admin-error`
    in place — a route that is `meta.public` by necessity, so the navigation
    guard returns before it ever reaches `ensureLoaded()`. The manifest was
    never fetched again and the operator stayed stuck even after the backend
    recovered. Retry now boots into a guarded route (`retryPath`, default
    `/admin`).

    **Requests bypassing the HttpClient seam.** Three call sites used a bare
    `fetch()`, dropping the Authorization header the app registered via
    `createSuperAdminApp({ http })`. One of them was unreachable code that
    looked like a safeguard; two were live.

    **The dashboard dropped the auth token it was given.** `DashboardPage`
    declared `getAuthToken` and documented it as the token provider for the
    default client — and never read it. Removing the page's bare `fetch()` had
    taken the Authorization header with it, so an app mounting the page the
    documented way sent every KPI request unauthenticated and rendered an error
    in all of its cards. The token now travels as a header the way `useApiList`
    and the other standard pages do it.

    **`@RequireFeature` failing silently.** `SaaSiCatModule` documented a boot
    warning for the case where no plan resolver is configured — and never
    emitted one. Annotated routes then served everyone, quotas read as
    unlimited, and nothing said so. Two warnings now, each naming what is inert
    and how to fix it.

    Also: the primary `saasicat` CLI now speaks English (it was entirely German,
    against the README's own promise), and `@saasicat/ui-vue` emits the
    declaration files its `./testing-e2e/*` export has always promised — a
    concurrent `clean` in the build deleted them after writing.

### Patch Changes

- Updated dependencies [9599214]
    - @saasicat/nest@0.22.0
    - @saasicat/spec@0.22.0
    - @saasicat/types@0.22.0

## 0.21.0

### Patch Changes

- @saasicat/spec@0.21.0
- @saasicat/types@0.21.0
- @saasicat/nest@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [6c0d40d]
    - @saasicat/types@0.20.0
    - @saasicat/nest@0.20.0
    - @saasicat/spec@0.20.0

## 0.19.0

### Minor Changes

- 0c17a83: Translate all user-facing strings to English

    Exception messages, log output, validation messages and CLI output were partly
    German. For an open-source package the shipped language has to be English, so
    consuming apps can localise on their own terms.

    Both feature guards keep `Feature` as the leading word of their 403 message
    (`Feature X is not included in the current plan.`). Consumers that classify the
    403 by matching the message text — autohauspro does — keep working. That text
    match is a fragile contract, and the follow-up is to give every exception a
    stable `code` so consumers can resolve their own i18n by code instead of by
    message.

    No API, no behaviour and no error-code change; only message text.

### Patch Changes

- b01eaa0: Give every exception a stable error code

    Consumers had to classify errors by matching the message text — autohauspro
    still does, with `data.message.includes('Feature')`. While the message is the
    contract, no message can be reworded safely, and a package that ships English
    text cannot be localised by its consumers.

    `@saasicat/types` now exports a catalogue of 127 codes grouped by domain, plus
    `PlatformErrorCode` and `PlatformErrorBody`. Every exception in
    `@saasicat/nest` carries `{ code, message, params }`: the code is the
    contract, `message` is an English developer-facing fallback, and `params`
    holds the values previously only interpolated into the text, so a consumer can
    render a translated sentence without scraping ids back out of the message.

    Guards that reported through a `reason` field (MFA, promo rate limit,
    IP rate limit, the limit-exceeded filter) now send `code` **and** `reason`.
    `reason` is deprecated but retained, so nothing breaks.

    Wire-shape note: NestJS turns a string argument into
    `{ message, error, statusCode }` but passes an object argument through
    verbatim. Coded errors therefore carry no `error`/`statusCode` in the body —
    the HTTP status is on the response itself. No consumer in this workspace reads
    those fields from the body.

    Two known defects are documented in the catalogue and deliberately left for a
    separate release, because fixing either changes the wire format:
    `PLAN_VERSION_NOT_LIVE` covers two distinct causes, and
    `SUBSCRIPTION_BUNDLE_ALREADY_CANCELED` spells "cancel" with one L beside a
    sibling that uses two.

    Also repairs 28 strings that the previous translation left half-German
    ("is notehr buchbar", "not foundefunden") or untranslated.

- Updated dependencies [0c17a83]
- Updated dependencies [b01eaa0]
- Updated dependencies [edfbdfe]
    - @saasicat/nest@0.19.0
    - @saasicat/types@0.19.0
    - @saasicat/spec@0.19.0

## 0.18.1

### Patch Changes

- @saasicat/spec@0.18.1
- @saasicat/types@0.18.1
- @saasicat/nest@0.18.1

## 0.18.0

### Patch Changes

- @saasicat/spec@0.18.0
- @saasicat/types@0.18.0
- @saasicat/nest@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [cbd1737]
    - @saasicat/nest@0.17.0
    - @saasicat/types@0.17.0
    - @saasicat/spec@0.17.0

## 0.16.0

### Patch Changes

- @saasicat/spec@0.16.0
- @saasicat/types@0.16.0
- @saasicat/nest@0.16.0

## 0.15.1

### Patch Changes

- Updated dependencies [de0fc7c]
    - @saasicat/nest@0.15.1
    - @saasicat/spec@0.15.1
    - @saasicat/types@0.15.1

## 0.15.0

### Patch Changes

- Updated dependencies [c970673]
    - @saasicat/nest@0.15.0
    - @saasicat/spec@0.15.0
    - @saasicat/types@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [76d99a5]
    - @saasicat/nest@0.14.0
    - @saasicat/spec@0.14.0
    - @saasicat/types@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [362a1a7]
    - @saasicat/types@0.13.0
    - @saasicat/nest@0.13.0
    - @saasicat/spec@0.13.0

## 0.12.1

### Patch Changes

- da8aa64: Fix four parsing defects in `schema check`, all found by review of the previous
  two releases. Each let the check pass on a schema it should have flagged, or
  skip a declaration it should have compared.

    **Commented-out block attributes counted as present.** A consumer with
    `// @@unique([tenantId])` or `// @@map("subscriptions")` was reported `ok`,
    defeating exactly the correctness gate those attributes exist for. Attribute
    parsing now strips comments first. A production consumer had consequently
    never applied its canonical partial unique indexes at all.

    **A brace inside a string literal closed the model early.** `@default("}")`
    counted as structure, so every field below it looked missing — or spec fields
    after it were silently dropped and the check returned a false success. Brace
    counting now blanks string contents. `stripLineComment` became string-aware in
    the same move, so `@default("http://x")` no longer loses everything after `//`.

    **Indexed field arguments were skipped entirely.** In
    `@@index([title(sort: Desc)])` the capture stopped at the argument's closing
    paren before reaching `]`, so the index never entered the parsed set and a
    consumer lacking it got no finding. The field list is now matched to its
    closing bracket.

    **Unknown fragment selectors were silently discarded.** `--fragments=01,99`
    checked only fragment 01 and exited 0, so a typo in a CI gate left part of the
    schema surface unverified. Unknown selectors now fail with the available list.
    - @saasicat/spec@0.12.1
    - @saasicat/types@0.12.1
    - @saasicat/nest@0.12.1

## 0.12.0

### Minor Changes

- c78e1f0: `schema check` now compares block-level attributes too — `@@index`, `@@unique`
  and `@@map`.

    Comparing only fields and enum values left a whole class of divergence
    invisible. Multiple consumer schemas were missing declared indexes while
    still reporting "no drift". Worse, the same blind spot hid a missing
    `@@unique`: nothing in the field comparison can tell you that a constraint
    the platform relies on was never created.

    The two kinds are not treated alike. A missing index costs query time but
    breaks nothing, so it is reported as information and does not fail the run. A
    missing `@@unique` or a diverging `@@map` does fail: the platform relies on the
    constraint holding, and on finding the table under its canonical name.

    Attribute options and whitespace are normalised, so `@@index([a,b], map: "x")`
    matches `@@index([a, b])`. Indexes a consumer adds on top are never reported —
    same rule as for fields.

    Note the remaining gap: constraints Prisma's DSL cannot express at all (the
    partial unique indexes in `sql/constraints.postgres.sql`) still live outside
    any schema comparison. Consumers must apply them separately.

### Patch Changes

- @saasicat/spec@0.12.0
- @saasicat/types@0.12.0
- @saasicat/nest@0.12.0

## 0.11.0

### Minor Changes

- bded377: Rename the CLI binary from `saas-platform` to `saasicat`.

    **Breaking for anyone invoking the binary by name.** `pnpm exec saas-platform …`
    becomes `pnpm exec saasicat …`. No alias is kept: the audited integrations
    use `@saasicat/cli` as a library for their `nest-commander` commands and ship
    their own binary.

    The old name was the last user-facing place where the package still announced
    itself as "saas-platform" while shipping as `@saasicat/cli`, which made it
    easy to confuse this framework with superseded `saas-platform-*` packages.
    The header comment `schema apply` writes into a consumer's `schema.prisma`
    now names `saasicat schema apply` too.

    Deliberately unchanged: the DI token namespace (`Symbol.for('saas-platform/…')`,
    `Symbol.for('saas-platform-cli/…')`). Those strings are identity, not
    branding — renaming them would break token equality between package versions.
    CONTRIBUTING.md documents the namespace as historical.

- bded377: Add `saasicat schema check` — reports what a consumer's `schema.prisma`
  is missing relative to the canonical prisma-fragments, and exits 1 on drift so
  CI can gate on it.

    `schema apply` only ever adds whole models: it carries no enums, and a model
    that already exists is skipped rather than updated. After a package upgrade a
    consumer schema therefore falls behind silently, and the gap only surfaces as a
    runtime error. Run against reference and consumer schemas, the new check
    finds missing `PlanVersion`/`BundleVersion` fields and field mismatches that
    were previously invisible.

    The check distinguishes two situations that look alike:

    - A field or enum value missing from a declaration the consumer **does** carry
      fails the check — platform code reads it with the spec's type. Type,
      optionality and list changes fail for the same reason.
    - A model or enum the consumer does not carry at all is reported as
      information. Not adopting a fragment is a decision, not drift.

    Fields a consumer adds on top of a platform model are never reported:
    extending them is supported, so a drift check has to tolerate it. Replacing a
    spec `String` with a locally declared enum stays allowed too — the fragments
    document that substitution explicitly.

    The block parser `schema apply` used moved to `prisma-blocks.ts` and now
    handles `enum` declarations as well; `extractModelNames`/`extractModelBlocks`
    keep their signatures.

### Patch Changes

- bded377: Align `PromoCode.createdById` with the types the platform already publishes, and
  stop `schema check` from flagging consumers that are stricter than the spec.

    The prisma fragment declared `createdById String` (NOT NULL) while
    `PromoCodeRecord.createdById` in `@saasicat/types` is `string | null` — the read
    contract explicitly allows a missing creator, so the column must too. Creation
    is unaffected: `CreatePromoCodeData.createdById` stays `string`. The fragment
    and the generated `reference-schema.postgres.sql` now say `String?` / `TEXT`.

    `schema check` treated nullability as a symmetric mismatch, which made this a
    zero-sum change: relaxing the spec simply moved the warning between consumer
    schemas. Only one direction can actually break — a consumer column that is
    nullable where the spec is not, because platform code reads it with the
    spec's non-null type and a NULL row reaches it as `null`. The reverse is a
    deliberate tightening by the consumer, and if the platform ever wrote NULL
    there the insert would fail loudly rather than silently. Only the breaking
    direction is reported now.

- Updated dependencies [bded377]
    - @saasicat/spec@0.11.0
    - @saasicat/types@0.11.0
    - @saasicat/nest@0.11.0

## 0.10.1

### Patch Changes

- Updated dependencies [30ec6c6]
    - @saasicat/nest@0.10.1
    - @saasicat/spec@0.10.1
    - @saasicat/types@0.10.1

## 0.10.0

### Patch Changes

- Updated dependencies [7145f07]
    - @saasicat/nest@0.10.0
    - @saasicat/spec@0.10.0
    - @saasicat/types@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [b30a110]
    - @saasicat/types@0.9.0
    - @saasicat/nest@0.9.0
    - @saasicat/spec@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [1003a52]
    - @saasicat/spec@0.8.0
    - @saasicat/types@0.8.0
    - @saasicat/nest@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [05729ce]
    - @saasicat/nest@0.7.0
    - @saasicat/spec@0.7.0
    - @saasicat/types@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [98274fe]
- Updated dependencies [0c08fc3]
    - @saasicat/spec@0.6.0
    - @saasicat/types@0.6.0
    - @saasicat/nest@0.6.0

## 0.5.0

### Patch Changes

- @saasicat/spec@0.5.0
- @saasicat/types@0.5.0
- @saasicat/nest@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [5802454]
    - @saasicat/nest@0.4.0
    - @saasicat/spec@0.4.0
    - @saasicat/types@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [d758318]
    - @saasicat/types@0.3.0
    - @saasicat/spec@0.3.0
    - @saasicat/nest@0.3.0

## 0.2.1

### Patch Changes

- @saasicat/spec@0.2.1
- @saasicat/types@0.2.1
- @saasicat/nest@0.2.1

## 0.2.0

### Patch Changes

- 32cca3b: Replace two backtracking-prone regexes with linear string scans (CodeQL `js/polynomial-redos`): the Prisma `//`-comment strip in `schema apply` and the trailing-slash trim of the billing `apiPrefix`. `@saasicat/ui-vue` now exports `trimTrailingSlashes`.
- Updated dependencies [db10ab9]
- Updated dependencies [c94b1fe]
    - @saasicat/spec@0.2.0
    - @saasicat/types@0.2.0
    - @saasicat/nest@0.2.0
