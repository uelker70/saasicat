# @saasicat/spec

## 1.0.0-rc.39

## 1.0.0-rc.38

### Minor Changes

- df331e6: The tenant's page says when a change of its plan was due and was not made

    **The operator** reads above everything else on the tenant's page that a
    scheduled change of plan, or the move to a new version when the old one is
    retired, was due and was not made: since when, what is not charged meanwhile, and
    why, with what they can do about it (`SC-ADM-076`). A refusal for an add-on names
    that add-on, and the advice behind it is what still helps from the date on: the
    application corrects its data. Until now the reason was only in the audit log, which a scheduled
    change refused for one add-on after another now names each time. Where the
    platform writes your contracts (`contractFreeze`), a scheduled change that no run
    has tried is not shown for a tenant that never had one, since your application may
    leave it out until the tenant concludes a contract.

    **What you do:** nothing with `SaaSiCatModule`, its own manifest and a shipped
    persistence bundle. Where you build the manifest yourself, announce
    `subscriptions.changesNotMade` beside `deletions.read`; where your persistence is
    your own, provide an `AuditQueryPort` as `core.auditQuery`, without which the page
    cannot name the reason and does not see a failed attempt; and a tenant page of your own reads
    `GET admin/tenants/:slug/changes-not-made`. The steps are in the upgrade guide's
    section "A change of plan that was not made shows on the tenant's page".

    The refusals `BUNDLE_INCOMPATIBLE_WITH_PLAN`, `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`
    and `BUNDLE_CYCLE_EXCEEDS_PLAN` carry the add-on's name as `bundleName`, and their
    sentences say "add-on" instead of "bundle".

    **Breaking:** a `TenantDeletionAdminModule` mounted by hand needs
    `ChangesNotMadeService` in scope, which `TenantBillingModule` exports; and a
    language of your own for the administration adds `tenants.detail.changesNotMade`.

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

- 823e2f1: A discount comes off what it is on, and has a line of its own

    A customer with the plan at 49 and an add-on at 15, free for three months, was
    charged 64 less 15 off the plan. Where the add-on ended inside a month, it was
    credited for days nobody had paid; where the plan was replaced, too little of it
    was set off. The promotion now comes off the add-on: it costs nothing, ends
    without a credit, and the plan is charged and credited at its price. What is
    left of the promotion stays with the add-on when the plan turns yearly, and ends
    with it (`SC-PRIC-138`, `SC-PRIC-132`).

    The offer, the contract and the invoice name each discount for itself: one line
    for the plan, and "DMS: 3 Monate gratis" for the add-on (`SC-PRIC-140`). An
    application that reads a contract's discount finds several lines now, and adds
    them up.

    A contract states what one of its periods costs. A discount of 20 a month for
    two months takes 40 off a year at 490, where the contract said 240, and one that
    has run out is not in a contract written later (`SC-PRIC-141`).

    Cancelling an invoice takes back a discount on the charge that stands on another
    invoice, in the same share, on the next invoice (`SC-PRIC-143`). The price held
    for an add-on over an early switch comes off a short period in its share
    (`SC-BUN-096`).

    Contracts, offers and periods written before stay as they are, and there is no
    migration. What an application that reads discount lines or the charge journal
    changes is in the upgrade guide, "A discount comes off what it is on, on a line
    of its own".

- 29101d3: A scheduled plan change costs what was shown, however late it is made

    From the date a plan change was scheduled for, the subscription and its add-ons
    cost what the tenant was shown, whether the renewal or the run that makes the
    change comes first, and however late that run is (`SC-PRIC-155`). A tenant
    moving from 99 to 49 a month on 1 December, whose change was made on 5 January,
    was charged 99 for December; they are now charged 49 for each month since the
    date. While a change is due and not made, the account charges nothing from its
    date on, and the log says so.

    A tenant who cancels, changes plan or comes back while a change is due acts on
    the plan it changes to: the change is made first, and the page asks again where
    that moved what it showed (`SC-CHG-042`). A cancellation lands where it would
    after a change made on time, and the account names that day from the date on:
    moved from the year to the month on 1 December and cancelled on the 10th, the
    subscription ends on 1 January and no longer a year later. An end settles a
    change only where none of its days would be left, or where it would begin a year
    that the subscription does not last (`SC-CANC-043`).

    This corrects 1.0.0-rc.34, whose changelog said that a change takes effect when
    the run makes it where another contract began since. Only its contract begins
    then; its price, its periods and the billing day count from the date
    (`SC-CHG-040`). The operator's page and the subscriber's confirmation name the
    day the price of such a contract holds from.

    - **Breaking:** `ImmediatePlanChangeInput` gains `periodsCountFrom` and
      `minimumTermUntil`, both required. A `TenantSubscriptionWritePort` of your own
      reads them in `changePlanImmediate`; no compiler reports a field it leaves
      unread, the persistence contract does.
    - **Breaking:** `AdminContractLine` gains `pricedFrom`, required.
    - **Breaking:** a stand-in for `SubscriberChargeService` needs
      `recordChargesBefore` as well. Call it instead of `recordDueCharges` before a
      plan change or a billing window your own code writes.
    - **Do this:** renew subscriptions that wait for their change like any other,
      their add-ons included.
    - **Do this:** name a change in `findDuePendingPlanChanges` until it is made,
      also after the subscription or its contract has ended.
    - **Do this:** look for open `SCHEDULED_PLAN_CHANGE_FAILED` entries in the audit
      log. That tenant is charged nothing from the date on, for as long as the cause
      stands: nobody else is told, and nothing charges the plan before instead.
      Every change your query names and nothing could make has such an entry now. The
      reason `query-disagrees` is new: the query describes the change otherwise than
      the subscription schedules it (`SC-CHG-043`).
    - **Do this:** conclude an offer for a tenant whose subscription ended without
      `tx`, and write the subscription in `within`.
    - A change made at once that opens a period commits the subscription to its end,
      or to a later day it is committed to already.
    - More answers with `409`: `SUBSCRIPTION_CHANGED`, `CANCELLATION_TERMS_CHANGED`,
      `TENANT_RETURN_DUE_CHANGED`, `VERSION_OFFER_CHANGED` and
      `BUNDLE_VERSION_OFFER_CHANGED` where a change or a retirement's move that was
      due was made first.
    - A start without `tenantBilling.pendingPlanQueryPort` warns that nothing makes
      the changes tenants schedule.
    - The first run after the update makes the changes earlier versions left due,
      and charges from their date on each period nothing has charged yet.

    See "A due change holds its date" in `docs/guides/upgrade-to-1.0.md`.

- 203a3b3: A retirement's move, an early switch and an add-on's switch are written with their contract

    What moves a subscription or an add-on to another version was committed first,
    and its contract written after. Whatever the tenant booked in between made the
    contract fail. A tenant at 49 a month with an add-on at 15 took the early switch
    to a version at 99 that includes it while booking an add-on at 12 in another tab:
    the switch was refused, they kept their version, and the next month cost 126
    instead of 76. Now the change, the add-ons it ends and its contract are written
    on one transaction, or none of them is: for a retirement's move and its early
    switch, of a plan or an add-on, and for a newer version of an add-on, taken at
    once or for the end of its term (`SC-CHG-048`, `SC-SUB-060`, `SC-BUN-106`,
    `SC-BUN-107`, `SC-BUN-109`, `SC-BUN-110`). What a run cannot write stays due, and
    where something moved meanwhile, the same run decides it again.

    What was charged by nobody before is charged now:

    - the time from a retirement's date to the end of a subscription that ended before
      the move came: at 49, replaced by 52 for the last of two months, 49 before and
      101 now, also where they cancelled on its last day, and for subscriptions that
      ended before the update (`SC-CHG-051`, `SC-ADM-078`). The contract of a
      cancelled subscription is marked `terminated` only where it ended the moment it
      was cancelled, or ended under a withdrawal, and no longer by the clock at which
      its end was written;
    - the time between a retirement's move and a change scheduled for later, whichever
      run comes first: from 99, replaced by 94 on 1 December, to 29 from 2 December,
      215 before and 280 now for November to March (`SC-CHG-052`). The same holds for
      an add-on;
    - the days before a late renewal of an add-on an early switch ends: at 15, paid to
      1 December, a switch on 21 December charges the 15.00 and credits 5.32. The
      dialog names the 15.00 (`SC-CHG-053`).

    An add-on's early switch waits for what is due on the plan or the booking and
    still to be made by a run, and a newer version of an add-on is not offered while
    the plan is due to move to one that, together with the add-ons that stay, holds
    every feature of it. A tenant with an add-on at 15, set to change on 1 December
    to a plan at 99 that includes it, took the switch to its replacement at 20
    before the run had come: 114 from December, and 99 now (`SC-BUN-106`,
    `SC-BUN-107`, `SC-CHG-051`). A change that is due and that no run ever makes holds
    back neither: both are open and priced beside the plan the tenant keeps, not beside
    the one the change names.

    A change a tenant scheduled that is due, was tried and cannot be made refuses another
    plan and a return after the end, on their own or through a checkout offer, with
    nothing written (`SC-CHG-051`). At 490 a year, with the month at 49 chosen from
    1 December and the store failing as they chose 99 on the 10th, they were held to a
    second year: 980 for the two before, and 871.48 now for the first year and December
    to March, 84.48 of it for December. The contract's own code says what to put right,
    with `scheduledChange` beside it, and `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` that
    something failed, be it only the reading of what is due. A change that waits for a
    retirement's move that was due before it and could not be made refuses them too, with
    the reason of the move. With STANDARD replaced by 52 a month and 520 a year from 30
    November, that tenant paid 1,010 for the first year and up to March, and pays 872.35
    now, as after moves on time. Where nobody removes the reason, as where the
    replacement has ended, the choice goes through. A retirement's move that
    cannot be made on the very day of a change holds that change up no more
    (`SC-CHG-052`).

    A contract that names the end of an add-on in place of its move keeps the notice
    period agreed, not the one configured.

    - **Breaking**, for a service built by hand: `BundleVersionSwitchService`,
      `RetirementSwitchService` and `RetirementMoveService` no longer take the
      `EntitlementService`, their fourth argument. `BundleVersionSwitchService`,
      `BundleRetirementSwitchService`, `BundleRetirementMoveService` and
      `BundleVersionSwitchRunService` take the `BookingLock`, required, last but in
      `BundleRetirementSwitchService`, which keeps its `EntitlementService` and takes
      the new `PlanStepsWaitedForService` after the lock. `BundleVersionOfferService`
      takes it last, required, and its `offerFor` the tenant's id first.
      `BundleVersionSwitchRunService` also needs the notices, and takes the
      `BundleRetirementMoveService` before the lock, optional. `CoveredAddOnEndService`
      no longer takes the transaction runner, its first argument.
    - `PendingPlanMaterializationService`, `SubscriptionReturnService`,
      `EndAtOnceService` and `SubscriptionCancellationService` take the
      `RetirementMoveService` last, optional, and `RetirementMoveService` takes the
      `PendingPlanQueryPort` so.
    - **Breaking:** `CoveredAddOnEndService` loses `endAllOrNone` and `putBack`. Its
      `endUnderTheLock` ends add-ons on the transaction it is given.
    - **Breaking:** `ContractFreezePort` gains `contractInForceSince(tenantId, at)`,
      and `AddOnSwitchContractTerms` loses `agreed`: `writeOfAChange` is given what was
      agreed, or `'kept'` where nobody was asked.
    - **Breaking:** `ImmediatePlanChangeInput.restoresQuotedVersion` is gone.
    - **Breaking:** `PlanRetirementSwitchTerms` requires `openPeriods`, what the early
      switch charges first or `null`, as `retirementSwitch` of `GET billing/usage` and
      the `terms` of `409 RETIREMENT_SWITCH_CHANGED` state it. New in
      `@saasicat/ui-vue`: `RetirementSwitchShape`, where it is optional.
    - `SubscriptionBundleRepository.moveToVersion`, `scheduleVersion` and
      `unscheduleVersion` take the caller's transaction last, and write and read back
      on it where one is given.
    - `PendingPlanMaterializationService.makeDueChangeOf` answers `'made'`, `'stands'`
      or `{ refusal, isMoved }`, a change tried in vain; `RetirementMoveService.makeDueMoveOf`
      answers `'unread'` where a store failed as it was asked what is due, and
      `{ refusal }` where the move was tried and its cause can be removed.
    - New in `@saasicat/core`: `REFUSED_FOR_PUBLISHED_TERMS`, the codes a contract is
      refused with for terms of a published version.
    - `TenantPlanSectionI18n` and `PlanChangeWizardI18n` require
      `scheduledChangeNotMade`, and `PlatformErrorBody` has the optional
      `scheduledChange`.
    - These contracts take an add-on's price from its version, not from
      `ContractFreezeSourcePort.loadBookedBundles`. One without a price beside the plan
      refuses a switch and leaves a move due.
    - A store that fails answers a switch of the plan with
      `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` and one of an add-on with the new
      `503 BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN`.
    - The audit entries `PLAN_VERSION_RETIREMENT_MOVE_FAILED`,
      `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED` and `BUNDLE_VERSION_SWITCH_FAILED` carry
      new reasons, among them `contract-refused`, and no `putBack` and `ended` any
      more. `SCHEDULED_PLAN_CHANGE_FAILED` also carries `retirement-move-not-made`.

    Which reason stands where, every amount and each manual step are in
    `docs/guides/upgrade-to-1.0.md`, from "A retirement's move and its early switch are
    written with their contract" on.

- 637a405: The operator sees which subscriptions run without a contract

    An active subscription without a contract is used and charged nothing, and
    nothing said so. Where the platform writes your contracts (`contractFreeze`),
    the tenant list and the subscriptions page now mark each of them with "No
    contract", and the subscriptions page says how many there are and can show just
    those (`SC-ADM-073`). A trial that ran out two days ago or longer, and that the
    application neither converted nor ended, is among them: it goes on granting the
    package. A pilot, any other trial, a subscription in `PENDING_SALES` and one that
    ended are not marked, nor is one whose contract begins later. The guide "Wire the
    backend" says what to do about one.

    The pages ask `GET admin/subscriptions/without-contract?tenantId=…`, announced as
    `subscriptions.withoutContract`. Where you compose the manifest yourself,
    announce it; where you implement `SubscriptionUsagePort` yourself, add
    `listForTenants(tenantIds)`. Without it the question is not offered, and
    everything else runs as before.

    **The subscriptions page lists every subscription.** The Prisma adapter left out
    all but the newest 200 without saying so. `listLimit` still bounds the tenants,
    the users and the audit log.

    **The subscriptions page says when it cannot read the list**, and offers to try
    again. It showed an empty list before.

    **Long lists get through a proxy.** The lists asked for up to 200 tenants in one
    address, which nginx refuses with `414` for tenant ids as long as a UUID. They
    ask for 100 at a time now.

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

- df331e6: The line under the name says "Administration"

    Where your application names nothing of its own, the sign-in page and the menu say "Administration"
    under its name, in the language of the page. They said "SuperAdmin" in every language.

    **Do this:** where your `config/saas.yaml` says `label: SuperAdmin`, delete the line. It was the
    example in the schema, and it stands before the new word on the sign-in page. A label of your own
    stays. See 'The sign-in page says "Administration" under the name' in `docs/guides/upgrade-to-1.0.md`.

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

- 4933672: A former customer pays an invoice left open through a mailed link

    A tenant deleted with an invoice of 59.00 unpaid left nobody who could pay it:
    the billing area was gone with the tenant, and the card on file could be long
    out of use. Now the operator mails the subscriber a link, and whoever follows it
    pays the invoice on a page of the payment gateway, without an account
    (`SC-ADM-069`).

    What you get, once `config/saas.yaml` names `payments.invoicePaymentLink`:

    - **The operator** finds "Send payment link" in the subscriber's record, at each
      invoice that still owes something once no tenant of the subscriber lives. The
      link can be used through the 14th day after it was sent. The record lists each
      link and whether its mail was handed on, and each page with what became of it.
    - **The customer** pays what is still open, by the methods your account offers.
      A link that cannot be paid by right now leads to a page of your application
      instead, told in `state` why there is nothing to do: the invoice is paid, a
      payment is on its way, the link does not pay, or to try again later.
    - **The payment** is recorded once, as a collected one is, with the credit, the
      write-off taken back and the reversal it can bring. While a page can be paid
      on, nothing collects the invoice beside it, and a tenant paying now is told
      so.
    - **Writing off** waits for the customer's way to pay: an invoice is not written
      off while a link that was mailed can be used, a page can be paid on or a
      payment made on one is on its way. Each refusal says until when, where that is
      known.

    What it asks of you: the block with the address of the platform's route and of
    your return page, a mail for the notice kind `invoice-payment-link`, the return
    page, and keeping the route out of your access logs. The guide "Wire the
    backend" says each under "A link a former customer pays by", and the notes app
    has all of them. Leave the block out, and no link is offered or served.

    Migrations, before this release goes onto any server, in this order and whether
    or not you send links; both are safe to run twice:

    1. `1.0-an-invoice-is-paid-on-a-page.postgres.sql`, with the changed fragments
       20 and 24 — the model `SubscriptionInvoicePaymentPage` and the column
       `SubscriberPayment.paymentPageId`;
    2. `1.0-a-payment-link-is-mailed.postgres.sql` — the model
       `SubscriptionInvoicePaymentLink`.

    Until every instance runs this release, cancel no invoice, write none off and
    send no payment link, and do not go back to an older one once an invoice was
    cancelled or written off or a payment link was sent. After a link was sent, an
    older release answers nothing at its address, records no payment made on a page
    still open at the gateway, and cannot read the notice recorded for the link.

    New, and nothing to do for it: the routes
    `POST admin/invoices/:invoiceId/payment-link`, announced as
    `invoices.payment-link`, and `GET public/payment-links/:token`; the audit action
    `SUBSCRIPTION_INVOICE_PAYMENT_LINK_SENT`; `PaymentReturnState`;
    `useInvoicePaymentLink`; `refresh` on what `useAsyncData` returns, which loads
    again and keeps what was loaded where that fails; `InvoicePaymentLinkModule` for
    an application that wires tenant billing by hand; and
    `DevPaymentGateway.payPage`, which pays a page in development.
    `@saasicat/payment-stripe` opens the pages as Stripe Checkout sessions and needs
    no further permission or event than collecting does. Once a page was opened,
    keep its gateway account in `config/saas.yaml` until the page is settled: the
    start is refused without it, as for a collection.

    Breaking; the numbers are the steps of "A former customer pays an invoice
    through a mailed link" in the upgrade guide:

    - A gateway of your own (2): `PaymentGateway` gains `openInvoicePaymentPage` and
      `findInvoicePaymentPage`, and a `CollectionOutcome` that succeeded or is
      pending names `paymentMethodType`.
    - Code that reads payments (3, 4): `collectionId` is `null` for a payment made
      on a page, which `paymentPageId` names; `SubscriberPaymentRecord` and
      `NewSubscriberPayment` are types and no longer interfaces.
    - Your `InvoiceMailPort.tell` (5): `notice` is `InvoiceMailNotice`, with the new
      kind, and `paymentMethodType` of a `CollectionReversedNotice` may be `null`.
    - Code that builds these types (6, 7): `paymentLinks` and `paymentPages` on
      `AdminSubscriberInvoice` and `payableOnPage` on `TenantPaymentStarted` are
      required.
    - A catalogue you write whole (7): new keys under `subscribers.payments` in
      `SaMessages`, and `accountPayPageOpen` in `TenantPlanSectionI18n`.
    - A persistence harness of your own (4): `invoicePaymentLinkRepository`, or the
      gap `invoicePaymentLinks` declared.

    `SC-PRIC-127` supersedes `SC-PRIC-099`, `SC-PRIC-128` supersedes `SC-PRIC-100`,
    `SC-PRIC-129` supersedes `SC-PRIC-102`, `SC-SEC-022` supersedes `SC-SEC-020`,
    and `SC-OPS-018` supersedes `SC-OPS-013`.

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

- 75b0cbb: A subscription's end is written into the contract that runs

    A tenant cancelled in the second an operator carried a renamed feature into its
    contract, or a withdrawn feature reduced a line of it. The end went into the
    contract just replaced, and its successor ran on without one: the tenant could
    not subscribe again after its end, nor be deleted, until an operator ended that
    contract. An end is now written only into a contract that runs, and the
    successor is ended in its stead (`SC-CANC-041`) — one that began after the
    subscription had ended ends as it began, and the register and the subscriber's
    record show it as never in force: "Never in force — its subscription ended
    before it began". A change of plan or of an add-on that read the subscription
    before its cancellation writes a contract that ends with it, too.

    For integrators:

    - Breaking for a `SubscriptionContractRepository` of your own: `terminate` ends
      only an `active` or `scheduled` contract, with the condition in its write, and
      refuses any other with `subscriptionContractClosed`, new in `@saasicat/core`.
      The persistence contract checks it.
    - `SubscriptionContractService.terminate` refuses a contract replaced after it
      read it with `409 SUBSCRIPTION_CONTRACT_CHANGED` (`params.contractId`,
      `params.status`), nothing written: read again which contract runs and end
      that one. One closed before the read, or ended another way since, is still
      `409 SUBSCRIPTION_CONTRACT_ALREADY_CLOSED`, with its status.
    - `SubscriptionContractService.terminateAsRead` answers `null`, with nothing
      written, where the contract was closed since it was read.
    - `SubscriptionContractService.endAsItBegins` ends a contract at its start,
      `terminated`, for a successor its subscription ended before; `terminate` still
      refuses an end at or before the start with `422`.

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

## 1.0.0-rc.36

## 1.0.0-rc.35

## 1.0.0-rc.34

### Minor Changes

- bcb77dc: A billing window is counted in the installation's calendar

    A subscription's billing window is opened in the installation's zone
    (`config/saas.yaml#timeZone`, UTC where the file names none). It is billed on
    the day it opens there, and every period begins on that day, or on the last
    day of a shorter month, at the time of day it opened, summer and winter
    (`SC-SUB-051`). A subscription concluded at half past midnight on 31 January
    in Berlin is billed on the 31st, 28 February and 31 March, each at half past
    midnight in Berlin. Counted in UTC, as before, it was billed on the 30th, an
    hour later on the clock in summer.

    The row records the zone in the new column `subscriptions.billingTimeZone`,
    beside the billing day, and the window is counted in that zone until a new one
    is opened, whatever `timeZone` says by then (`SC-SUB-052`). A window that is
    running now records no zone and goes on being counted in UTC, so its stored
    period ends, and the charges and invoices that stand on them, stay as they
    are. It takes the installation's zone when a window is next opened for it. The
    three months before a retirement takes effect, the twelve months between two
    retirements a subscriber is told of, and the months of an add-on's minimum
    term are counted in the installation's zone as well (`SC-SUB-053`).

    - Apply `1.0-a-billing-window-keeps-its-time-zone.postgres.sql`. Do not fill
      in `billingTimeZone` on the rows you have: a running window meets its stored
      period ends only in UTC.
    - Breaking where an application opens a window or counts periods itself.
      `initialPeriodWindow`, `billingAnchorDay`, `columnsOfPeriodOpened` and
      `contractTaxPeriod` take the zone; the period functions take a calendar,
      which `billingCalendarOf(row)` reads off a subscription row;
      `resolvePlanAnchorDay` is `resolvePlanCalendar`; `calendarMonthsAfter` and
      `addMonths` are gone for `calendarMonthsAfterInZone` from `@saasicat/core`.
      Every input read from a subscription row requires `billingTimeZone`.
    - Breaking for an implementation of your own: a `SubscriptionUsagePort`
      returns `billingTimeZone`, and a `TenantSubscriptionWritePort` is handed
      `timeZone` on `changePlanImmediate`, `applyOnboardingSelection` and
      `startAgain` and records it with the billing day wherever it opens a window.
      A persistence contract harness without a `subscriptionUsage` member declares
      that gap.
    - Fixed: the minimum term of an add-on ran over the end of a shorter month. One
      month booked on 31 January ended on 3 March; it ends on 28 February. And the
      months of a retirement's lead and of the twelve months between two
      retirements were counted in UTC, so a notice arriving at half past midnight
      on 1 March in Berlin counted from 28 February.
    - Fixed: a cancellation declared after its notice deadline, on a subscription
      with a change of rhythm scheduled, was held one period of the old rhythm
      past the term end: a year for a yearly plan moving to monthly. It lands at
      the end of the next period of the window the change opens.

    The upgrade guide lists every changed signature, in "A billing window is
    counted in the installation's calendar".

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

- 15cd505: A tenant whose subscription ended can subscribe again before its deletion day

    Until its deletion day, the administrator of a tenant whose subscription
    ended takes out a new subscription at the catalogue's current terms: the
    version on sale its preview showed, from the moment it confirms, without a
    trial, an add-on or a code (`SC-CANC-034`, which supersedes `SC-CANC-028`).
    The new subscription lifts the end, its deletion day and the read-only state
    that end put the tenant in; an invoice still unpaid keeps the tenant
    read-only until it is paid. A later end gets a deletion day of its own. From
    the deletion day on, in the installation's zone, and while the tenant is
    suspended or being deleted, a return is refused.

    - `POST billing/subscription/return` and its `/preview` take the plan, the
      rhythm, the version the preview showed and the deletion day it named. A
      return is refused as a plan change to that plan would be; a pilot, limits
      and a price of the operator's own end with the old subscription. Where a
      payment gateway is wired, a confirmed payment
      method comes first, and a read-only tenant may enter one (`SC-ADM-060`,
      which supersedes `SC-ADM-055`).
    - `TenantAccessBanner` offers "Subscribe again" to whoever the server says
      may (`mayReturn`), in a dialog that states the price, the first period, the
      notice and the deletion it lifts; `TenantPlanSection` offers the same dialog
      on the plan card of an ended subscription. The banner now requires
      `formatCurrency`, as `TenantPlanSection` does; `useTenantReturn` is the
      composable beneath it.
    - A subscription's add-ons end with it: before its end is recorded, every
      booking that runs past the end is ended there, so none comes back with a
      new subscription, through the return, a checkout offer or a conclusion of
      your own.
    - A checkout offer concluded for a tenant whose subscription ended lifts the
      end in the same transaction; its `within` empties the subscription's
      cancellation dates, as `startAgain` does, or the conclusion is refused and
      nothing is written. An application that concludes in a way of its own calls
      `SubscriptionReturnService.takeBackWithin` in its transaction and marks its
      route `@Returns()`.
    - Breaking for an implementation of your own: `SubscriptionEndPort.lift`,
      `TenantSubscriptionWritePort.startAgain` and `ContractFreezePort.composeFor`
      are new. Apply
      `1.0-subscription-ends-are-lifted-by-a-new-subscription.postgres.sql`.
    - Fixed: a plan change refused with `PLAN_CHANGE_QUOTE_CHANGED` carries its
      preview with the days of its moments, so the day of a scheduled change
      shows instead of a dash.

## 1.0.0-rc.33

### Minor Changes

- 31290c0: The pilot dialog asks for the subscriber's address

    The pilot dialog asks for the street, a second line, postal code, city and
    country of the pilot's subscriber, each stopped where the route would refuse
    it (`subscriberContactMaxLengthOf`), and sends them as `subscriber`. Where a tax
    adapter decides, the admin manifest says `subscriberAddressRequired`, and the
    dialog does not submit without the street, postal code, city and country: the
    pilot's first contract would otherwise be refused (`SC-SPEC-010`). Both pilot
    dialogs now show the route's refusal in the interface's language, where every
    one read as "Creation failed", and keep the prompt open for a wrong code,
    where it closed. See "Your pilot route receives the subscriber's address" in
    `docs/guides/upgrade-to-1.0.md`.

    - `@saasicat/spec`, `@saasicat/core`: `AdminManifest.subscriberAddressRequired`.
    - `@saasicat/nest`: the manifest sets it from the tax adapter.
      **Breaking:** under an adapter, `SubscriberService.assessNewSubscriber`
      refuses details without the full address with
      `SUBSCRIBER_IDENTITY_INCOMPLETE`, before the adapter is asked (`SC-SUB-048`).
    - `@saasicat/ui-vue`: `PilotSubscriberAddress`, `pilotAddressGaps`,
      `pilotSubscriberOf`, `PILOT_SUBSCRIBER_ADDRESS_FIELDS`,
      `PilotSubscriberAddressField`, `PilotSubscriberAddressForm`.
      **Breaking:** a pilot route whose DTO refuses unknown keys declares
      `subscriber`; `useMfaPrompt().run` closes the prompt and rethrows a `401`
      saying `MFA_NOT_SET_UP` or `NOT_AUTHENTICATED`; the messages
      `common.errorSaveFailed`, `common.createFailed`,
      `pilots.mfa.invalidOrNotSetUp` and `pilots.mfa.notSetUp` are gone.

- 31290c0: An application decides which billing details its tenants change

    An application that keeps the address on a page of its own now names the
    contact details a tenant changes in its billing area:
    `tenantBilling.billingDetails: { tenantEditable: ['invoiceEmail'] }`. Left
    out, the tenant changes every one, as before. `PATCH /billing/details` refuses
    a change naming another with `SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE`, by name and
    writing nothing of it, and a name that is not a contact detail stops the start.
    What the application writes through `SubscriberService.changeContactOfTenant`
    is not limited (`SC-SUB-047`, which supersedes `SC-SUB-018`). The two billing
    details routes are now served wherever tenant billing is on, with a payment
    gateway or without one. See "An application decides which billing details its
    tenants change" in `docs/guides/upgrade-to-1.0.md`.

    Each line of a subscriber's address is now held to one bound wherever it
    arrives — sign-up, a subscriber an application creates, a change of the
    contact details, the operator's correction of an invoice — and the platform
    refuses a longer one itself with `SUBSCRIBER_DETAIL_INVALID`, naming the field,
    whether or not the application installs a `ValidationPipe` (`SC-SUB-049`). So
    `PATCH /billing/details` behind a pipe refuses a detail kept elsewhere by its
    name whatever its value, instead of with a `400`. **Breaking** for code that
    passes a longer line through `SubscriberService` or a checkout offer, and for
    the operator's correction, which took 300 characters for every detail and now
    does so for the legal name only. See "A line of the
    address holds one bound, wherever it arrives" in the same guide.

    The legal name, the tax identifiers and the country now hold one bound and one
    form wherever they arrive, behind a pipe or without one (`SC-SUB-050`): the
    legal name at most 300 characters, the VAT number and the tax number at most
    30 each — the VAT number measured as written, before its separators are
    dropped — and the country upper-cased to its two letters. They hold at sign-up,
    in `createForTenant`, in a checkout offer's `newSubscriber`, in
    `correctIdentity` and in the operator's correction of an invoice; the platform
    refuses a value out of its bound or form with `SUBSCRIBER_DETAIL_INVALID`,
    naming the field. A sign-up's tenant name holds 2 to 120 characters once
    trimmed, judged where the sign-up starts. A cancellation's reason and the
    address it is delivered to are judged by the cancellation alone
    (`SC-ADM-059`). **Breaking** for code that passes a longer legal name or tax
    identifier, for the operator's correction of an invoice, which took 300
    characters for a tax identifier and now takes 30, and behind a pipe, where a
    `400` becomes a `422`: step 4 for a tax identifier over its bound or a country
    that is no code, `POST /auth/register/start` for a tenant name out of its
    bounds, and a cancellation for a reason or an address that does not hold.
    Step 4 now takes `de` as `DE`. See "The legal name, the tax identifiers and the
    country hold one bound and one form" in the same guide.

    - `@saasicat/core`: `SUBSCRIBER_CONTACT_FIELDS`, `SubscriberContactField` and
      the code `SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE` with its German and English
      texts; `SUBSCRIBER_ADDRESS_MAX_LENGTHS`, `SubscriberAddressLineField`,
      `invoiceCorrectionMaxLengthOf`, `SUBSCRIBER_INVOICE_EMAIL_MAX_LENGTH` and
      `subscriberContactMaxLengthOf`, the `maxlength` of a contact detail's input;
      `SUBSCRIBER_LEGAL_NAME_MAX_LENGTH`, `SUBSCRIBER_TAX_IDENTIFIER_MAX_LENGTH`,
      `subscriberIdentityMaxLengthOf`, `REGISTRATION_TENANT_NAME_MIN_LENGTH` and
      `REGISTRATION_TENANT_NAME_MAX_LENGTH`. `invoiceCorrectionMaxLengthOf`
      answers each detail's own bound, the country's two letters included.
      **Breaking**: `INVOICE_CORRECTION_MAX_LENGTH` is gone; the legal name's bound
      is `SUBSCRIBER_LEGAL_NAME_MAX_LENGTH`.
    - `@saasicat/nest`: `TenantBillingDetailsOptions`; `GET` and
      `PATCH /billing/details` answer `tenantEditable`;
      `changeContactOfTenant` takes `options.changeable`. `ChangeBillingDetailsDto`
      declares every field without judging it; the sign-up DTO no longer measures
      a line of the address, nor the correction DTO any detail. Behind a pipe,
      step 4 and the correction answer one over its bound with
      `422 SUBSCRIBER_DETAIL_INVALID`, not `400`. The platform counts it once
      trimmed, in UTF-16 code units, as an input's `maxlength` does. The sign-up
      DTOs no longer measure the tenant name, the tax identifiers or the country,
      and `CancelInvoiceDto` declares `reason` and `deliverTo` without judging
      them.
    - `@saasicat/spec`: the admin API schema names the bound each detail of an
      invoice's correction and of a correction of the legal identity holds, and
      says that a cancellation's reason and address are refused with `422`.
    - `@saasicat/ui-vue`: `TenantBillingContactField` is an alias of
      `SubscriberContactField`. **Breaking** for code that builds the answer:
      `TenantBillingDetailsShape.tenantEditable` is required, and
      `useTenantBillingDetails` reports an answer without it as a failure to load.
      The invoice cancellation dialog stops each correction at its own bound, the
      identity dialog the legal name and the tax identifiers at theirs, and the
      pilot dialog the name and the VAT number at the legal name's and a tax
      identifier's.
    - `@saasicat/ui-vue-tenant`: `TenantBillingSection` shows the details the
      application keeps as text, followed by `billingDetailsChangedElsewhere` from
      its `i18n` or the `changed-elsewhere` slot, for a link to that page, and
      stops each detail it takes where the server would refuse it.

- 6b43bf2: A tenant is deleted on its day, through the application's erasers

    A tenant whose subscription ended is now deleted on its deletion day, in the
    installation's zone, wherever the database is marked as the installation's own
    (`SC-PRIV-022`). The application erases its stores through erasers of its own,
    one per store, in the order it lists them; the platform decides the day, has
    every store count what it holds before the first one erases, and keeps the
    record of the deletion with the subscriber, naming no person (`SC-PRIV-023`).
    After every store it counts the subscriber's contracts, charges, invoices,
    payments and credits, and halts the deletion at a store that took any of them
    along (`SC-PRIV-011`). A deletion that stops is taken up by the next run after
    the last store that confirmed (`SC-PRIV-018`).

    **Breaking: wherever `tenantBilling` is on, the application no longer starts
    without `tenantBilling.subscriptionEnds.deletion.erasers` and `deletion.keep`**
    (`subscription-ends.requires-erasers`,
    `subscription-ends.requires-keep-report`). Both are required in
    `SaaSiCatModule`'s types:

    ```ts
    deletion: {
        installation: process.env.SAASICAT_INSTALLATION,
        erasers: [myTenantFilesEraser, myTenantDataEraser],
        keep: myKeepReport,
    },
    ```

    An eraser is a `TenantEraser`: a stable `name`, `count(tenantId)` and
    `erase(tenantId)`. Each method begins with `assertOneTenant(tenantId)`, and
    `erase` resolves for what is already gone. The `TenantKeepReportPort` answers
    what a tenant has to keep for obligations of its own — receipts under a
    retention period, say — as lines of a category, a count and its words by
    locale, `en` required; every reminder carries them as `keep`, and the record
    keeps them. They do not stop the deletion.

    - `@saasicat/spec` ships `33-subscriber-tenant-deletion.prisma` (three models,
      `subscriber_tenant_deletion*`),
      `1.0-a-tenant-deletion-is-recorded.postgres.sql` and
      `1.0-the-ends-are-read-by-day-and-the-notices-by-tenant.postgres.sql`
      (an index on `subscription_ends."deletesOn"`, one on
      `subscription_notices."tenantId"`, and `recipientCount` and
      `recipientsForgottenAt` there), both safe to apply twice. Apply
      `1.0-a-subscriber-is-joined.postgres.sql` again after them: it guards the new
      table against a join of subscribers.
    - Both adapters provide `persistence.core.tenantDeletions`, held to the
      persistence contract; a start with nowhere to keep the records, or to find a
      tenant's subscriber, is refused
      (`subscription-ends.requires-tenant-deletions`,
      `subscription-ends.requires-subscribers`).
    - **Breaking for an adapter of your own:** `TenantAccessHoldPort.record` and
      `lift` take the caller's transaction, and the port adds `listAllOf`,
      `lockOpen`, `lockAllOf`, `replaceActors` and `forgetNotes`;
      `SubscriberRepository` adds `unlinkTenant`; `SubscriptionEndPort` adds
      `listEndsOfTenant`, `listAnnouncedOfTenant`, `listExportDownloadsOfTenant`
      and `replaceActors`; `SubscriptionNoticeRepository.confirm` records
      `recipientCount`, and the repository adds `forgetRecipients`;
      `SubscriberJoinRepository.hold` answers each side's `deletionsUnderWay`. A
      contract harness of your own wires `tenantDeletions` or names it among its
      `gaps`.
    - `TenantBillingModule` wired by hand takes `erasers`, `keep`, `records` and
      `subscribers` in `deletion`, and `transactionRunner`.
    - `@saasicat/nest/billing` adds `TenantDeletionService`; the quarter-hourly run
      sets it off after the ends and the reminders without waiting for it. With
      `includeCron: false`, call `TenantDeletionService.deleteDue(new Date())`
      third. `@saasicat/nest/testing` adds `FakeTenantDeletionRepository`, which
      `FakeSubscriberJoinRepository` takes second to read deletions under way from.
    - Once a tenant's deletion has begun, nobody is let in, the operator acting as
      it included; the operator cannot suspend it (`409 TENANT_DELETION_BEGUN`); no
      download of its export is recorded, not even one started before, with the
      same code, from the platform's route and from `recordDelivered` alike; no
      invoice records or lifts a reason on it, and no reminder goes to it
      (`SC-PRIV-025`); its subscriber is joined to no other until it closes
      (`409 SUBSCRIBER_JOIN_DELETION_UNDER_WAY`). When it closes, the rows the
      platform keeps of the tenant name roles instead of persons, its reasons lose
      their notes, its notices their recipients, every reason still open but the
      deletion's own is lifted, and its subscriber's link to it is closed, so a
      returning customer's new subscriber can be joined into it (`SC-PRIV-027`).
    - A deletion does not begin while a contract of the tenant is in force at the
      end that made it due, or begins after it, such as one a checkout offer
      concluded since (`SC-PRIV-026`); the run holds it and writes nothing.
    - The audit log gains `TENANT_DELETION_BEGUN`, `TENANT_DELETION_CLOSED` and
      `TENANT_DELETION_HALTED`.

    The first run on a marked database deletes every tenant whose day has passed.
    Write and test the erasers before you mark it. See
    `docs/guides/wire-the-backend.md` and `docs/guides/upgrade-to-1.0.md`.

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

- a32ce34: The operator sees where a tenant's deletion stands, and the tenant what it keeps

    Wherever `adminResources` and `tenantBilling` are on, the operator sees on the
    tenant's page and in its subscriber's record whether the tenant's deletion is
    scheduled, due, halted, under way, being retried or done (`SC-ADM-058`). A
    halted deletion names every reason that holds it and the act that lets it go
    on — on a database not yet marked as the installation's, the command that marks
    it; a contract that runs past the end; the store that took part of the
    commercial record, with each part before and after. Before the day, the page
    says what would hold the deletion were the day today: the preview before
    marking (`SC-PRIV-021`). The subscriber's record keeps the record of a begun
    deletion, also once the application no longer has the tenant (`SC-ADM-021`):
    each store's counts, the commercial record before and after, what the tenant
    was told to keep, when the export was offered and whether a suspension kept it
    from being taken, the reminders and the downloads — by role and number, never
    by person (`SC-PRIV-024`, `SC-CANC-022`).

    The tenant's users read in the banner of the read-only period what the tenant
    keeps for obligations of its own, in their language with `en` as the fallback
    (`SC-PRIV-022`).

    - `@saasicat/nest` serves `GET admin/tenants/:slug/deletion` and
      `GET admin/subscribers/:id/deletions`, announced as `deletions.read`, and
      `GET billing/access/keep` for every user of the tenant, which asks the
      `TenantKeepReportPort` within ten seconds and shows nothing where it fails.
      `@saasicat/nest/billing` adds `TenantDeletionAdminModule`,
      `TenantDeletionReadingService`, `TenantKeepReadingService`,
      `TenantKeepController` and `KEEP_REPORT_READ_TIMEOUT_MS`.
    - The deletion run decides through the same functions the pages read. It no
      longer asks the `TenantKeepReportPort` for a tenant a contract holds, and it
      says a held deletion in one line naming every reason, when it first holds,
      when what holds changes, and otherwise once a day.
    - `@saasicat/core` adds `TENANT_DELETION_CAPABILITY`, `tenantDeletionStatusOf`,
      `deletionDayHasCome`, `deletionGoesOn`, `deletionHeldBy`,
      `deletionHeldByTheMark`, `TENANT_DELETION_PLATFORM_FAILURE_CODES`,
      `isTenantDeletionPlatformFailureCode`, `COMMERCIAL_RECORD_FIELDS`,
      `TenantKeepView` and the view types `AdminTenantDeletion`,
      `AdminTenantDeletionRecord` and `AdminSubscriberDeletions`.
      `TenantDeletionHalt` gains `contract-runs-past-end`, which an exhaustive
      `switch` over it has to handle.
    - `@saasicat/spec` describes the two admin routes in `admin-api.openapi.yaml`.
    - `@saasicat/ui-vue`: `TenantDetailPage` shows the section "Deletion",
      `SubscriberRecordPage` the section "Deletions"; the resources gain
      `tenants.deletion` and `subscribers.deletions`, and `useTenantDeletion`,
      `useSubscriberDeletions`, `useTenantDeletionWriters`, `useTenantKeep`,
      `tenantDeletionWording`, `tenantDeletionRecordWording` and `keepLineLabel`
      are new.
    - `@saasicat/ui-vue-tenant`: `TenantAccessBanner` lists the lines under "Keep
      for your own records". `TenantPlanSectionI18n` gains `accessKeepHeading` and
      `accessKeepLine`, which a catalogue built whole adds.

    Nothing to wire. See `docs/guides/wire-the-backend.md` and
    `docs/guides/upgrade-to-1.0.md`.

## 1.0.0-rc.32

### Patch Changes

- b3f8ef7: The invoicing documentation says what holds

    - `sql/1.0-an-invoice-is-issued.postgres.sql` said in its header that no invoice
      is issued for a charge before invoicing is switched on. The file itself issues
      none, but the first invoice run invoices every charge of the journal that
      stands on no invoice, however long ago its period was. The header now
      says so; its SQL is unchanged.
    - The README of `@saasicat/ui-vue` names the operator's billing pages —
      `SubscribersPage`, `SubscriberRecordPage`, `InvoicesPage`, `ContractsPage`,
      `OpenItemsPage` and `ReconciliationPage` — with what each needs: the backend
      mounts their routes only where `adminResources` is on.

## 1.0.0-rc.31

### Minor Changes

- a7801fb: A suspension is the platform's own record

    Suspending a tenant in the administration now records a `suspended` reason
    among the reasons the platform keeps, and reactivating lifts that reason and no
    other: a tenant whose invoice is overdue stays read-only. Nothing of the
    application's is written any more — `AdminResourcesPort.setTenantActive` is
    removed, and with it the subscription status a suspension set: suspending no
    longer marks a tenant's subscriptions `PAST_DUE`, and reactivating no longer
    sets them all `ACTIVE`, a cancelled one included.

    The administration's tenant rows and detail carry the platform's state as
    `access`, and their `isActive` says whether the tenant may act at all, so a
    page that reads it keeps showing a suspension. The list's `ACTIVE`, `INACTIVE`
    and `SUSPENDED` filters are answered from that state, as filters the adapter
    applies before it cuts the list, so a suspended tenant is found however old.
    Suspending a suspended tenant answers `TENANT_ALREADY_SUSPENDED`, reactivating
    one that is not suspended `TENANT_NOT_SUSPENDED`. The pages offer reactivating
    only for the platform's suspension (`tenantActionVisible`).

    Breaking: remove `setTenantActive` from an `AdminResourcesPort` of your own and
    let its `listTenants` apply the new `mayAct` and `heldBackTenantIds` filters in
    its query, before its limit; ask
    `TenantAccessService.assertAllowed` at sign-in instead of your own tenant flag,
    and for a tenant suspended before this release set its `isActive` back to `true`
    and its subscriptions back to their earlier status, then suspend it again.
    `adminResources` now needs `persistence.core.tenantAccessHolds` as
    `tenantBilling` does. The upgrade guide has the steps.

- a66fa81: A tenant is held to its state on every request

    SaaSiCat now keeps the reasons a tenant is held back — a suspension, an invoice
    unpaid on its due date, a subscription that ended, a deletion under way — and
    checks every tenant request against the strictest of them: read-only
    refuses a write, a suspension refuses everything, and the operator acting as
    the tenant is held back only by a deletion. Each reason is recorded by what
    brings it.

    Breaking for an installation with `tenantBilling`:

    - add `TenantAccessHold` from `prisma-fragments/28-tenant-access-hold.prisma`,
      run `sql/1.0-tenant-access-holds-are-kept.postgres.sql` and apply
      `constraints.postgres.sql`; the start refuses a bundle without
      `persistence.core.tenantAccessHolds`, which both shipped adapters provide
    - call `TenantAccessService.enforce(context, tenantId)` at the end of your own
      authentication guard, and `assertAllowed` at sign-in and in scheduled jobs
    - mark a route that writes nothing under a writing method with
      `@WritesNothing()`, and a `GET` that writes with `@Writes()`

    The platform's own tenant routes check the same state behind the application's
    guards, and trust the application's check where it already ran for the same
    request and tenant — the one place that knows the operator is acting as the
    tenant. A refusal is a `403` with `TENANT_READ_ONLY`, `TENANT_SUSPENDED` or
    `TENANT_BEING_DELETED` and the open reasons in `params.reasons`.
    `FakeTenantAccessHoldRepository` in `@saasicat/nest/testing` keeps the reasons
    in memory for tests. The upgrade guide has the steps.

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

- 5ba9bd0: A tenant is told the day its data is deleted before it ends its subscription

    Before confirming a cancellation, or ending its subscription at once while a
    feature is withdrawn, the tenant reads the last day it can still read its data
    on and the day the data is deleted. The day confirmed is recorded, and the end
    is recorded with it once it lands: a later change to the read-only period does
    not move it, and neither does an end that lands earlier than announced. Only an
    end that lands later than announced is given a day counted from the period. A
    first confirmation sent with a day the server no longer works out is refused
    with `CANCELLATION_TERMS_CHANGED` and the day that applies now, before anything
    is written; a repeat of a cancellation already told a day changes nothing and
    answers the day on record. A booking that ends alone deletes nothing and states
    no day. The plan card of a cancelled subscription repeats the day, the
    `ended-at-once` notice of a subscription names both days as `deletion`, and the
    audit entries of a cancellation, of an end at once and of a day recorded by
    declaring a cancellation again, `ANNOUNCE_DELETION_DAY`, name the day and the
    period.

    Adopt the `SubscriptionEndAnnouncement` model (fragment 30) and run
    `1.0-subscription-ends-are-kept.postgres.sql`: it creates the announcement table
    beside `subscription_ends`, and where it ran before it creates only what is
    missing. Both shipped adapters provide the new `SubscriptionEndPort` methods
    `announce` and `listAnnouncedFor`; a port of your own adds them, and the
    persistence contract and `FakeSubscriptionEndRepository` cover them. A screen of
    your own reads `cancellation.deletion` and `announcedDeletion` from
    `GET billing/usage`, and sends the day it showed as `expectedDeletesOn` with
    `POST billing/cancel` and with `POST billing/feature-withdrawals/:id/end`. Texts
    of your own for the tenant section gain `deletionAnnounced`.

    `EndAtOnceService.end` takes who confirms as a fifth argument.
    `TenantBillingController`'s constructor no longer takes the notice periods, the
    retirements or the contract store, and takes `SubscriptionCancellationService`
    last.

    Where recording the day fails, the cancellation stands, and declaring it again
    records the day; an end at once stands too, is answered and audited without a
    day, and is given its day when its end is recorded. A cancellation declared
    before this release is told no day unless its tenant declares it again before it
    lands. Nothing is deleted on the day by this release.

- d6d3551: A tenant takes its own export before its data is deleted

    **Breaking: wherever `tenantBilling` is on, the application no longer starts
    without `tenantBilling.subscriptionEnds.export`**
    (`subscription-ends.requires-export`). It is a `TenantDataExportPort` of the
    application's: `export(tenantId)` answers everything the application keeps for
    the tenant as one file, `{ content, mediaType, fileName }` — the whole file as a
    `Uint8Array`, a media type in printable ASCII, and a file name. The option is
    required in `SaaSiCatModule`'s types, so the compiler asks for it; a start
    without it, from code the compiler did not check, is refused.
    `TenantBillingModule` wired by hand refuses `subscriptionEnds` without it in the
    same way.

    Once the end of a tenant's subscription is recorded, its own administrator
    (`TENANT_ADMIN`) downloads the file from `GET billing/export`, and still after
    the deletion day while the data is there; anyone else of the tenant is refused
    `403 TENANT_ADMIN_REQUIRED`. The operator is refused
    `403 TENANT_EXPORT_NOT_FOR_OPERATOR` — a user holding `SUPER_ADMIN`, and one the
    application's check let through with `actingAsOperator: true` — so that every
    recorded download is the tenant's own; `mayExport` is `false` for them. The
    platform asks the port on every download, for the session's tenant only. Before
    an end is recorded the route refuses with `409 TENANT_EXPORT_NOT_OFFERED`; a
    port that throws or answers anything but a file of at least one byte is refused
    with `503 TENANT_EXPORT_FAILED`, and nothing is recorded or sent. A `HEAD` is
    answered `405` with `Allow: GET` and asks and records nothing. One export of a
    tenant is produced at a time within a process, since each is held in memory as a
    whole: a second request meanwhile is refused with
    `409 TENANT_EXPORT_IN_PROGRESS`. A suspension and a deletion under way refuse it
    as they refuse every request. The file name is cleaned for the header.

    Every download is recorded once the application has handed the file over and
    before the file is sent — its moment, who took it by the user's id and as the
    audit log tags an actor, and the file's size in bytes — and audited as
    `TENANT_EXPORT_DOWNLOAD` where the audit log is wired; a download that cannot be
    recorded sends no file. Adopt the `TenantExportDownload` model (fragment 31) and
    run `1.0-subscription-ends-are-kept.postgres.sql`: it now also creates
    `tenant_export_downloads`, and where it ran before it creates only what is
    missing. Both shipped adapters provide the new `SubscriptionEndPort` methods
    `recordExportDownload` and `listExportDownloadsFor`; a port of your own adds
    them, and the persistence contract and `FakeSubscriptionEndRepository` cover
    them.

    `TenantAccessBanner` names, beside an ended subscription, the last day the
    tenant can read and the day its data is deleted, to every user of the tenant —
    once that day has come and nothing has deleted the data, as a deletion that is
    due, which the tenant can still read until it happens — and offers its
    administrator the export as a download that says why where it fails.
    `GET billing/access` and `GET billing/account/access` answer each reason's
    `readOnlyUntil`, `deletesOn` and `deletionDue` and the reader's `mayExport`;
    `useTenantExport` in `@saasicat/ui-vue` downloads the file for a screen of your
    own. `TenantDetailPage` names under "Access" the deletion day and every download
    with its day and who took it, from the reasons' new `deletesOn` and
    `exportDownloads`. Texts of your own for the tenant section gain
    `accessReasonEndedDays`, `accessReasonEndedDeletionDue`, `accessExport` and
    `accessExportFailed`. `TenantAccessService.viewOf` and `tenantAccessViewOf` take
    `isTenantAdministrator` and `now`, and
    `TenantAccessService.actsAsOperator(request)` answers whether the check let a
    request through as the operator. Nothing is deleted on the day by this release.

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

## 1.0.0-rc.30

### Minor Changes

- 5908d34: A tenant's plan days are the installation's days, named by the server

    The plan section wrote a moment as the browser's day, so a trial ending at
    midnight in Berlin read as the first day it no longer covers, and a viewer in
    New York read a different day than one in Berlin. The server now hands out,
    beside each moment of the plan a tenant is shown as a day, its days in the
    installation's zone — `config/saas.yaml#timeZone`, UTC where it names none —
    `until`, the last day of what the moment ends, and `from`, the first of what it
    begins (`SC-UI-028`).

    `GET /billing/usage` gains `trialEndsDays`, `startedDays`,
    `currentPeriodStartDays`, `currentPeriodEndDays`, `pendingEffectiveDays`,
    `canceledDays`, `canceledEffectiveDays` and `packageSnapshotCapturedDays`,
    `pilotEndsDay` (the day that was picked, the same in every zone), the days of
    `cancellation` (`effectiveDays`, `termEndsDays`, `noticeDeadlineDays`) and
    `effectiveDays` on a retirement on its way. `POST /billing/plan/preview` gains
    `effectiveDays` and `projectedTrialEndsDays`, a change `POST /billing/plan`
    schedules `pendingEffectiveDays`, and `POST /billing/cancel` the days of its
    four moments. The fields are added; nothing is removed.

    The last day a subscription, or an add-on booking, may be cancelled without
    notice when its version is retired (`lastDayToCancel`) is the last whole day
    before the date in the installation's zone rather than in UTC (`SC-SUB-046`,
    `SC-BUN-066`). The day can move either way: east of UTC, a term ending at local
    midnight now names one day later — the day a subscriber there reads as the day
    before; west of UTC it can name one day earlier — a term ending at UTC midnight
    on 1 July, 20:00 on 30 June in New York, named 30 June and now names 29 June.
    Either way the platform accepts a cancellation without notice until the
    retirement takes effect. A notice already sent keeps the day it named.
    `retirementReach(sub, toldAt, timeZone)` and
    `bundleRetirementReach(booking, sub, toldAt, timeZone, ahead)`, exported from
    `@saasicat/nest`, take the installation's zone; the second takes it before the
    optional `ahead`, so a call that passed `ahead` fourth passes it fifth.

    What the plan section shows changes where a moment falls near midnight and
    where an end is shown: a trial, a cancellation and its confirmation name the
    last day they cover. The plan-change wizard's sentences about what stays
    unchanged take `{lastDay}`, the last day before the change, beside `{date}`,
    the first day it applies; an override that still writes `{date}` there goes on
    getting the first day. `TenantPlanCardHeader` takes `billsAgain` in place of
    `nextBillingDate`, `VersionRetiredCard` `nextPeriodStartDay` in place of
    `nextPeriodStart`, `PlanChangeWizard` `trialEndsDays` in place of
    `trialEndsAt`, and `PackageSnapshotPanel` an optional `capturedDays`.

    In English, a sentence that names the last day something still runs now says
    it ends with that day rather than "as of" it: "Cancel at the end of …", "takes
    effect only at the end of …", "Cancellation takes effect at the end of" and
    "Canceled, runs until" for an add-on; an ended subscription "has been over
    since" the first day it no longer ran. An override of these keys is unaffected.

    `@saasicat/core` gains `withUsageDays`, `pickedDayOf`,
    `SUBSCRIPTION_USAGE_MOMENTS`, `CANCELLATION_MOMENTS` and
    `CANCELLATION_RESULT_MOMENTS`, and the types `SubscriptionUsageDays`,
    `UsageMoments`, `WithUsageDays`, `CancellationMoments`, `CancellationDays` and
    `VersionRetiredNoticeWithDays`.

## 1.0.0-rc.29

### Minor Changes

- 42bcd7e: A subscriber's record shows every contract as it was concluded

    The contracts in a subscriber's record stand in a timeline per tenant, the
    latest start first, each naming what it changed against the one in force before
    it — concluded, the plan upgraded or downgraded by its net price per month or
    changed at the same price, add-ons added or removed, frozen anew, cancelled —
    and one superseded before it began as never in force. A day picked marks the
    contracts in force on it, read in the installation's time zone. A contract opens
    into what it froze: its plan, add-ons and discounts with their prices, tax,
    features, quotas and minimum terms, a filter over the features and quotas, where
    each line came from and whether that source is still in the catalogue, the
    invoices issued under it, and its ids to copy. Its confirmation is offered for
    download only where the archived file still matches its checksum, checked when
    the contract is opened; otherwise the contract says so.

    `GET admin/subscribers/:id/contracts/:contractId` is new, under
    `contracts.read`, and refuses another subscriber's contract as one that does not
    exist. `AdminSubscriberContract` gains the fields the timeline reads
    (`tenantId`, `firstDay`, `lastDay`, `neverInForce`, `plan`, `bundles`,
    `minimumTermUntil`, `change`), `@saasicat/core` the functions that derive them,
    and `@saasicat/ui-vue` `useContractDossier`, `useCopyText` and
    `servesStandardPage`. Nothing is to be wired.

    A link from one standard page to another — a contract's line to the catalogue,
    the way back from a subscriber's record or a tenant's page to its list — goes
    where `AdminLayout`'s `standardPageRoutes` put that page, as the navigation
    does, rather than to the default route (`useStandardPageRoute`,
    `standardPageRouteOf`).

- 22a1ee7: The administration lists every contract of the installation

    A new standard page, `contracts`, lists every contract, a former subscriber's
    and a deleted tenant's included, the latest start first, fifty to a page,
    narrowed to where the contracts stand on a day — today in the installation's
    time zone unless the operator picks another: in force on it, ended before it,
    starting after it, never in force, or all. Each names its subscriber as the
    record names it now, its tenant or that the application no longer has it or
    deleted it, the plan and add-ons it was concluded on, its first and last day,
    its standing and its price, and opens in the subscriber's record with that
    contract open (`/admin/subscribers/:id?contract=<id>`). The subscriptions page
    says that it shows the current state per tenant and points to the register.

    `GET admin/contracts` is new, served where a subscriber's contracts are, under
    `contracts.read`. Nothing is stored and nothing is migrated: where a contract
    stands is `contractStandingOn` in `@saasicat/core`, and a store answers the
    moments `contractRegisterWindowOf` gives it, which the persistence contract
    checks after every scenario. `SubscriptionContractRepository` gains
    `listRegister` in both adapters and in `FakeSubscriptionContractRepository`; a
    repository of your own adds it. `startOfDayInZone`, `CALENDAR_DAY_PATTERN` and
    `contractInsideWindow` are new in `@saasicat/core`, and `useContractDossier`
    gains `open`.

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

- ae442f2: Every day the administration shows is a day of the installation

    The manifest names the installation's `timeZone` as `config/saas.yaml` sets
    it, and the administration shows every moment as the day it falls on there —
    a collection attempt, a credit, a contract concluded, a tenant created, a
    login — instead of the UTC day its ISO text begins with or the browser's day.
    A period, a trial or a minimum term is shown with the last day it covers, so
    one that ends at midnight before 1 December ends with 30 November. A day
    picked in a date field and stored as its UTC midnight is that day in every
    zone, and today in a form is the installation's today. Where the file names
    no zone, the days are UTC days. A moment with its time of day stays the
    reader's, with the zone named.

    `formatDay` now writes a calendar day (`YYYY-MM-DD`) only; called with an ISO
    moment it answers `Invalid Date` instead of that moment's UTC day. Say which
    day is meant with `formatMomentDay`, `formatLastDayBefore`, `formatStoredDay`
    or `useInstallationDays()`, all new in `@saasicat/ui-vue` beside
    `formatShortDay`, `dayOfMoment`, `lastDayBefore`, `storedDayOf` and `todayIn`.
    `AdminManifest` gains the optional `timeZone`. `promoCodes.timeZone` stays: it
    names the zone a promo day is stored in. An application's pilot routes hand
    `pilotEndsAt` back as the picked day's UTC midnight, which is what
    `new Date(endsAt)` makes of it; the pilots list shows the day it begins with
    rather than the browser's day.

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

- 7ee72d2: The administration lists what subscribers still owe and are still owed

    A new standard page, `openItems`, lists every invoice that still owes something
    — its gross less what is settled against it, a cancelled invoice and a
    cancellation invoice never among them — whichever tenant it was for, the oldest
    due date first, fifty to a page, each with the days it is overdue in the
    installation's time zone, how it is paid and how its latest collection attempt
    ended, narrowed to the overdue ones on request; the credits the operator still
    owes, the oldest first, each paid out from its row with the second factor as
    from the subscriber's record; and per currency what is owed, of it what is
    overdue, and what the credits hold.

    `GET admin/open-items`, `GET admin/open-credits` and `GET admin/open-item-totals`
    are new, under `payments.read`. Nothing is stored for them and nothing is
    migrated: what is owed and what is open are read in SQL by the same signed sums
    `owedByInvoice` and `openOfCredit` compute, the signs passed from
    `@saasicat/core`, and the persistence contract checks after every scenario that
    the lists agree with that rule. `SubscriberPaymentRepository` gains
    `listOpenInvoices`, `listOpenCredits` and `openItemTotals`,
    `SubscriptionInvoiceRepository`, `SubscriberRepository` and
    `SubscriberPaymentMethodRepository` gain `findByIds`, and
    `InvoiceCollectionRepository` gains `listByInvoices`, in both adapters; a
    repository of your own adds them. An invoice is shown as collected with the
    payment method its latest attempt charged, a replacement the subscriber gave
    since it was issued included, and before any attempt with the one it was
    issued with.

## 1.0.0-rc.28

### Minor Changes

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

- 4c9616d: Every contract is confirmed to its subscriber

    A contract written from this release on gives its subscriber a confirmation
    to keep (`SC-AUD-016`): rendered from the contract, archived write-once like
    an invoice's document, and mailed to the invoice email with the terms of the
    version the contract records. It states the whole contract in force and names
    the contract and the day it was written. A contract written before is not
    confirmed, and one whose parties a migration copied, or whose terms the
    archive does not hold, waits and is recorded in the audit log.

    Breaking for an installation that issues invoices: invoicing no longer starts
    without the confirmations. Pass `chargeJournal.invoices.confirmations` with a
    `renderer` — `contractConfirmationRenderer()` from `@saasicat/invoice-zugferd`
    is the default — and `InvoiceMailPort` gains
    `deliverConfirmation({ contract, to, documents })`. `SaaSiCatModule` takes the
    record and the archive from the persistence bundle
    (`entitlement.contractConfirmationRepository` and
    `entitlement.contractConfirmationArchive`, both adapters); the start refuses
    one whose triggers are missing or disabled.

    Fragment 26 adds `ContractConfirmation` and `ContractConfirmationArchive`, and
    fragment 08 gives `SubscriptionContract` the column `confirmationDue`, false by
    default so `db push` leaves the contracts already there unconfirmed; both
    adapters write it true on every contract they create. Run
    `1.0-a-contract-confirmation-is-archived.postgres.sql` after `db push`, which
    adds the archive's triggers. `ContractConfirmationService` runs in the
    quarter-hourly invoice run, and the operator downloads a confirmation at
    `GET admin/contracts/:id/confirmation`. The persistence contract gains the
    `contractConfirmations` and `contractConfirmationArchive` parts and the seed
    `markContractWrittenBeforeConfirmations`.

- a2578d7: A contract records the notice period it was concluded with

    Every contract records the days of notice of its rhythm as
    `config/saas.yaml#tenantBilling.cancellationNoticeDays` names them when the
    subscriber concludes or changes it (`cancellationNoticeDays` on
    `SubscriptionContractRecord`), and a cancellation is judged by the contract in
    force rather than by what the file names since (`SC-CANC-026`). Without a
    contract in force — an installation that keeps no contracts, or a
    subscription nothing was confirmed for — the file decides as before.
    `TenantBillingModule` reads the contracts from `contractFreeze` or from its new
    option `subscriptionContractRepository`, which `SaaSiCatModule` fills from the
    store named for `subscriptionContract` or a checkout offer's conclusion, or
    from the bundle, so contracts written beside tenant billing count too.

    Fragment 08 gains the column, `constraints.postgres.sql` the check
    `subscription_contracts_notice_is_days`, and
    `1.0-a-contract-records-its-notice-period.postgres.sql` fills it for the
    contracts already there from the two numbers set for the session
    (`SET saasicat.cancellation_notice_days_monthly = …` and `…_yearly = …`),
    refusing with a sentence where they are missing or hold more days than the
    column does. Both adapters write and read it, and
    `toSubscriptionContractRecord` refuses a value that is no whole number of days
    of at least none. `SubscriptionContractService` reads the settings of the file
    and refuses to start without them.

    Invoicing no longer starts without a payment gateway: `config/saas.yaml` names
    `payments` wherever it names `invoicing`, since an invoice would otherwise
    stand open with nothing that could collect it.

- f8a9e97: A correction in the charge journal names the charge it corrects

    A charge of origin `correction` names the charge it corrects, the invoice that
    charge stood on and the reason (`SubscriberChargeRecord.correction`), and moves
    that charge towards nothing; `counterEntryOf` in `@saasicat/core` writes one. A
    correction of nothing, or with a blank reason, is refused where it is written,
    where it is read, by the database and by the JSON schema; one that is not what
    `counterEntryOf` makes of the charge it names — another account, subscription,
    contract line, period or currency, a correction corrected, the charge moved away
    from nothing or past it — is refused by both adapters
    (`assertCorrectionsFitTheirCharges`). Only the cancellation of that invoice
    writes a correction and only its replacement invoices it, so
    `listSubscriptionsWithUninvoicedCharges` and `listUninvoicedCharges` leave
    corrections out in both adapters.

    Fragment 15 gains `correctsChargeId`, `correctedInvoiceId` and
    `correctionReason`; `1.0-the-journal-names-what-a-correction-corrects.postgres.sql`
    adds them with their index, foreign key and the check
    `subscriber_ledger_entries_correction_names_its_charge`, which
    `constraints.postgres.sql` carries as well. The persistence contract holds both
    adapters to it.

- 254e643: The operator reads a tenant's contracts with their confirmations

    `GET admin/tenants/:slug/contracts` answers every contract of a tenant — in
    force, superseded and ended — the newest first, each with its start, rhythm,
    price, the version of the terms and the notice period it records, and where
    its confirmation stands: `not-due`, `being-made`, `awaiting-mail` or `sent`
    (`AdminTenantContracts`, `confirmationStateOf`). The manifest announces it
    with the confirmation's download as `contracts.read`.

    `ContractConfirmationRepository` gains `listStandings(contractIds)`, which
    both adapters implement and the persistence contract holds: whether each
    contract is due a confirmation and where its confirmation stands. A
    repository of your own adds it. An application that wires
    `InvoiceDocumentModule` itself with `confirmations: true` brings the
    administration's `AdminResourcesService` into its `imports` too.

    `SC-SCOPE-011` is delivered: SaaSiCat invoices subscriptions and collects
    payment through a payment gateway. `SC-SCOPE-004` and `SC-PRIC-001`, whose
    ground it covers, are withdrawn. The guides no longer hold invoicing back from
    real customers.

- 5c1b1ff: An issued invoice is corrected by a cancellation invoice and its replacement

    `InvoiceCancellationService` cancels an issued invoice in one transaction
    (`SC-PRIC-025`): a cancellation invoice that states it reversed and asks for
    nothing, a replacement for its charges under a new number — its tax decided
    again for the parties it names, its payment term from its own issue date, the
    subscriber with the operator's corrections and the corrections of its legal
    identity since —, and what was paid for it moved onto the replacement, each
    payment's share, the oldest first, the rest a credit for the operator to
    refund. `preview` takes the same steps and writes nothing. A cancellation is
    refused for an invoice cancelled already, a cancellation invoice, one whose
    document is not archived, one that states a credit, and a subscriber reached by
    no address. The operator's route and command follow.

    An invoice and the invoices that correct it are one chain, and whatever changes
    what an invoice of a chain owes or how it is collected — a payment, a reversal,
    a cancellation, a collection attempt — takes the chain's turn (`SC-PRIC-036`).
    A payment confirmed after a cancellation settles the replacement; no invoice of
    a chain is collected while an attempt for one of them is unresolved, nor with a
    payment method one of its payments was reversed on; a reversal of a payment
    that moved opens the replacement, and the subscriber is told about it once no
    attempt of the chain is on its way. An attempt is for what the invoice still
    owes, read by the store in the chain's turn rather than its total:
    `NewInvoiceCollection` and `PlannedInvoiceCollection` no longer carry `amount`.

    Run `sql/1.0-an-invoice-is-cancelled.postgres.sql` once before `db push`, after
    the invoice and payment migrations: it gives every invoice a chain of its own
    and does nothing on a second run. The start requires
    `contractFreeze.transactionRunner`, which `SaaSiCatModule` passes. A store of
    your own implements `holdChain`, `issueCancellation`, `findCancellation`,
    `findCancellationById`, `sharesOf` and `moveShares`;
    `ReversalWithdrawal.credit` is `credits`, and `withdrawalParts` takes a list.

    A cover a reversed payment's credit gave another reversal is lifted as a
    withdrawal of the covered payment would go without that credit, as everything
    stands then (`SC-PRIC-090`, superseding `SC-PRIC-088`): its credits first, a
    cancellation's share among them, then the other open credits for its invoices,
    then what it still settles of them, and a case for the rest. So a cover lifted
    after a cancellation opens the replacement by no more than its total, and two
    reversals end alike in either order where a third payment left a credit as
    well. `LiftedCover` names `credits`, `covering`, `invoices`, `unmatched` and
    `case` where it named one `invoiceId`.

    A reversal records what of its give-backs covered its cases
    (`reinstatedToCases`). A case opened after a give-back — the reversal grew, or
    a cover was lifted — was counted as covered by it, closed as given back while
    no money came back for it, and what came back afterwards settled an invoice
    instead. The migration gives each reversal so far what that count was.

    `zugferdInvoiceRenderer()` states what a replacement took over as paid, on its
    page and as BT-113, and the amount due less it, and announces a direct debit of
    the rest alone; `@saasicat/tax-de`'s check refuses
    a document whose prepaid amount or amount due is not what the invoice records.
    The tenant page names a credit a cancellation left by the cancelled invoice.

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

- 9a5f892: The operator sees a tenant's contracts and downloads their files

    `TenantDetailPage` shows every contract of the tenant, the newest first, with
    its start, status, rhythm, price, terms and notice period and where its
    confirmation stands, and downloads an archived confirmation; each invoice of
    the payments section whose document is archived has a download of it beside
    it. Both appear where the manifest announces `contracts.read` and
    `invoices.read` (`useTenantContracts`, `useTenantDownloads`, `useFileDownload`,
    `saveFile`); while one file is on its way the other downloads wait.

    `AdminTenantInvoice` gains `documentArchived`, read through the new
    `SubscriptionInvoiceRepository.listArchivedDocuments(invoiceIds)`, which both
    adapters implement and the persistence contract holds. A repository of your
    own adds it.

    `HttpClient` takes `binary: true` for a file, and `HttpResponse` gains an
    optional `bytes()` that hands the body over as it arrived; both
    `createFetchHttpClient` and `createAxiosHttpClient` implement it, the axios one
    by asking for an `arraybuffer` for that request alone. A client of your own
    without `bytes()` keeps serving every other request, and a download through it
    says so rather than saving a file decoded as text.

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

- ba9ad8f: The operator's terms are a version and a file

    `config/saas.yaml#terms` names a version of the operator's terms and the PDF
    that holds them, beside the file or by an absolute path. The start archives
    each version it has not archived before, byte for byte with its checksum, and
    refuses another file under a version already archived: a changed file is a new
    version (`SC-CFG-038`). It also refuses a version no file could be called, a
    file it cannot read or that is no PDF, a relative file where the settings were
    handed in as code, terms without an archive and an archive whose triggers are
    missing or disabled, and contracts do not start where nothing archives the
    terms the file names. Every contract records the version and the days of
    notice the subscriber agreed to, and when (`termsVersion`, `agreedAt` on
    `SubscriptionContractRecord`): a change they make reads the file at that
    moment; a change they schedule records them when they schedule it
    (`pendingAgreement`), and the contract written when it takes effect records
    those unless they agreed to newer terms since; a successor the operator or
    the platform writes without them — a feature withdrawal's reductions, a
    refresh, a retirement's move at its date — keeps them from the contract it
    replaces (`SC-CANC-026`, superseding `SC-CANC-025`). `writeSuccessor` takes
    `agreement`, a retirement's contract terms say whether they are its `move` or
    the `switch` the subscriber took (`kind`), and a booking records what was
    agreed for a contract written for it later. Invoicing requires the block.

    Fragment 25 adds `TermsVersion` (`terms_versions`); fragment 08 gives the
    contract `termsVersion` and `agreedAt`, fragments 01 and 11 the subscription
    and the booking the columns of what was agreed.
    `1.0-the-terms-are-a-version-and-a-file.postgres.sql` adds them before
    `db push` — `agreedAt` filled with the moment each contract was written —,
    with the triggers that refuse every update, delete and truncate of an archived
    version.
    Both adapters ship the archive as `core.termsArchive` (`PrismaTermsArchive`,
    `DrizzleTermsArchive`), `adapters.termsArchive` takes one of an application's
    own, and `notAdopted: ['TermsVersion']` leaves it out. `TermsArchivePort`,
    `toArchivedTermsVersion`, `termsVersionChanged` and the refusal code
    `TERMS_VERSION_CHANGED` come from `@saasicat/core`; the persistence contract
    covers the archive as `termsArchive`.

### Patch Changes

- 64d7503: A contract is not concluded without an issuer

    An application that concludes contracts — `tenantBilling.contractFreeze`, a
    checkout offer's `conclusion` or `SubscriptionContractModule` — no longer
    starts while `config/saas.yaml` names no `issuer`, so no contract is concluded
    with nobody on the operator's side (`SC-AUD-020`, superseding `SC-AUD-012`).
    `SubscriptionContractService` refuses the start, and `SubscriberService` gains
    `issuerNamed()`, which refuses a contract written by a service built outside
    those modules. An application that concludes none may still leave the block
    out.

    A contract concluded while the file named no issuer, and one whose parties the
    subscriber migration copied, stays held by the invoice run with
    `SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED`: nothing says who its parties were
    the day it was concluded, and no step confirms them later. Every successor
    frozen afresh — such as after a change of plan or of its billing rhythm, an
    add-on booked or ended, a move to another version, or a refresh in full —
    copies both parties as they stand that day and is invoiced; a refresh of the
    features and a withdrawn feature keep the copy.
    The code's message now says that rather than asking for a confirmation.

    `contractPartiesOf` in `@saasicat/core` takes the issuer as required and always
    copies one.

## 1.0.0-rc.27

### Minor Changes

- 3ab58af: A failed collection is tried once more, and the subscriber is told

    A collection that fails is told to the subscriber at their invoice email, with
    the invoice, the amount, the reason and what follows (`SC-PRIC-080`). Where the
    reason can pass — funds short, a refusal without a cause — the same payment
    method is charged once more: a card seven days after the failure, a direct debit
    on the day its new announcement names, seven days after at the earliest. A
    second failure, and one for any other reason, is not tried again, and the
    subscriber is asked to replace the payment method. `SC-PRIC-081` replaces
    `SC-PRIC-035`, whose "the gateway retries" no gateway did.

    A payment method that replaced the one an invoice named, or the one that failed,
    collects the invoice: a card at once, a direct debit from the day a new
    announcement names (`SC-PRIC-082`, replacing `SC-PRIC-079`). A direct debit
    whose invoice reached the subscriber less than the lead time before its date is
    announced again rather than left waiting. A new announcement names the amount,
    the day and the mandate reference, its day is fixed when it goes out, and it
    leaves the invoice as issued (`SC-PRIC-028`).

    Every attempt after the first is planned first: `SCHEDULED` for its day in
    `subscription_invoice_collections`, `WITHDRAWN` where its payment method was
    replaced before that day. `InvoiceCollectionRepository.startAttempt` starts only
    an invoice's first attempt now, so a run that found an invoice due before
    another run's attempt failed no longer charges it again at once; `plan` writes a
    later one only after the attempt the decision read. The repository gains
    `plan`, `announce`, `submitPlanned`, `withdraw` — both in the invoice's turn —,
    `listPlanned`, `listToFollowUp`, `listCollectableAgain` and `markFollowedUp`,
    and a persistence contract harness runs their scenarios; `listCollectableAgain`
    reads `subscriber_payment_methods`, so the collection scenarios need the
    payment methods too.

    `InvoiceMailPort` gains `tell({ notice, to })` for what the subscriber is told:
    a `CollectionFailedNotice` or a `CollectionAnnouncedNotice`. Each is recorded in
    `subscription_notices` under the kinds `collection-failed` and
    `collection-announced`, and sent once. `SaaSiCatModule` takes
    `persistence.tenantBilling.subscriptionNotices` for
    `chargeJournal.invoices.notices`, which collecting now requires.
    `SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD` replaces
    `SUBSCRIPTION_INVOICE_PAYMENT_METHOD_CHANGED`,
    `SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD` names a debit that waits for the failure
    before it to be told, and
    `SUBSCRIPTION_INVOICE_ANNOUNCED_TOO_LATE` is gone: neither case waits any more.
    `1.0-an-invoice-is-collected.postgres.sql` and fragment 23 carry the planned
    attempts' columns; the migration adds them, and replaces the partial index, on
    a table that exists without them.

- 3cca4f4: A payment is recorded once, and a credit is paid out by the operator

    What a collection brought is recorded with its outcome, on one transaction and
    in the invoice's turn: the payment, once, by its gateway account and the
    gateway's reference, whether the run asking or the gateway's callback reports
    it first, and however often (`SC-PRIC-029`). It settles what its invoice still
    owes; what it brought beyond that is a credit on the subscriber's account, and
    so is an invoice whose total is negative, which the quarter-hourly run credits
    right after issuing it. A credit is never offset against a later invoice: the
    operator pays it out, by a refund in the gateway — recorded against the credit
    its payment left first, then the oldest, and given back when it fails — or,
    where the gateway can no longer refund, by a transfer recorded on the tenant's
    page (`SC-PRIC-083`). SaaSiCat initiates neither.

    `subscriber_payments`, `subscription_invoice_settlements`, `subscriber_credits`,
    `subscriber_credit_entries` and `subscriber_refunds` come with fragment 24 and
    `1.0-a-payment-is-recorded.postgres.sql`, behind the new
    `SubscriberPaymentRepository`, which `SaaSiCatModule` takes from
    `persistence.entitlement.subscriberPaymentRepository` for
    `chargeJournal.invoices.payments`; collecting now requires it.

    A success in `CollectionOutcome` names what the gateway received, as
    `amountCents` and `currency`. `PaymentGatewayEvent` gains
    `collection-reported` and `refund-reported`, and the Stripe adapter maps
    `payment_intent.succeeded`, `.processing`, `.payment_failed`, `.canceled` and
    `refund.created`, `.updated`, `.failed` to them, each read again from Stripe;
    a restricted key needs refunds (read). A success reported for an attempt
    recorded as failed is recorded too: the attempt succeeds and what was planned
    after it is withdrawn. An invoice that owes nothing is collected no further:
    no attempt is started, planned or sent for it, and a failure beside the payment
    is followed up without a notice. A request that never reached the gateway is
    settled rather than sent again where its invoice was paid meanwhile, audited as
    `SUBSCRIPTION_INVOICE_COLLECTION_ABANDONED`, and is not sent where a report
    settled it meanwhile: `abandonPaid` answers `'abandoned'`, `'resend'` or
    `'settled'`. `InvoiceCollectionRepository` gains `findByKey` and `abandonPaid`,
    and a refund in another currency than its payment is refused.

    The operator reads a subscriber's credits on the tenant's page
    (`GET admin/tenants/:slug/credits`, `credits.read`) and records a payout
    against one with the second factor
    (`POST admin/tenants/:slug/credits/:creditId/payouts`, `credits.payout`),
    refused beyond what the credit owes (`SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT`), on a
    day still to come (`SUBSCRIBER_PAYOUT_NOT_MADE_YET`) and for another
    subscriber's credit (`SUBSCRIBER_CREDIT_NOT_FOUND`).

- 20c3991: A reversal takes a payment back, and what matched nothing is reconciled

    A direct debit the bank returned and a chargeback are recorded as reversals of
    the payment they take back, once however often and in whatever order they are
    reported (`SC-PRIC-084`, superseding `SC-PRIC-031`): the credit the payment left
    goes first — its open part shrinks it, a part already paid out is a case to
    reconcile —, then an open credit another payment collected for the same invoice
    left (`SC-PRIC-087`), and only what remains opens the invoice again; reversals
    of two payments of one invoice end alike in either order (`SC-PRIC-088`). The
    attempt that collected the payment is then `REVERSED`, also one that had failed
    before its payment arrived late: once no other attempt of the invoice is on its
    way, the next run tells the subscriber at the invoice email, as a
    `CollectionReversedNotice` through `InvoiceMailPort.tell`, and the invoice is
    collected again only with a payment method none of its payments was reversed on
    (`SC-PRIC-085`); an attempt of it that succeeded is marked `REVERSED` as well,
    so it keeps no other from being made, and its payment method then collects that
    invoice no more either, even where its own payment was not reversed
    (`SC-PRIC-088`). A dispute won takes its reversal back part for part — the cases
    it opened first, then the credit, then the invoice —, and what the invoice no
    longer owes because it was paid meanwhile becomes a credit (`SC-PRIC-086`).

    What the gateway reports and no credit matches — the part of a refund no credit
    takes, the part of a reversal that meets a credit already paid out — is a case
    to reconcile: on the administration's new reconciliation page and on the
    tenant's page beside its invoices with what each still owes, closed by the
    operator with a note behind the second factor (`SC-ADM-033`). A refund that
    fails and a reversal given back close the cases they opened.

    Fragment 24 gains `SubscriberReversal` and `SubscriberReconciliationCase`, and
    the columns that name a reversal on the settlements, the credit entries and the
    credits; `1.0-a-payment-is-recorded.postgres.sql` creates and adds them where
    its earlier version ran. `SubscriberPaymentRepository` gains `recordReversal`,
    `listCases`, `closeCase`, `owedByInvoices`, `findReversalById` and
    `accountsHoldingCredits`; `InvoiceCollectionRepository` gains `markReversed`.
    `PaymentGatewayEvent` gains `reversal-reported`, which the Stripe adapter maps
    from `charge.dispute.*`; a restricted key needs disputes (read). The routes
    `GET admin/reconciliation`, `POST admin/reconciliation/:caseId/close` and
    `GET admin/tenants/:slug/payments` come with the capabilities
    `reconciliation.read`, `reconciliation.close` and `payments.read`; the codes
    `SUBSCRIBER_RECONCILIATION_CASE_NOT_FOUND` and
    `SUBSCRIBER_RECONCILIATION_CASE_CLOSED` are new. The start refuses while a
    credit not paid out is held at an account `config/saas.yaml` no longer names
    (`SC-PRIC-030`).

- f453f75: An invoice is collected through its payment gateway

    Where `config/saas.yaml` names `payments`, an invoice that announced how it is
    paid is collected through the gateway account its payment method is held at, as
    the fourth step of the quarter-hourly run, once it was mailed: by card at once,
    by direct debit from the collection date it announced (`SC-PRIC-082`).

    A collection never charges twice (`SC-PRIC-034`). Each attempt is started in
    the invoice's turn and written as submitted, with everything its request
    carries, before the request leaves; an invoice has one attempt not settled at a
    time and none after one succeeded. Every request carries the key
    `saasicat:collect:<invoice>:<attempt>`. A request whose answer was lost is asked
    about at the gateway fifteen minutes later, and sent again as the same request
    only where the gateway holds nothing under its key; a direct debit on its way is
    asked about once an hour. A failure is recorded with its reason and the
    gateway's code, and what follows it is `SC-PRIC-080`'s.

    `PaymentGateway` gains `collect` and `findCollection`, which
    `@saasicat/payment-stripe` implements with payment intents confirmed off
    session under the attempt key, and `DevPaymentGateway` in memory. A restricted
    Stripe key needs payment intents (write) and charges (read) beside what it had.
    The Stripe gateway now refuses a currency Stripe does not take to the cent,
    such as `JPY` or `ISK`, and answers an invoice in another currency than its
    account's as failed with the code `saasicat_other_currency`, without sending
    anything.

    Adopt `23-subscription-invoice-collection.prisma`, run
    `1.0-an-invoice-is-collected.postgres.sql` once before `db push`, and pass
    `persistence.entitlement.invoiceCollectionRepository` as
    `tenantBilling.chargeJournal.invoices.collections`; the start refuses invoices
    without it where the file names `payments`, and refuses to start while a
    collection not settled was sent to an account the file no longer names
    (`SC-PRIC-030`). A persistence contract harness gains
    `invoiceCollectionRepository`, or declares `gaps: ['invoiceCollections']`.

- 9c9f624: An invoice says how it is paid

    An invoice now records, when it is issued, the subscriber's payment method in
    use that it is collected with (`SubscriptionInvoiceRecord.payment`), copied as
    it stood then. An invoice collected by SEPA direct debit announces the amount,
    the day it is collected from and the mandate reference, as SEPA asks of the
    notice before a debit (`SC-PRIC-028`), and falls due on that day
    (`SC-PRIC-046`): the issue date plus `invoicing.directDebitLeadDays` in
    `config/saas.yaml`, fourteen calendar days unless set. Set it to what the
    mandate your subscribers accepted provides for; the one Stripe shows provides
    for two days. Any other invoice falls due the payment term after its issue date,
    as before. Nothing is collected yet.

    An invoice that asks for nothing and one of a subscriber without a payment
    method record none and are not collected. One of a direct debit whose gateway
    never named its mandate reference cannot be announced: it waits, draws no
    number, and is issued with its announcement once the payment method is
    replaced. The audit log records it as `SUBSCRIPTION_INVOICE_HELD` with the new
    code `SUBSCRIPTION_INVOICE_MANDATE_MISSING`.

    `zugferdInvoiceRenderer()` states it on the page, in German and English, and in
    the XML: the payment means (`59` for a direct debit, `48` for a card named by
    its last four digits), the payment terms' text and the mandate reference.

    Run `1.0-an-invoice-says-how-it-is-paid.postgres.sql` once, before `db push`:
    it adds the nullable `payment` and `collectionDate` to `subscription_invoices`,
    which fragment 20 declares. An invoice issued before records no payment method
    and stays due on the day it states. Where `config/saas.yaml` names `payments`,
    the start refuses invoices that cannot read the payment methods, as with
    `PaymentsModule` wired other than globally.

### Patch Changes

- 5396ab6: The backfill of `1.0-a-scheduled-change-keeps-its-quoted-version.postgres.sql`
  gives a change scheduled before it the version on sale, as the platform reads
  it

    A change scheduled to another plan before the file ran is given the version the
    platform would sell that day. The file chose it by other rules: it took a
    version whose last day (`validUntil`) had passed, left out a superseded one
    whose last day still ran, preferred the higher number to the later start, and
    read the dates in the session's time zone rather than as the UTC they are
    stored in. It now chooses as `buildActivePlanVersionWhere` does. The file
    chooses only in the run that adds the column, so a database that ran an earlier
    copy keeps what that run chose.

## 1.0.0-rc.26

### Minor Changes

- c4ad49a: A default invoice renderer, and the footer an invoice carries

    The new package `@saasicat/invoice-zugferd` renders an issued invoice into
    ZUGFeRD in the EN 16931 profile: a PDF/A-3 with embedded fonts that a person
    reads, labelled in German with English beside it, carrying the CII XML a program
    reads. Pass `zugferdInvoiceRenderer()` as
    `tenantBilling.chargeJournal.invoices.renderer`. It renders the same invoice
    into the same bytes every time, ships Roboto under the Apache License 2.0, cut
    down to Latin, Greek and Cyrillic, and takes a font of the application's own as
    `fonts: { regular, bold }`. CI checks its output for every treatment the German
    adapter decides with Mustang, which runs veraPDF for PDF/A-3b and the EN 16931
    and Factur-X schematron (`SC-PRIC-078`).

    `config/saas.yaml` takes up to six lines under `invoicing.footer`: what a
    business letter of the issuer states beyond the invoice's own content, such as
    the register court and number, the managing directors and a bank account. An
    invoice copies them on its issue date, and one that names the contract's copy
    of another entity carries none (`SC-PRIC-077`). `SubscriptionInvoiceRecord`
    gains `footer`, stored in a new column of `subscription_invoices`, which
    `1.0-an-invoice-is-issued.postgres.sql` adds where an earlier run of it created
    the table.

    `@saasicat/tax-de` now compares the subscriber's VAT identification number, each
    line's rate and every VAT category as well: a VAT identification number the XML
    names for the subscriber is the one the invoice records, and under the reverse
    charge it has to name it; every line states, in exactly one VAT breakdown, the
    rate the invoice records; every breakdown names the category EN 16931 gives the
    treatment; and neither party names more than one VAT identification number.
    Outside the scope of VAT the XML names neither party's and states no rate, in
    the breakdown or on a line. A renderer of an application's own that wrote
    otherwise has its file refused, and the invoice waits under its number. It also
    refuses embedded XML that holds a character XML 1.0 forbids, which its parser
    had read past, and reads an element the format gives once but the XML states
    twice as missing. A name the invoice records with such a character is compared
    as the XML has to write it, with `?` in its place.

    `@saasicat/core` exports what the renderer, the adapter and the API read alike:
    `vatCategoryOf(kind)`; `holdsOnlyXmlCharacters`, for the characters XML 1.0 can
    hold; and `asXmlReadsIt`, a text as an e-invoice's XML states it and any parser
    reads it back, with `?` for a character XML cannot hold and a carriage return as
    a line feed. `@saasicat/nest` refuses a subscriber's detail that holds a
    character XML cannot hold, such as a control character pasted with a name, or a
    tab or a line break inside it, with `SUBSCRIBER_DETAIL_INVALID` naming the
    field; one at either end is trimmed as before.

- 5f9d90b: Let an operator withdraw a feature from everybody who holds it

    When a reason outside the platform takes a feature away — a service it depends
    on stops, a law ends it — the operator withdraws it from a date, on the new
    administration page "Withdrawn features": the reason the subscribers read, the
    date, and a net reduction per plan and add-on in each rhythm, read against a
    preview of every subscription it reaches, behind the second factor. From the
    date the platform grants the feature to nobody, whatever grants it
    (`SC-ENTL-025`); everybody who holds it, or will through a change already
    scheduled, is told at once (`SC-SUB-042`, `SC-SUB-043`), pays less for the time
    without it, written into the contract as a generated discount
    (`SC-PRIC-073`), and may end the subscription — or the add-on that
    grants it — at once while it is missing, with the unused rest credited to the
    account (`SC-CANC-024`, `SC-BUN-062`, `SC-PRIC-075`). Lifting the withdrawal
    grants the feature again and takes back what was reduced for days it was there
    (`SC-PRIC-074`). Wherever a plan or an add-on is shown with what it includes, a
    withdrawn feature is marked with its reason and date (`SC-CAT-017`).

    To adopt it, run `sql/1.0-a-feature-is-withdrawn.postgres.sql`, adopt
    `prisma-fragments/21-feature-withdrawal.prisma`, and handle the notice kinds
    `feature-withdrawn`, `feature-withdrawal-lifted` and `ended-at-once` in your
    `SubscriptionNoticePort`. The action is offered only where every subscription it
    reaches can be found: a `SubscriptionUsagePort` of your own needs
    `listBoundToVersion` and `listByIds`, a `SubscriptionBundleRepository` of your
    own `listOfVersion`, and the plan repository `listVersions`. AutohausPro and
    VereinsFux keep their own usage port without the first two and get the action
    once they add them. Ending at once what is already cancelled for a later date
    needs the new optional `endNow` on a `TenantSubscriptionWritePort` and a
    `SubscriptionBundleRepository` of your own; without it that end is refused with
    `FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED`.

    The journal gains the origin `reductionTakenBack`, and credits now arise from
    an end at once: `SC-PRIC-076` supersedes `SC-PRIC-003`, `SC-ENTL-026`
    supersedes `SC-ENTL-021`, and `SC-BUN-063` to `SC-BUN-065` supersede
    `SC-BUN-009`, `SC-BUN-015` and `SC-BUN-016`. `OnboardingConfigurator` and
    `MySubscriptionBundlesPage` take the feature registry as `featureRegistry` to
    mark withdrawn features. The steps are in the upgrade guide.

- dd102b5: An invoice's document is archived, mailed and downloaded as it was issued

    The quarter-hourly run now renders each issued invoice into the file its tax law
    requires, has the tax adapter check that file, records the file's SHA-256 with
    the invoice, archives it, and mails it to the invoice email on the subscriber's
    record with the file attached (`SC-PRIC-042`, `SC-AUD-019`, `SC-PRIC-047`).
    Until the archive confirms, an invoice is neither mailed nor offered, and an
    interrupted attempt is repeated under the same number (`SC-PRIC-033`): a file
    the archive already holds is the one it was issued as, and where it holds none,
    a rendering from a renderer updated in between takes the place of the recorded
    one, with both checksums in the audit log (`SC-AUD-019`, which supersedes
    `SC-AUD-015`). A run claims an invoice's mail before it sends it, so of several
    instances one does. The operator downloads the archived file at
    `GET admin/invoices/:id/document`, announced as `invoices.read`, checked against
    the recorded checksum and never rendered again (`SC-AUD-014`).

    `tenantBilling.chargeJournal.invoices` now requires `renderer` (an
    `InvoiceRenderer` of the application's), `archive` (such as
    `persistence.entitlement.subscriptionInvoiceArchive`) and `mail` (an
    `InvoiceMailPort` of the application's), and the start refuses the wiring
    without any of them. The shipped archive is the database: the new fragment
    `22-subscription-invoice-archive.prisma` and `SubscriptionInvoiceDocument` in
    `20-subscription-invoice.prisma`, created by
    `1.0-an-invoice-document-is-archived.postgres.sql`, whose triggers refuse every
    update, delete and truncate of an archived file. Run that migration after
    `db push`; the start refuses invoices beside an archive whose triggers are
    missing or disabled.

    Breaking for a tax adapter of your own: `TaxAdapter` gains
    `invoiceDocumentGaps(document, invoice)`. `@saasicat/tax-de` implements it as
    a check of ZUGFeRD in the EN 16931 profile: a PDF/A-3 carrying `factur-x.xml`
    whose figures are the invoice's. A persistence harness gains `invoiceArchive`,
    or declares `gaps: ['invoiceArchive']`.

    See "An invoice is issued from the charge journal" in
    `docs/guides/upgrade-to-1.0.md`.

- 917b4dc: An invoice is issued from the charge journal

    Every quarter of an hour, `SubscriptionInvoiceService.issueDue` issues one
    invoice for the charges booked together under a contract — the charges a
    billing period opens with, or one that arises later in the period. The number
    is `<prefix>-<year>-<sequence>`, such as `AHP-2026-000123`, drawn in the
    transaction that writes the invoice, so a refused or failed invoice leaves no
    gap and two at the same moment take two numbers one after the other
    (`SC-PRIC-072`, which supersedes `SC-PRIC-023`). An invoice copies the
    subscriber as its record stands and the issuer of its contract, with the
    corrections the operator declared since; the tax adapter decides its treatment
    for the subscriber as it stands, computes its tax once per rate, and checks its
    content before the number is drawn. Its days count in the installation's time
    zone, and it falls due `paymentTermDays` after its issue date. A period whose
    charges are all zero issues none. An invoice that cannot be issued yet waits,
    and the audit log records why once per process as `SUBSCRIPTION_INVOICE_HELD`.

    Invoicing ships switched off. Do not switch it on for real customers before
    `1.0.0-rc.28`: an issued invoice is never edited, and the cancellation invoice
    that corrects one arrives there. One installation is the range of exactly one
    issuer; a second application issuing for the same issuer is not supported.

    To adopt it, see "An invoice is issued from the charge journal" in
    `docs/guides/upgrade-to-1.0.md`: the optional fragment
    `20-subscription-invoice.prisma`, the migration
    `1.0-an-invoice-is-issued.postgres.sql`, the `invoicing` block in
    `config/saas.yaml` with `numberPrefix` and `paymentTermDays`, and
    `tenantBilling.chargeJournal.invoices`. The start refuses the wiring without the
    block and, where tenant billing is configured, the block without the wiring;
    either without a tax adapter, an issuer or the record of the applied settings,
    which holds the issuer to one legal entity; and a prefix other than the one the
    issued invoices carry. `SaaSiCatModule` now registers `SettingsModule`
    globally, as it does `AdminModule`, so tenant billing reaches the record.

    Breaking for a tax adapter of your own: `TaxAdapter` gains `invoiceTax` and
    `invoiceContentGaps`, which `@saasicat/tax-de` implements. A persistence
    contract harness wires `subscriptionInvoiceRepository` or declares
    `gaps: ['subscriptionInvoices']`, and empties `subscription_invoice_numbers`
    between scenarios.

### Patch Changes

- 7a9b37b: The order of corrections is numbered whole, or not at all

    `1.0-a-correction-carries-its-order.postgres.sql` numbers the corrections
    already recorded in the order they were listed. Run by a role that a row-level
    policy keeps some of them from — a forced policy binds the table's owner too —
    it renumbered only the rows it could read and update and then set the numbering
    to continue after them: the others kept the order the table stores them in, and
    the next correction could collide with a number already taken. The file now
    counts the rows it renumbered against those the new column numbered, and stops
    before anything changes where it renumbered fewer, naming both counts; the
    numbering is no longer reset, since adding the column already left it after
    every row. Run it as a role that may read and update every row; a policy lifted
    by a setting is lifted for it the same way. A database where the file ran
    already is not touched again.

## 1.0.0-rc.25

### Minor Changes

- 5f7a41b: A new subscriber is asked about before it exists

    Where `config/saas.yaml` names a tax adapter, a subscriber it cannot treat is
    refused before it exists (`SC-PRIC-068`, `SC-REG-023`): a sign-up in step 4,
    before the payment form opens, and a subscriber an application creates itself,
    before the transaction that creates it. Without an adapter nothing is checked.

    - **Step 4** takes `business` (whether the sign-up is a business) with the
      billing details, and asks the adapter over the contract the sign-up will
      have, from now and in the rhythm chosen. A case it cannot treat is refused
      with `422 TAX_TREATMENT_NOT_SUPPORTED` and the adapter's sentence while
      nothing is paid.
    - **A VAT number is checked only where the treatment depends on it**: where the
      adapter supports no treatment from the details as given and a number is
      given, it is checked with the service the adapter names, and the adapter asked
      again. A check that does not complete refuses the step with the new code
      `503 TAX_VAT_ID_CHECK_NOT_COMPLETED`, to be tried again later, and is never
      read as a validation. Which numbers a treatment depends on stays the
      adapter's to say; `@saasicat/tax-de` is unchanged.
    - **The check is kept** with the sign-up and taken over by the subscriber its
      activation creates, so its first contract is decided from it:
      `PendingRegistration` gains `business` and `vatIdCheck`,
      `subscriberFromRegistration` carries both, and `vatIdCheckFromStore` reads a
      check back from what a JSON column gives, a check it cannot read as none.
      Run `sql/1.0-a-sign-up-keeps-its-vat-id-check.postgres.sql` or adopt the two
      columns of `prisma-fragments/09-pending-registration.prisma`; a
      `PendingRegistrationRepository` of your own writes and reads both.
    - **An application creating a subscriber itself** calls
      `SubscriberService.assessNewSubscriber(details, period)` before its
      transaction — `contractTaxPeriod` from `@saasicat/nest/billing` gives the
      period — and passes what it answers to `createForTenant`, which records the
      attached check with the subscriber on the transaction passed. Assessed details
      (they carry `vatIdCheck`, `null` included) are refused without a transaction.
      Step 4 refuses, as a wiring error, a `PendingRegistrationRepository` that does
      not give back the `business` and `vatIdCheck` it was given — with an adapter
      or without. `NewSubscriberDetails` gains `vatIdCheck`; a check of another
      number than the subscriber's is refused with `SUBSCRIBER_DETAIL_INVALID`
      (`field: 'vatIdCheck'`) before anything is written.
    - A subscriber created another way — a backfill, a migration of existing
      tenants — is not refused here.

- 5a4e6ca: A newer version of a booked add-on is offered beside the booking

    A booking keeps its add-on version, and a newer one of the same add-on is
    offered beside it in the plan section and on the tenant's add-on page
    (`SC-BUN-057`), judged with the price in the rhythm the booking is billed in.
    An improvement and more for more are taken at once, keeping the booking's
    period, terms and minimum term, and the journal charges what a dearer version
    costs for the rest of the booking's period (origin `bundleChange`), nothing
    otherwise (`SC-BUN-058`). One that takes something away is scheduled for the
    end of the booking's term, and the quarter-hour run makes it then
    (`SC-BUN-059`); a plan change asks that version as it asks a retirement's
    replacement, and both where a booking has both (`SC-BUN-061`). With version
    notices on, each booking is told once (`SC-BUN-060`).

    - **Migration:** run `1.0-an-add-on-switch-waits-for-its-term.postgres.sql`
      before `db push`, then `constraints.postgres.sql`. `subscription_bundles`
      gains `pendingBundleVersionId` and `pendingVersionEffectiveAt`; fragments 05
      and 11 name the two relations between `BundleVersion` and
      `SubscriptionBundle`. A second run of the migration changes nothing.
    - **Your port** is handed a new kind, `bundle-version-offered`
      (`BundleVersionOfferedNotice`). A port that switches on `kind` adds it.
    - **A repository of your own** returns the two new fields and gains the
      optional `scheduleVersion`, `unscheduleVersion` and
      `listScheduledVersionsDue`; without them a version that takes something away
      is not offered. A contract harness without them declares `bookingsScheduled`.
    - **Routes:** `POST /billing/subscription-bundles/:id/version-offer/accept`
      with `{ bundleVersionId }`, for the tenant's administrators and audited; a
      version that is no longer offered is refused with
      `BUNDLE_VERSION_OFFER_CHANGED` and the offer as it stands. The booking list
      carries `offer` and `pendingVersion`. The early switch to a
      retirement's replacement is audited too, and like the plan's switches it now
      needs the request to name its user.
    - **Checkout:** `CheckoutOfferService.conclude` refuses a tenant whose contract
      is in force when the offer's would take effect, or begins after it
      (`CHECKOUT_OFFER_CONTRACT_IN_FORCE`, `SC-MKT-028`), and an offer naming
      another version of an add-on the tenant has booked
      (`CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION`, `SC-MKT-029`).
    - **Beside a told retirement**, a version offer — of a plan or of an add-on —
      leaves the replacement to the early switch, which holds the price, and offers
      nothing that takes something away until the move has been made; a newer
      version that applies at once stands beside the notice (`SC-SUB-040`,
      superseding `SC-SUB-020`). In a trial the replacement waits for the trial
      to end, as the early switch does; an add-on booking that ends by the
      retirement's date is offered as any other.
    - An application with a scheduler of its own calls
      `BundleVersionNoticeService.sendDue` and, after the moves,
      `BundleVersionSwitchRunService.switchDue`.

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

- b4a961d: A subscriber shows what holds its next contract back

    Where `config/saas.yaml` names a tax adapter, a contract names its subscriber
    only with the whole address an invoice names (`SC-PRIC-069`), and the operator
    and the tenant both see what holds a subscriber's next contract back
    (`SC-PRIC-070`). Without an adapter nothing is refused and nothing is marked.

    - **Every way a contract comes about** — a sign-up, an offer, a plan change,
      an add-on, a full re-freeze — refuses a subscriber without its street and
      number, postal code, city and country with the new code
      `422 SUBSCRIBER_IDENTITY_INCOMPLETE`, the empty fields in `params.missing`,
      before the adapter is asked. A refresh that keeps the parties a running
      contract names is not refused. Fill in the address of every subscriber a
      sign-up did not create through `SubscriberService.changeContactOfTenant`
      before deploying with an adapter. A scheduled run refused this way — a
      retirement's move of a plan or an add-on, an add-on switch taken for the end
      of its term — records `identity-incomplete`, the empty fields in `missing`.
    - **`SubscriberService.readinessFor`** answers a subscriber's standing — the
      empty address fields and the adapter's sentence where it supports no
      treatment — computed from the record and the adapter as they are then; `null`
      without an adapter. An adapter that fails is not read as a refusal.
    - **The operator** sees a tenant's subscriber beside the tenant,
      `GET admin/tenants/:slug/subscriber`, announced as `subscribers.read`: its
      address, whether it acts as a business, its VAT id and whether the check that
      counts found it valid, and its standing. `GET admin/subscribers/attention`
      answers which of up to 200 tenants are held back and why; the manifest
      announces `subscribers.attention` only where an adapter decides. Both are
      mounted wherever `adminResources` is on and a subscriber repository is
      composed, and run inside the RLS bypass. `TenantDetailPage` shows the
      subscriber with a warning naming each reason, and `TenantsPage` and
      `SubscriptionsPage` mark each tenant held back.
    - **The tenant** reads `business` and `readiness` from `GET` and
      `PATCH billing/details`; `TenantBillingSection` shows the customer type and
      what to add, and the notice goes once nothing holds the contract back.
    - **Ports.** `SubscriberRepository.listForTenants(tenantIds, tx?)` is new and
      required — both shipped adapters and the persistence contract have it — and
      `AdminSubscriptionListRow.tenant` carries the tenant's `id`, which
      `PrismaAdminResourcesAdapter` gives. `TenantBillingDetailsShape` gains
      `business` and `readiness`.
    - **A contract is decided for the party it copies.** The subscriber is read
      once per contract, and its rate decided from that read: a change landing in
      between can no longer leave a contract naming one party at a rate decided
      for another. `SubscriberService.contractPartiesFor` is now
      `contractPartyFor(tenantId, { forTaxAdapter }, tx?)`, answering the parties
      and the tax origin of the same read.

- 3258251: A tax adapter decides the rate of every contract

    `config/saas.yaml` can name a tax adapter instead of one `vatRate`
    (`SC-PRIC-066` supersedes `SC-PRIC-009`), and every contract is then concluded
    at the rate it decides for its subscriber (`SC-PRIC-065` supersedes
    `SC-PRIC-008`). Without `tax` nothing changes.

    - **Naming and binding it.** The file names the adapter, its options and the
      installation's `timeZone`; the application binds the adapter's factory,
      `SaaSiCatModule.forRoot({ tax: { adapter: germanTaxAdapterFactory() } })`.
      `vatRate` is no longer required by the schema; the loader refuses `vatRate`
      beside `tax`, a file naming neither, and a time zone the runtime does not
      know, and `tax` requires `timeZone`; the start refuses the same for a
      catalogue handed over in code, which never meets the loader. Three start rules
      guard the binding: `tax.adapter-bound-as-the-file-names`,
      `tax.rate-has-one-source` (no `catalog.publicMarketingCatalog.vatRate` beside
      an adapter) and `catalog.public-catalogue-names-a-rate` (without an adapter,
      the public catalogue still needs it).
    - **The contract.** An offer is priced at the rate for a subscriber in the
      issuer's country; concluding it restates its money at the rate decided for
      the subscriber, from the billing address, the business flag and a validated
      VAT number, for the contract's first period. The contract records the
      treatment beside the rate (`SC-PRIC-067` supersedes `SC-PRIC-016`). A
      successor — a change, a refresh, a frozen version, a retirement's move — is
      decided again before the contract in force ends, so a refusal leaves it
      running. Where the adapter supports no treatment, there is no contract:
      `TAX_TREATMENT_NOT_SUPPORTED` (422) with the adapter's sentence, and a
      retirement's move records the failure `tax-not-supported` and tries again.
      A contract handed to `SubscriptionContractService.create` at another rate is
      refused with `SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED`, naming the field
      and the decided rate.
    - **Asked before a change, over the contract it ends in.**
      `ContractFreezePort.assertPartyFor(tenantId, intended)` and
      `SubscriptionContractService.assertPartyFor(tenantId, intended, tx?)` take the
      contract the change ends in — `IntendedContract` from
      `@saasicat/nest/subscription-contract`: `effectiveFrom`, `cycle`, `endsAt` —
      and, with an adapter, decide over its first period: a plan change from today
      or from the date it is scheduled for, in the rhythm asked for; a booking, a
      version switch, a retirement's move or switch from when it freezes; `null`
      where the change ends in no contract now — a plan change, a version switch or
      a retirement's move in a trial — asks for the party alone. A port of your own
      takes the second argument, and code that calls it passes it. An activation
      through onboarding outside a trial asks too, before it writes.
    - **A promo code with a fixed amount** comes off what the subscriber pays: at
      19 % its net share, at 0 % the whole amount. Every net price and promotion
      stays as offered (`SC-MKT-027` supersedes `SC-MKT-023`). With an adapter, the
      zero-invoice rule measures the amount against the lowest net price instead
      of the gross (`SC-PROMO-029` supersedes `SC-PROMO-008`), and
      `PROMO_WOULD_PRODUCE_ZERO_INVOICE` names it as `lowestApplicablePlanNet`. The
      preview and the redemption measure against the net too, so a code stored at
      or above a plan's net price is refused there with
      `WOULD_PRODUCE_ZERO_INVOICE`: review the codes before naming the adapter.
    - **A code and a promotion together leave something to pay** (`SC-PROMO-030`),
      with an adapter or without: an offer whose code takes all that the plan's
      promotion leaves is refused when it is priced and when it is concluded, with
      `CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED` and the reason
      `WOULD_PRODUCE_ZERO_INVOICE`, unless the code allows an invoice of zero. The
      promo preview's `discount` carries `allowZeroInvoice`.
    - **What is shown.** The pricing page, the configurator, the admin manifest
      and the offer show the adapter's rate for a subscriber in the issuer's
      country. `PublicMarketingCatalogResponse` carries `vatRateShownFor`: that
      country, or `null` where the file's one rate applies to everybody.
      `MarketingCatalogProvider.getVatRate` and `publicMarketingCatalog.vatRate`
      become optional: required without an adapter, refused beside one — by the
      start, and by the page where a `CatalogModule` is mounted on its own.
    - **For code of your own,** `TAX_TREATMENTS_TOKEN` from
      `@saasicat/nest/billing` resolves `TaxTreatments`, the one source of the
      shown and the decided rate.
    - **In `@saasicat/core`:** `TaxAdapterFactory`, `PlanCatalogTax`,
      `TAX_ERROR_CODES` and the two codes with their English and German texts.
    - **In `@saasicat/tax-de`:** `germanTaxAdapterFactory(codeOptions)`. The file
      may give `smallBusiness` and nothing else; `fetch`, `viesTimeoutMs` and `now`
      go to the factory.
    - **Settings in the database** (`SC-CFG-037` supersedes `SC-CFG-034`): an
      installation whose plans live in the database reads `tax` and `timeZone`
      from the file too.

    The upgrade guide has the steps for an existing installation.

- cf12963: An operator can retire an add-on version for the bookings on it

    An add-on version no longer on sale can be retired the way a plan version is:
    the bookings on it are told that they continue on the add-on's version on sale,
    each at the first end of its own period at least three calendar months after
    its notice reached an administrator (`SC-BUN-038` to `SC-BUN-048`). It rests on
    the same `tenantBilling.orderlyRetirement.termsConfirmed`.

    - **Wiring.** Adopt `prisma-fragments/19-bundle-version-retirement.prisma` and
      run `sql/1.0-an-add-on-retirement-is-announced.postgres.sql` once, or pass
      `notAdopted: ['BundleVersionRetirement']`, which leaves it off. Both shipped
      bundles provide `persistence.tenantBilling.bundleVersionRetirements`. The
      routes are `GET` and `POST /admin/catalog/bundle-versions/:id/retirement` —
      the announcement behind the second factor — and
      `GET /admin/catalog/bundle-version-retirements`; the manifest announces them
      as `bundleVersions.retire`. With `versionNotices.includeCron: false`, call
      `VersionRetirementService.sendUndelivered` and
      `BundleVersionRetirementService.sendUndelivered` from your scheduler: a
      retirement whose notice is not sent waits for it.
    - **Notices.** One `bundle-version-retired` notice per booking, through the
      same `SubscriptionNoticePort`: the plan the add-on runs beside at the date,
      both versions with their prices for that plan, the booking's rhythm, the date
      and the last day to cancel without the minimum term. A port that narrows on
      `notice.kind` has to handle the new kind.
    - **Twelve months, plan and add-on together.** A retirement of either kind is
      refused for a subscription told of either within twelve months
      (`SC-BUN-041`), counted from delivery — for plan versions too. A notice still
      waiting holds no announcement back; when it can go out at last, it waits
      instead while another was told within the twelve months (`SC-SUB-038`
      supersedes `SC-SUB-036` to say so).
    - **Every plan from the date.** The replacement has to run beside the plan each
      booking runs beside at its date — a scheduled change and a told retirement of
      the plan version included, which the notice's prices follow too — and beside
      every plan the subscription is set to move to after it (`SC-BUN-044`). After
      an announcement, the tenant's own plan change, a plan version's retirement
      onto another plan and its early switch are refused where the version a booking
      continues on could not run beside the plan the subscription moves to: while
      that date is ahead and the booking is not cancelled yet,
      `BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN` and
      `RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW` name that version and its
      date, since cancelling it then ends it before the date. A notice that waited
      goes out only while what it announces still fits at its date — an add-on's
      replacement beside the plans the booking meets, a plan's replacement with the
      add-ons then held; until then it waits.
    - **Cancelling.** Until its date, a booking it reached is cancelled without its
      minimum term, at the end of the period running; the tenant's route and its
      preview decide that by the server's clock, and
      `CancelBundleFromSubscriptionInput` and `previewCancel` take
      `minimumTermLapses`. A booking it did not reach is not reinstated while it
      runs: `BUNDLE_RETIREMENT_REINSTATE_REFUSED` names the day the replacement can
      be booked from (`bookableFrom`),
      `BUNDLE_RETIREMENT_REINSTATE_SUBSCRIPTION_ENDS` says the subscription ends by
      then too, and `BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_CANNOT_RUN` that the
      replacement cannot run beside the subscription's plans. A booking cancelled to
      end by its date no longer shows the retirement.
    - **New refusals** in the preview: `BUNDLE_RETIREMENT_VERSION_ON_SALE`,
      `BUNDLE_RETIREMENT_REPLACEMENT_NOT_ON_SALE`,
      `BUNDLE_RETIREMENT_REPLACEMENT_OF_ANOTHER_BUNDLE`,
      `BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN` and
      `BUNDLE_RETIREMENT_NOTHING_AFFECTED`. An announcement is audited as
      `BUNDLE_VERSION_RETIRE`.
    - **Ports.** `SubscriptionBundleRepository.listOfVersion` and
      `SubscriptionUsagePort.listByIds` are optional and in both shipped adapters; a
      start with confirmed terms is refused without them. The persistence contract
      gains the `bundleVersionRetirements` member and the gaps
      `bundleVersionRetirements`, `bookingsOfVersion` and `subscriptionsById`.
      `PlanAhead` carries an optional `by`: what moves the subscription to that
      plan, a change it scheduled or a retirement it was told of.
    - **Admin UI.** The status of an add-on version no longer on sale offers
      "Retire…", with a dialog that shows the list prices, the dates, the bookings
      not reached and every blocker before anything is sent, and a retired version
      says onto which version and how far that has come. New:
      `useBundleVersionRetirement`, the `bundleVersionRetirements` resource and the
      catalogue keys `bundles.retireDialog.*` and `bundles.statusBanner.retire*`,
      `retired*` and `retirementsUnreadable`. The plan cockpit and the add-on page
      share the dialog and the progress words, which move from
      `planDetail.versions.retiredProgress.*`, where 1.0.0-rc.24 put them, to
      `common.retirementProgress.*`; the progress chip's class moves from
      `pd-retirement-progress` to `sa-retirement-progress`. An application that
      overrides either renames it. A deleted add-on now reads "Deleted"; its keys
      are unchanged.
    - **Tenant UI.** The plan section's add-on list and `MySubscriptionBundlesPage`
      show the retirement beside the booked add-on (`SC-BUN-046`), for which
      `MySubscriptionBundlesPage` takes the optional `formatCurrency`,
      `quotaLabel`, `featureLabel` and `formatQuotaValue`. A refused reinstatement
      is said in the reader's language. The bookings carry `retirement`.

- 3496864: The operator corrects a subscriber's tax identity

    The operator corrects a subscriber's legal name, VAT identification number and
    tax number, and whether it acts as a business, beside the tenant — each with a
    written reason and behind the second factor (`SC-SUB-041`). A VAT number a
    correction gives, or the number held when the operator asks, is checked with
    the tax adapter's service and the check kept whatever it found
    (`SC-PRIC-071`), and the operator reads the subscriber's history: who changed
    what, when and why, and every check (`SC-ADM-032`). A takeover by another legal
    entity stays refused.

    - **The change log of the tax origin keeps a `reason`.**
      `1.0-a-subscriber-has-a-tax-origin.postgres.sql`, new in this release, creates
      `subscriber_tax_origin_changes` with it, and `SubscriberTaxOriginChange` in
      `prisma-fragments/13-subscriber.prisma` declares it — no further file to run.
    - **A change of the business status needs a reason.**
      `SubscriberService.changeBusinessStatus` takes `reason` beside `business`
      and `changedBy`, and refuses a blank one with the new code
      `422 SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED`, and every change of the tax
      origin keeps its reason — the correction's, the business status's, `null`
      for a change of the country with the contact details. Your own
      `SubscriberRepository` writes and reads `reason`.
    - **A corrected VAT number is checked.**
      `SubscriberService.checkCorrectedVatId(correction)` checks the number a
      correction gave, where a tax adapter decides, and keeps the check — valid,
      invalid or not completed alike; the correction stands whatever it found, and
      the next contract stays held back until a valid check counts. It reaches an
      outside service, so it runs after the correction and outside any
      transaction; `correctIdentity` itself still only writes.
    - **`SubscriberService.checkVatIdOf`** checks the number a subscriber holds
      again, named by `tenantId` or `subscriberId`, and keeps the check — refused
      with `409 TAX_VAT_ID_CHECK_NOT_AVAILABLE` without an adapter and with
      `422 SUBSCRIBER_VAT_ID_MISSING` without a number.
    - **The operator's routes**, announced as `subscribers.correct` wherever the
      subscriber view is served, inside the RLS bypass and recorded in the audit
      log: `POST admin/tenants/:slug/subscriber/identity` and
      `…/business-status` behind the second factor, `…/vat-id-check` without it,
      and `GET …/history`, the latest first.
    - **`canonicalVatId`** in `@saasicat/core` gives a VAT number in the one form
      the platform stores, compares and checks it in — `atu 123.456-78` is
      `ATU12345678`. The platform settles every number with it, and a form asking
      whether a number changed compares with it too.
    - **`@saasicat/ui-vue`.** `TenantDetailPage` offers both corrections in a
      dialog that asks for the reason and then for the second factor, the check
      where an adapter decides and a number is held, and the subscriber's history.
      `useSubscriberCorrections` carries the sequences for your own pages.
      `AdminFormDialog` keeps a form open, without an error and without its
      `successMessage`, when its `submit` resolves `null` — a `submit` of yours
      that resolves `null` after a successful write resolves something else
      now, or the dialog stays open after it. A `successMessage` function given
      to `useAsyncAction` is passed what the call resolved, and an empty text
      announces nothing. `useAsyncData` takes a `subject` — a tenant's slug —
      whose change drops what was loaded at once: moving from one tenant to the
      next, the tenant page no longer shows the first one's subscriber, history or
      account while the next one's are read.

## 1.0.0-rc.24

### Major Changes

- f905b7f: Retire the pending version: a newer version is only offered

    A subscription keeps its plan version across every renewal until the
    subscriber takes another (`SC-SUB-024`); a newer version is an offer beside
    the plan (`SC-SUB-020`). The pending version — set by a notice job, accepted by
    the tenant, rolled forward at the end of the term — is gone with everything
    that carried it.

    - `POST billing/subscription/accept-pending-version`,
      `TenantSubscriptionWritePort.acceptPendingPlanVersion`,
      `useTenantBilling().acceptPendingPlanVersion`, `PendingVersionBanner`, the
      seven `pendingVersion*` strings of `TenantPlanSectionI18n`, the error code
      `NO_PENDING_PLAN_VERSION` and its refusal `noPendingPlanVersion` are removed.
      A switch is taken through `POST billing/version-offer/accept`.
    - `decideRenewal` and `clearPendingPlanVersionFields` are removed; a renewal
      keeps the version, and `computeNextPeriod` stays.
    - `SubscriptionUsageRecord`, `GET billing/usage` and `Subscription` carry no
      `pendingPlanVersion*` fields. `prisma-fragments/01-subscription.prisma` and
      `03-plan-versions.prisma` drop the seven columns and their relation, and
      `sql/1.0-a-newer-version-is-only-offered.postgres.sql` drops them from an
      existing database — run it once nothing reads them any more; it discards
      every pending version still recorded, accepted ones included.
    - `countByPlanVersionId` counts the version a scheduled change will bind
      (`pendingChangeVersionId`) beside the version bound, so an operator cannot
      edit a version somebody's switch is waiting for. Both adapters count it, and
      the persistence contract holds a store of your own to it; the harness seed
      writes it as `pendingChangeVersionId`.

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

### Minor Changes

- 60e875d: A retirement reminds a subscription once, 14 days before its date

    Where staying put costs a subscription something, the quarter-hourly run
    reminds it once, 14 days before the date it was told (`SC-SUB-034`). Staying
    put costs something where the replacement is dearer in the rhythm the
    subscription is billed in at that date, is not sold in that rhythm, or takes a
    feature away or lowers a quota. A price that rises only in another rhythm is no
    reason to remind. A run that did not happen on the day is caught up until the
    date. Nobody is reminded who has cancelled, switched, or leaves the version by
    the date through a change of their own. With
    `versionNotices.includeCron: false`, call `RetirementReminderService.remindDue`
    yourself.

    - **A third kind of notice.** `SubscriptionNotice` gains
      `version-retirement-reminder`: what the retirement notice said — its
      `billingCycle` the rhythm billed at the date, read again as the subscription
      stands when reminded — and `switchTerms`, what a switch taken now would cost,
      or `null` where the subscription cannot switch now. It is recorded like the
      others, with its recipients and channel, once per subscription and retired
      version. A `SubscriptionNoticePort` of your own narrows on `notice.kind`: one
      that treats every notice that is not an offer as a retirement would send the
      reminder as a second announcement.
    - **The plan cockpit** counts beside a retired version how many subscriptions
      were reminded: `RetirementProgress.reminded`, and the wording key
      `planDetail.versions.retiredProgress.reminded`.
    - `retirementCostsTheSubscription`, `retirementReminderDueAt` and
      `retirementReminderIsDue` in `@saasicat/core` give the rule and the day.

- d556622: A retired version's subscriptions move to the replacement at their date

    At the date each subscription was told, the platform moves it from the retired
    version onto the replacement, at the replacement's price, keeping its period
    and its term (`SC-SUB-031`). The quarter-hourly run that sends version notices
    does it, and catches up a run that did not happen; with
    `versionNotices.includeCron: false`, call `RetirementMoveService.moveDue`
    yourself. A subscription that has ended by its date, or whose own scheduled
    change takes it off the version by then, is left alone; a change scheduled for
    later survives the move.

    - **What a moved subscription pays.** A plan line of the retired version prices
      no period that starts on or after the date the subscriber was told: the period
      waits for the contract the move writes and is charged at the replacement's
      price, however late that contract comes (`SC-PRIC-062`). A contract a
      retirement writes adds no prorated difference.
    - **Switching early.** Until the date, a subscriber may switch to the
      replacement at once from the plan section — `POST /billing/retirement/switch`,
      for the tenant's administrators, audited as `SWITCH_TO_RETIREMENT_REPLACEMENT`
      (`SC-SUB-032`). The term stays. Where the replacement costs more, the contract
      holds the difference as a discount line until the date, so the subscriber
      pays what they paid until then (`SC-PRIC-063`); where it costs the same or
      less, its price applies from the next period. The switch opens after a trial,
      not while a change is scheduled, and ends the right to cancel without notice.
      New codes: `RETIREMENT_SWITCH_NOT_PENDING`, `RETIREMENT_SWITCH_IN_TRIAL`,
      `RETIREMENT_SWITCH_NOT_OPEN`, `RETIREMENT_SWITCH_CHANGED`.
    - **Ending a replacement.** A version subscriptions still move onto cannot be
      terminated before the day after the last of their dates:
      `PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES` (`SC-PLAN-029`). While a move onto
      it is past its date and not made, it cannot be terminated at all:
      `PLAN_TERMINATE_WHILE_MOVES_OVERDUE`.
    - **Audit.** Each move is recorded as `PLAN_VERSION_RETIREMENT_MOVE`, and a move
      that cannot be made once as `PLAN_VERSION_RETIREMENT_MOVE_FAILED`, by the new
      platform job actor: `AuditActor` is `AdminActor` or `PlatformJobActor`
      (`source: 'job'`, `userId: null`, tag `job:platform:retirement-moves`). An
      `AuditPort` of your own accepts a `null` user; the canonical
      `audit_logs.userId` already is nullable.
    - **`TenantSubscriptionWritePort.changePlanImmediate`** takes
      `keepsPendingChange`: the scheduled change survives the write, and one that
      only moves the rhythm on the plan being left follows the subscription to its
      new plan (`scheduledChangeAfterWrite` in `@saasicat/core`). It also takes
      `restoresQuotedVersion`, which binds the version named whether or not it
      still takes bookings: a move or a switch whose contract cannot be written is
      put back with it, onto the retired version, which is off sale. Both shipped
      adapters honour both and the persistence contract holds them to it; a port of
      your own has to.
    - **The plan cockpit** shows beside a retired version how many of its
      subscriptions moved, wait for their date, are overdue or ended
      (`SC-SUB-033`); `versionRetirements.list` answers `VersionRetirementView`
      with `progress`. The tenant usage carries `retirementSwitch`, and
      `useTenantBilling` gains `switchToReplacement`. New wording keys:
      `planDetail.versions.retiredProgress.*` and `versionRetiredSwitch*`.

- c3b87c8: Bind a scheduled change to another plan at the version it was quoted at

    A change scheduled for the end of the term bound whichever version of the
    target plan was in effect the day it came due. A version published in between
    reached the customer through a change they had confirmed at another price
    (`SC-CHG-022`).

    - The plan-change preview prices another plan at its version live now, read as
      a row, and names it as `target.planVersionId`; a change that keeps the plan
      names the version it keeps.
    - `schedulePlanChange` takes `pendingChangeVersionId` and stores it; the
      subscriptions table gains the column, with a foreign key to `plan_versions`.
      `1.0-a-scheduled-change-keeps-its-quoted-version.postgres.sql` adds it to an
      existing installation and gives a change already scheduled to another plan
      the version live and in effect when it runs. It finds that plan by its key
      in `plan_versions."planId"`, or — under the Prisma adapter's
      `normalized-plan-id` binding — through the row of `plans` carrying the key.
    - `ImmediatePlanChangeInput` takes `quotedPlanVersionId`: where set, and no
      version is kept by `keepsBoundVersion`, the write binds it rather than the
      version in effect — while it can still be booked for that plan on the day
      the change lands: a version of another plan, one that has ended
      (`SC-PLAN-016`), or one published ahead of a date that has not come yet is
      not bound, and the version in effect is. Materialisation passes the recorded
      version; a sale and onboarding pass `null`.
    - `DuePendingPlanChange` requires `pendingChangeVersionId`. A
      `PendingPlanQueryPort` of your own returns it, and a
      `TenantSubscriptionWritePort` of your own stores, clears and binds it; the
      persistence contract checks the binding against PostgreSQL.

- edb496b: Tell a subscriber once that a newer version of their plan is offered to them

    A subscription keeps its version, and a newer one is an offer beside the plan
    (`SC-SUB-020`). With `tenantBilling.versionNotices: { port }` the tenant's
    administrators now hear of it once, in the application's words
    (`SC-SUB-022`): when the offer appears — not when the version is published —
    so a version whose window opens later is told when it opens, and a
    subscription with a change still to land is told once it has landed. Each
    newer version is told once per subscription; there is no reminder.

    - `SubscriptionNoticePort` in `@saasicat/core` is the application's: it finds
      the tenant's administrators, words and sends the message, and answers to
      whom and through which channel. A throw is tried again by the next run; an
      answer with no recipients is recorded as told to nobody.
    - The platform keeps a record of every notice (`SC-SUB-023`) in the new
      `subscription_notices` table: the subscription, what it said, when it went
      out, to whom and how, one per subscription and subject. Adopt
      `prisma-fragments/17-subscription-notice.prisma` and run
      `sql/1.0-a-subscriber-is-told-once.postgres.sql`. Both bundles provide the
      record as `tenantBilling.subscriptionNotices`, which
      `notAdopted: ['SubscriptionNotice']` leaves out.
    - `VersionNoticeService.sendDue` sends what is due, across tenants inside the
      RLS bypass. `VersionNoticeCron` runs it every quarter of an hour where
      `ScheduleModule` is registered, and pauses under a maintenance lock;
      `includeCron: false` leaves it to a scheduler of the application's own.
    - `SubscriptionUsagePort.listBoundToEarlierVersions` is new and optional; both
      shipped adapters have it. Version notices over a port without it, or over a
      plan repository without `findVersionById`, refuse to start, and so does a
      start with no record (`version-notices.requires-notice-record`).
    - The persistence contract holds a notice record to one claim at a time. A
      harness gains the `subscriptionNotices` member, or declares
      `gaps: ['subscriptionNotices']`.

### Patch Changes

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

- 42b21ab: Give negotiated limits one shape, and report a stored value in any other

    The subscription fragment documented `customLimits` as
    `{ maxUsers?, maxVehicles?, maxStorageGb?, features? }`, while the
    platform reads `{ quotas?: { <quotaKey>: number }, features?: string[] }`
    — and `@saasicat/core` itself declared both. A consumer that followed the
    fragment stored limits the entitlement read nothing from, without an error.

    - `CustomLimits` in `@saasicat/core` is the one type, used by `Subscription`
      and `SubscriptionRecord`. `CustomLimitsShape` is gone from
      `@saasicat/nest/entitlement`; use `CustomLimits`. `Subscription.customLimits`
      was declared flat, which nothing ever read; it now has the shape that is
      applied.
    - Both adapters read the stored JSON through `readCustomLimits`. A key the
      platform does not read, and a quota value nothing can count, are left out
      and named in a warning, once per subscription: the tenant stays on its
      plan's limits rather than being blocked or handed an unlimited quota, and
      the operator sees what was not applied.
    - The fragment, `examples/notesapp` and the normative admin API schema document
      the shape that is read: `customLimits` in the application's subscription
      `PATCH` route and in `SubscriptionDetail` was a flat map of integers, and now
      refers to a `CustomLimits` schema. A repository test holds that schema to
      `CUSTOM_LIMITS_KEYS`, the keys the platform reads.
    - The persistence contract reads negotiated limits back, in the platform's
      shape and in one it does not read. Its `createSubscription` seed writer
      takes `customLimits`; a harness of your own writes it to the column.

## 1.0.0-rc.23

### Minor Changes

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

## 1.0.0-rc.22

### Minor Changes

- 37899b2: A subscriber's account records the charges its contracts give rise to

    A journal of what each subscriber owes (`SubscriberLedgerEntry`, optional):
    one charge per contract line and period — the plan, each add-on booking, a
    discount — derived from the contract in force, the billing windows and the
    bookings, net, with its currency and period, and written once however often
    and however concurrently it is derived (`SC-PRIC-053`). Every period is
    charged at the price in force when it starts, a skipped one too
    (`SC-PRIC-054`); nothing in a trial, without a contract, before a period
    starts or from a cancellation's effective date (`SC-PRIC-055`). A charge
    carries no tax; the invoice decides it (`SC-PRIC-056`). A discount is charged
    for the periods it was concluded for (`SC-PRIC-057`). A charge is rounded
    once and never edited (`SC-PRIC-018`, `SC-PRIC-020`). An account with no
    charge yet begins with the window its subscription is in, and nothing before
    it is guessed; an add-on is charged from its booking, but not from before the
    account begins (`SC-PRIC-058`).

    - `tenantBilling.chargeJournal: { ledgerRepository }` enables it beside
      `contractFreeze`, and `SubscriberChargeService.recordDueCharges(tenantId)`
      is what an application calls at activation and from its renewal job, before
      it moves a window and after. The platform calls it after onboarding and
      after an add-on booking, and where writing the contract after a booking
      failed, the call writes it again.
    - Onboarding writes the contract after the add-ons it books, so the contract
      names them.
    - `SubscriberLedgerRepository` in `@saasicat/core`, with both shipped adapters
      (`persistence.entitlement.subscriberLedgerRepository`), the Prisma fragment
      `15-subscriber-ledger.prisma` and the migration
      `1.0-a-subscriber-account-records-its-charges.postgres.sql`.
    - The persistence contract holds an adapter to it (`subscriberLedgerRepository`,
      gap `subscriberLedger`).
    - `@saasicat/spec` exports `subscriberLedgerSchema` in place of
      `tenantLedgerSchema`, which nothing read.

- 123ea4d: The operator sees a subscriber's charges on the tenant's page

    Where the platform keeps a charge journal (`tenantBilling.chargeJournal`) and
    shows tenants (`adminResources`), it serves `GET admin/tenants/:slug/charges`
    behind the administration's guards and announces it in the manifest as
    `charges.read`. `TenantDetailPage` then shows a section with the charges of the
    tenant's subscriber, newest first: the title of each charge's contract line,
    its period, what made it arise, when it became due, and its net amount — and
    whose account it is, by customer number and legal name. There is no total:
    without invoices and payments, a sum would be read as what is owed. Without
    the journal, neither the route nor the section exists.

    The read runs inside `RlsBypassPort`, because an operator's request is scoped
    to no tenant. Where your ledger, subscriptions, contracts or subscribers carry
    a row-level policy, your implementation of that port has to lift it there.

    New exports: `SubscriberAccountService` and `SubscriberAccountModule` from
    `@saasicat/nest/billing` — mounted by hand, the module needs `RlsBypassPort` in
    scope and does not start without it — the `AdminSubscriberAccount` types and
    `SUBSCRIBER_ACCOUNT_CAPABILITY` from `@saasicat/core`, `useTenantAccount` and
    `tenantsResource.charges` from `@saasicat/ui-vue`.

    `admin-api.openapi.yaml` resolves its references to the JSON Schemas from the
    `schemas/` directory they ship in. The manifest response pointed beside it,
    where no file is, so a bundler or client generator that dereferences the
    document stopped there.

## 1.0.0-rc.21

### Major Changes

- 4264bfd: Hold a promo code for a checkout until the payment is confirmed

    A sign-up concluded its checkout offer when the gateway confirmed the payment
    method, and redeemed the offer's promo code there. When the code's last
    redemption went to somebody else in between, the redemption refused, the
    conclusion was undone, and the customer had entered a payment method for
    nothing.

    - `startCheckout` takes `checkoutOfferId`, the offer the sign-up concludes.
      The offer's promo code is held from that step, before the gateway's form
      opens, until a confirmation of that form can no longer arrive — at Stripe
      the form's 24 hours plus the three days Stripe retries a webhook — so an
      abandoned form gives its slot back once nobody can pay on it. A code that
      cannot be held refuses the step with `PROMO_CODE_NOT_REDEEMABLE` and its
      `reason`, and no form is opened. A start that fails gives back at once the
      slot it took; a slot a form opened before holds stays with that form, and
      starting step 4 again never shortens it.
      `CheckoutOfferService.holdPromoCode` takes a hold directly.
    - Breaking: `PaymentMethodSetupSession` carries `confirmableUntil`, the last
      moment a confirmation of the session can arrive, or `null` for a gateway
      that states none, which holds the slot for the checkout's lifetime.
      `StripePaymentGateway` reports the session's `expires_at` plus Stripe's
      three days of webhook retries; a gateway adapter of your own has to state
      it.
    - The conclusion redeems the code on the held slot, as the application's
      `redeemInTransaction` in `within` runs today — also when the code was paused
      or ran past its validity since the checkout started. A slot the conclusion
      does not redeem is given back before it commits, and a conclusion that fails
      keeps the slot for its retry.
    - A held slot counts against `maxRedemptions` beside the redemptions. A code
      whose remaining slots are held refuses new checkouts with `EXHAUSTED` and
      stays `ACTIVE`, and gets its slots back as checkouts conclude, change their
      code or their holds run out. The admin list shows the held slots beside the
      redemptions, the statistics carry `held`, and a code a checkout holds a slot
      of is not deleted.
    - Breaking: `PromoCodeRecord` carries `heldCount`; a `PromoCodeRepository` of
      your own reports 0 when it keeps no holds. Holds are the new
      `PromoCodeHoldRepository`, which both shipped adapters provide as
      `promo.holdRepository`, and which the persistence contract holds against
      PostgreSQL — declare `gaps: ['promoCodeHolds']` in a harness without it.
    - Run `sql/1.0-a-promo-slot-is-held-through-checkout.postgres.sql` before
      `db push`: it adds `promo_codes.heldCount` and the `promo_code_holds` table,
      and does nothing on a second run.

    Changing a promo code is held to the rules creating one is: a percentage
    between 0 and 100, an amount above 0 and below the lowest price it can apply to
    unless an invoice of zero is allowed. Redeeming refuses where the preview
    refuses, with `WOULD_PRODUCE_ZERO_INVOICE`, and records at most the price it is
    redeemed against. A change that only pauses a code is always accepted.

### Patch Changes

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

## 1.0.0-rc.20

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

## 1.0.0-rc.18

## 1.0.0-rc.17

### Major Changes

- 79ec7c4: Take a subscriber's payment method through a payment gateway

    A payment method is entered in the gateway's own form, and SaaSiCat keeps the
    gateway's reference to it for the subscriber, with masked details only.
    Self-registration asks for the billing address and the payment method in step
    4, and activates once the gateway confirms the payment method: the account,
    subscriber, tenant, subscription and payment method are written on the
    transaction the confirmation is claimed on, so a failure rolls all of it back
    and the gateway's retry activates.

    - New `payments` block in `config/saas.yaml` naming the gateway accounts and the
      `returnUrlOrigins` a success or cancel URL has to be at, and
      `SaaSiCatModule.forRoot({ payments: { gateways } })` binding one
      `PaymentGateway` per account. `PaymentsModule` in `@saasicat/nest/payments`
      mounts `POST /webhooks/payment/:account`, which needs the application created
      with `rawBody: true` and a global auth guard that lets
      `isSaaSiCatPublicRoute` through. `DevPaymentGateway` confirms on the spot for
      development and refuses `NODE_ENV=production`.
    - A start refuses gateways that do not match the accounts in the file, and a
      payment method in use or a waiting sign-up at an account no longer named.
    - `GET` and `POST /billing/payment-method` behind the new billing permission,
      held by the tenant's administrator unless `billingPermissionGuards` says
      otherwise. `TenantPlanSection` shows the payment method to whoever holds it,
      through the new `useTenantPaymentMethod`.
    - Breaking: `PaymentProvider`, `PaymentWebhookDto` and
      `PendingRegistrationService.handlePaymentEvent` are removed, and
      `RegistrationModule.forRoot` no longer takes `paymentProvider` or
      `paymentEventLog`. `ActivationOrchestrator.activate` receives `{ tx }` and
      writes on it; `CheckoutOfferService.conclude` takes `tx`.
      `PendingRegistrationRepository.findByCheckoutSession` takes the gateway
      account, `delete` takes `tx`, and `findOpenCheckoutAccounts` is new. A
      duplicate callback is logged, no longer audited as
      `PAYMENT_DUPLICATE_IGNORED`. `startCheckout` requires
      `billingDetails`. `PaymentEventLog.tryClaim` becomes `claim(claim, tx)`.
    - A tenant's change records the setup it opened, and a confirmation is recorded
      only for the account, session and subscriber of an open setup. A gateway
      session is confirmed once, however many events report it: a partial unique
      index in `sql/constraints.postgres.sql` makes the second confirmation a
      duplicate rather than a second payment method. A confirmation that changed
      nothing gives the session back through `PaymentEventLog.releaseSession`, so
      the event that does belong to it is still handled.
    - Breaking: the `SubscriptionPaymentMethod` fragment is removed.
      `SubscriberPaymentMethod`, `SubscriberPaymentMethodSetup` and
      `PaymentEventLog` are in `14-payments.prisma`;
      run `sql/1.0-a-payment-method-is-a-gateway-reference.postgres.sql` before
      `db push`, and drop `subscription_payment_methods` once nothing writes there.
    - Fixed: a fresh database no longer stops at the settings migrations — the
      order-number migration leaves a database without `settings_changes` alone,
      and the table is created with its `seq`.

    See `docs/guides/upgrade-to-1.0.md`.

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

## 1.0.0-rc.15

## 1.0.0-rc.14

### Major Changes

- cd89334: Every tax rate is a percentage, and nothing reads one in another unit

    19 means 19 % in `config/saas.yaml`, the catalogue, a checkout offer's
    `priceBreakdown.vatRate`, a contract's `priceSnapshot.vatRate` and
    `ContractLineItemRecord.taxRate`. A rate is never read as a fraction or
    converted from one.

    - `config/saas.yaml` refuses a `vatRate` between 0 and 1, the shape of a
      fraction such as 0.19.
    - `SubscriptionContractService` refuses a contract whose `priceSnapshot.vatRate`
      or any line's `taxRate` is not a percentage, with
      `SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT` — frozen from the catalogue,
      concluded from an offer or handed over by a caller. An offer the server
      priced passes.
    - `vatPercentFromOfferRate` is removed from
      `@saasicat/nest/subscription-contract`.
    - `getPlanPriceGross` computes through `grossFromNet` and refuses a rate that
      is not a percentage, the catalogue's or an override, with
      `SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT`.
    - `1.0-line-items-record-their-money.postgres.sql` records the snapshot's rate
      as it stands and refuses a contract whose rate is outside 0 to 100 or
      between 0 and 1, naming it; it needs the rate, not the totals. It converts
      nothing: an installation that stored fractions converts them before running
      it. The pre-flight query in the upgrade guide reports the same contracts.

## 1.0.0-rc.13

## 1.0.0-rc.12

## 1.0.0-rc.11

## 1.0.0-rc.10

### Major Changes

- d4b294e: A contract line records the currency and the tax it was booked with

    `ContractLineItem` gains three required columns — `currency`, `taxRate` and
    `taxAmount` — and `ContractLineItemRecord`, `NewContractLineItemData` and
    `InvoiceLineItemSnapshot` gain the matching fields. An installation configures
    one currency and one rate at a time, so a line never chooses them; what the
    column is for is that a row keeps meaning what it meant after either is
    changed, which is why changing a currency once contracts exist is a migration
    rather than an edit.

    `taxRate` is stored even though net and gross both are, because the ratio
    between them is not the rate: it cannot be reproduced for a gross that was
    rounded, it cannot express an exempt or a reverse-charge line, and it does not
    survive a rate change. `taxAmount` is the gap between the line's own net and
    gross, so the row cannot disagree with itself and no reader rounds a second
    time.

    **Run `sql/1.0-line-items-record-their-money.postgres.sql` before `db push`.**
    The columns are NOT NULL, which `db push` cannot add to a table that already
    holds rows. The migration adds them, fills them from each line's own contract —
    `priceSnapshot` already records the currency and the VAT rate that were agreed
    — and only then makes them required. It refuses, naming the contract, where a
    snapshot states no currency or a rate that is not a number between 0 and 100,
    rather than inventing one; and it does nothing at all on a second run.

    **If you implement the persistence ports, your build breaks here.** A
    repository adapter has to read and write the three fields.
    `ContractFreezeSourcePort.loadBookedBundles` deliberately does not: its
    `lineItems` are now `PricedContractLineItem`, the same shape without them,
    because a source prices what it sells and the platform records the
    installation's currency and rate. An adapter that annotates its result as
    `NewContractLineItemData[]` needs that annotation dropped or changed.

    **The rate is recorded in per cent on both paths, which the checkout path did
    not do before.** A checkout offer prices its lines as `net * (1 + vatRate)` and
    so states the rate as a fraction, while the catalogue states per cent; recorded
    as they stand, one column would hold both. Which unit an offer's breakdown
    carries is now read off that breakdown's own totals rather than assumed.
    `SubscriptionContractPriceSnapshot.vatRate` is unchanged and still carries
    whichever unit the contract was concluded with — it now says so — and
    `ContractLineItemRecord.taxRate` is the one that is always per cent.

    **`SubscriptionContractService.create` refuses a line that disagrees with its
    contract.** `SUBSCRIPTION_CONTRACT_LINE_ITEM_TAX_MISMATCH` where `taxAmount` is
    not exactly `priceGross - priceNet`, and
    `SUBSCRIPTION_CONTRACT_LINE_ITEM_CURRENCY_MISMATCH` where the line's currency is
    not the one the contract was priced in. Both platform paths satisfy them, so
    these only reach a caller supplying its own line items — but a contract is
    append-only, and an invoice stating one currency in its total and another on
    every line is a record nobody can correct afterwards.

    `@saasicat/spec` also ships `schemas/tenant-ledger.schema.json`, naming the
    shapes of a per-tenant account — a charge, a payment, the origins a charge can
    have, and the account read model — with the generated types in `@saasicat/core`. A
    payment carries no tax split: the net, the rate and the tax belong to the
    charges it settles, and asking a payment for them would make an integrator
    write a number nobody knows. Nothing reads the shapes yet; the persistence and
    the service that writes charges follow.

### Minor Changes

- 7c7b06c: A configuration change is reported to the people the file names

    `config/saas.yaml` gains an optional `notifications.settingsChanged` list of
    addresses. When a start finds the applied settings changed since the previous
    start, each address is mailed what moved — every leaf with both values, the
    file it came from, and when the start noticed it — through a new `EmailPort`
    bound as `adapters.email`:

    ```yaml
    notifications:
        settingsChanged: [ops@example.com]
    ```

    ```ts
    SaaSiCatModule.forRoot({ adapters: { email: MySmtpEmailPort } });
    ```

    `EmailPort` is one method, `send({ to, subject, text })`; the platform composes
    the text, in English like every other diagnostic it writes. It is not part of a
    persistence bundle, because mail is not persistence.

    **The record is unconditional; mail is the addition, never the substitute.** The
    change is written to `settings_changes` before any mail goes out, and a mail
    that cannot be sent is logged without stopping the others or the boot. Name
    addresses and bind no port, and the boot log says once that they reach nobody.
    Name nobody, and nothing is said: in-app only is what an installation of one
    operator asked for, and a warning at a correct configuration teaches people to
    skip warnings.

    **A recorded change survives until an operator acknowledges it.**
    `POST /admin/settings/changes/{id}/acknowledge` marks it seen with who and
    when, keeps its first author when repeated, and is written to the audit trail as
    `SETTINGS_CHANGE_ACKNOWLEDGE`. It answers `404 SETTINGS_CHANGE_NOT_FOUND` for an
    id nothing recorded — and for an installation that keeps no record at all.

    The list is itself a setting, so moving it is a change like any other — and the
    mail about it goes to both lists: an address added learns everything from then
    on, and an address taken off is told that once rather than going quiet.

- 5936288: A read-only settings screen: what is running, since when, and from where

    `SettingsPage` joins the standard pages at `/admin/settings`, under _System_ in
    the sidebar, mounted by `standardAdminChildren()` like the others. It answers
    the question an operator has after editing `config/saas.yaml`: has it landed?
    The moment the running configuration was applied and the file it came from are
    the first things on the screen — the timestamp is the requirement, not
    decoration — followed by what changed between two starts, leaf by leaf with
    both values, and the running values themselves as the file spells them.

    It edits nothing, and it will not: the file is the one place a setting lives.
    The one action is marking a change as seen, which records who and when and is
    audited. An installation whose adapter keeps no record is told so and still
    sees its running values; a record that describes an earlier configuration is
    named as stale rather than shown as current.

    The page reads the `settings` resource — `GET /admin/settings` and
    `POST /admin/settings/changes/{id}/acknowledge` — through the registry, so it
    takes one optional prop, `resources`, and no callbacks. `settings` is a new
    `StandardPageKey`; the platform grants `settings.read` unconditionally, so an
    app that passes `includeSettingsController: false` answers `GET /admin/settings`
    itself and keeps the sidebar entry. Labels ship in English and German under the
    new `settings` message namespace.

- 3a700a4: The platform records the configuration it applied

    `config/saas.yaml` says what should be true. Until now nothing said what IS
    true, and somebody who edited the file an hour ago had no way to tell whether
    it had landed. At every start the platform now records the settings it applied
    — everything in the file but the plans and the features, with the environment
    references resolved — together with a `sha256-…` fingerprint over them, the
    moment they took effect and the file they came from.

    Three states, and almost every start is the middle one: no record → written;
    same fingerprint → nothing happens, and `appliedAt` keeps saying when these
    values took effect; different → the record is replaced and the difference is
    written down, leaf by leaf with both values, in `settings_changes`. The
    fingerprint covers the settings and not the catalogue, so a plan added to the
    file is not a configuration change — and it covers the resolved values, so a
    production variable that moved the notice period is one.

    **The record is a mirror, never a source.** Nothing reads a setting out of it;
    a record that disagrees with the file changes nothing about what runs, and a
    test holds the port to the module that writes it and the endpoint that shows
    it. `GET /admin/settings` is that endpoint: the running settings, their
    fingerprint and source, `appliedAt` where the record matches what is running,
    and the recent changes with what moved. It sits behind `controller.guards`
    like the manifest and discovery, and `includeSettingsController: false` leaves
    it out for an app that serves the path itself — the record is kept either way.

    **Two tables, one migration.** `applied_settings` holds one row — the
    installation's, held to one by a `CHECK` rather than by convention — and
    `settings_changes` one row per start that noticed a change. Run
    `sql/1.0-the-applied-settings-are-recorded.postgres.sql` once, before
    `db push` where you use one; it is safe to run again and does nothing on a
    database created from the reference schema. On the Prisma path, copy the two
    models from `prisma-fragments/12-applied-settings.prisma`.

    `AppliedSettingsPort` is a new port in `@saasicat/core`, served by both
    `prismaPersistence()` and `drizzlePersistence()` as `core.appliedSettings` and
    held to the same executable contract. It is optional in the bundle: a
    persistence adapter written before it existed still starts, and the platform
    says once, at boot, that it is not recording. `SaaSiCatAdapters.appliedSettings`
    overrides the bundle's slice like the other core ports.

    `loadPlanCatalogFromFile` now remembers the absolute path it read a catalogue
    from — `catalogSource(catalog)` returns it — which is what the record names as
    the source. A catalogue handed in as an object, or through `dbCatalog`, is
    recorded as coming from code, not from a path the platform did not read.

    `@saasicat/core` also gains `settingsSubtreeOf`, `canonicalJson` and
    `diffSettings`, the pure functions behind the fingerprint and the difference.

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

## 1.0.0-rc.8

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

### Minor Changes

- 2754055: A subscription is billed on a day, and February no longer takes it

    Period boundaries read their day from the previous boundary, and the previous
    boundary had already been clamped to fit a shorter month. So a subscription
    starting on the 31st was billed on the 28th from its first February onwards —
    and on the 28th for the rest of its life. Three days lost once, silently, with
    every later date measured from the wrong one: the renewal window, the notice
    deadline, and the contract end a customer is told about.

    `Subscription.billingAnchorDay` holds the day. It is written when a period
    window opens — at activation and at a plan change that resets the window — and
    never by a renewal, because reading its own previous result is exactly the drift
    it exists to stop.

    The anchor is a **day number**, clamped down where the month is too short and
    not consumed by that clamp. An anchor of 31 gives 28 February and then 31 March.
    An anchor of 30 gives 30 October, not the 31st: it is "the 30th", not "the end
    of the month".

    The cancellation rules read it too. A declaration made after a configured notice
    window lands one period past the term end, and that step used to take its day
    from the term end alone — which, in the month after a short one, has already
    been clamped. An anchor-31 subscription whose term ended 28 February was cut to
    28 March rather than 31 March: three days short of the period the customer had
    just been charged for. `CancellationInput` and `SubscriptionUsageRecord` carry
    `billingAnchorDay` for that.

    `advanceOneCycle`, `periodEndAfter` and `periodEndWithMinLead` take the anchor as
    an optional last argument, and `PeriodRollInput` carries it. Omitted, every one
    of them behaves exactly as before — so the column is additive, and an app that
    does not read it keeps what it has.

- d492281: A bundle runs in step with the plan that pays for it

    A booked bundle had no period of its own. It was billed alongside the plan by
    convention, which held only for as long as every bundle was billed in the plan's
    rhythm. `subscription_bundles` now carries `billingCycle`, `currentPeriodStart`
    and `currentPeriodEnd`, and one rule governs them: a bundle's periods end on the
    day the plan's do. The first is short, from the booking to the next occurrence of
    that day, and is charged pro rata for exactly that stretch; every one after it
    runs anchor to anchor, and the last lands on the day the plan ends. Aligning at
    booking means a bundle never has to be trimmed at the end, which is the case
    where somebody was committed to more than they received.

    A bundle may run in a shorter rhythm than its plan and never a longer one, so a
    yearly bundle beside a monthly plan is refused with `BUNDLE_CYCLE_EXCEEDS_PLAN`
    rather than modelled. The tenant preview now accepts the same `billingCycle` the
    booking has always accepted — without it, asking for a monthly bundle beside a
    yearly plan was quoted the yearly price, prorated across the plan's year, and
    then charged the monthly one. It also prorates against the bundle's own cycle
    rather than the plan's, and states what the booking commits to before it is
    confirmed: the first period's end, the plan's end where there is one, and that a
    period cut short by the plan ending is not refunded.

    A bundle version can no longer be published without a price, and the gate asks
    two questions rather than one. `BUNDLE_VERSION_NO_PRICE` refuses a version from
    which nothing resolves at all. `BUNDLE_VERSION_NOT_PRICED_FOR_PLAN` refuses one
    that a plan it is offered to could not buy — the plans come from the version's
    own compatibility, the cycles from the prices each plan version carries, so a
    bundle priced monthly only and offered to a plan sold yearly is caught at the
    operator's desk instead of a tenant's checkout. A booking whose plan and rhythm
    resolve no price is blocked with `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`, in the
    preview and in the route, instead of handing the features over for nothing.

    `computeNextBundlePeriod` is the decision half a renewal job calls, mirroring
    `computeNextPeriod` for the plan. It both rolls a period that is over and opens
    the first one for a bundle booked while its plan had no period — during a trial,
    or before sales finished — which would otherwise keep granting its features
    without ever acquiring a window to bill them in. It declines for a booking
    billed with the plan, one whose plan has no paid period yet, one still running,
    one whose cancellation has landed, and one whose plan has ended.

    The window it returns stops at whichever ends the booking first — the plan's end
    or the booking's own declared cancellation — and advances to the first boundary
    after `now` rather than by one cycle, so a job that missed several months
    catches up in a single write.

    A plan change is blocked with `BUNDLE_CYCLE_EXCEEDS_PLAN` while an active
    booking's rhythm would not fit the target cycle. The rule was previously
    enforced only where a bundle is booked, so a yearly add-on survived a move from
    a yearly plan to a monthly one and sat in a state the model calls impossible.

    Cancelling a booking now takes effect at the end of the booking's own period
    rather than the plan's. For a monthly bundle beside a yearly plan those are up
    to eleven months apart, and reading the plan's boundary kept a cancelled booking
    committed and billed until the annual renewal.

    `addBundle` and `previewAddBundle` now take `{ minimumTermMonths?, billingCycle? }`
    where they took a bare `minimumTermMonths`, and `useTenantSubscriptionBundles().add()`
    accepts the same rhythm. Until they did, no shipped client sent one, so a bundle
    priced monthly only read as unpriced to every tenant on a yearly plan and the
    case this alignment exists for could not be completed at all.

    Existing bookings need a backfill; `docs/guides/upgrade-to-1.0.md` carries the
    statement, the one call to add to the renewal job, and says which rows to leave
    alone.

## 1.0.0-rc.6

### Minor Changes

- a56af36: A term is a term: minimum term, notice period, and when a change lands

    The rules a subscription runs by were partly implicit and partly in the wrong
    layer. This makes them explicit and puts each one where it can be read.

    **An immediate change may improve the service; it may not shorten the
    commitment.** `changeType` collapsed "a better plan" and "a shorter period" into
    one word, so moving from a yearly STARTER to a monthly PRO classified as
    `UPGRADE`, applied immediately, and ended the yearly commitment early. Plan
    direction and cycle direction are two answers now (`planDirection`,
    `cycleDirection` on the preview), and only an upgrade that does not shorten the
    cycle takes effect today. A trial is the exception, because it commits to
    nothing: its cycle says how it will be billed once it converts, not a period the
    customer is inside, so an upgrade during a trial takes effect at once whichever
    cycle it picks.

    **A cancellation is a declaration; when it lands is decided, not asked for.**
    `POST /billing/cancel` no longer accepts `immediately` — a tenant could use it to
    end a term they were inside. The date comes from the minimum term and the
    configured notice period. `useTenantBilling().cancelSubscription()` therefore
    takes no argument and returns the dates instead.

    **`canceledAt` and `canceledEffectiveAt` are two fields.** They were one, which
    made a subscription cancelled in month three of a year look finished — it runs,
    is billed and keeps every entitlement until the term ends. `Subscription` gains
    `minimumTermUntil` and `canceledEffectiveAt`; the renewal reads the second, so a
    declared cancellation no longer stops a period from rolling and a landed one
    does.

    **A notice period is configurable and zero by default.** `cancellationNoticeDays`
    on the billing module. With no window there is no door to be shut out of; where
    one is configured the cut is hard, and a declaration made after it lands at the
    end of the _following_ period.

    **A trial has an end, not a term.** A trial carries a period end like any other
    subscription, and reading it as a commitment made the two rules a customer meets
    disagree: a plan change during a trial applies at once because there is nothing
    to protect, while a cancellation was measured against a term that does not
    exist. With a notice period configured that was not a difference of weeks — a
    trial ending inside the window is already past its deadline, so cancelling a
    yearly-cycle trial bought a year. A trial's cancellation now lands when the
    trial does, and no notice window applies to it.

    **A prorated upgrade never asks for less than nothing.** The formula is
    unchanged — `(target − current) × remaining ÷ period` — and its result is now
    floored at zero, with `rawDeltaNet` and `isFree` beside it so a page can say
    "free upgrade" rather than showing a credit this platform does not pay. `isFree`
    is strictly negative: a change that costs exactly zero, because the two plans
    are priced the same, is not a free upgrade but a change with no price
    difference, and those are two different sentences to somebody deciding.

    **The tenant sees what happens and when.** Three changes arrive later than a
    reader expects — an upgrade with a shortened cycle, a downgrade, a cycle change
    — and each is acknowledged rather than announced: the consequence is the
    heading, the date is in bold, and the confirmation stays locked until it is
    ticked. A downgrade lists the features it costs. A cancelled subscription shows
    its end date instead of the word "cancelled".

    **The timing never travels from the client.** `POST /billing/plan` no longer
    accepts `effectiveImmediately`, and `useTenantBilling().changePlan()` no longer
    takes it: the route derives the timing from the same preview the wizard renders.
    It used to branch on the flag under a comment promising the server-side check
    "prevents bypass via a direct API call" — it checked the blockers and left the
    one decision that carries money to the caller.

    **A period boundary on a month end stays on a month end.** `advanceOneCycle`
    overflowed: 31 January plus a month was 3 March, and 29 February plus a year was
    1 March. Pre-existing, invisible while the result was only a period boundary,
    and reported to a customer as a contract end date now.

    **Cancelling twice does not move the date.** A repeat returns the existing
    cancellation and writes nothing. With a notice period configured, recomputing it
    against a later `now` could land it a whole period further out — an on-time
    declaration landing January 2027, retried after the deadline, became January 2028.

    **The date the page showed is the date that applies.** `POST /billing/cancel`
    accepts an optional `expectedEffectiveAt` and refuses with
    `CANCELLATION_TERMS_CHANGED` when its own answer differs, so a dialog opened
    before a notice deadline and confirmed after it cannot deliver a date the
    customer never saw. Where the answer _is_ the moment of asking — a subscription
    with nothing left to run — the check accepts any reading of the clock up to now
    and refuses only a date still in the future; comparing those two readings for
    equality would refuse every confirmation, including each retry.

    **A cancellation written before the fields split is still a cancellation.**
    `GET /billing/usage` applies the same fallback the renewal and the cancel route
    apply, so a row whose effective date sits in `canceledAt` reports it. Read
    strictly, it told the page nothing had been cancelled — which hid the end date
    and went on offering to cancel it again.

    **Both enforcement paths see the end, and a cached answer does not outlive
    it.** Entitlements are enforced along two paths, and a rule written in one is
    enforced in half the applications: `StaticFeatureGuard` and
    `EnforceQuotaInterceptor` — what an app gets without registering tenant billing
    — reach their plan through `SubscriptionPlanResolver`, which asked only whether
    the status was `ACTIVE` or `TRIAL`. It reads the cancellation too now, and takes
    the same `canceledEntitlementPlan` floor, because two paths that disagree about
    what a cancelled subscription keeps would be worse than either answer alone. And
    a cached limits entry is capped at the cancellation's effective moment: every
    other thing that changes those limits is a mutation and invalidates the cache,
    while a date arriving is not, so the old features were served for up to a minute
    past the end of the contract.

    **A cancellation that has taken effect ends the entitlements.** It did not.
    Nothing on the entitlement path read a cancellation, so a subscription that
    ended last January was granted exactly what it was granted while active — same
    plan, same features, same quotas, and `FeatureGuard` let it through. The root
    was that `SubscriptionRecord`, the record that path reads, carried neither date;
    it now requires both, so an adapter cannot omit them silently. A landed
    cancellation grants nothing by default, and `canceledEntitlementPlan` on
    `EntitlementResolutionConfig` names a floor for installations that want one — a
    read-only tier to export from, a free plan to fall back to. A cancellation that
    is merely declared still changes nothing, which is the same rule as before.
    `@saasicat/adapter-drizzle` gained the two columns in its query map to supply
    them. **This removes access from tenants whose cancellation has already landed**;
    [the upgrade guide](https://github.com/uelker70/saasicat/blob/main/docs/guides/upgrade-to-1.0.md)
    carries the query that lists
    them.

    **Nothing rolls onto a subscription whose term is over.** A plan _version_
    published before the customer cancelled still comes due afterwards, and the
    renewal decision read only the version's own dates — so it rewrote the plan of a
    subscription that had ended. `decideRenewal` reads the cancellation now, the way
    `computeNextPeriod` beside it already did, and `RenewalSubInput` carries the two
    dates for it. The tenant route that accepts a pending version refuses the same
    case, and the page stops offering the banner that leads to it.

    **The page tells an ended subscription from a cancelled one.** Nothing
    transitions the status column when a cancellation lands, so a subscription that
    ended last month still reads `ACTIVE` there. The tenant plan card believed it: a
    positive badge, a next billing date, and a sentence promising nothing would
    change before a date already in the past — beside a "change plan" button whose
    route now refuses. It reads the date instead, shows the subscription as ended,
    and offers neither act. A cancellation still to come is unaffected and says so:
    that subscription runs, is billed and keeps everything until the date.

    **A repeated cancellation no longer explains itself with a date it cannot
    know.** The repeat reports what is stored — that it was already cancelled, and
    when it lands. `termEndsAt`, `noticeDeadline` and `afterNoticeDeadline` are null
    there, because the decision behind them was taken once against a `now` that has
    passed; deriving them from the effective date reported a declaration that landed
    a period late as an on-time one. `CancellationResultShape.afterNoticeDeadline`
    is therefore `boolean | null`.

    **The till closes with the subscription, and the ledger stays open.** A bundle
    is bought, priced and given a minimum term of its own, and it grants its
    features through the parent — which grants nothing once its cancellation has
    landed. Booking, pricing a purchase and reactivating are refused there;
    listing, cancelling and pricing a cancellation stay open, because a tenant who
    has left still has bookings to recognise and invoices to explain.

    **A bundle cannot commit past the subscription that pays for it.** A twelve-month
    default term on a subscription ending in three weeks binds a customer to
    something with three weeks left to give, and once the parent ends the booking
    grants nothing. The term is clamped to the parent's end rather than the purchase
    refused: somebody who cancelled for the end of the month may still want a bundle
    for this month, and a bundle is priced per period rather than per term, so a
    shorter commitment cannot overcharge them. `addBundleToSubscription` takes
    `parentEndsAt`.

    **A frozen contract ends when the subscription does.** Left active, it outlived
    the agreement it froze: entitlement resolution granted nothing while
    `getActiveInvoiceSnapshotForTenant()` went on reporting a live contract — two
    answers to "is this customer under contract", and the one that bills said yes.
    Every later freeze carries the ending too: a plan change on a cancelled
    subscription is allowed, and each one supersedes the contract with a fresh one —
    uncapped, that successor lost the ending and the repair held exactly until the
    next change. `freezeOnPlanChange` takes `endsAt`. And a cancellation that was
    already recorded repairs its contract on the next attempt, because only the
    request that wins the cancellation write reaches the hook: a row written before
    this existed, or a retry after the non-fatal contract call failed, would
    otherwise never be capped at all.

    `ContractFreezePort` gains `endOnCancellation`, and the cancel route calls it
    with the same effective date, non-fatally as every other use of that port. It
    ends the contract _by date_: `TerminateSubscriptionContractData.status` accepts
    null, and the active lookup is already a window, so a cancellation declared
    months ahead leaves the agreement findable until it lands. Writing a terminal
    status there would be the opposite mistake and the worse one — the customer is
    still under contract, still paying, and it would have vanished from every lookup
    the moment they declared.

    **Onboarding is a first activation, and a contract that is over is not one.**
    The route refuses a subscription whose cancellation has landed, and its write —
    the atomic one, which is the path a real adapter takes — claims the row against
    the cancellation the route read, exactly as the plan change does. Both halves
    were missing: the guard lived on the plan route only, and the claim had been
    added to the sequential fallback while the preferred path updated
    unconditionally. `ApplyOnboardingSelectionInput` carries `expectedCanceledAt`
    and the result answers `claimed`.

    **A plan change decided against one state is not written into another.** The
    route reads the subscription, computes a preview and decides three things from
    the cancellation — whether the change is refused, whether the cycle may move,
    whether a fresh period is opened — and only then writes. A cancellation arriving
    in that window made all three answers about a state that no longer existed, and
    the write went ahead: a plan term recorded past the date the subscription ends.
    `ImmediatePlanChangeInput` and `ScheduledPlanChangeInput` carry
    `expectedCanceledAt`, both writes claim the row only while that still holds, and
    a lost claim answers `SUBSCRIPTION_CHANGED` instead of overwriting. The boundary
    itself is re-read immediately before the write: the claim compares `canceledAt`,
    which a passing minute does not change, so a cancellation recorded earlier and
    landing while the preview was computed would have satisfied it.

    **The preview says what the write will refuse.** A cancelled subscription
    cannot change its billing cycle, and until now only the write said so — a reader
    picked the cycle, read the consequence, ticked the acknowledgement and met a 409
    on confirm. The preview carries the restriction as a blocker, which is what the
    wizard reads before it lets anyone past the first step.

    **A subscription that has ended is not an active tenant.** Both adapters counted
    by status alone, and a landed cancellation leaves the status at `ACTIVE` — so a
    plan's tenant count in the SuperAdmin UI carried every customer who had ever
    left, and grew for ever.

    **A cancellation is declared once, even when it is declared twice at once.**
    The route checks whether one exists and then writes, and those are two moments:
    two requests could pass the check before either wrote. Either side of a notice
    deadline that costs a billing cycle, the second write replaced an on-time date
    with one a period later. The write is a conditional claim now — one statement,
    `canceledAt` and `canceledEffectiveAt` both still empty — and a declaration that
    loses it reads back what the winner wrote. `TenantSubscriptionWritePort` answers
    `alreadyCanceled` for that.

    **A cancelled subscription cannot change its billing cycle.** The cancellation
    was measured against the term of the cycle it was declared under. A monthly
    subscription ending on the 1st, upgraded to a yearly plan, is an immediate
    change — the plan goes up, the cycle gets longer — and it produced a contract
    that contradicted itself: `YEARLY` beside the monthly period the cancellation
    closes, with a year's price prorated across the days left in it. The route
    answers `CANCELLATION_LOCKS_THE_CYCLE`; the plan may still move on the cycle it
    was sold in.

    **The tenant page follows the boundary instead of the last render.** Whether a
    subscription has ended is a question about the clock, and a clock read inside a
    computed is not a dependency of it — a card left open across the effective
    moment kept saying "runs unchanged" and kept offering a plan change the route
    refuses. The moment is scheduled now, in hops below the platform's timer limit,
    and the timer is cleared with the component.

    **A cancellation is a boundary, and two writes used to cross it.** A plan change
    and a cancellation are two decisions about one subscription, and neither could
    see the other. A subscription that had already ended still accepted an
    upgrade — applied, prorated and charged — while entitlement resolution granted
    nothing, because it reads the cancellation and the route did not; that route now
    answers `SUBSCRIPTION_ENDED`. An immediate change on a subscription that is
    cancelled but still running no longer opens a fresh billing period, which would
    have sold a term the cancellation cuts short. And a change scheduled before the
    customer cancelled is declined once the cancellation has landed, instead of
    restarting the period and running the follow-up hooks on a term that is over —
    `DuePendingPlanChange` carries the two dates for that decision. A cancellation
    that has _not_ landed declines nothing: a customer who bought a further period
    by cancelling late may still choose the plan they spend it on.

    **A cancellation writes what it decided, not only when it lands.** Two things
    follow from the date and neither is asked for. A subscription with nothing left
    to run — a trial, or one still waiting for sales, with no period end and no
    committed term — is now recorded as ended rather than left `ACTIVE` for good:
    nothing downstream would ever have transitioned it. What entitlements a
    cancelled subscription grants is unchanged and still under review. And a
    declaration made after the notice window closed
    extends the stored commitment to the period it bought, because every other
    reader of the term end looks at `minimumTermUntil` — a downgrade scheduled
    meanwhile would otherwise have landed at the old term end, inside the period the
    customer had just paid for.

    **Breaking for anyone implementing the ports.** `changePlanImmediate` and
    `schedulePlanChange` take `expectedCanceledAt` and answer `claimed`; both must
    claim conditionally rather than update, or the race above stays open in that
    adapter. `SubscriptionRecord`, `SubscriptionUsageRecord`, `DuePendingPlanChange`
    and `RenewalSubInput` require `canceledAt` and `canceledEffectiveAt` — required rather than optional because
    an adapter that omits them cannot tell a subscription that ends next January
    from one that ended last January, and the silent answer is the wrong one.
    `TenantSubscriptionWritePort.cancelSubscription` now takes
    `{ canceledAt, effectiveAt, terminateNow, minimumTermUntil? }` and returns
    `canceledEffectiveAt`;
    it used to compute the effective date itself from a boolean, which put a
    commercial decision in a persistence adapter where neither the term nor the
    notice period is visible. `SubscriptionUsageRecord` gains three optional fields,
    and `GET /billing/usage` answers with `cancellation` — what cancelling right now
    would do, so a page can state the date before the customer confirms.

## 1.0.0-rc.5

## 1.0.0-rc.4

### Patch Changes

- ed230d3: `POST /admin/billing/plan-catalog/import` answers **400** for a body it could
  not read, where it previously answered 500.

    Unparseable YAML and a schema or cross-field violation both reached Nest as
    plain `Error`s, so a caller could not tell a bad upload from a broken server —
    and the one they could fix was the one that looked unfixable. They now carry
    `PLAN_CATALOG_UNREADABLE` and `PLAN_CATALOG_INVALID` — both in
    `CATALOG_ERROR_CODES` with English and German text, so `resolveErrorMessage`
    answers them like every other coded error instead of falling through to a raw
    validator dump. A failure from the store keeps its 500, which is the honest
    status for it.

    The OpenAPI contract also had the first-run setup statuses wrong: `POST /setup`
    answers 401 for a wrong token, 409 once a SUPER_ADMIN exists, 400 for an
    unusable email and 403 only when `SETUP_TOKEN` is unset. It documented 403 for
    all of them.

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

- ed230d3: The SuperAdmin OpenAPI contract now describes the routes that exist.

    `admin-api.openapi.yaml` had drifted from the reference implementation in both
    directions. Corrected:

    - `GET /dashboard/stats` is `GET /stats/dashboard` — the path every client
      already calls. If you implemented the documented one, it was never reached.
    - Removed `/plans`, `/plans/reload` and `/plans/last-update` (the plan catalog
      is imported through `POST /billing/plan-catalog/import` and read through
      `/catalog/plans`) and `/mfa/setup`, `/mfa/confirm` (admin MFA enrolment runs
      through the CLI and first-run setup). Nothing served any of them.
    - Added the five operations the platform serves and the document omitted:
      `GET /setup/status`, `POST /setup`, `POST /setup/confirm-mfa`,
      `GET /subscriptions`, `POST /billing/plan-catalog/import`.
    - Operations your application serves rather than the platform — tenant
      lifecycle, user administration, the promo-code detail view — now carry
      `x-served-by: app` and say why.

    `info.version` follows the release instead of standing at `0.1.0-draft`, and a
    repository test holds the document against the controllers from now on.

## 1.0.0-rc.3

## 1.0.0-rc.2

## 1.0.0-rc.1

## 1.0.0-rc.0

### Patch Changes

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

## 0.27.0

### Minor Changes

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

## 0.26.1

## 0.26.0

## 0.25.0

## 0.24.2

## 0.24.1

## 0.24.0

## 0.23.0

## 0.22.2

## 0.22.1

## 0.22.0

## 0.21.0

## 0.20.0

## 0.19.0

## 0.18.1

## 0.18.0

## 0.17.0

## 0.16.0

## 0.15.1

## 0.15.0

## 0.14.0

## 0.13.0

## 0.12.1

## 0.12.0

## 0.11.0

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

## 0.10.1

## 0.10.0

## 0.9.0

## 0.8.0

### Minor Changes

- 1003a52: Remove the obsolete `PlanVersionsPage`, its standard navigation manifest key,
  and the synthetic client-side catalog snapshot projection. Plan lifecycle and
  per-plan version history remain in `PlansPage`; `MarketingCatalogPage` remains
  the separate marketing projection.

    Retain the reusable catalog timeline and diff components behind a presentation
    contract that can consume immutable Publication Archive / Catalog History
    snapshots from issues #30 and #35.

## 0.7.0

### Minor Changes

- 05729ce: Add explicit, backwards-compatible Prisma schema profiles for semantic
  plan-key and normalized Plan UUID bindings, configurable catalog and
  entitlement delegates, opt-in PlanVersion and BundleVersion validity windows,
  and atomic tenant plan/PlanVersion writes including onboarding rollback.
  Atomic onboarding is exposed only through an explicit schema opt-in; pending
  PlanVersion acceptance now uses a compare-and-set guard, and active-version
  selection consistently puts legacy null validity dates last.
  Opt-in SubscriptionBundle booking counts let the shared subscription adapter
  preserve BundleVersion editability without requiring the junction table.
  Active subscription counts now derive their authoritative plan identity from
  PlanVersion and Plan, stay scoped to the requested project, and ignore drifted
  denormalized Subscription plan values. The configured
  `tenantSubscription.delegate` is now honored by every subscription ORM
  operation, including transactional reads; locked reads retain the canonical
  physical `subscriptions` table contract.

    Extend the executable persistence contract with semantic identity,
    plan-binding, validity-window, auto-succession, and transactional promo
    redemption rollback scenarios. Catalog lifecycle scenarios now take their
    project identity from the required contract `projectKey` option.

    Run the optional contract freeze after every successful onboarding plan
    change, regardless of whether the adapter uses atomic onboarding or the
    legacy sequential fallback.

## 0.6.0

### Minor Changes

- 0c08fc3: Remove the BusinessType catalog concept across the public contracts, NestJS
  modules, persistence adapters, UI, OpenAPI specification, and canonical database
  schema. Subscriptions now always reference a plan version; bundles remain the
  only composable catalog add-on.

### Patch Changes

- 98274fe: Ship the catalog-plane Prisma repositories so a consumer can wire the full
  SuperAdmin surface without hand-writing adapters.

    `@saasicat/adapter-prisma` previously covered only the core/entitlement/promo
    slices; every app that wanted the plans/bundles/discovery-review/
    marketing pages had to implement ~2000 lines of catalog repositories itself. The
    package now exports them:

    - `PrismaPlanRepository` (`PlanRepository`)
    - `PrismaBundleRepository` (`BundleRepository`)
    - `PrismaCatalogEntryRepository` (`CatalogEntryRepository`)
    - `PrismaMarketingProjectionRepository` (`MarketingProjectionRepository`)
    - `PrismaMarketingSettingsRepository` (`MarketingSettingsRepository`)
    - `PrismaPromotionRepository` (`PromotionRepository`)
    - `PrismaSubscriptionContractRepository` (`SubscriptionContractRepository`)

    Wire them into `CatalogModule.forRoot({ planRepository: { useFactory: (p) => new
PrismaPlanRepository(p), inject: [PrismaService] }, … })`. Each targets the
    canonical `@saasicat/spec` schema; the generic `PrismaModelDelegateLike<Row>`
    helper is also exported for adapters that need a narrow client view.

    Methods that depend on columns the canonical fragments do not carry
    (`PlanVersion`/`BundleVersion` validity windows, plan `terminate`) throw a
    descriptive error rather than silently misbehaving — the same fail-closed policy
    the shipped `PrismaSubscriptionRepository` already uses.

    **`@saasicat/spec`:** the `QuotaCatalogEntry` fragment (06) gained `replaces
String[]` and `successorKey String?`, aligning it with the
    `QuotaCatalogEntryRow` / `UpsertQuotaEntryData` port contract (features already
    had them) so the discovery sync can persist quota succession. The generated
    `sql/reference-schema.postgres.sql` is regenerated to match.

## 0.5.0

## 0.4.0

## 0.3.0

### Minor Changes

- d758318: PostgreSQL-first, ORM-agnostic persistence: ship the complete Prisma golden path and make its semantics verifiable.

    - **`@saasicat/adapter-prisma`** (renamed from `@saasicat/prisma`, which is now deprecated): ships every previously missing adapter — `PrismaTransactionRunner`, `PrismaSubscriptionRepository` (row-locked `findByTenantIdLocked`), `PrismaPlanVersionRepository`, the three promo repositories with atomic `claimSlot`/`releaseSlot`/`markExhaustedIfFull`, `PrismaAuditAdapter` (now targeting the canonical `audit_logs` table incl. `actorTag`), `PrismaAuditQueryAdapter`, `PrismaAuditStatsAdapter`, `PrismaSuperAdminBootstrapAdapter`, `PrismaPlanCatalogReadSink`/`ImportSink` — plus the new `prismaPersistence({ client })` bundle factory.
    - **`@saasicat/types`**: new persistence bundle contract — `SaasicatPersistenceAdapter` with core/entitlement/promo slices, `PersistenceCapabilities` + `assertPersistenceCapabilities` (fail-fast `PersistenceCapabilityError`), `PersistenceProvider<T>`; `PasswordHasher` moved here from `@saasicat/nest/registration` (re-exported there).
    - **`@saasicat/nest`**: `SaasPlatformModule.forRoot({ persistence })` consumes adapter bundles (individual `adapters` entries still override field by field) and refuses to boot entitlement without transactions + pessimistic locking.
    - **`@saasicat/persistence-testing`** (new): the executable persistence contract — one node:test suite every adapter must pass against a real database (row-lock serialization, transaction rollback, exactly-once promo claims, unique redemption guard, tenant isolation, audit/MFA roundtrips). CI runs it for adapter-prisma against PostgreSQL 16.
    - **`@saasicat/spec`**: the data model is now normatively anchored in `docs/data-model.md` + `sql/constraints.postgres.sql`, with `sql/reference-schema.postgres.sql` generated from the prisma-fragments (drift-guarded in CI). Fragment fixes: `AuditLog.actorTag` column, new fragment `10-super-admin.prisma`, `FeatureCatalogEntry.core/requires/replaces/successorKey`, missing `BusinessTypeVersion↔Subscription` opposite relation.

## 0.2.1

## 0.2.0

### Minor Changes

- c94b1fe: Remove `quotaKeys` from `saas.yaml` — quota keys now have a single source of truth: the `@DefinesQuota` decorator in code, validated against the discovery snapshot.

    **Breaking:** `saas.yaml` files containing a `quotaKeys:` block fail schema validation (`additionalProperties: false`). Delete the block — the platform derives all quota dimensions from the registered `QuotaProvider` classes.

    - `plan-catalog.schema.json` / `admin-manifest.schema.json` / OpenAPI: `quotaKeys` removed from schema and `planCatalogSnapshot`.
    - `PlanCatalog.quotaKeys`, `PlanCatalogModule.forRoot({ quotaKeys })` and `buildPlanCatalogFromSnapshot` settings field removed.
    - `PlanChangePreviewService.limitsCheck` and `GET /billing/usage` iterate the union of quota keys from entitlement, target plan and usage snapshot instead of the catalog list.
    - `TenantBillingController` no longer injects the plan catalog.
    - `TenantPlanSection` derives the displayed quota keys as an ordered union across all plans and the tenant's effective limits (previously only the first plan's keys), so higher-tier-only quotas stay visible.

### Patch Changes

- db10ab9: Fix scaffolded projects pinning a platform version that never gets published.

    `templates/package.json.tpl` hardcoded `@saasicat/types` and `@saasicat/ui-vue` at `^0.1.0`. Because caret pins the minor for `0.x` versions, `^0.1.0` resolves to `>=0.1.0 <0.2.0` and would not match the published `0.2.0` — every scaffolded project would fail to install. The template now uses a `__PLATFORM_VERSION__` token that the scaffolder fills from its own `package.json` version, so the pin tracks each lockstep release automatically.

    Also: ship `cli-conventions.md` in `@saasicat/spec` (the `@saasicat/cli` README links to it), point package README links at absolute GitHub URLs so they resolve on npm, and translate the scaffolder's CLI output to English.
