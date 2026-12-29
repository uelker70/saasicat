# @saasicat/nest

## 1.0.0-rc.39

### Patch Changes

- 2b8214d: Pass over a promotion whose stored value is damaged, and name it

    A promotion whose value in the database is none its type can take applies to nothing and stops
    nothing else (`SC-MKT-041`). A stored value is now read by the rule it is saved by. Until now a word
    or an empty value there made the price page, every checkout offer and the list in the administration
    fail, a broken introductory price hid the promotion that would have applied next, and free months
    stored as 0 showed a price of 0 that was then charged in full. The administration marks the
    promotion, says how to set the value anew, and shows why a change to a promotion was refused.

    **A promotion saved before `1.0.0-rc.21`, when values were not checked yet, can stop lowering a
    price**: an introductory price stored as text or below 0, or a number of months that is not whole.
    The upgrade guide has a query that finds them. A percentage above 100 takes the whole price as
    before.

    The fields of a promotion save once the typing pauses or the field is left instead of with every
    key, and an emptied number or day saves nothing.

    `PromotionRow.value` is `null` for such a promotion, so an application that reads `value` itself has
    to say what it does then; the compiler names the places. `promotionValueOf` in `@saasicat/core`
    answers a value where its type can take it.

    A change that lifts a promotion's restriction to languages is written in one transaction with the
    rest of the change.

- 2b8214d: Log a hold that nothing lifts once instead of every quarter of an hour

    An invoice or a confirmation of a contract whose parties were never confirmed stays held for good.
    Both runs still wrote a warning every quarter of an hour that promised another try. They now write it
    once per process and say that nothing recorded later changes it. Every other hold is logged by each
    run as before, and the audit log is unchanged.

- Updated dependencies [2b8214d]
    - @saasicat/core@1.0.0-rc.39
    - @saasicat/spec@1.0.0-rc.39

## 1.0.0-rc.38

### Minor Changes

- ac4984f: A change of rhythm before a late renewal charges the time in between

    Where a month was over and your renewal job had not come yet, a change into a
    yearly plan charged the year in full and the days since then not at all: 49 and
    990 for a month paid to 1 December and a change on the 10th. December is now
    charged and its unused rest set off, 49, 49 and 955.23, as when the job comes
    first (`SC-PRIC-151`, `SC-CHG-047`). The same holds for an activation, a
    scheduled change, a return and a checkout offer concluded after an end. An
    add-on that runs on is charged for the time before as well and ends, cancelled
    afterwards, on the day it is paid to. Where such a change is refused once it
    charged a period, a tenant who cancels on that very day leaves at the end of that
    period. A tenant who comes back is charged nothing for the time they were gone.

    An upgrade in the same rhythm, or a newer version of the plan, that ends an
    add-on in such a gap charges the add-on for the time before too, which nobody
    did. With DMS at 15, from 49 to 99 on 21 December: 15.00 for December and 12.42
    for the upgrade, its unused rest taken off, where it charged 17.74 and nothing
    for DMS. The plan's own month waits for your renewal job as before.

    The preview names what is still charged for the time before in `openPeriods`,
    beside `dueNet`, and the plan change dialog shows it before the tenant confirms
    (`SC-CHG-046`): "We have not yet charged you 49.00 net for 1 December to
    31 December. We do so with the change and invoice it separately."

    A tenant who comes back after an end reads it as well (`SC-PRIC-152`): with
    November charged by nobody, a return on 5 December at 59.00 showed 59.00 and
    charged 49.00 for November beside it. The dialog now names both before the tenant
    confirms, and so do the preview of a return and
    `CheckoutOfferService.addOnsBesideFor`, in `openPeriods`. A return that makes a plan
    change due before the end first, and charges another amount for that time than the
    page named, is refused with `409 TENANT_RETURN_PLAN_CHANGE_MADE`, new, and what
    holds now.

    - The offer of a newer version carries the field too, and its card shows it. It
      is `null` where nothing is still charged for the time before.
    - Where only add-ons the change ends are charged, `addOns` names them, and the
      shipped pages say so.
    - A page of your own shows `openPeriods`, where it is not `null`, beside
      `dueNet`.
    - Breaking for code of your own: `VersionOfferTerms`, `VersionOfferWithDays`,
      `PlanChangePreviewDto`, `SubscriptionReturnTerms` and `AddOnsBesideAnOfferView`
      require `openPeriods`, `null` where nothing is still charged.
      `loadVersionOffer` answers `VersionOfferShape`, where the field is optional, so
      its answer no longer fits a variable typed `VersionOfferWithDays`.
    - Breaking for a catalogue written whole: `TenantPlanSectionI18n` and
      `PlanChangeWizardI18n` add `openPeriodsCharged` and
      `openPeriodsOfAddOnsCharged`, and the first `returnOpenPeriodsCharged` as well.
    - Breaking for a replacement of `SubscriberChargeService`: `restSetOffAt` is
      replaced by `accountBeforeAPeriodOpenedAt`, which answers the rest and what is
      still charged from one read. `chargesOfOpening` answers `openPeriods` as well,
      what is still charged for the time before the opening, `null` where nothing is.
      `creditOfEnding` takes an optional
      `chargesBefore`, `recordChargesBefore` an optional `onMoved`, and
      `recordChargesBeforeOn`, `recordChargesOfAddOnsBefore`,
      `accountBeforeAddOnsEndAt` and `holdsAPeriodFrom` are new.
    - `SubscriptionReturnService.makeWhatWasDueBeforeTheEnd` answers `true` wherever
      the tenant has a subscription and an account is kept, not only where a change
      was due. An offer concluded after a contract ran out, for a subscription that
      runs on, charges what is owed until then first.
    - An offer concluded on a transaction of your own (`tx`) charges what the
      subscription still owes on it: `reportWhatIsLeftUncharged` of
      `SubscriptionReturnService` is replaced by `recordWhatWaitedOn`. The tenant's
      account is held until you commit, so call `recordDueCharges` after it.
    - New in `@saasicat/nest/billing`: `StandingMoved`, which a decision throws to
      have `BookingLock` decide again.
    - Breaking for a `SubscriptionBundleRepository` of your own: `openNextPeriod`,
      which moves an add-on on to the period charged for it. Both shipped adapters
      have it, and the persistence contract checks it.
    - New in `@saasicat/core`: `OpenPeriodsView` and `OpenPeriodsWithDays`.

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

- ac4984f: A command line or a job withdraws nothing from the catalogue

    Every start compared the catalogue with the code it had loaded. A command line that loads part of
    the application marked the features of the rest `obsolete`, sent approved ones back for review and
    overwrote `var/discovery-snapshot.json`; the next start of the application did not bring them back.
    A start without HTTP now only adds what is new and leaves the file as it is (`SC-CAT-019`).
    `runHeadlessDiscoveryScan` still does the full comparison and writes the file.

    **Breaking:** `CatalogEntryRepository` has three more methods, `addCapability`, `addFeature` and
    `addQuota`, so that an entry the application writes at the same moment stays as it wrote it. The
    Prisma adapter has them; a repository of your own adds them.

    **Behaviour change:** a script of your own that starts your `AppModule` with
    `createApplicationContext` to write the snapshot or to withdraw features calls
    `runHeadlessDiscoveryScan(AppModule)` instead.

    Entries an earlier command line withdrew stay withdrawn: on the administration's **Features** page
    press **Reactivate**, then **Approve**.

- e887883: A contract counts its discounts as the account does

    A tenant whose subscription ended while a feature was withdrawn, and who came
    back, was still charged less for the feature, month after month, although the
    return had been shown at its full price. A return now costs what it shows. A
    feature withdrawn after it reduces the price as before (`SC-PRIC-123`).

    Such a tenant was also told that it pays less, and could end the new
    subscription at once because of the earlier withdrawal. It can no longer. The
    dialog it subscribes again through says beside the price which features of the
    plan are withdrawn, from when, until when and why (`SC-CAT-018`).

    A promotion concluded beside a promo code, and named again later without the
    code, came off twice a period. It comes off once (`SC-PRIC-138`).

    A tenant whose promo code ran, and who accepted an offer that names the code
    again beside a new promotion, was not given the promotion while the code ran. It
    is taken off from the next period on, as an entry of its own: its `sourceRef` is
    the promotion's id where the code already names an entry of that period.

    A contract counted the reduction for a withdrawn feature for its whole period.
    It counts the days without the feature, as the account does: 10 a month takes 5
    off a month in which the feature is missing for half of it (`SC-PRIC-141`). A
    price held for a plan or an add-on counts only where it is held.

    The first run after the update books nothing for the time before. An
    application that constructs `ContractAheadService`, `ContractRefreshService` or
    `FeatureWithdrawalContractService` itself passes them a `DiscountsAsCharged`,
    and `EndAtOnceService` the contracts and the recorded ends; the upgrade guide
    names each argument.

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

- ac4984f: A late renewal no longer moves the day a tenant leaves or changes plan

    A period can be over while your renewal job has still to come.

    - **A cancellation** declared in such a gap now takes effect at the end of the
      period that runs, instead of at once: with a month at 49 paid to 1 December, a
      cancellation on 10 December ends the subscription on 1 January and December is
      charged, where the tenant lost access that moment and paid nothing for it. The
      notice is measured against that period too, and an add-on cancelled on its own
      ends the same way (`SC-CANC-044`).
    - **The last day of a period** still counts in full where no notice is owed. A
      month that ended at 14:00, cancelled at 15:00 before your nightly job came,
      ended at 15:00; it now ends at 14:00, the plan as well as an add-on, and the
      next month is not charged, as before. Where the tenant booked an add-on since
      14:00, the plan still ends at 15:00. From the next day on that month is the one
      that runs (`SC-CANC-045`, `SC-BUN-103`).
    - **A downgrade**, a shorter rhythm or a version that takes something away now
      waits for the end of the period that runs, instead of being dated to the day
      that is over (`SC-CHG-045`). A move from 99 to 49 on 10 December takes effect
      on 1 January, and December costs 99.
    - **An add-on cancelled while a plan change charges its next month** is no longer
      ended with the month before, which would have taken a month the tenant paid.
      The cancellation is refused with `409 SUBSCRIPTION_CHANGED`.
    - **An add-on cancelled from a dialog left open** ends on the day the dialog named
      or not at all (`SC-BUN-105`). Where a renewal or a plan change charged a further
      period meanwhile, it ended after that one without a word; now the answer is the
      same `409`. In both cases the plan page names the new day before the tenant
      confirms again. `MySubscriptionBundlesPage`, which names no day beforehand, says
      that the subscription changed and reads the add-ons again.
    - `computeNextPeriod` and `computeNextBundlePeriod` open the last period of a
      cancellation declared after the row's window was over as well, so that the
      account charges it when the renewal comes only after the end (`SC-PRIC-151`). So
      they do for a cancellation that lands on an end a few hours back. An end made at
      once is not caught up, as before.

    For integrators:

    - `SubscriptionBundlesService.cancelBundleFromSubscription` takes the
      subscription's row as `plan`, required, in place of `currentPeriodEnd`, and
      optionally `now`. `SubscriptionBundlePreviewService.previewCancel` requires
      the same `plan`, so that both name one day.
    - `decideCancellation` takes an optional `endedUnrenewedAt`, and
      `resolveBundleCancelEffectiveAt` an optional `endedToday`: where the period
      before ended while no renewal has come. `decideCancellationFor` and the
      services fill them in.
    - The type `PlanChangeContext` is gone; nothing took it.
    - `DELETE billing/subscription-bundles/:id` takes `expectedEffectiveAt`, optional:
      the day your page showed. `cancelBundle` of `useTenantBilling` and `cancel` of
      `useTenantSubscriptionBundles` send it.
    - Breaking for a `SubscriptionBundleRepository` of your own: `cancel` takes
      `whilePeriod`, the period end the cancellation was dated by, and writes only
      while the booking still has it; otherwise it throws
      `subscriptionBundleMovedMeanwhile`. Both shipped adapters do so, and the
      persistence contract checks it.

    The steps are in the upgrade guide, under "A late renewal no longer moves the
    day a tenant leaves or changes plan".

- ea69450: A renewal that runs late charges every period

    Where an application's renewal job had not run for longer than a billing period,
    `computeNextPeriod` and `computeNextBundlePeriod` answered with one window over
    all the months missed, and the account charged that window once: a plan at 49
    with an add-on at 10, paid from 16 November and renewed on 20 February, was
    charged 118 instead of 236. Both now answer with the period that runs at the
    moment of the renewal, and the account charges each period before it on its own,
    at the price that applied when it began (`SC-PRIC-151`). The subscription shows
    the running month, and a plan change is measured on it.

    Where a subscription or an add-on ended in such a gap, both functions answer
    once with the last period before the end instead of `null`, and the months up to
    it are charged as well: 118 instead of 59 where that plan and its add-on ended
    on 16 January. An end made at once, on the moment it was declared, is not caught
    up. Where a plan change was due before the end and is not made yet, the
    run that makes it charges those months instead; one into the year that the end
    settles (`SC-CANC-043`) is never made and changes nothing here.

    For integrators:

    - A job that writes what the two functions answer changes nothing. After a gap,
      `currentPeriodStart` is the last boundary before the run and no longer the end
      of the window before; a job that ran on time writes what it wrote.
    - For subscriptions and add-ons that ended in a gap, let the renewal job visit
      ended rows too, and pass `pendingEffectiveAt` and `pendingBillingCycle` to
      `computeNextPeriod`, and `canceledAt`, `pendingEffectiveAt` and
      `pendingBillingCycle` in the plan's context to `computeNextBundlePeriod`.
      Without `canceledAt` or `pendingEffectiveAt` such a row stays where it is,
      without `pendingBillingCycle` only one beside a change into the year. The
      first run afterwards may charge months of subscriptions and add-ons that ended
      earlier and whose period still lies before their end: look at those rows
      before you deploy.
    - A window over several months that an earlier version already wrote and charged
      stays as it is. The next renewal goes on from its end.
    - On a row without `billingAnchorDay`, `resolvePlanCalendar` reads the later of
      the days the window begins and ends on, so that a window begun on the last day
      of February keeps the 31st. Pass `currentPeriodEnd` beside
      `currentPeriodStart`; without it the day the window began counts, as before.

- 3454da5: A contract written later names the discounts that run on

    A tenant with the plan at 49 and 20 off for three months books an add-on at 15
    in the second month. The contract written for the booking said 64, while the
    account went on asking 44. It names the discount now and says 44, and one
    written after the discount ran out no longer names it (`SC-PRIC-141`). That
    holds for a booking, a change of plan, version or rhythm, a move to a
    replacement, a withdrawn feature, `contracts refresh` and the conversion of a
    trial. A code redeemed at onboarding is named the same way (`SC-PROMO-033`).

    A discount is called what it takes off in its period (`SC-PRIC-140`). Beside a
    promotion for three months, a promo code for one was named on all three
    invoices. It is on the first alone now, and the account shows the same.

    What an account charges does not change, except where a line an application
    wrote itself has a promo code and the price held of an add-on: the held price
    comes off in every period, not in the first alone. Contracts and invoices
    written before stay as they are, and there is no migration.
    `contracts refresh --full` refuses a contract from before that names no running
    discount, because its total would change; without `--full` it is written with
    the discount where a feature changes.

    An application that constructs `SubscriptionContractFreezeService` or
    `SubscriptionInvoiceService` itself passes the first a `DiscountsAsCharged` and
    the second the store of the charge journal. `draftSubscriptionInvoice` in
    `@saasicat/core` takes an optional `titleOf`. The upgrade guide has the steps
    under "A contract written later names the discounts that run on, and a line says
    what it takes off".

- b1751c0: A plan change and its contract are written on one transaction

    Where a store failed as the contract of a plan change was written, the change
    had been committed already and was taken back in a second write; where that
    failed too, it stood without its contract. The change, the add-ons it ends and
    its contract are now written on one transaction, made at once, as a switch to a
    newer version or on its date (`SC-CHG-036`, `SC-CHG-037`). Nothing is left to
    take back: a failure answers `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` and
    nothing was changed, and what moved meanwhile answers
    `409 SUBSCRIPTION_CHANGED`.

    A plan moved to another rhythm without its contract is charged nothing until
    that contract is written (`SC-PRIC-145`). A tenant moved from 49 a month to 490
    a year by a flow of the application's own was charged nothing for that year,
    because its contract by the month named no price for it.

    - **Breaking:** `ContractFreezePort` gains `composeForAChange` and
      `writeOfAChange`; a port of your own, or a stand-in typed as one, implements
      both.
    - **Breaking:** `contractFreeze` without a plan repository that has
      `findVersionById` and `findActivePlanVersion` stops the start.
      `SaaSiCatModule` takes `persistence.catalog.planRepository`; name another as
      `tenantBilling.planRepository`.
    - **Breaking:** `@saasicat/core` loses the code
      `PLAN_CHANGE_STANDS_WITHOUT_CONTRACT`, `ImmediatePlanChangeInput.putsBack`,
      `SubscriptionPutBack`, `PlanChangeColumns`, `PlanChangeWrite`,
      `subscriptionAsChanged`, `columnsPutBack` and `columnsClaimedByPutBack`.
    - **Breaking:** `VersionSwitchService.take` no longer takes a record of what
      stands without its contract; `addOnsShown` is its fourth parameter.
    - The run leaves a scheduled change due where an add-on that runs on cannot be
      carried by the plan ahead: not sold beside it, billed in a longer rhythm, or
      without a price for it.
    - The contract of a change takes an add-on's price from its version, as the
      preview shows it, not from `ContractFreezeSourcePort.loadBookedBundles`.
    - A change whose quoted version cannot be read is refused instead of being made
      at the version on sale, which could cost more.
    - A change is rolled back where a `TenantSubscriptionWritePort` of your own
      leaves the subscription on another plan version than its contract names.
    - The audit entry `SCHEDULED_PLAN_CHANGE_FAILED` names the store's error and
      the reason `failed`, and no longer says `putBack`.

    See "A plan change and its contract are written on one transaction" in
    `docs/guides/upgrade-to-1.0.md`.

- df331e6: A refusal says its values in words

    The sentence of a refusal repeated values as the code spells them, such as `MONTHLY` and
    `PLAN_MISMATCH`. The administration and the tenant's pages write "monthly" and "the code does not
    apply to this plan" now. The tenant's pages also write the names of plans, quotas and features. The
    administration still writes their keys; it writes a month as "July 2026".

    **Do this** where your application words the platform's refusals itself, with `resolveErrorMessage`:
    pass the values through the new `writeValueParams` of `@saasicat/core` first, with
    `REFUSAL_VALUE_NAMES_EN` or `REFUSAL_VALUE_NAMES_DE`. Pass both the `params` and the body itself:
    `FEATURE_NOT_LICENSED` and `LIMIT_EXCEEDED` carry their values beside `params`. Without it your
    sentences keep the raw values.

    **Do this** where you call `adminErrorMessage` yourself: hand it `errorWordingOf(messages)` instead
    of `messages.errors`. The old call still compiles, and leaves the states of a review and the types of
    a promotion raw. Inside a component, `useAdminErrorText()` does both.

    On the tenant's side, `issueValues` and `issueNames` are new in `TenantPlanSectionI18n`. Both are
    optional: the pages fill in what they already show.

    **Breaking types** in `@saasicat/nest`: the fields of `ValidityWindowCodes` and `ScheduledWindowCodes`
    take a code of the platform, not any text.

    The upgrade guide shows the calls, under "A refusal is worded by the catalogue, its values too".

- ac4984f: A version that only renames a feature is published without a confirmation

    Where a feature `replaces` another in your code, publishing a plan or an add-on version now compares
    the two versions by the names features go by today (`SC-PLAN-032`). A version that writes the feature
    with its new key no longer counts as taking it away: the admin publishes it without the tick, the
    routes without `forceRegressive`, and the rename stands on a line of its own with both keys. The
    comparison on a plan's page and in the plan editor reads the same.

    On a narrow window that comparison now breaks a long line instead of cutting it off. Its arrows, and
    the selected version of a plan in the dark theme, have enough contrast to be read.

    A version that also drops another feature, lowers a quota or costs more is confirmed as before, and
    so is one whose new key is still `plannedOnly`, in the catalogue's entries or in the plan catalogue.

    Where the server finds a loss the page did not know of, because the draft was changed meanwhile or
    the new key was marked as `plannedOnly`, the dialog that publishes an add-on now shows it and asks
    for the confirmation. Before, it could only show the refusal. For a plan as for an add-on, the dialog
    then also reads the draft again, so the price it states is the one the refusal names.

    - `changes` of `PLAN_VERSION_REGRESSION` and `BUNDLE_VERSION_REGRESSION`, and `publishedChanges` of
      a version, may hold an entry `features.renamed` with the direction `NEUTRAL`.
    - Where your code says that features replace each other in a circle, publishing a further version is
      refused with the new code `FEATURE_REPLACES_CYCLE`, and the pages for plans and add-ons name the
      circle. Correct the `replaces` in the code.
    - `@saasicat/core` exports `compareFeatures`, `standingNamesOfCatalogue` and `replacesCycleIn`;
      `classifyPlanDiff` and `classifyBundleVersionDiff` take the names as an optional third argument.

    Without a `replaces` in your code, nothing changes.

- 6ef72db: An application converts a trial that ran out in one call

    `TrialConversionService.convert(tenantId)`, new in `@saasicat/nest/billing`,
    turns a trial that ran out into a paid subscription: active on its plan, under
    a contract, with the first period of the plan and of each add-on booked in the
    trial, and the first charges. All of it is written or none of it
    (`SC-SUB-056`). Before, an application wrote each step itself, and an add-on
    whose first period it forgot ran on and was never charged.

    - SaaSiCat converts no trial by itself. Whether one is paid for, such as
      whether the tenant has a payment method, is your application's rule, and it
      asks before it calls.
    - The subscription is paid from the day the trial ended, however late the call
      comes, or from a later moment you name as `from` (`SC-SUB-057`).
    - It is charged for the plan it is on, or the one a change scheduled for the
      trial's end names (`SC-SUB-058`). Where you conclude an offer in a trial, move
      the subscription to the offer's plan, version and rhythm in `within`;
      otherwise the contract concluded is replaced by one for the plan it was on.
    - A refusal writes nothing and has a code of its own: `TRIAL_STILL_RUNNING`,
      `TRIAL_CANCELLED`, `SUBSCRIPTION_IS_NO_TRIAL`,
      `TRIAL_CONVERSION_START_OUT_OF_RANGE`, `TRIAL_CONTRACT_NOT_BEGUN` and
      `TRIAL_CONTRACT_ENDED` are new. A second call writes nothing and answers what
      stands.

    A contract written again without an add-on, which was cancelled before the
    contract began or ended while it ran, no longer keeps the add-on's promotion as
    a discount on the plan (`SC-PRIC-130`): with an add-on at 10 that was free, it
    said 39 for a plan at 49, and says 49.

    For integrators with stores of their own: a `TenantSubscriptionWritePort` adds
    `convertTrial` and a `SubscriptionBundleRepository` adds `openFirstPeriod`, both
    optional; without them no trial, or none with an add-on, is converted. A
    persistence contract harness without them declares the gaps `trialsConverted`
    and `bookingsFirstPeriodOpened`. The upgrade guide lists the steps under "A
    trial is converted in one call".

- 203a3b3: Activating a plan again ends the add-ons its version on sale includes

    An activation binds the version of the plan on sale. Where the tenant was on that plan
    already, the add-ons were not weighed beside the version it bound: Standard at 49 a month
    with DMS at 15, activated again on 20 December while a version at 52 that includes DMS was
    on sale, went on at 67 a month. Now DMS ends with the activation, 5.81 is credited for the
    12 of 31 days left of it, and a month costs 52, as after a change to another plan
    (`SC-CHG-054`, which supersedes `SC-CHG-039`).

    An activation ends nothing only where the subscription is on the version on sale already,
    no change to another version is scheduled, and nothing is left over that a store could not
    end before. An add-on that brings a feature the version lacks, or a quota, runs on. Where
    another version goes on sale while an activation is being decided, it is refused with
    `409 SUBSCRIPTION_CHANGED` and nothing is written, so no add-on ends beside a version it
    was not weighed against.

    `PlanChangePreviewService.preview` with `appliedAt` names the price, the quotas and the
    features of the version the activation binds in `target`, and no longer those of the
    version the tenant is on, and it reports `NO_CHANGE` only where that version stays as well;
    `changeType` goes on comparing the plan and the rhythm.
    `PlanChangePreviewService.versionOnSaleOf` is gone: `target.planVersionId` names that
    version. An activation in a rhythm only the older version was sold in is refused with
    `PLAN_NOT_SOLD_IN_CYCLE`, and one only the version on sale is sold in no longer is.

    - **Breaking:** a `TenantSubscriptionWritePort` of your own that binds plan versions has to
      bind the one on sale at an activation, or the activation is refused with
      `409 SUBSCRIPTION_CHANGED`. One that binds none has to set `bindsPlanVersion: false`: a port
      that leaves it out is taken to bind.

- 203a3b3: From a retirement's date an add-on costs what it costs beside the replacement

    An add-on can cost another amount beside another plan. Where a retired version is
    replaced by one of such a plan, the first month from the date was charged at the
    old amount even where the move came on time, and every month until it came where it
    was late. With a plan at 49 replaced by one at 99 on 1 December, and an add-on at
    5 beside the first and 3 beside the second, December and January cost 104 each
    where the move was made on 10 January. Now they cost 102 each, whenever it is made;
    a dearer add-on is charged from the date in the same way (`SC-PRIC-154`).

    While such a move is due and not made, the account charges the tenant nothing
    from its date on, the add-ons included, as it does for a scheduled change, and
    the move charges what waited. An add-on the replacement includes is no longer
    charged from the date and credited afterwards. Periods already charged stay as
    they are. A trial converted on the very date, before the move, is charged with
    the move, so `TrialConversionService.convert` answers no `charges` there.

    Time in which the tenant was under no contract stays uncharged, also where the
    move is made late (`SC-SUB-055`): its contract prices from the first contract
    after the date, and its confirmation names that day. Where the contract runs out
    after the date, the account waits for the move under a later one, the add-ons
    included, and charges neither until it is made, nor ever where none follows. A
    change the tenant scheduled themselves, made after their contract ran out, no
    longer charges the months without one either, and writes no contract that runs
    on past that end (`SC-CHG-040`). The late move of an add-on alone charges every
    month since the new contract at the replacement's price (`SC-BUN-109`); it left
    out those before the move.

    A move or a scheduled change made late leaves each discount in the agreement it
    was made in (`SC-PRIC-123`): one that ended with a contract that ran out comes
    off no period after it, and one agreed later comes off none before it.

    An add-on booked that ends another it includes now has the move, or a scheduled
    change that is due, made first, and is refused once with `409
SUBSCRIPTION_CHANGED` (`SC-CHG-051`): the page then shows the credit that is
    booked.

    The subscriber reads the new price before the date (`SC-SUB-062`): in the notice,
    in the reminder, which now also goes out where only an add-on gets dearer, on the
    card beside the plan, and in the dialog of an add-on booked meanwhile.

    **What you do:** the message is yours. Say `addOnsRepriced` of the
    `version-retired` and `version-retirement-reminder` notices in it: for each add-on
    its name, both prices with their rhythm, and the day the new one begins.

    - **Breaking:** `ChangeNotMadeCharging` loses `'not-the-plan'`, and a language of
      your own for the administration the two texts of that name. A move that is due
      and not made is answered with `'nothing'`.
    - **Breaking:** `VersionRetiredNotice`, `VersionRetirementReminder` and
      `RetirementReachedRow` require `addOnsRepriced`, and `TenantPlanSectionI18n`
      written in full `versionRetiredAddOnPrice` and `bundlePreviewPriceAtRetirement`.
      The preview of a booking carries `priceAtRetirement`.
    - **Breaking**, for a service built by hand: `BundleRetirementReminderService`
      takes the `PlanStepsWaitedForService` last, required. `SubscriberChargeService`,
      `ChangesNotMadeService` and `RetirementReminderService` take one more argument
      last, optional.
    - **Breaking:** `ContractFreezePort` gains `underContractFrom(tenantId, from, until)`.
    - A reminder names the add-ons as they stand when it is sent, not as the notice
      did. A `version-retired` notice recorded before this version has no
      `addOnsRepriced`, and the card that repeats it does not name the new price.

    The steps are in the upgrade guide's section "An add-on costs its price beside the
    replacement from a retirement's date".

- ac4984f: An add-on is no longer sold beside a plan that already grants its features under their old name

    Where a feature `replaces` another, the booking, the checkout offer and the plan change now compare
    what the customer is granted, not the keys written in the version (`SC-BUN-102`). An add-on that runs
    already keeps running until a plan change, a switch or the end of a trial weighs it; it then ends
    with its unused rest credited.

    To a customer, a newer version of a plan or an add-on that renames a feature no longer counts as
    taking it away. One that brings more for a higher price can be taken at once instead of at the end
    of the term, and one that changes nothing else is not offered. The preview of a plan change, the
    offer of a newer version and the notice of a retirement name the feature by its new key, and the
    rename neither as lost nor as gained; a retirement announced before the rename does so too, on the
    customer's page and in its reminder.

    A page that takes an offer can send the kind of offer it showed, as `class`. Where the kind changed
    meanwhile, the switch is refused with `VERSION_OFFER_CHANGED` or `BUNDLE_VERSION_OFFER_CHANGED` and
    the offer as it stands, instead of applying and charging at another time than the page said. The
    shipped pages send it.

    A checkout offer made before the update that names such an add-on is refused when it is concluded,
    with `BUNDLE_ALREADY_COVERED`: the customer needs a new one without the add-on.

    Without a `replaces` in your code, nothing changes.

- 57b2958: An add-on booked before a contract begins is in that contract

    A tenant that concluded an offer in its trial has a contract that begins when
    the trial ends. An add-on it booked before then stood in no contract and ran
    uncharged. It is now written into that contract: with an offer at 49 and an
    add-on at 15 the tenant pays 64 from the first day, nothing before, and the
    offer's discount runs as it was agreed (`SC-BUN-094`). The booking and the
    contract are written together or not at all, and a booking the contract could
    not take in is refused, as its preview says. Cancelling the add-on, taking that
    back and taking a newer version are written into the contract too. The contract
    replaced ends as it begins: nothing is charged under it, and no confirmation of
    it is mailed.

    Where an add-on moved and its contract was not written — a retirement moved it
    in the trial, or the contract of a cancellation failed —, the account brings the
    contract in line the next time it is brought up to date, before or after the
    contract begins, and keeps what was agreed.

    An offer concluded beside an add-on that is cancelled already no longer grants
    it for good. One that ends by the contract's first day is not in the contract
    nor in its price; one that ends later is named and charged until then, and its
    booking alone grants it. Contracts concluded that way before are put right the
    next time the account is brought up to date. An add-on the offer names itself
    stays agreed, whatever became of an earlier booking of it.

    An add-on that ends another one before a later contract begins has that one's
    unused rest credited at once, and its preview quotes no charge for a first
    period no contract covers.

    For integrators:

    - Breaking for a `SubscriptionContractRepository` of your own: `supersede`
      writes `confirmationDue` false with the end where its data says so. For a
      `ContractConfirmationRepository` of your own: `listAwaitingDelivery` lists
      only contracts due a confirmation. The persistence contract checks both.
    - A booking made before the contract in force began that no line of it names is
      taken in and charged from the period it is in, also where your freeze source
      left it out. A contract with an add-on line without `sourceVersionId` is left
      as it is.
    - The contract of an offer concluded beside a cancelled add-on carries an
      `entitlementSnapshot` with `leftOutBundleVersionIds`, also where you passed
      none; what that add-on brings is taken out of one you passed.
    - `SubscriptionContractService` has `replaceBeforeItBegins`, and its `list`
      takes a transaction. `ContractAheadService`, new in `@saasicat/nest/billing`,
      is the last argument of `SubscriberChargeService` and of
      `BundleVersionSwitchService` where you construct them by hand; Nest injects
      it.
    - `SC-BUN-093` supersedes `SC-BUN-089`, and `SC-BUN-095` supersedes
      `SC-BUN-079`. The upgrade guide lists the steps under "An add-on booked before
      a contract begins is in it".

- ed61a08: An add-on pays each day once where its plan's day moves, and no day is reduced
  below its price

    A tenant pays 15 a month for an add-on, paid to 1 December, and on 16 November
    moves its plan to yearly billing. The add-on's next period ran to 16 January:
    46 days for the price of a month. It ends on 16 December now, at 7.50, and
    whole months follow (`SC-BUN-097`). The end a cancellation lands on, the day of
    a retirement and the period a tax is stated for follow the same day, and the
    preview of a cancellation names what the first period no longer paid for would
    have cost. A contract goes on counting every period of an add-on as a whole
    one, and what comes off it the same way, so it states 7.50 more here.

    A period already charged is read in the rhythm and on the day it was charged
    on. After a change of the plan's rhythm the account took back what it had taken
    off for a withdrawn feature, almost whole.

    A reduction for a withdrawn feature takes its share off each day without the
    feature, and no more than that day costs (`SC-PRIC-142`, which supersedes
    `SC-PRIC-073`). A plan that is free until an upgrade on the 16th is no longer
    reduced for the days before it. A cancellation follows the same rule
    (`SC-PRIC-143`, which supersedes `SC-PRIC-133`).

    Three amounts around a month that ended before its last day are right now. A
    reduction for days the month no longer reaches is taken back whole. An upgrade
    after a return in the same month costs what its preview said, not the days of
    the old month alone. A subscription that ends at once twice in a month is
    credited once for an add-on that ended the first time.

    The first run after the update puts reductions of earlier periods right, in
    either direction, by entries on the next invoice. It asks a tenant for more in
    three cases: its plan became dearer inside a reduced period; several withdrawn
    features took more together than the days without them cost; or an add-on paid by
    the year with its plan was credited too much as the plan moved to months, 90 of
    a year at 150 with 60 taken off. The upgrade guide has the query that lists the
    accounts to look at first. An installation that never withdrew a feature sees
    none of it. There is no migration.

    `bundleNextPeriodEnd` takes the cycles of the plan third, from
    `planCyclesOf(subscription)`, instead of its calendar. The plan's
    `currentPeriodStart` and `currentPeriodEnd` are required where a renewal job
    calls `computeNextBundlePeriod`: pass both from the subscription, `null` where
    it has none. `@saasicat/core` adds `sumOfShares`. The upgrade guide has the steps
    under "An add-on pays each day once where its plan's day moves, and no day is
    reduced below its price".

- 203a3b3: An early switch of the plan keeps the price of an add-on until the date the tenant was told

    A tenant who switched early to the replacement of their plan's version kept the
    price of the plan until the date, but not that of an add-on that costs more
    beside the replacement. At 49 a month with Scan at 12, and 99 with Scan at 20
    from 1 February, a switch on 16 November made December and January cost 69 in
    place of 61. Now both are held: 61 until the date, 119 from then. The
    confirmation says for each such add-on what it keeps costing, up to which day,
    and what it costs from then, twice where the add-on moves to another version
    before the date (`SC-BUN-116`). A newer version of the add-on that costs no more
    keeps the price held.

    While one early switch holds the price of an add-on, the other is closed: that
    of the add-on's own retired version with
    `BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES`, that of the plan, where the replacement
    is another plan, with `RETIREMENT_SWITCH_NOT_OPEN`.

    - **Breaking:** `PlanRetirementSwitchTerms` requires `addOnsHeld`, the prices
      held as the new `AddOnPriceHeld`, `[]` where none is, as `retirementSwitch` of
      `GET billing/usage` and the `terms` of `409 RETIREMENT_SWITCH_CHANGED` state
      it. It is optional in `RetirementSwitchShape`.
    - **Breaking**, where you write the whole catalogue: `TenantPlanSectionI18n`
      requires `versionRetiredSwitchAddOnHeld`.
    - `RetirementContractTerms` hands a `ContractFreezePort` of your own
      `addOnPriceHolds`, what to hold for each booking. The contract carries one
      more discount line for each, and the account an entry with that line's key as
      `sourceRef`.
    - `RetirementSwitchService` and `BundleRetirementSwitchService` take the
      `SubscriptionContractRepository` last, optional.

    The manual steps are in `docs/guides/upgrade-to-1.0.md`, "An early switch of the
    plan holds the price of an add-on".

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

- 25aa149: An end and its contract are one

    An add-on ended at once while its feature is withdrawn was ended first and its
    contract written afterwards; where that failed, the booking was put back. A
    billing run or a second tab could read it in between, a failed attempt left a
    record of an end that had not happened, and where putting it back failed as
    well, the add-on stayed ended under a contract that still named it. The record
    its credit is reckoned from, the end and the contract without it are now
    written on one transaction under the lock on the subscription, or not at all
    (`SC-BUN-117`). The end of a whole subscription at once is written with that
    record in the same way (`SC-BUN-118`).

    Where a subscription ended and the store failed to end its contract, the
    contract stayed open for good, and the tenant could neither come back nor be
    deleted. The run that records ended subscriptions ends it now (`SC-CANC-046`).
    See "An end at once is one, and its contract ends with it" in
    `docs/guides/upgrade-to-1.0.md`.

    - **Breaking:** `SubscriptionBundleRepository.restoreCancellation`,
      `RestoreCancellationInput` and the gap `bookingsEndPutBack` of the
      persistence contract are gone. `cancel` and `endNow` of a booking store of
      your own, and `record` of a notice store, have to write on the transaction
      they are given.
    - **Breaking:** `TenantSubscriptionWritePort.endNow` is given a transaction as
      its last argument, and a store of your own has to write on it, as
      `cancelSubscription` does.
    - **Breaking:** `ChangeOfAContract` asks for `addOnsLeftOut`, the bookings a
      contract neither names nor prices because they end at once.
    - **Breaking:** `EndAtOnceService` takes `ContractAheadService`, or null, and
      `BookingLock` as its last two constructor arguments. `SubscriptionEndService`
      takes the `ContractFreezePort` and `SubscriberChargeService` last, both
      optional: built by hand without them, it ends no contract left open.
    - **Breaking:** the contract without an add-on that ended at once takes the price
      of every add-on that runs on from its version, and not from
      `ContractFreezeSourcePort.loadBookedBundles`. Put a price of a rule of your own
      into the version's `pricingOverrides`.
    - The end of an add-on and its preview are refused with the same code: the
      contract's own reason, `503 FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN` where
      a store failed, or `409 CANCELLATION_TERMS_CHANGED` where the subscription, its
      add-ons or its contracts moved meanwhile. The end of the subscription is
      refused with that last code for the same reason.
    - `SubscriptionEndService.recordEnded` records the ends of the other tenants
      where one cannot be recorded, logs each failure with its tenant, and then
      throws the first.
    - `TrialEndService.endRanOut` throws where the store cannot end the trial's
      contract, instead of answering an end that left it open. The trial has ended
      by then, and the next call or the run ends the contract and records the end.
    - Where a store fails while the subscriber or a contract that begins later is
      asked for, that end, a plan change and a switch to a newer version are refused
      with the `503` code of a contract that was not written, in a trial and for a
      scheduled change too, where the store's own error came out. The audit entry of
      a step a run makes in a trial says `contract-not-written` there, not `failed`.
    - In a trial without a contract the end of an add-on no longer writes one; where
      a contract is concluded and has not begun, it is written again without the
      add-on.
    - Taking the lock on a subscription inside a write under that lock throws at
      once instead of waiting for a timeout.

- 25aa149: A subscription that has ended gets no first contract

    A tenant without a contract yet booked an add-on and ended the subscription at
    once in the same moment. The contract of the booking was written after the end,
    without one: the tenant could not subscribe again nor be deleted until an
    operator ended that contract. A first contract is now written under the lock on
    the subscription, for the subscription as it stands there (`SC-SUB-063`): none
    where that is over as the contract would begin, and otherwise one that ends
    where the subscription does. See "A subscription that has ended gets no first
    contract" in `docs/guides/upgrade-to-1.0.md`.

    - **Breaking:** `ContractFreezePort.freezeOnPlanChange` refuses the first
      contract of a subscription that is over by its start with
      `409 SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED`, nothing written. For one
      cancelled for a later day, the contract ends on the day the subscription
      records, whatever `endsAt` says.
    - **Breaking:** the subscriptions handed to `SubscriptionContractFreezeService`
      have to answer `findByTenantId` as well; `SubscriptionRepository` does.
    - A return that finds a contract of the tenant written meanwhile is refused with
      `409 SUBSCRIPTION_CONTRACT_CHANGED` and writes nothing. Before, two contracts
      could run beside each other from its first day.
    - The account writes the contract that is missing under the same lock, and only
      where it is still missing there (`SC-PRIC-157`). A run beside a change of plan
      logged an error, or wrote a second contract without the price held until a
      date, and the subscriber was sent a second confirmation.
    - **Breaking:** an own `ContractFreezePort` is asked for the contract that is
      missing with `composeForAChange` and `writeOfAChange`, no longer with
      `freezeOnPlanChange`; and a `SubscriberChargeService` built by hand takes the
      `BookingLock` as its last argument, without which it writes none.
    - An activation whose contract the store failed to write is charged from its
      first day (`SC-CHG-057`): it records with itself that its contract is due, and
      whatever charges, changes or ends the subscription next writes it first, with
      what was agreed then. Before, the days until the next contract were charged by
      nobody, or at the plan the tenant had left. A tenant whose change comes before
      that contract is asked again once. While it cannot be written, an end at once
      names no credit and no amount for the days since, but since when they are open
      (`stepStillDue`). `SC-PRIV-035` supersedes `SC-PRIV-034`, `SC-CANC-048`
      `SC-CANC-026` and `SC-ADM-080` `SC-ADM-079`.
    - Where the contract the tenant left ends before that, the one due takes its place
      from the day of the activation all the same, and ends where the subscription
      does, or on the same day where somebody ended that contract alone after the
      activation.
      **Breaking:** `SubscriptionContractRepository.supersede` is given
      `readStatus: 'terminated'` for it, and a store of your own has to match it; the
      persistence contract checks that.
    - **Breaking:** the contract the account finds missing, and the one an activation
      still owes, written later, take the price of every add-on from its version, and
      not from `ContractFreezeSourcePort.loadBookedBundles`. Put a price of a rule of
      your own into the version's `pricingOverrides`.
    - A code sent with an activation whose store redeems it afterwards is in the
      contract also where another click or a run comes in between.
    - **Breaking:** `ContractFreezePort.writeContractDue` is required, and
      `recordDueCharges` throws while the contract of an activation cannot be
      written: end that tenant's turn before moving its window.
    - **Breaking:** the `charges` of `TenantDeletionService` answer
      `writeTheContractDue` as well, new on `SubscriberChargeService`. A stand-in
      without it begins no deletion.
    - **Breaking:** `SubscriptionNoticeKind` gains `activation-contract-due`,
      recorded and never sent. An earlier version refuses to read it, so stop the
      old version before the new one starts.
    - `persistenceAdapterContract` asks an adapter to read that notice back as it was
      recorded, once.

- ac4984f: A plan or an add-on is sold as what it grants, also under the old name of a feature

    Where a feature `replaces` another, a checkout offer no longer refuses an add-on that needs the new
    one beside a plan still on sale under the old name, and refuses a selection that lacks what the new
    one needs (`SC-MKT-039`). A plan sold alone is refused as well where it holds the old name and the new
    feature needs something the plan lacks, as the same plan under the new name is today. A feature a
    plan or an add-on names as planned only supplies nothing.

    The public catalogue (`/billing/plans`, `/billing/bundles`, the marketing catalogue) names the feature
    by its new key (`SC-MKT-040`), so a page that words features by key needs the text for that one.
    `CatalogBundleUpsellResolver` offers an add-on on sale under the old name for the new feature, and
    none for a feature planned only. What is planned only is read from the plan catalogue the grants
    come from, on these pages as in an offer; the mark at a catalogue entry decides only where no plan
    catalogue is wired. Whoever builds the resolver or `PublicMarketingCatalogService` by hand passes the
    discovery snapshot and the plan catalogue source as the last two arguments.

    The default feature guard (`StaticFeatureGuard`) and the tenant manifest grant the same: a plan under
    the old name grants the new feature too, and a feature planned only is granted to nobody, as
    `EntitlementService` already has it (`SC-ENTL-003`).

    Without a `replaces` in your code and without a feature marked as planned only, nothing changes. A
    route behind the default guard that requires a feature still marked as planned only answers with a
    refusal now: take the mark off once the feature is built. The upgrade guide lists every step, under
    "The public catalogue names a feature by its new key".

- 4401c2c: Onboarding answers its warnings as codes

    A German customer whose add-on could not be booked with the plan read `Bundle
'bv-dms' could not be booked: …`, an English sentence with an internal
    identifier. Each entry of `warnings` in the answer of
    `POST billing/onboarding/initial-subscription` is a code with its values now, and
    names the add-on by its name (`SC-REG-024`). German and English sentences ship
    for the six new codes. A refusal of a booking or of a promo code keeps its own
    code.

    Seven of those refusals named the add-on by an identifier in both languages, on
    the booking and its preview as well: not found, not published, superseded, not
    on sale yet, deleted, sold through a contract only, booked already. They say
    "this add-on" now; their codes and `params` are unchanged.

    What a store said when it failed no longer leaves the server: not in a warning,
    and not in `ONBOARDING_CREATE_FAILED`, whose `params` are empty now. A promo code
    refused while the plan is written with it is answered with its own code instead
    of `ONBOARDING_CREATE_FAILED`, and `OnboardingConfigurator` says it in your
    `i18n.promoReason` text for the reason.

    Two cases that said nothing now warn: add-ons chosen for a subscription without
    an id, and a promo code a store took without answering a redemption. The audit
    entry of the sign-up names the add-ons that were not booked.

    This breaks a page that reads `warnings` as strings. The upgrade guide has the
    steps under "Onboarding answers its warnings as codes".

- c9b0572: The menu groups its pages, and a page is called what the menu calls it

    The menu of the administration has five sections: Overview, Tenants, Billing,
    Plans & add-ons and Operations. Billing is new and holds the invoices, the open
    items and the unmatched payments. One section is open at a time, and a section
    with a single entry is that entry, without a heading.

    Several pages have a new name: Bundles is Add-ons, Discovery is Features,
    Marketing catalog is Pricing page, Reconciliation is Unmatched payments,
    Platform email is Email sender, Plans & versions is Plans, and Tenants is All
    tenants. The German names changed with them. The title of a page is its name in
    the menu now, in every language. Addresses, routes, capabilities and the form of
    the manifest stay as they are.

    - **Do this:** add `'billing'` where you pass `AdminLayout` a `sectionOrder`.
      Without it, Billing stands below the sections you name.
    - **Do this:** where you wrote the name of a platform section, write its word:
      `overview`, `customers`, `billing`, `catalog` or `system`. This holds for
      `sectionOrder`, `standardPageNavSection`, `localItemsSection` and the
      `navSection` of a project page. `'Customers'`, `'Product catalog'` and
      `'System'` name no section of the platform any more; a page that names one
      stands in a section of its own.
    - **Breaking:** the pages' own title keys are gone from the catalogue, such as
      `tenants.list.title` and `bundles.header.title`. Move an override to
      `nav.pages`, which names the menu entry and the title. The guide lists all of
      them.
    - **Breaking:** `SaNavMessages` requires `sections.billing`, `projectPages` and
      `projectSections`. Only a catalogue you build whole has to add them; a
      language you add with `additionalLocales` shows the word of the language it is
      based on until you translate it.
    - **Do this:** remove the title you hand to `PlatformEmailPage`,
      `EmailHistoryPage` or `UsersPage`, unless it is meant to differ from the menu.
    - **Do this:** where you replace the page at `email-history`, claim
      `platform-email-history` as well. The menu opens that address, and
      `standardAdminChildren()` mounts the platform's page there now; before, the
      entry led nowhere.
    - **Do this:** where `standardPageRoutes` moves `tenants` or `subscribers`,
      mount the page of a single record below that address as well. Links to a
      record lead there now.
    - **Do this:** look through the tests that call a page by its name or click an
      entry of the menu, and take the new hash where your pipeline pins the one of
      the manifest.
    - New: your own pages and sections can have a name in each language, under
      `nav.projectPages` and `nav.projectSections`.
    - The dashboard's tiles for the platform's pages stand in the platform's order
      of the menu, your own pages after them. An order you give the menu does not
      reach the tiles. A tile leads where `standardPageRoutes` puts its page; it led
      to the default address before.
    - An entry of the menu is also marked on the pages below its list, such as one
      tenant's.
    - The refusals an operator reads say add-on, and unmatched payment, as the pages
      do. Their codes and fields are unchanged.

    See "The menu groups its pages, and a page is called what the menu calls it" in
    `docs/guides/upgrade-to-1.0.md`.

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

- 203a3b3: The time since a retirement's date is charged where its move never comes

    A tenant pays 49 a month for a version that is replaced on 1 December by one at 52,
    and the move fails. Once they took another plan on the 10th, no run made that move
    any more, and December was never charged: 49, then nothing, then 99. Now the change
    charges the time since the date first, at the lower of the price paid and the one
    announced: 49.00 for December and 35.48 for the rest of it on the plan at 99
    (`SC-PRIC-156`). So do a newer version of the plan, an activation, an end at once, a
    return after the end and an offer concluded then, and the run that deletes a tenant.
    An add-on the replacement includes ends on the date and is charged nothing from it;
    what was paid beyond is credited, and the page says since when it is over and that
    it can be booked again. A tenant who does nothing is charged nothing until the move
    is made, as before. The first run after the update also charges or credits this time
    for tenants who left the version before it, where no later period is charged yet, and
    an add-on however long ago: if you billed it yourself, read the upgrade guide first.

    What is shown before the click is what is booked. The preview of a plan change,
    the offer of a newer version and the return name those periods in `openPeriods`,
    in the same rhythm as well, and the question before an end at once names them
    above the credit: "We have not yet charged you 49.00 net for 1 December to 31
    December. We do so as it ends and invoice it separately." An end at once beside a
    scheduled change that is due and could not be made names no credit any more for a
    period not charged yet: at 99 and 3 a month, the page and the answer said 72.39, and
    the account booked nothing (`SC-PRIC-075`). Both say in `stepStillDue` since when that
    change is due, and the question says that the time from then until the end is
    charged once it is made (`SC-CHG-051`). Where trying the change first moves
    what was shown, nothing ends, and the question is asked again.

    Where a scheduled change is due and its contract is refused, the page of another
    plan or of a return says so before the tenant confirms, with the reason, as the
    click does (`SC-CHG-051`).

    - **Breaking:** `EndAtOncePreview` requires `openPeriods`, `null` where nothing is
      still charged for the time before, and `stepStillDue`, `null` where no step of the
      plan is left due. `TenantPlanSectionI18n` written in full needs
      `endAtOnceOpenPeriods` and `endAtOnceStepStillDue`.
    - **Breaking:** `TenantPlanSectionI18n` and `PlanChangeWizardI18n` written in full
      need `addOnEndedAtRetirement` and `addOnEndedAtRetirementNothingToCredit`.
    - **Breaking:** `SubscriptionReturnService.openPeriodsBeforeAConclusion` is
      `accountBeforeAConclusion`, which answers `{ openPeriods, creditedNet }`.
    - An entry of `addOnsEnding` may carry `endedOn`, the day before the change on which
      the add-on ended; the hints are `ADD_ON_ENDED_AT_RETIREMENT` and
      `ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT`. `earlierContractNet` of a return
      or a conclusion also names what is credited of the time before.
    - **Breaking:** `ChangeNotMadeCharging` loses `'never'`, and a language of your own
      for the administration the text of that name. A move nobody makes any more is
      charged with the end and not listed.
    - A reason in `blockers` may carry `scheduledChange: { planKey }`: it is about the
      change scheduled before.
    - New in `@saasicat/nest/billing`: `AnnouncedMoveService`, which
      `SubscriberChargeService`, `AddOnsBesideAChangeService`,
      `PlanChangePreviewService` and `VersionOfferService` take, optional.
      `SubscriberChargeService` gains `recordWaitedOn` and `accountOfAnEndAtOnce`,
      `SubscriptionReturnService` gains `recordWhatAMoveHeld`.
    - `SC-PRIC-156` supersedes `SC-PRIC-062`, `SC-PRIV-034` `SC-PRIV-033` and `SC-ADM-079`
      `SC-ADM-077`; `SC-PRIV-034` and `SC-ADM-079` are themselves superseded by
      `SC-PRIV-035` and `SC-ADM-080`.

    The steps are in the upgrade guide's section "The time since a retirement's date is
    charged where its move never comes".

### Patch Changes

- 722451e: A discount takes no more than what it is on costs

    A discount agreed with one plan was charged in full beside a cheaper one: 20 a
    month off a plan at 49 took 20 off a plan at 19 as well, and the month came to
    minus 1. It now takes no more than the plan charged for the period costs, 19
    here, together with every other discount on it. What is left over is lost, and
    beside a plan that costs enough again the discount takes its 20.

    A promotion on an add-on went on after the add-on had ended, off the price of
    the plan. It now takes no more than the add-on is charged: its share where the
    add-on is charged for some of the days, and nothing once it has ended. The same
    holds for what is left of it as the plan changes between monthly and yearly
    (`SC-PRIC-130`, which takes the place of `SC-PRIC-057`).

    There is nothing to change. A period an account has charged already stays as it
    is.

- 4401c2c: A payment taken back from a former customer no longer fails every run

    A bank takes back a payment after the customer's tenant is deleted and its
    invoice email forgotten. The invoice opened again, but the notice of it had
    nobody to go to: every quarter-hourly run tried it anew and logged an error. The
    notice is now recorded once as told to nobody, with one line in the log that
    names the invoice, and so is that of a failed collection (`SC-PRIC-144`). The
    invoice stays open for the operator to follow up.

    A customer whose tenant still runs is told once an invoice email is entered, as
    before. One the operator joined into another subscriber before it was told is
    told at that one's address. A direct debit nobody was told of is still never
    collected.

- 203a3b3: A plan change made late credits no more of an add-on than is left

    A run that makes a retirement's move or a scheduled change late weighed the add-ons
    booked since as if they had run from its date, and credited an add-on again for days
    that were credited already. A tenant at 49 a month with DMS at 15 was moved onto a
    version at 52 on 1 December by a run that came on the 16th. The day before they had
    booked Plus at 25, which includes DMS: December cost 57.48, and now costs 65.71 where
    that version includes DMS and 72.48 where it does not. Had they ended DMS at once
    instead, under a withdrawal, December cost 43.77 beside a version that includes it,
    and now costs 52.00. That is what each costs where the run comes on the day.

    An add-on booked after the date counts from its booking: what it includes ends then, not
    on the date (`SC-SUB-061`), and an end credits only what is left of a period after what
    was credited of it before (`SC-PRIC-109`). Credits already written stay as they are.
    Where a change of plan is due after a retirement's move and both are made late, an
    add-on booked from the day of the change on counts beside the plan it changes to, or to
    another plan the tenant schedules in its place. Once they choose the plan they are on
    instead, activate it, or cancel so that the change is never made, it counts beside that
    plan from then on, and what the plan includes with it ends then. An add-on that was
    cancelled or ended since the date holds nothing for another when the run weighs them.
    Cancelling the invoice of a period credited at two ends takes back what the period's
    price fell by once, not once for each credit (`SC-PRIC-136`).

    The contract of a scheduled change made late has a line for an add-on that ran on past the
    date and ended with a later booking, and its totals count that line: 92 instead of 77 with
    DMS at 15 and Plus at 25 beside a version at 52 without DMS. A month still costs 77 once
    DMS has ended.

    `CoveredAddOn`, which `ChangeOfAContract.addOnsEnding` lists, gains an optional
    `endsAt`: when that add-on ends, where it is not `addOnsEndAt`. A `ContractFreezePort`
    of your own ends the add-on then.

- df331e6: An add-on's description and its translations are on the pricing page

    **What stands in the field "Description" of an add-on becomes public.** If you noted anything internal
    there, or in its translations, take it out before you update: it is answered to anybody, without a
    login, while a version with "Offer publicly" chosen is on sale. The upgrade guide has a query that
    lists the texts, under "An add-on's description and translations are on the pricing page" in
    `docs/guides/upgrade-to-1.0.md`.

    `GET public/marketing-catalog` left the description of an add-on empty and named it in the default
    language on every page, unless a marketing entry said otherwise, which the administration cannot
    write for an add-on. It now answers what the operator wrote at the add-on, in the language asked for
    where it is translated (`SC-MKT-038`). A marketing entry in that language still comes first; one in
    the default language alone now stands behind the add-on's translation. Asked for a past or coming day
    (`?asOf=`), the catalogue answers these texts only for an add-on it also shows today.

    The administration says below the field that the text is public. `@saasicat/core` adds
    `translatedText`.

- d409fca: An add-on that ends inside a month is charged its days of that month

    The last period of an add-on that ends between two of the plan's billing days,
    because its minimum term or its plan ends there, was charged as a share of the
    wrong month. At 10 a month, billed on the 16th, an add-on ending on 10 December
    was charged the whole 10 for 24 of 30 days, and one ending on 26 November 2.44
    for 10 of 30. Both are now charged by their days of the month they lie in, 8.00
    and 3.33 (`SC-PRIC-002`), and a reduction for a withdrawn feature is taken by
    the same share. A period that ends on the plan's billing day, the short first
    one included, costs what it did.

    There is nothing to change. A period an account has charged already stays as it
    is.

- 25aa149: An end at once also credits a period that a late change opens after it

    Where a change due inside a period already charged could not be made, and the
    tenant ended the subscription at once, the run that made the change afterwards
    charged the whole first period of the new plan and credited nothing behind the
    end. The credit was worked out, but it stood under the same key as the one the
    end had written, and the account keeps one entry per key. At 49 a month, changed
    to 99 from 10 December and ended on the 20th, November and December cost 162.23
    in all and now cost 105.87 (`SC-PRIC-075`).

    Each further credit from the same moment is written under its reference followed
    by `#` and a number, as the moves of a reduction are. A reader of the journal's
    `sourceRef` matches that prefix; there is no migration.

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

- 9d294bb: The add-ons page says what happens in plain words

    The texts of the add-ons page are worded for the person who sells, in English
    and in German: what a field is for, when a version is on sale, what a change
    means for the tenants who booked it. Several were wrong about what the platform
    does: a quota the plan has as well is no longer called paid twice, because the
    two add up, and an add-on without a chosen plan is said to be bookable with
    every plan, which it always was. The filters for drafts and scheduled versions
    find an add-on that has one beside the version on sale.

    Where the server refuses an add-on or one of its versions, the page says why in
    the language of the interface, and each hint of the check before publishing
    names the feature, the quota or the plan it is about. The days in a refusal of a
    version, of a plan as well, are written the way the reader's language writes
    them; in `params` they are days now, `YYYY-MM-DD`, where they were timestamps.

    The upgrade guide lists the messages that moved, for an application that words
    them itself.

- 9d294bb: The plans page says what happens in plain words, and publishes the version it shows

    The texts of the plans page, its editor, its review and its dialogs are worded
    for the person who sells, in English and in German. Several said what the
    platform does not do. Renaming a plan is said to apply at once, not in a draft.
    No tenant is moved to a new version, it is offered to them. The last day of sale
    is the day that is still sold, and it may be today.

    **Publishing from the page of a plan shows what is stored.** The dialog reads the
    draft again, names its days, its prices and its change note, and says so where
    somebody else has published or discarded it meanwhile. Every way to publish a
    plan version from the administration asks for the change note. A version that is
    published and not on sale yet is saved, not published a second time, and is
    compared with the version before it instead of with itself. Where somebody else
    published a version while yours was in the review, yours is saved as a draft
    under its new number, and published once you have confirmed it beside theirs.
    Opening another plan before the first one was read no longer shows, or
    publishes, the versions of the first.

    **Behaviour change:** a version that is published and not on sale yet keeps its
    place behind the version before it. Publishing it gave that one its last day, and
    moving the first day afterwards left days on which the plan could not be bought.
    Moved to today or to a day gone by, the version went on sale without anybody
    confirming it. The server refuses both, with
    `422 PLAN_VERSION_VALID_FROM_NOT_GAPLESS` and the new
    `422 PLAN_VERSION_VALID_FROM_NOT_FUTURE`, as it did for add-ons, and the editor
    says so at the field. A plan version whose days are sent as they stand is saved,
    whatever they are. Look at the plans whose next version you moved since you
    published it.

    **Versions that cannot be read are not called none.** The page says why, offers
    to read them again, and until then offers neither a new version nor to delete
    the plan. The list and the matrix call them unknown. The pricing page and the
    page of the add-ons say it as well; an add-on that could not be read does not
    open.

    The two prices of a plan version are typed in the language of the interface:
    19,90, 1.234,56 or 1,234.56. An amount that cannot be read is said at its field
    and keeps the editor open.

    Every refusal of the server is said in the language of the interface, where you
    are looking: at the name of a plan, in the dialog that creates one, in the review
    and in every other dialog, and aloud where you have left that place meanwhile. A
    session that has ended, a second factor that is not set up and a missing
    permission are three different sentences. Where a `401` does not name what it
    refused, the dialog that asks for the code says that the session may have ended.

    The page of a plan counts the tenants on the plan, also when nothing is on sale.
    Its audit log shows what happened to its versions; it was always empty. A
    version with a successor no longer offers to end its sale, which the server
    refuses. A deleted plan leaves the screen. On a phone the versions stand below
    each other, and nothing covers anything else.

    `useBulkPublish` takes `draftEndpoints`, the address of each draft. The change
    note is stored there before the draft is published. Without it the note is lost,
    because the publish route reads none. A failed item carries the sentence of the
    refusal, without `HTTP 409:` in front of it. A second `run` sends only what is
    not published yet; it used to send everything again and turn a published version
    into a failed one.

    For a client of the API: the codes are unchanged, the English `message` of
    refusals about plans, add-ons and their versions is worded anew, and the numbers
    in one stand in `params`. `params.operation` is gone from
    `PLAN_HAS_PUBLISHED_VERSIONS`, the refusal to delete a plan, and
    `PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES` says in `dayParams` that its `date` is
    a day. The upgrade guide lists the messages of the administration that moved.

- df331e6: The preview of the pricing page shows what prospects see

    The page of the administration writes its prices in the currency your installation names, where "€"
    was fixed. Its preview shows the badge and the fine print of a promotion as the public catalogue
    does.

    **A promotion's missing text is filled in one by one.** Where a language has only one of badge and
    fine print, `GET public/marketing-catalog` takes the other from the German text. A checkout offer
    carries the badge only, and takes a missing one the same way. Before, the German texts stood in only
    where nothing was entered for the language. Look once at promotions you wrote in several languages.

    Deleting a promotion asks in a dialog of the administration and says why where the server refuses.
    Creating one that is refused says so too. Both editing tabs fit a phone.

    `@saasicat/core` adds `promotionTextsFor` and `PROMOTION_FALLBACK_LOCALE`.

- 42f3d92: What a tenant is shown is what a booking does

    - An upgrade made after a period ended and before your renewal job came was
      shown as free and charged the difference: from 49 to 99 a month on 21
      December, with the month paid to 1 December, 17.74. The preview and the offer
      of a newer version of the plan now show it (`SC-CHG-044`). They name no gross
      amount until the renewal has come, because the difference is invoiced together
      with the period it opens. A yearly add-on booked in that gap was free too
      where more than a year had passed, and is charged now.
    - **Behaviour change:** an add-on that needs a feature neither the plan nor
      another add-on brings is refused when it is booked, when its cancellation is
      taken back and when it is chosen at onboarding, as its preview already said:
      `422 BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED`, or a warning at onboarding
      (`SC-BUN-101`). It was booked and charged before. Look for features that name
      others in `requires`. Add-ons that run already keep running.
    - What counts is what the tenant is granted, in the preview too. A feature
      agreed for the tenant alone counts, and one that was replaced counts as its
      successors once each of them (or what replaced it in turn) has code, and as
      itself until then; both were refused in the preview before. A feature you have
      withdrawn still counts, because it comes back. A feature without code
      (`plannedOnly`) does not count, and neither does a plan granted only for a
      trial or a pilot.
    - A tenant whose plan, add-on or own agreement names a feature that was
      replaced before it was ever built (`plannedOnly`) has the feature that
      replaced it. At most a contract granted it before, so it was missing during a
      trial. A contract frozen by an earlier release without it gets it when it is
      frozen again; a contract refresh in `features` mode does that.
    - A plan change made at the moment a withdrawal of a feature was announced could
      leave its tenant untold, or without the reduction on the plan it moved to.
    - The early switch to a plan's replacement states the tax rate of the period
      after the one that runs, also where the renewal is still to come.

    See "What a tenant is shown is what a booking does" in
    `docs/guides/upgrade-to-1.0.md`.

- 203a3b3: What is due on the plan and on an add-on is made in the order of its dates

    A tenant switched an add-on from 15 to 10 a month for 1 December and changed the
    plan to one that includes it for 1 January. Where the platform's jobs came late
    and made the change of plan first, December cost 64 instead of 59. Now whatever
    is due on a plan and its add-ons, a change or a switch the tenant scheduled as
    well as the move of a retired version, is made in the order of the dates,
    whichever job comes first (`SC-CHG-055`). Where a step of an add-on cannot be
    made, a later one of the plan stays due with the new audit reason
    `add-on-step-not-made`, which the tenant's page in the administration words.

    The move of a retired plan version charges what came before its date first, as a
    scheduled change does. Where the account cannot be written then, the move stays
    due and the next run tries it again.

    A tenant who changes or activates a plan, takes a version offered, switches early,
    books an add-on or ends something at once has all of it made first, and is
    asked again once for all of it, with the `409` of that request.
    An activation at onboarding made no move of a retirement before, and nobody
    charged the days since its date. Reminders of a retirement go out after the
    moves and switches of the same run.

    A scheduler of your own calls the moves and the switches before the reminders. The
    constructors that changed are in
    [the upgrade guide](https://github.com/uelker70/saasicat/blob/main/docs/guides/upgrade-to-1.0.md#what-is-due-on-the-plan-and-on-an-add-on-is-made-in-the-order-of-its-dates).

- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [823e2f1]
- Updated dependencies [29101d3]
- Updated dependencies [ac4984f]
- Updated dependencies [3454da5]
- Updated dependencies [b1751c0]
- Updated dependencies [637a405]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [6ef72db]
- Updated dependencies [203a3b3]
- Updated dependencies [57b2958]
- Updated dependencies [ed61a08]
- Updated dependencies [df331e6]
- Updated dependencies [203a3b3]
- Updated dependencies [203a3b3]
- Updated dependencies [25aa149]
- Updated dependencies [25aa149]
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
- Updated dependencies [203a3b3]
    - @saasicat/core@1.0.0-rc.38
    - @saasicat/spec@1.0.0-rc.38

## 1.0.0-rc.37

### Minor Changes

- 75b0cbb: A cancellation lands in the period it finds

    A tenant that cancelled on 10 June, the last day of its period, in the second
    the period was renewed was charged 10 June to 10 July and lost its access on
    10 June all the same. A tenant's cancellation is now written under the lock on
    its subscription, while the subscription, its running add-ons and its contracts
    are still as it was decided on. Where a renewal, a checkout offer or a change of
    plan came in between, it is decided again: a page that showed 10 June asks the
    tenant again with 10 July, and nothing is recorded until it confirms that
    (`SC-CANC-040`). Where the cancellation comes first, the renewal waits for it
    and nothing from the day it lands on is charged.

    For integrators:

    - Breaking for a store of your own, and for an override of a shipped one:
      `TenantSubscriptionWritePort.cancelSubscription` takes `tx?` as its last
      argument and writes and reads on it. One that writes beside it waits for its
      caller's own lock, and no tenant can cancel. The compiler does not name a
      method that leaves it off; the persistence contract does.
    - A `SubscriptionRepository` of your own answers `trialEndsAt` and
      `minimumTermUntil` on its records, so that a trial or a commitment moved while
      a cancellation is decided is seen.
    - Breaking where you construct `SubscriptionCancellationService` by hand: it
      takes no `EntitlementService` any more, and a `BookingLock` as its last
      argument.
    - `POST billing/cancel` may answer `409 SUBSCRIPTION_CHANGED` where the
      subscription does not hold still.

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

- b763467: A contract ends where its subscription ends, whichever end is written last

    A tenant cancelled for the end of the month while the operator ended the same
    subscription at once. Where the cancellation ended the contract after the end
    at once had, it put the contract's end back: the subscription ended today, its
    contract at the end of the month. An end the application moved later
    was pulled back the same way.

    The platform now ends a contract where the subscription ends as it stands when
    the contract is written (`SC-CANC-018`). It reads the end under the lock on the
    subscription that a booking and a change of plan take, and ends the contract
    in force then on the same transaction. A cancellation, an end at once and the
    end of a trial each write their end into the subscription first, and that
    write waits for the lock, so the contract takes whichever end is written last.

    - `SubscriptionContractRepository.terminate` takes an optional `tx` as its last
      argument. A store of your own runs the write on it; both shipped adapters do,
      and the persistence contract checks it.
    - `ContractFreezePort.endOnCancellation` reads the end from the subscription.
      Where you call it yourself, write the end into the subscription first.
    - `new SubscriptionContractFreezeService(…)` takes a `BookingLock` as its last
      argument, which Nest injects.
    - `terminate` still moves an end earlier or later, so a route of your own that
      moves the end later keeps doing so.

    The upgrade guide says what to do, in "A contract ends where its subscription
    ends, whichever end is written last".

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

- 997d2c4: A refusal names its amounts in their currency

    A refusal that named an amount carried it as a bare number, so the
    administration said a line of an invoice is owed "below the 19 it stands at" —
    no currency, and not written the way the page writes every other amount. Such a
    refusal now carries its currency in `params.currency` and names its amounts in
    `moneyParams`, beside `dayParams`; the administration and the tenant's pages
    write each of them as they write money, in that currency (`SC-UI-033`). The
    server's own sentence names each amount to the cent with its currency:
    `19.00 EUR`.

    For integrators:

    - The codes that name an amount: `SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF`,
      `SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED`,
      `SUBSCRIPTION_INVOICE_LINE_OWED_INVALID`,
      `SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT`,
      `SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT`,
      `FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE`,
      `SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP` and
      `SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE`. A screen of your own writes them
      with `writeMoneyParams` from `@saasicat/core`.
    - Breaking: `params.open` of `SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT` is a number
      instead of the text `'5.00'`, and `refusalMessage`, `hookFailureMessage` and
      `returnRefused` in `@saasicat/ui-vue-tenant` require your `formatCurrency`.

    Step 8 of "An invoice nobody will pay is written off" in the upgrade guide.

- 75b0cbb: A retirement leaves out who has no contract

    An active subscription without a contract was told "your plan costs 52 from 1
    January" when its version was retired, and on that date the platform wrote a
    contract nobody had agreed to and charged it. A retirement of a plan version or
    of an add-on version now leaves such a subscription out and shows it to the
    operator with the reason, "without a contract in force or ahead" (`SC-SUB-055`).
    The moves ask again on the date, as does the run that makes an add-on's switch
    taken for the end of its term: with no contract in force nothing is moved,
    written or charged, the audit log says `no-contract` once, and the first run
    after a contract is in force makes the step (`SC-BUN-092`). A trial is told and
    moved as before.

    For integrators:

    - `RetirementSkipReason` and `BundleRetirementSkipReason` have a new member,
      `no-contract`. A page of your own that words every reason needs a sentence for
      it, and does not compile without one.
    - Breaking only where you construct `VersionRetirementService`,
      `BundleVersionRetirementService` or one of the two reminder services by hand:
      without a `ContractsUnderRetirementService` as their last argument they reach
      every running subscription, as before. Nest injects it.
    - `SubscriptionContractFilter` has `tenantIds`: the contracts of those tenants
      alone. The preview and the announcement read the contracts of the tenants on
      the version with it. A `list` of your own that ignores it answers correctly
      and reads every running contract of the installation; the persistence
      contract checks it.
    - `ContractChangeTerms` and `SuccessorOptions` have `onlyAsSuccessor`: the
      contract succeeds the one in force or is not written, refused with the new
      code `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED`. The moves, the add-on runs and
      the journal pass it, so a contract that ends while a run writes its own leaves
      the step undone. A `ContractFreezePort` of your own receives it and has to
      honour it.

- bf9d5cb: A returning tenant reads what its first invoice asks

    A tenant that had paid 49.00 for October, ended on the 14th and came back on the
    15th on a plan at 59.00 read 59.00 and was invoiced 32.13. The dialog it
    subscribes again in now says what is due today, 32.13, and why: the unused rest
    of the period already charged, 26.87 for 17 of 31 days, is set off
    (`SC-PRIC-120`). With the tax decided it names the gross as well, 38.23 at 19 %,
    which is the total of that invoice (`SC-PRIC-122`).

    - A lower plan or a shorter rhythm waits for the period already charged to end,
      as a plan change to it does, and the tenant is told from which day every plan
      is open again (`SC-PRIC-121`). Before, 7.87 of that rest was lost on a plan at
      19.00 without a word. Where the old plan is no longer sold, every plan is open,
      and the dialog names the amount that lapses before the tenant confirms.
    - Where the amount moved since the page showed it, at midnight for instance, the
      return is refused and the dialog shows the new amount to confirm. The amount
      compared is charged in the same step, so an operator cancelling the old
      invoice at that moment cannot come between the two.
    - A price reduction that counted for days after the return is charged again for
      those days on an invoice of its own. The dialog, the checkout offer and the
      preview of a plan change into a longer rhythm name that amount, and the plan
      change what is left of a discount, credited the same way (`SC-PRIC-124`).
    - A tenant that subscribes again after its subscription ended no longer gets
      what was left of a discount code of the ended subscription: neither off a new
      year, nor month by month where the new subscription began at the moment the old
      one ended. A discount of the new agreement applies as before, and a change of
      plan keeps the code (`SC-PRIC-123`).
    - A discount on a first invoice takes off at most what the rest set off leaves;
      before, the invoice could fall below nothing.
    - A change from one plan that is not marketed to another starts at once where the
      other stands later in the catalogue. Before, it counted as a lower plan and
      waited for the end of the term.
    - On a phone the tenant's dialogs take the whole window, so that everything a
      button agrees to stays in view beside it.

    For integrators:

    - Breaking: `CheckoutOfferService.conclude` and `addOnsBesideFor` may refuse with
      `409 TENANT_RETURN_CHARGED_PERIOD_RUNS` for a tenant whose subscription ended
      inside a period already charged. The figures `addOnsBesideFor` answers count
      the first period from the moment the contract takes effect; open that window
      in `within`.
    - Breaking for a store of your own, and for an override of a shipped one:
      `SubscriptionBundleRepository.listBySubscription`,
      `SubscriptionNoticeRepository.listForSubscription` and
      `FeatureWithdrawalRepository.list` take `tx?` and read on it. The compiler does
      not name a method that leaves it off.
    - Breaking for a catalogue written whole: seven keys in `TenantPlanSectionI18n`,
      two in `PlanChangeWizardI18n`, and the sentences of the two new codes.
    - New: `dueNet`, `proration`, `earlierContractNet` and `dueGross` in the preview
      of a return, `expectedDueNet` in its confirmation, `proration` and
      `earlierContractNet` in the answer of `addOnsBesideFor`, and
      `earlierContractNet` in the preview of a plan change.

    The upgrade guide lists every step, in "A returning tenant reads what its first
    invoice asks".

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

### Patch Changes

- 5b8cdf3: A tenant whose add-on holds its usage can move to another plan

    The preview of a plan change held today's usage against the limits of the target
    plan alone and forgot the add-ons that run on beside it. A tenant on a plan with
    25 GB who had booked 250 GB more and used 100 GB was told to delete files before
    it could take a larger plan with 25 GB, and the change was refused with
    `400 PLAN_CHANGE_BLOCKED` (`QUOTA_OVER_TARGET`); the page also listed the
    features of that add-on as lost. Taking a newer plan version that lowers a
    quota was refused the same way.

    Usage is now held against what the tenant has once the change has taken effect
    (`SC-CHG-035`): the plan version it binds, the add-ons still running that day,
    each in the version it runs on then, and special limits. The preview, the plan
    change, the activation at onboarding and the version switch ask the same
    calculation the contract of the change is written from.

    - `limitsCheck.<quota>.targetMax` of the preview is that number, and
      `featuresLost` names what neither the plan nor such an add-on grants. The
      plan's own quotas stay in `target.plan.quotas`. A page that shows
      `limitsCheck` needs no change.
    - Special limits are counted as well. A tenant whose special limit is higher
      than the target plan's is no longer refused; one whose special limit is lower
      is held to it.
    - An add-on cancelled for the day of a scheduled change or before does not
      count.
    - Two more refusals are gone. A change of rhythm, or an activation on the plan
      already booked, is no longer refused for usage above the limits of today; the
      preview still shows it as `exceeded`. A newer version that takes a feature
      away is no longer refused for usage above a quota it leaves as it is or
      raises.
    - A change of rhythm no longer carries the warning `FEATURE_LOST` or
      `FEATURES_LOST`. Where an add-on ends by the day it takes effect,
      `featuresLost` and `targetMax` show what is left then.
    - `QUOTA_OVER_TARGET` reads "exceeds the limit of … you would have on the …
      plan", because the limit is no longer the plan's alone. Its code and its
      values are the same; a translation of your own keeps working.
    - The calculation is `EntitlementService.computeLimitsAfter`, which is public
      with its parameter type `ChangeOfThePlan`. A stand-in for the entitlement
      service in your own tests has to answer it as well once it serves
      `GET billing/plan-change-preview`, a plan change or a version switch.

- fd66f77: The unused rest of a period is set off once, at what the period still costs

    A plan period of its own that opens inside one already charged — an upgrade
    into a longer rhythm, or a return while the period already charged still
    runs — is charged its price less the unused rest of that period
    (`SC-PRIC-116`). Three things went wrong with that rest, and are fixed:

    - It was set off more than once. Where a month at 59 opened on 15 November
      inside a year charged at 490, the year's rest was set off against every
      month after the first as well, until it ran out: eleven months cost 96.52
      instead of 649. The period a change replaces now ends where the change opens
      its own, and every period after the first is charged in full.
    - It was taken at the list price. A month at 49 that a code took 9.80 off,
      charged at 39.20, set off 24.50 for its last 15 of 30 days rather than
      19.60. Upgrades into a longer rhythm from a discounted period now cost the
      new period less the rest of what that period was charged: 990 − 19.60 =
      970.40, where it was 965.50. The preview of the change asks the journal for
      the rest, so it quotes the same figure (`SC-PRIC-117`). Its
      `proration.remainderNet` is that rest, so it is no longer `currentPriceNet`
      prorated over `daysRemainingInPeriod`. A reduction for a withdrawn feature
      ends where the new period opens and gives back what it took off the days
      after, so those days are set off at what they cost without it: a month at
      49 reduced in full and upgraded on its 16th day into a year at 490 sets off
      24.50 and costs 465.50, 490 with the month.
    - It was set off even where nothing of it was owed: a month whose invoice was
      cancelled, in whole or in part, or whose rest an end at once while a feature
      was withdrawn had credited already. A cancellation now reduces the rest, and
      a rest credited once is not set off again. The credit of an end at once
      takes its rest the same way, so it no longer credits what a cancelled
      invoice took back. Where the cancelled invoice carried a discount, its
      correction is counted once: a return to a month at 49 with 9.80 off,
      cancelled in full, set off 9.80 of it and now sets off nothing.

    A reduction while a feature is withdrawn is the amount named for the days
    without the feature (`SC-PRIC-073`), and a cancellation now leaves it at that
    amount (`SC-PRIC-118`, which supersedes `SC-PRIC-095`). A month at 49 reduced
    by 10 and cancelled to 29 shrank the reduction with the 49 to 5.92 and asked
    23.08 on the replacement; it now keeps the 10 and asks 19. The reduction falls
    only as far as the period, after its other discounts, no longer covers it:
    reduced by 49 and cancelled to 29 it falls to 29, cancelled in full to
    nothing. `DiscountReduces` in `@saasicat/core` takes `keepsItsAmount` for such
    a reduction, and the platform's cancellation sets it from the contract line.

    Every path that reads the reduction afterwards reads it as the cancellation
    left it, and holds it to what the period still costs:

    - An upgrade into a year at 990 from a November reduced in full and cancelled
      in full gave the reduction back again: 1,014.50 in all, now 990. Its preview
      quotes the same.
    - An end at once on 16 April after the same cancellation asked 24.50 for a
      month owed nothing, and now asks nothing.
    - A withdrawal lifted on 16 April from a month reduced in full and cancelled
      to 29 asked 24.50 and now asks the 14.50 its last fifteen days cost at 29.
    - A month cancelled in full before the withdrawal took effect was credited 10
      for its days without the feature; it is now credited nothing.
    - A reduction credited on an invoice of its own is not on the invoice the
      cancellation corrects, so it stayed standing: April at 49, reduced by 10 from
      the 16th and credited 5, then cancelled in full, kept a credit of 5. The next
      run now takes it back, and does so each time the period comes to cost less:
      the same April cancelled to 8 and its replacement cancelled to nothing gave
      back 1 of the 5 and kept a credit of 4; it now gives back the 4 as well.
    - The same holds where the feature's return was already announced: April at
      49, reduced in full from the 10th with the return set for the 25th, credited
      24.50 and then cancelled in full, kept the credit until the 25th and took it
      back then as though the feature had returned. The next run now takes it back
      at once. Credited 34.30 for all 21 days before the return was announced, it
      keeps the days from the 25th until that day, as far as the period still
      covers them: cancelled to 29, it gives back 14 at once and 5.80 on the 25th.
    - A reduction no longer grows after a cancellation that took back another
      discount on the same invoice, and no period is taken below nothing. It grows
      again each time the period comes to cost more: a reduction of 60 on April at
      49, upgraded on the 11th to 59 and on the 21st to 69, grew with the first
      upgrade only and asked 3.33; it now asks nothing.

    A reduction that moves more than once from the same day writes each further
    move under its key followed by `#` and a number, `<key>#1` and on, so that each
    move is an entry of its own. Code of your own that reads the journal's discount
    entries by `sourceRef` reads these with the reduction.

    A return after an end at once no longer gives the reduction back the days whose
    rest the end credited: October at 49 reduced in full, ended at once on 12
    October and back on the 15th at 59, cost 54.26 in all, a credit of 4.74 too
    much; it now costs 59.

    Charges already written stay as they are; the journal is append-only, and the
    periods after them are charged by the rule above. `computeNewPeriodCharge`
    takes an optional `remainderNet`, the rest as the account sets it off.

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
    - @saasicat/spec@1.0.0-rc.37

## 1.0.0-rc.36

### Minor Changes

- ed2f80e: A contract line the platform writes itself reads in German and in English

    A discount line, a price held until a day, an add-on a plan now includes and a
    reduction while a feature is withdrawn were called something in English only, on
    a confirmation and an invoice that are German with English beside it. Their
    titles now carry both languages, German first (`SC-LANG-014`).

    The line of a promo code says what the code grants, where it read `25 % once`:
    "Promo code SPRING26: 25% discount for the first 3 months", after the same in
    German. Where a promotion and a code both take something off, the title names
    both; a promotion alone is called by its badge.

    A promotion without a badge no longer shows a customer its internal label
    (`SC-MKT-035`): its line reads "Promotional discount", after the same in German,
    and the `label` of its snapshot on the checkout offer is empty. An application
    that composes a text of its own from that `label` should expect it empty.

    There is nothing to do. A line written before keeps its title. If you recognise
    one of these lines, go by its `metadata.source`, not by its title; an
    application that rewrote the title of the discount line itself may stop doing
    so. `@saasicat/core` exports what the titles are written with, `bilingual` and
    `dayOnDocument`, for a document of your own.

- 0f9d14b: A return after a subscription ended shows what it orders, and why it cannot

    - What a tenant agrees to stands directly above the button that agrees to it,
      and the button is never in view without it: in "Subscribe again" and in the
      booking of an add-on (`SC-UI-031`). Where the window has room, the choice
      scrolls and the terms do not; on a phone or in a low window the dialog
      scrolls as one text that ends in the terms and the button, so a warning is
      read before it. "Subscribe again" names the plan and the rhythm there too.
    - Everything on the page that shows what a return changes reads again by
      itself, without a reload: the plan and its add-ons, the account, the
      invoices, the state of the tenant, `useEntitlement` and `useTenantManifest`
      (`SC-UI-030`). The same holds after a change of the plan or of its version,
      after an add-on is booked, cancelled, taken back or moved to another
      version, and after a cancellation, an end at once and a payment, so a
      feature just bought is in the menu. What is shown stays until the new answer
      is there. `addBundle`, `cancelBundle` and `reactivateBundle` of
      `useTenantBilling` read the usage again with the add-ons, so a page that
      called `reload()` after them can drop the call. A store or a page of your
      own joins in with `onTenantAccessChanged` and `announceTenantAccessChanged`
      from `@saasicat/ui-vue`.
    - A tenant whose old contract still runs after its subscription ended is told
      so before it confirms, with whom to ask, where it was told after confirming
      that something had changed (`SC-CANC-036`). The preview and the route answer
      `TENANT_RETURN_CONTRACT_STILL_RUNNING`, whose message names the contract to
      end; `GET billing/access` answers `mayReturn: false` with the new
      `returnRefusal`. A contract concluded at the same time keeps
      `SUBSCRIPTION_CONTRACT_CHANGED`.
    - Fixed: a failed request of the tenant's pages shows a sentence from the
      catalogue, never the text of a proxy's error page or a line of JSON, and no
      longer "body stream already read". `useTenantBilling` throws an `AdminError`
      for an answer that is not JSON, as the other composables do. The bulk
      publish of the administration names a failed entry by its status and the
      server's sentence.
    - Where reading again fails after a change that went through, the plan and the
      add-ons stay on the page, with a word that they may be out of date; a failed
      read after a change of the plan used to leave an error in their place.
    - For a page of your own: `TenantPlanSectionI18n` gains `requestFailed` and
      `shownMayBeOutdated`, `PlanChangeWizardI18n` gains `requestFailed`; whoever
      writes one of them whole adds the keys. `PlanChangeWizard` mounted by hand
      still shows an error your own hooks throw in its words. The steps are in the
      upgrade guide.

### Patch Changes

- Updated dependencies [ed2f80e]
- Updated dependencies [0f9d14b]
    - @saasicat/core@1.0.0-rc.36
    - @saasicat/spec@1.0.0-rc.36

## 1.0.0-rc.35

### Minor Changes

- 08866e5: A version switch leaves an add-on that ended as it is

    A tenant who took a newer version of an add-on a moment after a run or another
    tab had ended it was shown a server error, and in a trial the add-on stood ended
    and on the new version at once. The switch is now written only while the
    add-on's cancellation stands as it was read (`SC-BUN-091`): one that ended stays
    ended, its credit stands, and the answer is `409 BUNDLE_VERSION_OFFER_CHANGED`
    with no offer left. Where its cancellation moved in between and the version is
    still offered, the answer is `409 SUBSCRIPTION_CHANGED`, and it can be taken
    again. The early switch to a retirement's replacement and the run that makes a
    switch at the end of a term are held to the same.

    The contract of a change of plan, a booking, an end or a switch is composed
    again where another writer replaced the contract in force first (`SC-CHG-034`),
    so it no longer brings back an add-on that ended in between or names a plan the
    subscription has left.

    - For a `SubscriptionBundleRepository` of your own: `moveToVersion` and
      `scheduleVersion` are given `whileCancellation`, the cancellation the booking
      was read with. Write only while both moments of it still stand, and answer
      `null` otherwise. Both shipped adapters do; the persistence contract checks
      it.
    - For a caller of `SubscriptionContractService.replaceActiveContract`: it no
      longer tries a second time by itself. Where the contract in force moved while
      it was being replaced, it is refused with `409 SUBSCRIPTION_CONTRACT_CHANGED`
      and nothing is written; compose the contract anew and call it again.

    Composed through `SaaSiCatModule` with the shipped adapters, there is nothing to
    do. The upgrade guide says what changes in "A version switch leaves an add-on
    that ended as it is".

### Patch Changes

- c4da4cd: A change that opens a billing window is charged with what came before it

    A plan change scheduled for a later date, such as a downgrade or a change to
    yearly billing, reached the subscriber's account only the next time something
    brought it up to date: without another change, the renewal a whole period
    later, and its invoice with it. `materializeDuePlanChanges` now charges the
    period the change opens as soon as it made the change (`SC-PRIC-113`).

    What the subscription owes for the periods before the change is charged first,
    by the same run and wherever else the platform opens a billing window: a plan
    change made at once into a longer rhythm, an activation and a return
    (`SC-PRIC-115`). A month the renewal job had opened and not charged yet was
    lost when the window moved. A tenant on 49 a month who changed to 990 a year
    in the middle of such a month was shown 964.71, the yearly price less the rest
    of the month, and charged 990, and nobody the month.

    Where that first charge cannot be written, the scheduled change stays due, and
    the plan change, the activation and the return fail with nothing written; a
    first activation, before which nothing is owed, does not ask for it. Where the
    account lacked a contract the journal has to write for it, a plan change or an
    activation is refused once with `409 SUBSCRIPTION_CHANGED`, and goes through
    when made again.

    There is nothing to do. An application that calls `recordDueCharges` around
    these changes itself may go on doing so: a charge is written once.

- df7afab: A conclusion reads what belongs to the tenant on its own transaction

    Concluding a checkout offer no longer fails with a server error on an
    installation whose database connection refuses a query beside an open
    transaction. While the platform has a transaction open, what it reads and
    writes of a tenant runs on it (`SC-COMP-025`): the subscription, the reasons a
    tenant is held for, the end of its subscription and the contracts running, in a
    conclusion, in the return of a tenant whose subscription ended, and where a
    first contract is written. Handed a transaction of your own as `tx`, `conclude`
    reads everything of the tenant on it, from its first check on, so what you
    created there before the call is seen.

    Two different checkout offers concluded for one tenant at the same moment, in
    two tabs, no longer become two contracts, each billed: whether a contract runs
    already is asked again under the lock on the subscription, and the second is
    refused with `409 CHECKOUT_OFFER_CONTRACT_IN_FORCE` (`SC-MKT-034`, superseding
    `SC-MKT-028`).

    Joining two subscribers after the preview changed answers
    `409 SUBSCRIBER_JOIN_PREVIEW_CHANGED` with the new preview on such an
    installation, where it was a server error: the preview is read once the
    transaction is over.

    - For a store of your own: `SubscriptionUsagePort.findForTenant`,
      `TenantAccessHoldPort.listOpen`, `SubscriptionEndPort.listFor` and
      `CheckoutOfferRepository.findById` are given an optional `tx` as their last
      argument. Run every statement of the method on it. Both shipped adapters do;
      the persistence contract checks each.
    - For an override of `SubscriptionContractRepository.list`: hand on the `tx` it
      is given. The platform now relies on it to ask, on the transaction that writes
      a contract, whether one runs already.
    - For a `TransactionRunner` of your own: run at `READ COMMITTED`, PostgreSQL's
      default, as both shipped runners do. The persistence contract now refuses a
      higher level.
    - For a `PromoCodeHoldRepository` of your own: `expireDue` is also called on the
      transaction you hand to `conclude`, and must not lock the code's row
      `FOR UPDATE`.

    The README of `@saasicat/payment-stripe` names payment methods (write) among the
    permissions of a restricted key, and what happens without it: a customer is not
    deleted once its subscriber is reduced.

    Composed through `SaaSiCatModule` with the shipped adapters, the one store left
    to you is the `CheckoutOfferRepository`. The upgrade guide says what each of
    these does, in "A conclusion reads what belongs to the tenant on its own
    transaction".

- Updated dependencies [df7afab]
- Updated dependencies [08866e5]
    - @saasicat/core@1.0.0-rc.35
    - @saasicat/spec@1.0.0-rc.35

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

- bbc19b5: An add-on booking and the conclusion of an offer take one lock

    A tenant who books the Reports add-on in one tab while concluding a checkout
    offer for Business, which includes reports, in another could pay for reports
    twice, or keep an add-on the new contract does not name. An add-on booking, the
    withdrawal of a cancellation and the conclusion of a checkout offer now take the
    same lock on the tenant's subscription, and whichever comes second reads what
    the first wrote: the conclusion is refused with `CHECKOUT_OFFER_CHANGED` as
    before, and the booking is decided again against the plan just concluded —
    refused where that plan holds the add-on, or written, and a contract in force
    re-frozen with it. A booking whose subscription keeps moving is refused after
    `BOOKING_ATTEMPTS` decisions with `409 SUBSCRIPTION_CHANGED`, the answer a plan
    change gives, and nothing is written. Two tenants never wait for each other
    (`SC-BUN-086`). A booking written after the conclusion of a contract that begins
    later is not added to that contract.

    The runs that end an add-on on its date — a switch taken for the end of its
    term, a retired version's move — end it only while it still stands on the
    version and the switch they read it on: a tenant who takes another version as
    the run writes keeps it, nothing is credited, and the next run decides afresh
    (`SC-BUN-084`).

    The shipped stores lock the subscription `FOR NO KEY UPDATE` instead of
    `FOR UPDATE`: two holders still exclude each other and a write of the row
    waits, while a booking or a promo code redemption on another connection does
    not, so the conclusion's lock does not deadlock with a redemption of its own
    code (`SC-COMP-022`). An installation that books add-ons on a store that cannot
    lock is refused at start-up as before, and the refusal now names the booking
    (`SC-COMP-023`).

    - Breaking for a store of your own: `SubscriptionBundleRepository.add`,
      `reactivate` and `findById` take an optional `tx` and write and read on it;
      `cancel` and `endNow` take an optional `whileOn` into the condition of their
      write, `cancel` refusing with `subscriptionBundleMovedMeanwhile`;
      `SubscriptionRepository.findByTenantIdLocked` locks `FOR NO KEY UPDATE`, and
      the record it answers carries the window the subscription is billed in
      (`billingWindow`), which a booking is decided again for. The persistence
      contract checks each.
    - Breaking for code that builds the add-on routes' controller by hand: its last
      argument, the `BookingLock`, is required. A row of your own that refers to
      the subscription no longer waits for `enforceLimit`'s lock.
    - New: `SUBSCRIPTION_BUNDLE_VERSION_MOVED`, `BookingVersionRead`,
      `bookingIsStillOn` and `subscriptionBundleMovedMeanwhile` in
      `@saasicat/core`; `BookingLock` and `BOOKING_ATTEMPTS` in `@saasicat/nest`;
      an optional `tx` of `addBundleToSubscription` and `reactivateBundle`.

    With the shipped adapters there is nothing to do. The upgrade guide says what a
    store of your own does, in "An add-on booking and the conclusion of an offer
    take one lock".

- dc389bc: An add-on booking and the add-ons it ends are written together

    A tenant who books Premium, which includes DMS, gets Premium with DMS ended and
    its rest credited, or nothing at all: the booking, or the undoing of a
    cancellation, and the ends it makes are written on the transaction that holds
    the lock on the subscription. Where an add-on to end was cancelled or moved
    meanwhile, the route answers `409 SUBSCRIPTION_CHANGED`; where the store fails,
    it answers the store's error. Either way no booking, no end and no record of an
    end is written (`SC-BUN-085`), and a checkout offer concluded in another tab
    waits for the lock and finds the add-ons ended (`SC-BUN-086`).

    The add-ons chosen with the plan at onboarding are booked together under the
    same lock. One whose add-ons to end cannot all be ended is not booked and is
    named in the activation's `warnings`; the others are booked, and the plan
    stands. Where the store fails, none of them is booked; where the subscription
    changed after the activation, none is booked, and the warnings say so.

    Every end that a booking, an activation, a change of plan or version, or a run
    on a date makes because something now holds the add-on whole is written on one
    transaction with the record the account credits it from: an end not written
    leaves no record, and the contract line names the version the booking ended on
    (`SC-BUN-087`). An add-on booked, or cancelled to take effect at once, counts in
    the tenant's limits at once, in a trial too (`SC-ENTL-027`).

    - Breaking for a store of your own: `SubscriptionBundleRepository.cancel` and
      `endNow` take an optional `tx`, write and read back on it, and refuse without
      breaking it. The persistence contract checks each.
    - Breaking for hand wiring: `TenantBillingModule` provides and exports
      `BookingLock` where it is given a `subscriptionBundleRepository`, and the
      add-on routes take it from there; `SubscriptionBundleModule` registers none.
      The end of the add-ons a change includes needs `TRANSACTION_RUNNER_TOKEN`, the
      lock also `ENTITLEMENT_SERVICE_TOKEN`; `EntitlementModule` exports both.
    - Breaking for code that constructs or calls by hand: the 13th argument of
      `TenantBillingController` is `OnboardingAddOnsService`, `BookingLock` takes
      the entitlement service, and `cancelBundleFromSubscription` requires
      `tenantId`.
    - New: `OnboardingAddOnsService`, `ActivationWritten` and
      `OnboardingAddOnsBooked` in `@saasicat/nest`.

    `SC-BUN-085` and `SC-BUN-086` supersede `SC-BUN-072` and `SC-BUN-083`. Composed
    through `SaaSiCatModule` with the shipped adapters, there is nothing to do. The
    upgrade guide says what a store of your own and a hand wiring do, in "An add-on
    booking and the add-ons it ends are written together".

- a16c1d7: A change of plan and an add-on booking take one lock

    A tenant who changes the plan in one tab while booking an add-on in another no
    longer goes on paying for an add-on the new plan includes, nor loses the version
    of an add-on just taken. A change of plan or plan version the tenant asks for —
    made now or scheduled, a version offer taken, the early switch to a
    retirement's replacement — and the activation at onboarding take the lock on
    the subscription that an add-on booking and the conclusion of an offer take,
    and are written on its transaction together with the add-ons they end, each end
    only on the version read under the lock. They are decided once: where the
    subscription, the add-ons running or the tenant's contracts running moved since,
    the route answers `409 SUBSCRIPTION_CHANGED`, and nothing is written — no plan,
    no end, no record, no code redeemed. A checkout offer concluded in another tab
    counts, even one that left the subscription row as it was; an add-on booking
    decided before it is decided again against its contract. Where a store fails
    while they are written, nothing is written either, and the request fails: a
    change no longer stands with its add-ons running where it could not be taken
    back, and an activation no longer stands without the ends it could not write.
    An activation still stands where an add-on moves as it is ended: that one runs
    on, and `warnings` name it (`SC-BUN-088`).

    Onboarding no longer sets the plan of a subscription concluded through a
    checkout offer while that agreement runs, through every contract that replaced
    the offer's: it answers `409 SUBSCRIPTION_CONCLUDED_FROM_OFFER` with the
    `offerId` and the `effectiveFrom` of the contract the agreement runs on, and
    writes nothing. The plan route changes such a plan (`SC-CHG-032`).

    The contract of a change, its charges and the take-back where the contract
    cannot be written follow once the lock is let go, as before.

    - Breaking for a store of your own: `TenantSubscriptionWritePort`'s
      `changePlanImmediate`, `schedulePlanChange` and `applyOnboardingSelection`
      take an optional last `tx`, run every read and write on it and call
      `redeemPromo` with it; a store that writes beside it waits for its own
      caller's lock until the transaction times out, or is refused under row-level
      security. The shipped adapters lock the subscription row `FOR NO KEY UPDATE`
      where they took `FOR UPDATE`. The persistence contract checks each.
    - Breaking for a store of your own: `SubscriptionContractRepository.list` takes
      an optional last `tx` and reads on it: the lock reads the tenant's contracts
      again on its transaction. A store that reads beside it misses a contract
      written there, or is refused under row-level security. The persistence
      contract checks it.
    - New: `SubscriptionContractFilter.runningFrom`, the contracts in force at a
      moment or beginning after it, which the lock reads. A store of your own
      should put it into its query: one that ignores it hands the lock the whole
      history, which stays correct but grows slower under the lock with every
      contract the tenant leaves behind.
    - Breaking for hand wiring: `TenantBillingModule` provides and exports
      `BookingLock` with or without a `subscriptionBundleRepository`, so it needs
      `TRANSACTION_RUNNER_TOKEN`, `SUBSCRIPTION_REPOSITORY_TOKEN` and
      `ENTITLEMENT_SERVICE_TOKEN`, which `EntitlementModule` exports; and
      `TenantBillingController`, `VersionSwitchService` and
      `RetirementSwitchService` take a `BookingLock`, required. A persistence
      bundle that cannot lock a row was refused at start-up with tenant billing
      already; the refusal now says why (`SC-COMP-024`).
    - A page of your own that changes the plan, takes a version offer or switches
      early reads `409 SUBSCRIPTION_CHANGED` as a step to read again, as
      `PlanChangeWizard` and `TenantPlanSection` do. `OnboardingConfigurator` shows
      the message your `submit` hook throws.
    - New: `SUBSCRIPTION_CONCLUDED_FROM_OFFER`, with English and German texts, and
      `BookingLock.writeAsDecided`.

    `SC-BUN-088` supersedes `SC-BUN-086`, `SC-COMP-024` supersedes `SC-COMP-023`,
    and `SC-CHG-032` is new. Composed through `SaaSiCatModule` with the shipped
    adapters, there is nothing to do. The upgrade guide says what a store, a wiring
    and a page of your own do, in "A change of plan and an add-on booking take one
    lock".

- b62a51e: A change on a date or a concluded offer ends the add-ons it includes

    What a plan change made now does to an add-on the new plan includes, three more
    paths do on their day: a change scheduled for later (`SC-CHG-031`), a
    retirement's move onto the replacement (`SC-SUB-054`) and a concluded checkout
    offer (`SC-MKT-032`). Each ends every add-on running beside it that the result
    holds whole together with the add-ons that stay:

    - A yearly Standard changed to a monthly Business for the end of its term on 1
      November, with DMS at 15 a month: scheduling it cancels nothing, DMS runs and
      is charged until 1 November and ends on that day when the change is made.
      Where the run comes days late and DMS's November was charged meanwhile, its
      15.00 are credited on the invoice of the change.
    - A version retired onto version 2 at 55, which includes DMS, on 1 February: DMS
      ends on the date. Its February, charged before the move ran, is credited
      beside the plan's: 55.00 less 15.00, so 40.00, on one invoice.
    - An offer of Standard with Premium, which includes DMS, concluded in a trial
      with DMS and a Calendar add-on at 10 a month running: DMS ends once the
      conclusion is committed, with nothing credited, and the contract names
      Calendar at 10.00 beside the offer's lines and charges it from then on.

    Fixed: an add-on that ran when an offer was concluded and that the offer did
    not name stood in no contract, so nothing charged it.

    Until a change scheduled for later is made, the add-on runs, and where it
    cannot be ended, or the contract cannot be written, the change stays due with
    every add-on running and its audit entry says `add-ons-not-ended`. A change of
    rhythm alone ends nothing. The preview and the offer of a version that takes
    something away name each add-on that will end, with the day and no amount;
    `PlanChangeWizard` and the offer card say it once, and send the add-ons they
    showed. Until the change is made, an add-on the plan ahead holds whole together
    with the add-ons that stay is not booked, and its cancellation is not undone. A
    retirement's preview warns the operator of the subscriptions whose add-on ends,
    without holding the announcement back, and its notice and the tenant's
    retirement card name those add-ons with the date. A move whose add-ons cannot
    end stays due; a move that fails for one subscription no longer stops the run
    for the others.

    - Breaking for code of your own: `CheckoutOfferService.conclude` answers
      `CheckoutOfferConclusion`, with `addOnsIncluded` and `addOnsEnded`; concluded
      on your `tx`, it ends nothing, and you call `endTheAddOnsIncluded` once your
      transaction has committed. A conclusion beside an add-on that cannot run on
      the offer's plan is refused with 422, and the contract's `priceSnapshot`
      counts the add-ons running beside the offer. `BUNDLE_COVERED_ON_UPCOMING_PLAN`
      carries `bundleName`, `coveredBy` and `from` instead of `planKey`.
      `RetirementPreview` requires `warnings`, and `RetirementReachedRow` and
      `VersionRetiredNotice` require `addOnsEnding` and `addOnsOverlapping`.
      `CoveredAddOnEndService.putBack` takes no `at`. `TenantPlanSectionI18n`
      requires `addOnEndsWhenChangeTakesEffect` and `addOnEndsAtRetirement`,
      `PlanChangeWizardI18n` and `AddOnCreditsI18n` the first.
    - `PendingPlanMaterializationService`, `RetirementMoveService` and
      `VersionRetirementService` take `AddOnsBesideAChangeService`, the first two
      also `CoveredAddOnEndService`, as Nest-required injections;
      `CheckoutOfferService` and `AddOnsBesideAChangeService` take an optional last
      argument. Constructed by hand without them, nothing ends on that path.
    - New: `addOnsEnding` in the body of `POST billing/plan`; `addOnsEnding` on
      `ConcludeCheckoutOfferOptions`, refused with `CHECKOUT_OFFER_CHANGED` where
      the conclusion would end others; `CheckoutOfferService.addOnsBesideFor`; an
      optional `beside` on `prepareFromOffer` and `createDataFromOffer`; the hints
      `ADD_ON_ENDS_AT_SCHEDULED_CHANGE` and `RETIREMENT_REPLACEMENT_ENDS_ADD_ONS`;
      the audit reasons `add-ons-not-ended` and `failed`; `addOnsAnOfferEnds`.

    Not yet: taking or moving onto a newer version of a running add-on ends no
    other add-on it comes to include. The upgrade guide lists every changed
    signature, in "A change on a date or a concluded offer ends the add-ons it
    includes".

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

- 464bead: A plan change made now ends the add-ons its plan includes

    A tenant who moves to a plan that includes an add-on they pay for no longer
    pays for it twice, and need not cancel it first. A plan change made now — the
    tenant's change or the plan chosen at onboarding — ends every add-on running
    beside the plan, cancelled for later or not and whatever its minimum term, that
    the new plan holds whole together with the add-ons that stay (`SC-CHG-029`).
    What is left of the period paid for it is set off against what the change
    costs, as a line of its own on the invoice of the change: Standard at 49 to
    Business at 99 on day 15 of 30, with DMS at 15 a month, costs 25.00 less 7.50
    for DMS, so 17.50. A rest greater than the change becomes a credit the operator
    pays out. An add-on that brings a quota runs on, and a change that keeps the
    plan or is refused ends nothing.

    The preview names each add-on that ends with what it credits, what is left to
    pay and what goes to the account, and the plan change wizard says so in the
    preview and in the confirmation. The contract of the change names each add-on it
    ended in a line priced at 0, and the account credits it under that line. Where
    an add-on that would end was cancelled or ended between the preview and the
    change, nothing is changed and the route answers 409; the wizard asks for the
    preview again. Where the contract cannot be written, the plan goes back, and the
    add-ons with it where the booking store can put them back. Where a store fails
    while the add-ons end, nothing of the change or the activation is written, and
    the request fails with that error. A refusal that an add-on is already covered
    names the plan by its name in the catalogue rather than its key.

    - Breaking for code of your own:
      `SubscriberChargeService.creditOfEndingAtOnce` is now `creditOfEnding` and
      takes an array; `PlanChangePreviewService.assertChangeAllowed` is gone, use
      `preview` and its `blockers`; `coveredBy` of `BUNDLE_ALREADY_COVERED` and of
      `BundleStanding` is the plan's name, not its key; `TenantPlanSectionI18n`
      and `PlanChangeWizardI18n` require six new texts.
    - A booking store of your own ends an add-on cancelled for later only with
      `endNow`; without it the add-on runs to its day and the preview names that
      day. Its `cancel` throws `subscriptionBundleAlreadyCancelled` or
      `subscriptionBundleGone` for a booking another request cancelled or removed
      first, as both shipped adapters do, for the change to answer 409; an add-on
      ended at once after a feature withdrawal is then refused with
      `CANCELLATION_TERMS_CHANGED` too, where it failed before. A
      `ContractFreezePort` of your own leaves out the lines of the bookings in the
      new optional `endsAddOns`.
    - A path of your own that changes a plan asks `addOnsAChangeEnds` from
      `@saasicat/core` which add-ons end, and says of each running booking whether
      it is `cancelled`: one cancelled for later holds nothing for another.
    - New: the preview fields `addOnsEnding`, `addOnsOverlapping`,
      `creditCurrency`, `dueNet` and `creditToAccountNet`, four hints, the notice
      kind `add-on-ended-by-change`, `CoveredAddOnEndService`.

    A change scheduled for later ends the add-on on its day, as a retirement's move
    does; see "A change on a date or a concluded offer ends the add-ons it
    includes". `SC-PRIC-076`, `SC-BUN-063`, `SC-BUN-065` and `SC-BUN-068` are
    superseded; see "Taking a newer version, switching early or booking ends the
    add-ons it includes" for their successors. The upgrade guide lists every changed
    signature, in "A plan change made now ends the add-ons its plan includes".

- 1b5fd30: A scheduled change takes effect when it was scheduled for

    A scheduled plan change takes effect at the moment it was scheduled for,
    however late the run that makes it comes (`SC-CHG-028`): the window it opens
    and the contract it ends in begin there, in the installation's zone. A change
    scheduled for ten to midnight on 31 January in Berlin and made by a run at two
    the next morning is billed on the 31st, and its next period begins at ten to
    midnight on 28 February. Before, it was billed on the 1st, and the hours
    between the old window and the run belonged to no period. Only where a
    contract that began at or after that moment is in force when the run comes,
    such as an add-on booked while the change was due, does the change take effect
    when the run makes it.

    A notice period is counted in calendar days in the installation's zone, and
    the last day to cancel counts in full (`SC-CANC-035`). A term ending at 14:00
    on 1 November in Berlin with thirty days of notice can be cancelled through
    2 October, at any hour of it; counted in hours, as before, a cancellation from
    15:00 that day was late. The day a tenant is shown as the deadline is the day
    the decision applies. The reminder 14 days before a retirement takes effect
    counts in the same days.

    - Breaking for a `PendingPlanQueryPort` of your own: each
      `DuePendingPlanChange` carries `pendingEffectiveAt`, the moment the change
      was scheduled for. A change that arrives without it, or scheduled for a
      moment after the run, is not made and stays as it was.
    - Breaking where you call `decideCancellation` yourself: `CancellationInput`
      requires `timeZone`, the installation's zone. `noticeDeadline` is now the
      first moment too late, the start of the day after the last day to cancel;
      `noticeDeadlineDays.until` names that last day.
    - New in `@saasicat/core`: `lastDayToCancelFor` and `noticeClosesAt`.
      `retirementReminderDueAt` and `retirementReminderIsDue` take the zone.

    The upgrade guide lists every change, in "A scheduled change takes effect when
    it was scheduled for, and notice counts in days".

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

- 6f3e23c: A tenant confirming an amount is told the tax it is charged at

    Every amount a tenant confirms is net. The preview of a plan change and of a
    booking, the offer of a newer version, the early switch off a retired version,
    the offers, early switches and undoing in the list of add-ons, and the terms of
    coming back now name the tax of the tenant's own subscriber over the period the
    invoice will cover: the treatment and the rate the tax adapter decides, the
    file's rate where no adapter is bound, or that it is not decided yet and why
    (`SC-PRIC-110`). The tenant's pages say it once beneath the amounts, one
    sentence per kind of treatment: a reverse charge or a small business no longer
    reads as "0 % VAT". Where confirming charges one invoice at once, nothing is set
    off against it and the adapter decided a rate above 0, the answer carries the
    gross due, which the invoice then totals to the cent (`SC-PRIC-111`).

    Where confirming would write a contract, a billing address with gaps or a
    subscriber the tax adapter cannot treat is named as a blocker before the tenant
    confirms, and the tenant's page keeps the confirmation shut and says which
    fields to add, and where, or whom to ask (`SC-PRIC-112`). A tax adapter that
    fails fails these answers, except the early switch in `GET billing/usage` and
    the rows of `GET billing/subscription-bundles`, which leave the tax out and log
    the failure.

    - Breaking: a plan change and an onboarding for such a subscriber are refused
      with `400 PLAN_CHANGE_BLOCKED`, the refusal among its `blockers`, instead of
      `422 SUBSCRIBER_IDENTITY_INCOMPLETE` or `422 TAX_TREATMENT_NOT_SUPPORTED`.
      The return preview answers it as a blocker with `price: null` instead of 422.
    - Breaking: an issue's `params` may hold a list (`missing`).
    - Breaking for a catalogue of your own: `TenantPlanSectionI18n` adds
      `taxNoteByKind`, `taxNoteNet`, `taxNoteDetailsMissing`, `taxNoteDueGross`,
      `billingAddressIncomplete` and `returnPriceWithTax` and drops
      `returnPriceGross`; `PlanChangeWizardI18n` adds the tax notes and the billing
      details' names. `refusalMessage`, `issueSentence` and `returnRefused` take the
      catalogue instead of `issueMessages`, and `ReturnFormats` drops `intlLocale`.
    - New: `QuotedTax`, `QuotedTaxView`, `QuotedTaxBlockersView` and
      `QuotedTaxRefusal` in `@saasicat/core`; `SubscriberService.quotedTaxFor`,
      `quotedTaxesFor`, `grossOfOneInvoice` and `refusalOfQuoted`;
      `AddOnListTaxService`; `VersionOfferShape` in `@saasicat/ui-vue`; an optional
      last argument of five services and of the add-on list's controller, which
      Nest injects.

    A checkout page of your own should read the kind of `tax`, not its rate alone.
    The upgrade guide lists every changed signature, in "A tenant confirming an
    amount is told the tax it is charged at".

- a98cf8a: Taking a newer version, switching early or booking ends the add-ons it includes

    What a plan change made now does to an add-on the new plan includes, four more
    steps do: taking a newer version of the plan at once, switching early to a
    retired version's replacement (`SC-CHG-030`), booking an add-on and undoing an
    add-on's cancellation, also an add-on chosen at onboarding (`SC-BUN-085`). Each
    ends every add-on running beside it that the result holds whole, and sets off
    the unused rest on the invoice of the step:

    - Version 1 at 49 to version 2 at 55, which includes DMS, taken on day 15 of
      30 with DMS at 15 a month: the switch costs 3.00, DMS is credited 7.50,
      nothing is left to pay and 4.50 goes to the account.
    - The same version 2 as a retirement's replacement, switched to early: the
      plan costs nothing more until the date, so all 7.50 go to the account.
    - Premium at 25 a month, which includes DMS, booked on that day: 12.50 less
      7.50, so 5.00. Undoing Premium's cancellation charges nothing again, so the
      7.50 go to the account.

    A booking ends only an add-on nothing held whole without it; an offer that takes
    something away waits for the end of the term, and ends what it includes then.
    The offer card, the early switch's confirmation, the booking dialog and the
    question before undoing a cancellation name each add-on that ends with what it
    credits, what is left to pay and what goes to the account. They send the add-ons
    they showed; a step that ends others by now is refused with 409, nothing is
    written, and the page shows the step as it now stands. Where an add-on cannot
    end, nothing of the step is written, and it can be taken again.

    - Breaking for code of your own: `VersionOfferWithDays` and the new
      `AddOnsOfAChangeView` require `addOnsEnding`, `addOnsOverlapping`,
      `addOnsKeptForTheirQuota`, `creditCurrency`, `dueNet` and
      `creditToAccountNet`; `TenantPlanSectionI18n` requires
      `addOnEndsOnConfirming`, `addOnEndsOnConfirmingNothingToCredit` and
      `subscriptionChangedBeforeConfirming`; `409 RETIREMENT_SWITCH_CHANGED`
      carries `terms` beside `retirement`. `VersionOfferService`,
      `RetirementSwitchService` and the add-on controller take
      `AddOnsBesideAChangeService` as Nest-required injections;
      constructed by hand without it, nothing ends.
    - A booking store of your own accepts a `cancel` that takes effect the moment
      it is made and leaves such a booking out of `listActiveBySubscription`, as
      both shipped adapters do.
    - New: `addOnsEnding` in the bodies of `POST billing/version-offer/accept`,
      `POST billing/retirement/switch`, `POST billing/subscription-bundles` and
      `POST billing/subscription-bundles/:id/reactivate`; the six fields on the
      version offer, on `retirementSwitch`, on the booking preview and as
      `reactivation` on a booking row; the hints `ADD_ON_ENDS_WITH_BOOKING` and
      `ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT`; `AddOnsBesideAChangeService`.

    A change scheduled for later and a retirement's move end the add-ons on their
    day; see "A change on a date or a concluded offer ends the add-ons it includes".
    Not yet: taking or moving onto a newer version of a running add-on ends no
    other add-on it comes to include. A newer version the plan and the add-ons
    already include is not offered; see "An add-on version the plan and the add-ons
    already include is not offered".
    `SC-PRIC-109`, `SC-BUN-073`, `SC-BUN-074` and `SC-BUN-075` supersede
    `SC-PRIC-108`, `SC-BUN-069`, `SC-BUN-070` and `SC-BUN-071`. The upgrade guide
    lists every changed signature, in "Taking a newer version, switching early or
    booking ends the add-ons it includes".

- f7f76b2: An add-on the plan already includes on its date ends instead of moving

    A tenant takes version 2 of the Archive add-on, which brings only the document
    store, for the end of the booking's term on 1 February, and in January changes
    to Business, which includes the document store. On 1 February Archive now ends,
    instead of moving onto version 2 and being charged beside Business for what
    Business holds. Wherever a booking is set to continue on another version of its
    add-on at a date — a switch taken for the end of its term, or the replacement of
    a retired version — the run asks on that date whether the plan of that day and
    the other add-ons running, each on the version it runs on that day, hold every
    feature of that version, and where they do it ends the booking on the date
    (`SC-BUN-079`). The bookings due to move that day are weighed together, as a
    change of plan weighs them: of two whose versions hold each other with the plan,
    the dearer ends and the other moves, the older ending where they cost the same,
    whichever run comes first. The end is recorded, the contract the run writes
    names it and no longer bills the booking, and nothing is charged for it from the
    date. The tenant loses no feature and need not do anything. On this step and on
    every other that ends an add-on another holds whole — a change of plan, a newer
    version taken, a booking — and wherever an offer, a notice or an announcement
    asks whether a version is held, an add-on holds for another only the features it
    keeps on every version it is set to move onto afterwards: Premium, which brings
    the calendar today and switches on 1 March to a version without it, no longer
    ends Archive for its calendar before then. A version that adds
    to a quota moves as before, and so does one held only in part, and a booking
    cancelled for a later day that the booking store cannot bring forward. Where it
    cannot be read whether the version is held, the booking stays where it is and
    the step stays due: the run counts it as failed, logs it once per run and audits
    it once, the add-on page counts it as overdue, and the next run decides again.
    The early switch to a replacement held already says that the date asks again and
    that the add-on ends then where the plan and the other add-ons still hold it,
    or, for one that adds to a quota, that it moves all the same.

    - Breaking for code of your own: `AddOnEndedBy` has two more kinds,
      `add-on-version-switch` and `add-on-retirement-move`, each with
      `toBundleVersionId`; a switch over `by.kind` that checks it handled every kind
      takes them in. A catalogue that copies `ERROR_MESSAGES_EN` or
      `ERROR_MESSAGES_DE` takes the new sentence of
      `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED` and adds one.
    - New: `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA` (`bundleName`,
      `coveredBy`, `date`); the audit actions
      `BUNDLE_VERSION_RETIREMENT_ENDED_INCLUDED` and
      `BUNDLE_VERSION_SWITCH_ENDED_INCLUDED`; the failure reasons `held-not-read`
      and `add-on-not-ended`; `addsToAQuota`, `addOnsADateEnds` and
      `featuresHeldForOthers`, exported from `@saasicat/core`, with the optional
      `RunningAddOn.keeps` and an optional last argument of `resolveBundleCoverage`;
      optional last arguments of `BundleRetirementMoveService` and
      `BundleVersionSwitchRunService`, which Nest injects.

    `SC-BUN-080` supersedes `SC-BUN-049`, and `SC-BUN-081` supersedes `SC-BUN-059`.
    The upgrade guide lists every changed signature, in "An add-on the plan already
    includes on its date ends instead of moving".

- 004d8d5: An add-on the tenant already holds is refused

    An add-on every feature of which the tenant already holds — through the plan
    it booked, through another add-on running, or through the two together — is
    refused with `BUNDLE_ALREADY_COVERED`, which names what covers it
    (`SC-BUN-068`). It was sold with a warning, and the tenant paid twice for
    features they had. The platform refuses it on a booking, on undoing a
    cancellation, in the booking's preview, when a checkout offer is made, changed,
    priced or concluded, and when a contract would be written with an add-on line
    the contract in force does not carry; its onboarding route books the other
    add-ons chosen and reports the covered one as a warning. An add-on that a plan
    the subscription is set to move to includes whole is refused with
    `BUNDLE_COVERED_ON_UPCOMING_PLAN`. Covered is measured against the version of
    the plan the subscription is bound to, not against a plan a trial, a pilot or a
    wait on sales grants over it: an add-on needed once a trial ends can be booked
    during the trial. Quotas do not count. An add-on that overlaps only in part is
    sold as before, and the preview names the features it would charge twice.

    The tenant's store shows the server's judgement of each add-on: covered, with
    what covers it and no button; overlapping in part, bookable, with the features
    named; or bookable. It no longer greys out every add-on that shares a feature
    with the plan granted now. The judgement arrives with the prices the store
    already asks for, as `standing` on each entry of
    `POST billing/subscription-bundles/prices`.

    - An application that books add-ons or builds offers itself judges the choice
      first, with `coveredBundlesInSelection` or `resolveBundleCoverage` from
      `@saasicat/core`, against the plan version the subscription binds. Otherwise
      the offer it updates is refused, and a booking it writes past the platform
      makes the next contract fail.
    - Bookings you have: one a contract in force carries goes on in every later
      contract and can be cancelled as before. A covered booking no contract
      carries makes the next contract that would add it fail; cancelling the
      add-on clears the way, and it is billed until the cancellation lands. Where
      a contract is in force beside such a booking, the contract written after a
      booking, a cancellation or a reinstatement fails with only a log line, and
      the charge journal charges nothing for that booking. Look for such bookings
      before upgrading.
    - Breaking for code of your own: `SubscriptionUsageRecord.planVersion` and
      `PlanBeside` require `features`; a `SubscriptionUsagePort` of your own
      returns the bound version's features. `bundleRetirementReach` requires
      `ahead`; `SubscriptionBundlesService.addBundleToSubscription`,
      `reactivateBundle` and `SubscriptionBundlePreviewService.previewAdd` require
      the plan's features; `resolvePricesFor` takes the plan and the subscription;
      `SubscriptionBundlePreviewService` takes no plan repository;
      `CheckoutOfferPricing.assertPricedByCatalogue` takes the running add-ons.
      A `PlansAhead` of your own adds `inRhythmOf`, the plans ahead without what
      they hold.
      `ResolvedBundlePrice` carries `standing`, `TenantBundleStore` requires
      `standings`, and the text `bundleIncompatible` is replaced by
      `bundleCovered`, `bundleCoveredBy` and `bundleOverlapsWith`.

    Not refused yet: a plan change or a retirement onto a plan that includes an
    add-on running, and a booking that includes one running.

    The upgrade guide lists every changed signature, in "An add-on the tenant
    already holds is refused".

- d89e6f1: An add-on version the plan and the add-ons already include is not offered

    A tenant on Business, which includes the document store, who books the Archive
    add-on for the export its version 1 brings, is no longer offered version 2 where
    it brings only the document store: taking it would charge for what Business
    holds a second time. A newer version of an add-on every feature of which the
    plan, together with the other add-ons running, already holds is not offered
    beside the booking, and no notice tells of it; an offer shown before is refused
    when taken, with no offer left (`SC-BUN-076`). The plan asked is the one on the
    day the version would take effect — a change scheduled or a plan retirement
    landing by then included, and in a trial the plan booked —, and the add-ons
    asked are those running that no cancellation is declared for. A version held
    only in part, and one that grants no feature, are offered as before.

    An operator retiring an add-on version onto one held whole by a booking's plan
    and add-ons sees those bookings counted in a blocker of their own, apart from
    those the replacement cannot run for, and cannot announce the retirement. A
    notice not sent yet to a booking that comes to be held waits, and the add-on
    page says why: `covered`, beside the reasons it named before (`SC-BUN-077`).
    The early switch to such a replacement is refused, naming the plan and the
    add-ons that hold it, and undoing the cancellation of a booking the retirement
    did not reach says that the plan and the add-ons include the replacement
    already. Where a plan version cannot be read, nothing fails for the other
    bookings and the log names the subscriptions once per run. A change that ends
    the add-ons it includes weighs a booking by the version its own scheduled switch
    or its version's retirement moves it onto by then.

    - Breaking for code of your own: `NotToldReasons` requires `covered`, always 0
      for a plan version's retirement; a sum or list of the reasons of your own
      leaves it out until you add it. `notToldReasonParts(…)[].reason` is
      `keyof NotToldReasons`. A catalogue that copies `ERROR_MESSAGES_EN` or
      `ERROR_MESSAGES_DE` adds three sentences, and one that writes the
      `@saasicat/ui-vue` catalogue whole adds two keys.
    - New: `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED` (`bundleName`,
      `coveredBy`, `date`), `BUNDLE_RETIREMENT_REPLACEMENT_COVERED` (`count`,
      `bundleKey`, `version`) and `BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED`
      (`bundleKey`, `version`, `replacementVersion`); an optional fourth argument of
      `BundleVersionOfferService.offerFor`; optional last arguments of
      `BundleRetirementSwitchService`, `BundleVersionRetirementService` and
      `AddOnsBesideAChangeService`, which Nest injects.

    On that day itself, the run that makes a scheduled add-on version switch, and
    the run that moves a booking at its retirement's date, ask the same, and end the
    booking instead of moving it where the plan and the add-ons hold that version
    (`SC-BUN-079`). `SC-BUN-077` supersedes `SC-BUN-052`. The upgrade guide lists
    every changed signature, in "An add-on version the plan and the add-ons already
    include is not offered".

- eacd16e: The runs on a date take the lock, and a conclusion ends only what it weighed

    A tenant who books an add-on, or moves one onto another version, while the run
    makes the change of plan they scheduled no longer goes on paying for an add-on
    the new plan includes, nor loses the version just taken; the same holds for a
    retirement's move onto its replacement. The run that makes a scheduled change
    and the run that makes a retirement's move take the lock on the subscription
    that a booking and a change the tenant asks for take — one tenant at a time,
    each on a transaction of its own — and write the change or the move together
    with the add-ons it ends, each end only on the version read under the lock
    (`SC-BUN-089`, `SC-BUN-090`). Where the subscription, the add-ons running or the
    tenant's contracts running moved between the run's decision and the lock, the
    run decides again, at the moment the change takes effect; where they moved
    before each of `BOOKING_ATTEMPTS` decisions, nothing is written, the change
    stays due, its audit entry says `subscription-moved`, and the next run makes it.
    Where an add-on cannot be ended, nothing of the change or the move is written,
    where it used to be written and taken back. A scheduled change the subscriber
    scheduled anew or withdrew after the run found it is not made as found: the next
    run makes the one scheduled then.

    The subscription's record carries the rhythm and the plan version of the change
    it schedules, so the lock sees a change scheduled anew in only those too: a
    change of plan or an activation the tenant asks for meanwhile is refused with
    `409 SUBSCRIPTION_CHANGED`, and a booking is decided again.

    The conclusion of a checkout offer ends an add-on it includes only on the
    version and with the switch it weighed it on (`SC-MKT-033`): one the tenant
    moved since runs on, uncharged, and is answered in `notEnded`.

    - For a store of your own: `SubscriptionRecord` gains `pendingBillingCycle` and
      `pendingChangeVersionId`, optional, which `findByTenantId` and
      `findByTenantIdLocked` answer. Left off, a change scheduled anew in its rhythm
      or version alone, between a run's decision and its lock, is made as the run
      found it. The persistence contract checks both reads.
    - For a `SubscriptionUsagePort` of your own that leaves `pendingChangeVersionId`
      off its record: the run makes a due change on the version its query found
      (`SC-CHG-033`); answer it, and a change scheduled anew onto another version
      alone, after the run found it, is not made on the version found. The shipped
      Prisma usage adapter answers the version as the row carries it — on a schema
      without the column, nothing, where it answered `null`. A change left because
      it is no longer scheduled as found is said in the run's log.
    - Breaking for hand wiring: `PendingPlanMaterializationService` and
      `RetirementMoveService` take a `BookingLock`, required, as their last
      argument; `TenantBillingModule` provides it.
    - For a conclusion on a transaction of your own: hand `addOnsIncluded` to
      `endTheAddOnsIncluded` as `conclude` answered it. Its add-ons carry `readOn`,
      the type `AddOnAConclusionEnds` new in `@saasicat/nest/checkout-offer`; one
      without it ends wherever it stands. `AddOnsToEndWithAConclusion` gains
      `readOn`.
    - New: the audit reason `subscription-moved` of `SCHEDULED_PLAN_CHANGE_FAILED`
      and `PLAN_VERSION_RETIREMENT_MOVE_FAILED`.
    - The persistence contract's cases of a booking written beside a change under
      the lock compare the order of what happened, not the clock, so a busy machine
      no longer fails them.

    `SC-BUN-089` supersedes `SC-BUN-088`, `SC-BUN-090` supersedes `SC-BUN-084`, and
    `SC-MKT-033` supersedes `SC-MKT-032`; `SC-CHG-033` is new. Composed through
    `SaaSiCatModule` with the shipped adapters, there is nothing to do. The upgrade
    guide says what a store, a wiring and a conclusion of your own do, in "The runs
    on a date take the lock, and a conclusion ends only what it weighed".

### Patch Changes

- 7e30d55: The overdue-invoice run works under row-level security, and an invoice can be
  cancelled where queries beside a transaction are refused

    - The run that holds a tenant to reading once an invoice is overdue, and the
      lift once it is paid, now read and write the tenant's access reasons through
      the platform's RLS bypass. On an installation with row-level security whose
      database role has no `BYPASSRLS`, they read nothing before: no reason was
      recorded, none lifted, and nothing said so (`SC-PRIC-104`).
    - Cancelling a subscription invoice, and its preview, make every read on the
      cancellation's own transaction. An installation whose row-level-security
      layer refuses a query beside an open transaction could not cancel an invoice
      at all before (`SC-PRIC-095`).
    - `SubscriptionContractRepository.findById` and
      `SubscriberRepository.listCorrections` take an optional `tx`; a repository
      of your own reads on it where it is given. The persistence contract holds
      both.
    - `SubscriptionInvoiceService.issuerFor` is removed. `issuerNaming()` returns
      the function that names an issue's issuer, read once before a transaction
      opens; code of your own that called `issuerFor` calls it instead.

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

- 35cd0bf: A plan change is refused where its contract cannot be written

    A plan change wrote the subscription and only logged a contract that failed,
    so the tenant was charged under the contract of the plan it had left. The
    platform now asks the contract first, and a change whose contract would be
    refused is refused with that reason and writes nothing (`SC-CHG-025`). Where
    the store fails afterwards, a change made at once or a switch to a newer
    version is put back as it was read and refused with
    `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`, or, where it cannot be put back
    either, stands, is charged and audited as made and is refused with
    `500 PLAN_CHANGE_STANDS_WITHOUT_CONTRACT`; a scheduled change stays due, is
    tried again by every run and is audited as `SCHEDULED_PLAN_CHANGE_FAILED`
    (`SC-CHG-026`); an activation in onboarding stands (`SC-CHG-027`). The journal
    charges no plan period while the contract in force names another version than
    the one bound, and writes that contract itself (`SC-PRIC-105`). See "A plan
    change is refused where its contract cannot be written" in
    `docs/guides/upgrade-to-1.0.md`.

    - **Breaking:** `ContractFreezePort` gains `assertContractFor`; a port of your
      own, or a stand-in typed as one, implements it.
    - **Breaking:** `POST billing/plan`, `billing/plan/preview` and
      `billing/onboarding/initial-subscription` take `billingCycle` as `MONTHLY`
      or `YEARLY` only, and refuse any other with 400.
    - `@saasicat/core` adds both codes with their German and English texts,
      `SubscriptionPutBack`, `columnsPutBack`, `columnsClaimedByPutBack`,
      `subscriptionAsChanged` and `columnsOfPeriodOpened`, and
      `ImmediatePlanChangeInput.putsBack`, which both shipped adapters write only
      while the row is still as the change left it, so a change another request
      made since is not written over. A `TenantSubscriptionWritePort` of your own
      writes and claims it too; the persistence contract checks it.
    - An add-on ended at once is put back and refused with
      `503 FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN` where the contract without
      it cannot be written (`SC-BUN-067`); `SubscriptionBundleRepository` gains
      the optional `restoreCancellation`, which both shipped adapters write.
    - `@saasicat/nest`: `PendingPlanMaterializationService` takes
      `AdminAuditService` as an optional last argument, and
      `PlanChangePreviewService` gains `versionOnSaleOf`.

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

- 31290c0: An application injects the preview of a checkout offer

    `CheckoutOfferModule` now exports `CheckoutOfferPricing`, so a checkout of your
    own injects it with `@Inject(CheckoutOfferPricing)` from
    `@saasicat/nest/checkout-offer` rather than reaching it through `ModuleRef`
    with `strict: false`. Its `price(selection, asOf)` gives the amounts an offer
    created from the same selection carries and stores no offer; it holds and
    redeems no promo code, and a code it checks is recorded in the validation log
    like every check (`SC-MKT-031`).

    **Breaking:** `price()` refuses an add-on whose feature needs one that neither
    the plan nor a selected add-on brings, with
    `CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED`, as creating the offer does; a
    preview showed a price for a selection the offer then refused.
    `CheckoutOfferService` no longer takes the plan and catalogue entry
    repositories, and `CheckoutOfferPricing` takes the catalogue entry repository
    as an optional last argument, which matters only where you construct either by
    hand. See "`CheckoutOfferPricing.price` refuses an unmet feature dependency" in
    `docs/guides/upgrade-to-1.0.md`.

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

- 9141b67: One request names one user, on every route

    The second factor, the audit log, the publisher of a version, a promo code's
    author, the promotion preview's rate limit and a tenant's own writes read the
    user behind a request in one place (`SC-AUD-022`): `userIdResolver`, or without
    one `request.user.sub`, then `request.user.id`. The e-mail and the context of
    an audit entry are read the same way for every route, and an empty string names
    nothing. See "One request names one user, on every route" in
    `docs/guides/upgrade-to-1.0.md`.

    - **Breaking:** `userIdResolver`, `userEmailResolver` and
      `auditContextResolver` move from `tenantBilling` to the root of the
      `SaaSiCatModule.forRoot` options, where the second factor and every operator
      route read them too. Left under `tenantBilling`, the application does not
      start. `PaymentsTenantRoutesOptions.userEmailResolver` is gone.
    - **Breaking:** `MfaGuard` reads `request.user.sub`, then `request.user.id`,
      where it read `id`, then `userId`. An authentication that leaves the user as
      `userId` binds `userIdResolver`; without it, the second factor and a tenant's
      writes refuse the request.
    - An operator's audit entry says `unknown` for a missing e-mail, not
      `<userId>@unknown`, and takes its context from the `x-session-id` header or
      `auditContextResolver`, else `admin`; `request.user.sessionId` is not read.

- 51b735a: The operator's billing pages beside an administration of your own

    An application that serves its own routes for tenants, users, the audit log
    and subscriptions can now turn the platform's administration on without them:
    `adminResources: { includeController: false }` keeps every route of the
    application's and still serves the operator's billing pages — the invoice
    register and documents, the cancellation, the contracts, the subscriber's
    record and account, the open items, the credits and the reconciliation
    (`SC-ADM-057`). Before, such an application had to leave `adminResources` off,
    because its generic routes collided with the application's, and the operator
    had no billing pages.

    It asks of the application no more than two lookups, the new
    `AdminTenantLookupPort` from `@saasicat/core`: `getTenantDetail(slug)` and
    `findTenantsByIds(ids)`. `AdminResourcesPort` extends it, so a full port serves
    as well. Without either port and without `persistence.adminResources`, the
    start is refused with a sentence that names both methods.

    **Breaking** for code that names the options types:
    `SaaSiCatAdminResourcesOptions` and `AdminResourcesModuleOptions` are now
    unions on `includeController`, so an `interface … extends` either one becomes a
    `type` with `&`. `AdminResourcesService.listTenants`, `listUsers`, `listAudit`
    and `listSubscriptions` refuse a lookup-only port. Passing `adminResources:
true`, or an object without `includeController`, needs no change. See "The
    billing pages beside an administration of your own" in the upgrade guide.

- 35cd0bf: The catalogue names an add-on's price beside each plan

    The public catalogue named an add-on's own price, while the contract and the
    invoice take the price the add-on carries for the plan chosen, so a prospect
    could be shown one price and charged another. `GET public/marketing-catalog`
    now gives each add-on `planPrices`: for each plan it can be booked with, what a
    contract for that plan takes in each rhythm, and after its promotion
    (`SC-MKT-030`). The onboarding shows and charges the price beside the chosen
    plan. See "The catalogue names an add-on's price beside each plan" in
    `docs/guides/upgrade-to-1.0.md`.

    - `@saasicat/core`: `PublicBundlePlanPrice`, and
      `PublicMarketingBundle.planPrices`, required — code that builds the type
      gives it.
    - `@saasicat/ui-vue`: `addOnPriceBeside`, `isOfferedWithEveryPlan`,
      `AddOnPriceBeside` and `AddOnPrices`. `useSubscriptionDraft` charges an
      add-on its price beside the chosen plan, and nothing before a plan is chosen.
    - **Breaking:** `@saasicat/ui-vue-tenant`: `PublicBundleGrid` requires
      `planKey` and `planKeys`; its `i18n` and `OnboardingConfigurator`'s
      `i18n.bundles` take `dependsOnPlan` in place of `priceOnRequest`.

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

### Patch Changes

- Updated dependencies [31290c0]
- Updated dependencies [35cd0bf]
- Updated dependencies [31290c0]
- Updated dependencies [6b43bf2]
- Updated dependencies [98e0497]
- Updated dependencies [6b43bf2]
- Updated dependencies [51b735a]
- Updated dependencies [35cd0bf]
- Updated dependencies [3aa07f6]
- Updated dependencies [a32ce34]
    - @saasicat/core@1.0.0-rc.33
    - @saasicat/spec@1.0.0-rc.33

## 1.0.0-rc.32

### Minor Changes

- 4649257: An application can deliver a tenant's export itself

    `tenantBilling.subscriptionEnds.export` now takes, in place of a
    `TenantDataExportPort`, the declaration `{ deliveredBy: 'application' }`: the
    application delivers the tenant's full export from a download of its own — a
    stream, where the file is too large to hold in memory — and the platform records
    each download once it has gone out in full. One of the two is still required, in
    the types and at start (`subscription-ends.requires-export`), and the refusal
    names both. A declaration naming anybody but `'application'` is refused at start
    too (`subscription-ends.export-delivered-by-the-application`), since an object
    with `deliveredBy` is never a port. With the declaration the platform wires no
    port and mounts no `GET billing/export`.

    - `recordDelivered(request, { size, mediaType }, now?)` of
      `TenantExportDeliveryService`, from `@saasicat/nest/billing`, records a
      download the application delivered. Call it with the request the application
      served the file on, once the whole response has gone out. It reads the tenant
      and who took the export from that request's session by the rules of the
      platform's own route, writes the row in `tenant_export_downloads` beside the
      latest recorded end and `TENANT_EXPORT_DOWNLOAD` in the audit log, as a
      download the platform serves does, and answers the row as recorded. It
      refuses, recording nothing, with `405` for a `HEAD`, which carries no file
      whatever the stream counted, `409 TENANT_EXPORT_NOT_OFFERED` where no end of
      the tenant's subscription is recorded, `403 TENANT_EXPORT_NOT_FOR_OPERATOR`
      for the operator, `403 TENANT_ADMIN_REQUIRED` for a user who is not the
      tenant's administrator, and `503 TENANT_EXPORT_FAILED` for a size that is not
      a whole number of at least one byte, or a media type outside printable ASCII.
      It reads the end and writes the row through `RlsBypassPort` where one is
      bound, by the tenant the session names (`SC-SEC-020`). One download of a
      tenant at a time, and how long one may take, are the application's to bound on
      this path.
    - The tenant's state, from `GET billing/access` and
      `GET billing/account/access`, gains `exportDeliveredBy`: `'platform'` or
      `'application'` where `mayExport` is `true`, and `null` otherwise.
      `TenantAccessViewOptions` takes it as an option, `'platform'` where it is left
      out, and `EndedSubscriptionSource` names it.
    - `TenantAccessBanner` takes a `take-export` listener. Where the tenant's state
      says the application delivers the export, the button calls it instead of
      loading `GET billing/export`; the button is busy until what the listener
      returns settles, and a rejection is told beneath it as a failed download is.
      Where nothing listens, the banner writes an error to the console as soon as it
      offers the export, and pressing the button says the export did not arrive.
      Where the platform serves the export, the banner downloads it as before.
    - `SC-PRIV-019` is superseded by `SC-PRIV-020`, and `SC-SEC-019` by
      `SC-SEC-020`.

- cd7a85d: A tenant's page asks its state once

    `TenantAccessBanner`, through `useTenantAccessState`, now asks
    `GET billing/access` alone, on mount and once a minute after. It used to ask
    `GET billing/account/access` first and fall back to `GET billing/access` on a
    403, 404 or 501, so every open page put a refused request into the logs each
    minute: a 404 where the installation issues no invoices, a 403 for every user
    without the billing permission.

    Where invoices are issued, `GET billing/access` now tells a user holding the
    billing permission what `GET billing/account/access` tells them: each overdue
    reason's invoice number, `holdsBillingPermission: true`, and `mayPay` where a
    payment gateway collects. Who holds the permission is decided by the same
    `tenantBilling.billingPermissionGuards` that guard the invoice routes, or the
    tenant's administrator where none are passed; a guard that returns `false` or
    throws a 401 or 403 means the user does not hold it, and any other failure fails
    the read. Every other user, and every user where no invoices are issued, is told
    no number and cannot pay, and is not refused. Those guards are now asked from
    `GET billing/access` too, for every user, once a minute, and must decide from
    the request alone rather than from handler metadata.

    `GET billing/account/access` still answers a holder of the permission the same,
    and still refuses everybody else. A client of your own that reads it and falls
    back to `GET billing/access` can read `GET billing/access` alone.

### Patch Changes

- 19e3b1a: Read a tenant's access state and plan the same in every row-level frame

    The checks of a tenant's request run in guards and interceptors, before the
    application's interceptor opens the tenant's frame, where a policy on the
    platform's tables does not see the request's tenant. They now read through
    `RlsBypassPort` where one is bound, by the tenant they are asked about
    (`SC-SEC-019`), so each answers the same in a guard, a handler, a job and an
    operator's route.

    - `TenantAccessService` reads a tenant's reasons, and what they name — an
      invoice's number, whether an invoice is open, an ended subscription's
      deletion day — through the bypass. The operator's suspension is recorded
      through it too, and reactivating finds the suspension and lifts it in one
      frame.
    - `SubscriptionPlanResolver`, behind `StaticFeatureGuard` and
      `EnforceQuotaInterceptor`, reads the subscription through the bypass, which
      it takes as an optional fourth argument; `SaaSiCatModule` passes the bound
      port.
    - `EntitlementService.computeLimits`, behind `FeatureGuard`, reads the
      subscription, its contract in force and its add-ons through the bypass, in
      one frame, cached or not. A `tenantContextRunner` set for that purpose is no
      longer needed where the port is in scope.
    - `TenantAccessModule.forRoot` takes `imports`, so a module wired by hand
      reaches the `RlsBypassPort` of a module it imports; `EntitlementModule`
      reaches it through its `imports` as before. `SaaSiCatModule` provides the
      port already.
    - `QuotaProvider.count` and an `adapters.planResolver` of your own stay yours,
      in whatever frame the platform calls them in. Under row-level security, count
      and read by the tenant id passed, or let the interceptor that opens your
      frame run before the platform's; the integration guide says how Nest orders
      them.
    - A port that only calls through reads in the caller's frame. With a policy on
      the platform's tables, bind one that lifts it — the Prisma bundle's
      `rlsIntegration: true` — or let the policy pass the platform's reads.

- Updated dependencies [19e3b1a]
- Updated dependencies [4649257]
- Updated dependencies [b3f8ef7]
- Updated dependencies [c91b7a1]
    - @saasicat/core@1.0.0-rc.32
    - @saasicat/spec@1.0.0-rc.32

## 1.0.0-rc.31

### Minor Changes

- 9d4be08: A tenant's users read why it is held back

    `TenantAccessBanner` shows every user of a tenant held back why, above the
    application: the state in the words a refused request uses, and each reason
    with the day it began in the installation. A user holding the billing
    permission reads an unpaid invoice by its number and can pay it there while
    the tenant is read-only; anybody else is told who can pay it. It shows nothing
    while the tenant is open, and reads the state again every minute, so a hold
    begun or lifted while a page is open shows without a reload.

    It reads two new routes, `GET billing/access` for every user and
    `GET billing/account/access` behind the billing permission
    (`TenantAccessView`); `useTenantAccessState` reads them for a banner of your
    own. Both carry the new access mark `reads-its-state` and are let through in
    every state, suspended and being deleted included — your guard's `enforce`
    reads the mark as the platform does. Texts of your own for the tenant section
    gain the `accessReason…` keys and `accessAskBilling`.

- 4520e0c: A tenant that is read-only may still leave

    A tenant that is read-only, for an invoice unpaid on its due date or a
    subscription that ended, could not cancel: every route a tenant leaves through
    writes, and read-only refused it. Its administrator can now declare the
    cancellation of its subscription (`POST billing/cancel`), cancel an add-on
    (`DELETE billing/subscription-bundles/:id`), and end either at once while a
    feature is withdrawn (`POST billing/feature-withdrawals/:id/end` and
    `…/bookings/:subscriptionBundleId/end`), whatever it owes. What it owes stays
    owed, and it stays read-only for as long as its reason holds. A suspended
    tenant, and one being deleted, still cannot; reinstating an add-on, booking
    one and changing the plan stay refused.

    The four routes carry the new mark `leaves` (`@Leaves()`), which
    `TenantAccessService.enforce` reads, so an application's own authentication
    guard lets them through without a change; a route of the application's own
    through which a tenant leaves carries it too. `assertAllowed` takes
    `leaves: true` for the same exception where there is no request.
    `TenantAccessMark` gains the member `'leaves'`: an exhaustive switch over it
    gains a case.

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

- 637e832: A tenant pays what is open now, and a payment method entered collects it

    A user holding the billing permission pays every invoice still open at once
    with the payment method in use, at `POST /billing/account/pay` — read-only
    included, where it is one of the two writes left, beside replacing the payment
    method. A card is charged now, and a tenant held back is let go once the
    payment is there; a direct debit is announced and collected the lead time
    after. A card charge planned for a later day gives way to it, a direct debit
    already announced with the payment method in use keeps the day the subscriber
    was told, one on its way is not started twice, and a payment method a payment
    was taken back on collects nothing again. The answer, `TenantPaymentStarted`,
    counts what was set going.

    A payment method the subscriber confirms in the gateway's form now collects
    what is open as each invoice says — from the day it named, or at once where
    that day has passed —, an invoice issued while no payment method was in use
    included, which nothing collected before. The quarter-hourly run takes up
    what the confirmation does not reach: `InvoiceCollectionRepository.listDue`
    now also answers an invoice issued without a payment method once its
    subscriber has one in use and the invoice still owes something — an adapter
    of your own follows that.

    `TenantAccountCard` offers "Pay now" where something is open, says beside it
    that a card opens the account again at once and a direct debit once it is
    collected — on the day the installation's lead time names — and the bank
    confirms it, and afterwards what was set going. The account answer gains
    `directDebitCollectedOn`, that day; `useTenantAccount` gains it beside `payNow`,
    `paying`, `started` and `payError`. The access check's mark for these routes is
    `starts-payment`.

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

- 68f5331: An application ends a trial that ran out unbought

    `TrialEndService.endRanOut(tenantId, actor)` ends a trial whose end has
    passed, once the application has decided it does not convert: its
    cancellation lands at the moment the trial ran out, the entitlements, the
    contract and the audit log hear of it as of a cancellation, and its end is
    recorded at once with the deletion day. It refuses with `TRIAL_NOT_RUN_OUT`
    where there is no trial that ran out unbought to end — one still running,
    converted, never a trial, or ended another way, such as one its tenant
    cancelled after it ran out. A trial still running is ended by a later call
    once it has run out; for the others the quarter-hourly run records any end
    that landed, so a caller does not retry. Called again, it answers the same
    end.

    The trial is ended through `TenantSubscriptionWritePort.endTrial`, one
    conditional write: a trial that converted, moved its end or was cancelled
    since it was read is left as it is. Both shipped adapters have it; a write
    port of your own adds it.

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

- c7a6941: An invoice unpaid on its due date makes the tenant read-only until it is paid

    An invoice still open on its due date makes its subscriber's tenant read-only
    from that day until it is paid, with no grace period: a card declined, a direct
    debit refused or returned, a chargeback, a collection planned for a later day
    or no payment method to collect it. A direct debit sent on the due date holds
    nobody back while the bank has not answered; a collection started again after a
    refusal keeps the tenant read-only until the payment is there. The
    quarter-hourly invoice run records one `overdue` reason per invoice as its last
    step, after the collection, and lifts each whose invoice no longer owes; the
    payment that settles an invoice lifts its reason at once. Lifting it lifts no
    other reason, so a suspended tenant stays suspended.
    `OverdueInvoiceService.holdBackDue` is the step for an application with a
    scheduler of its own.

    A read-only tenant can still replace its payment method while one of its
    subscriber's invoices is open: the platform's
    `POST billing/payment-method/setup` is let through by the access check — the
    application's guard included — and stays behind the billing permission. A
    suspended tenant, and one being deleted, cannot.
    `TenantAccessService.assertAllowed` takes `startsPayment` for the same
    exception without a request.

- 0a6ac3f: Nothing is collected past an invoice's due date of the platform's own

    After a failed collection the platform tries again only where that reaches
    the account by the invoice's due date: the same card seven days after a
    failure whose reason can pass, or a payment method the subscriber entered
    before the failure was learned. A refused direct debit is no longer announced
    again, and after a reversal another payment method in use collects only by the
    due date. Past it, the subscriber starts the payment — paying now, or entering
    a payment method, which collects at once. A collection planned before this
    release is taken up as it was planned, past the due date included; the rule
    applies to what is planned from now on.

    The failure and the reversal notices say so: `next.action` gains `pay-now`,
    where the payment method in use can still pay the invoice, and both notices
    carry `readOnlyFrom`, the day the tenant is read-only from until the invoice
    is paid — the due date, or the day the failure or reversal was learned where
    that is later — or `null` where what follows collects it by then, or where
    unpaid invoices hold no tenant back. An `InvoiceMailPort.tell` of your own
    words both. A notice recorded before reads back with `readOnlyFrom: null`.

- ce81f60: The operator sees why a tenant is held back

    The tenant's detail answers `accessReasons` beside `access`: every reason the
    tenant is held back for, the oldest first — its kind and the moment it began,
    the operator's note on a suspension, an invoice unpaid on its due date by its
    number and the subscriber whose record lists it. `TenantDetailPage` lists them
    under "Access", the invoice linked to that record, and says so where nothing
    holds the tenant back. Where invoices are not wired, an unpaid invoice is still
    listed, without a number.

- 155bdda: The payment method card says when a new one collects

    Before the subscriber replaces the payment method, `TenantPaymentMethodCard`
    says that a new card is charged at once for what is due and a new direct debit
    no earlier than the day the installation's lead time puts after today. A
    direct debit entered after an invoice was issued can fall past its due date,
    and the tenant is then read-only until it is paid; the card says so before the
    choice is made.

    `GET /billing/payment-method` answers `directDebitCollectedOn` beside
    `paymentMethod`, and `useTenantPaymentMethod` carries it. The card takes an
    optional `formatDate`; without one the day reads `YYYY-MM-DD`. Texts of your
    own gain `paymentMethodReplaceWait` with `{date}`. `directDebitCollectedOnAt`
    in `@saasicat/core` is the one place the day is worked out, for the account
    and the payment method alike.

### Patch Changes

- c4debd0: A published version names the operator who published it

    Publishing a plan or add-on version now records the operator's user id as
    `publishedByUserId` on the version, and starting a draft records its author as
    `createdByUserId`; both columns were always written empty. The audit log gains
    an entry for each publish (`PLAN_VERSION_PUBLISH`, and the new
    `BUNDLE_VERSION_PUBLISH`) and for ending a plan version
    (`PLAN_VERSION_TERMINATE`), carrying the version, its dates and the overrides
    the operator confirmed. A refused publish or end writes nothing.

    The user id comes from the same helper the catalogue's other audit entries
    use, so the publisher and the audit entry name the operator the same way.
    Nothing changes for an application to wire.

- Updated dependencies [9d4be08]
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
    - @saasicat/spec@1.0.0-rc.31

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

- f23a7b6: A day a refusal names is the installation's day, in the application's format

    A refusal that named a day cut it out of a UTC timestamp and handed it to the
    page as raw `YYYY-MM-DD` text, so a tenant switching plans read "runs until
    2026-12-01 at the earliest" beside an add-on whose card said "minimum term until
    30.11.2026". The server now reads each such day in the installation's zone —
    `config/saas.yaml#timeZone`, UTC where it names none — and a refusal, like each
    blocker of a plan change or add-on preview, says which of its `params` are days
    in a new `dayParams` list. The tenant pages write exactly those through the
    application's `formatDate` (`SC-UI-028`, which this completes).

    The refusals concerned: `BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE`,
    `BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN`,
    `BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN`,
    `RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW`,
    `RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW`,
    `BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES`, `BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN`,
    `BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE`, `BUNDLE_RETIREMENT_REINSTATE_REFUSED`,
    `FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED`, `BUNDLE_VERSION_NOT_YET_ON_SALE` (a
    picked day, already the right one, now written in the application's format)
    and `NO_ACTIVE_PLAN_VERSION` for the tenant; `FEATURE_WITHDRAWAL_OVERLAPS` and
    `FEATURE_WITHDRAWAL_ALREADY_LIFTED` for the operator.

    Where a sentence means two days — how long an add-on still runs, and from when
    the way is free — it now names both. The existing placeholder keeps its value,
    so a catalogue override goes on reading the same day: `{until}` is the first
    day without the add-on, `{date}` in `FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED` the
    day the cancellation lands. `{lastDay}`, the last day it still runs, is added,
    and the shipped English and German sentences name the day they mean: "… runs
    until 30.11.2026 at the earliest. Once it is cancelled, a change that takes
    effect on or after 01.12.2026 goes through"; "Your cancellation is recorded and
    cannot be brought forward here: it runs until 30.11.2026, and until then the
    reduction applies." The day an add-on can be booked again after a
    retirement is the first whole day without the old booking in the installation's
    zone, and whether the subscription still runs then is asked on that same day.

    The tenant section's booking, cancellation and preview failures now show the
    refusal's sentence in the reader's language, where they showed the request's
    diagnostic text.

    `@saasicat/core` gains `writeDayParams` and `dayParams` on `PlatformErrorBody`,
    `FeatureWithdrawalBlocker` and `RetirementBlocker`; `@saasicat/ui-vue`'s
    `PlanChangePreviewIssueShape` and `BundlePreviewIssueShape` gain `dayParams`.
    `refusalMessage` and `issueSentence` from
    `@saasicat/ui-vue-tenant/refusal-of.js` take the application's `formatDate` as
    their third argument.

- 18a5ee7: A plan change that loses a race reads the installation's day, and never a 500

    A store refuses a plan change whose target lost its version on sale between the
    platform's check and the write (`NO_ACTIVE_PLAN_VERSION`). A store knows no
    zone, so the refusal named the day in UTC, where the platform's own check names
    the installation's. `PersistenceRefusal` now carries the moments behind the
    values that are days (`dayMoments`, a new optional fifth argument, set by
    `noActivePlanVersion`), and the platform answers such a refusal with each day
    in the installation's zone, said to be a day in `dayParams`, its English
    sentence naming the same day (`refusalBodyIn`, `SC-UI-028`). The refusal as the
    store raises it is unchanged, so a persistence contract harness reads what it
    read.

    Scheduling a plan change, taking a version offer for the end of the term and
    the early switch after a retirement answered a store's refusal — a subscription
    gone meanwhile — with a 500. They now answer it as the check does, like every
    other plan write (`SC-OPS-016`).

- 10ded47: A tenant reads its account in the billing section

    `GET /billing/account`, beside the invoices and behind the billing permission
    like them, answers per currency what the subscriber's invoices still owe and of
    that what is overdue, and beside it the credit to be refunded — never one set
    off against the other (`SC-PRIC-049`). It is added up from the standings the
    invoice list shows, by `tenantAccountOf` in `@saasicat/core`, so the two never
    disagree; a charge on no invoice yet is not in it.

    `TenantBillingSection` shows it at its top: "Open: …, of that overdue: …" and
    "Credit: …, to be refunded", or "Nothing is open.". `useTenantAccount` in
    `@saasicat/ui-vue` is the composable behind it. The sentences are catalogue keys
    (`accountTitle`, `accountOwed`, `accountOwedOverdue`, `accountCredit`,
    `accountNothingOpen`, `accountLoadFailed`).

    The section's `formatCurrency` is handed each amount's currency (ISO 4217) as
    its second argument, the invoices' as the account's: an installation may bill
    in more than one, and a formatter that writes a symbol takes it from there. One
    that takes only the amount keeps working as before.

    `SC-PRIC-019` is withdrawn: `SC-PRIC-049` covers its ground, the billing
    permission with it.

- 03eff6a: A tenant reads its subscription's invoices and contract confirmations

    The tenant's routes gain four, mounted where invoices are issued and behind the
    tenant's authentication and the billing permission:
    `GET /billing/invoices` — fifty a page, the newest first, `?after=` the last of
    the page before —, `GET /billing/invoices/:id/document`,
    `GET /billing/contracts` and `GET /billing/contracts/:id/confirmation`. They
    list every invoice of the subscriber the session's tenant belongs to, an earlier
    tenant's joined into it included (`SC-PRIC-097`), each with where it stands; a
    document is the file archived when it was issued. Another subscriber's invoice
    or contract is answered `404` like one that does not exist. Under row-level
    security the reads run inside `RlsBypassPort`, by that subscriber's id alone
    (`SC-SEC-018`). The types are `TenantInvoicePage` and
    `TenantContractConfirmations` in `@saasicat/core`.

    Breaking: `payments.billingPermissionGuards` moved to
    `tenantBilling.billingPermissionGuards`, as the permission governs the whole
    billing area and invoices are issued without a payment gateway. The start
    refuses the old key, saying where it went.

- e788d90: A withdrawn feature's days are the installation's days, named by the server

    The withdrawal notices and the mark beside a withdrawn feature wrote a moment
    as the browser's day, so a withdrawal from midnight in Berlin read as 30
    November to a viewer in New York. The server now hands out, beside each moment
    of a withdrawal a tenant is shown as a day, its days in the installation's
    zone — `config/saas.yaml#timeZone`, UTC where it names none — `until`, the last
    day of what the moment ends, and `from`, the first of what it begins
    (`SC-UI-028`). Every sentence about a withdrawal says "from", "since" or "on",
    so the pages write `from`.

    Each mark in `withdrawn` of `GET /billing/feature-registry` gains
    `effectiveFromDays` and `liftedFromDays`. `GET /billing/feature-withdrawals`
    gains `effectiveFromDays` and `liftedFromDays` on each withdrawal and
    `fromChangeDays` on each line, and what ending at once previews and answers
    gains `endsDays`. The fields are added; nothing is removed.

    `provideWithdrawnFeatures` keeps its signature: the `formatDate` you hand it is
    now handed noon of the named day in the viewer's zone, as the other tenant
    components' is, so a formatter that reads an instant in the viewer's zone —
    `toLocaleDateString` without a `timeZone` — writes the named day wherever the
    viewer is. A test of your own that builds a mark for `WithdrawnFeatureMark`
    gives it `effectiveFromDays` and `liftedFromDays`; without them the mark writes
    a dash, as it does for a server that names no days yet.

    `@saasicat/core` gains `withWithdrawalDays`, `FEATURE_WITHDRAWAL_MOMENTS` and
    the type `TenantFeatureWithdrawalAsRead`; `FeatureWithdrawalMark`,
    `TenantFeatureWithdrawal`, `TenantFeatureWithdrawalLine` and `EndAtOncePreview`
    carry the days, and `WithdrawnFeature`, what `withdrawnFeaturesOf` returns,
    stays without them.

- 119d101: A tenant's add-on days are the installation's days, named by the server

    The tenant's pages wrote a moment as the browser's day, so a booking made at
    00:30 in Berlin read as the day before in New York, and an end at midnight read
    as the day after the last one it covers. The server now hands out, beside each
    moment a tenant is shown as a day, its days in the installation's zone —
    `config/saas.yaml#timeZone`, UTC where it names none: `until`, the last day of
    what the moment ends, and `from`, the first of what it begins (`SC-UI-028`).

    This covers the add-on bookings of `billing/subscription-bundles` (`startedDays`,
    `minimumTermEndsDays`, `canceledDays`, `canceledEffectiveDays`,
    `currentPeriodEndDays`, `pendingVersionEffectiveDays`, and `effectiveDays` on a
    retirement notice), an add-on's preview (`firstPeriodEndDays`,
    `minimumTermEndsDays`, `endsWithPlanDays`; `effectiveDays` for a cancellation),
    and the version offers of a plan and of an add-on together with what taking one
    answers, a refusal that carries the current offer included (`takesEffectDays`).
    The fields are added; nothing is removed.

    What the add-on pages show changes where a moment falls near midnight, and where
    an end is shown: a minimum term, a cancellation and a preview's first period
    name the last day they cover — 30 November rather than 1 December. Your
    `formatDate` is handed noon of the named day in the viewer's zone, which a
    formatter that reads an instant in the viewer's zone writes as that day
    wherever the viewer is.

    `@saasicat/core` gains `daysAround`, `withDays`, `installationZoneOf` and
    `DEFAULT_INSTALLATION_ZONE`, and the types `DaysAround`, `WithDays`,
    `SubscriptionBundleDays` and the `…WithDays` forms of the offers, switches and
    add-on retirement notices.

- 89a3bde: An invoice in the subscriber's record says where its payment stands

    Each invoice in the operator's record of a subscriber now names the
    replacement that took its place, and says where its payment stands: open,
    overdue, open in part with what it still owes, paid on a day, its payment
    reversed on a day, to be refunded, or refunded on a day — every day the
    installation's (`SC-ADM-051`). `GET admin/subscribers/:id/payments` answers
    `replacedBy` and `payment` beside each invoice, and the record shows the
    payment in a column of its own.

    The rule is `invoiceStandingsOf` in `@saasicat/core`, read from the invoices,
    their settlements and the subscriber's credits; a payment a cancellation moved
    into the replacement counts from the day it arrived. In `@saasicat/ui-vue`,
    `invoiceStandingOf` takes a `replacedBy` message beside its three, and
    `invoicePaymentOf` words the payment.

- 41973a8: An operator reads a refusal's days in the installation's zone and format

    Two refusals named a day as a raw ISO timestamp.
    `SUBSCRIBER_RECONCILIATION_CASE_CLOSED`, which the reconciliation page shows
    when a case was closed in the meantime, named the moment it was closed; it now
    names the day it was closed on in the installation's zone
    (`config/saas.yaml#timeZone`, UTC where it names none).
    `PLAN_TERMINATE_DATE_NOT_FUTURE` named the end it refused as
    `2026-11-02T23:59:59.000Z`; its `endsAt` now names the day the operator
    picked, while the English `message` keeps the moment refused. The shipped plan
    page answers that code with a sentence of its own, so the day reaches a page of
    yours that words it from the catalogue. Both say which of
    their values are days in `dayParams` (`SC-ADM-048`).

    The administration writes every day a refusal names that way with the day
    formatter it writes every other day with: `adminErrorMessage(err, messages,
intlLocale)` takes the interface's locale as a new, required third argument,
    and `useAdminErrorText()` gives a page or a composable the function with the
    catalogue and the locale bound — the shipped pages and composables use it. The
    two feature withdrawal refusals the operator reads, which name their days in
    `dayParams` as well, are written the same way.

- 15cb07a: Every user of a tenant sees what a change would cost

    A plan change's preview (`POST /billing/plan/preview`) and an end at once's
    (`GET /billing/feature-withdrawals/:id/end` and
    `…/bookings/:subscriptionBundleId/end`) are open to every signed-in user of the
    tenant, as the plan, the usage and an add-on's preview already are
    (`SC-ADM-026`). Making the change still needs the tenant's administrator, and
    is refused `403` with `TENANT_ADMIN_REQUIRED` otherwise.

    The previews say which of the two their reader is, by the rule that refusal is
    made by: `mayChange` on a plan change's and on an add-on's
    (`POST /billing/subscription-bundles/preview`, booking and cancelling alike),
    `mayEnd` on an end at once's. `PlanChangeWizard` stops at the preview where
    `mayChange` is `false` and says that the account's administration makes the
    change, rather than leading on to a refusal; the dialog of an end at once does
    the same where `mayEnd` is `false`, and the add-on dialog where its preview's
    `mayChange` is. Where a server sends neither field, all three go on as before.
    The sentences are the catalogue keys `wizardChangedByAdministration`,
    `endAtOnceByAdministration` and `bundlePreviewByAdministration`.

    The changes that have no preview — cancelling the subscription, reinstating an
    add-on, taking a newer version of the plan or of an add-on, and switching away
    from a retired one — are no longer offered to a user who may not make them.
    `GET /billing/usage` answers `mayChange` for them, and `TenantPlanSection` and
    `MySubscriptionBundlesPage` say once instead that the account's administration
    makes changes to the subscription (`subscriptionChangesByAdministration`).
    `useTenantSubscriptionBundles` gains `mayChange` and `readMayChange()`, which
    `MySubscriptionBundlesPage` calls once when it mounts.

    `SC-ADM-013` is withdrawn: `SC-ADM-026` covers its ground, the billing
    permission with it.

### Patch Changes

- Updated dependencies [5908d34]
- Updated dependencies [f23a7b6]
- Updated dependencies [18a5ee7]
- Updated dependencies [10ded47]
- Updated dependencies [03eff6a]
- Updated dependencies [e788d90]
- Updated dependencies [119d101]
- Updated dependencies [89a3bde]
- Updated dependencies [15cb07a]
- Updated dependencies [0d81914]
- Updated dependencies [ade14fa]
    - @saasicat/core@1.0.0-rc.30
    - @saasicat/spec@1.0.0-rc.30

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
    - @saasicat/spec@1.0.0-rc.29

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

- 63db610: A module option slot set to `null` is read as one without settings

    `SaaSiCatModule.forRoot` reads a feature slot such as `entitlement`,
    `tenantBilling` or `adminResources` as absent, `false`, `true` or an object.
    A `null` there — which the types leave out but a configuration read from JSON
    or the environment can hold — could fail the start with a `TypeError`, as
    `entitlement: null` beside tenant billing did; it is now read as a slot without
    settings, as every check of whether a slot is on already read it.

- Updated dependencies [bea18a3]
- Updated dependencies [c9f2d68]
- Updated dependencies [4c9616d]
- Updated dependencies [64d7503]
- Updated dependencies [a2578d7]
- Updated dependencies [f8a9e97]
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

- 5396ab6: A deleted promo code is changed and deleted no further

    `PromoCodesService.update` changed a code the operator had deleted, and
    `softDelete` deleted it again, moving the day it was deleted; a code that never
    existed failed in the store rather than as a missing code. Both now answer
    `404 PROMO_CODE_NOT_FOUND` for a deleted or unknown code, as `findOne` already
    did (`SC-PROMO-032`) — also where the code is deleted between the platform's
    read and its write. For that, `PromoCodeRepository.update` answers `null` and
    `softDelete` answers `false` where no live code is under the id, and both
    shipped adapters write only to a code that is not deleted. A `softDelete` of
    your own that answers nothing no longer compiles; the persistence contract
    checks the rest.

- 72b322a: A sign-up refuses at step 1 a tenant name that step 4 could not take as the
  legal name

    Step 4 makes the tenant name of step 1 the subscriber's legal name, and since
    1.0.0-rc.26 refuses a detail with a character XML cannot hold, or a tab, line
    feed or carriage return inside it. Step 1 took such a name, so the sign-up
    stopped at step 4 with `SUBSCRIBER_DETAIL_INVALID` for `legalName`, a field its
    form does not show, and went on only when started again; a name of nothing but
    whitespace stopped there the same way, as a missing legal name.
    `PendingRegistrationService.start` now refuses both before anything is stored
    or sent, with `422 SUBSCRIBER_DETAIL_INVALID` and `field: 'tenantName'`, by the
    rule step 4 holds. A sign-up started before this release with such a name is
    still refused at step 4 and is started again.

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
- Updated dependencies [f453f75]
- Updated dependencies [9c9f624]
- Updated dependencies [e183f06]
    - @saasicat/core@1.0.0-rc.27
    - @saasicat/spec@1.0.0-rc.27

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

- afbd3e4: A failure is recorded in the audit log once, even where a write failed or two
  runs met

    The quarter-hourly runs that move subscriptions and add-on bookings at a
    retirement's date, and the one that makes an add-on switch taken for the end
    of a term, record each failure in the audit log once per process. A failure
    was marked recorded before the write, so a write that failed once was never
    tried again until the next restart, and the operator never saw the failure. It
    is now reserved before the write and released where the write fails: the next
    run records it, and two runs at the same moment — an application's own
    scheduler can start them — write it once between them. The invoice run records
    the invoices it holds back the same way.

- Updated dependencies [7a9b37b]
- Updated dependencies [c4ad49a]
- Updated dependencies [5f9d90b]
- Updated dependencies [dd102b5]
- Updated dependencies [917b4dc]
    - @saasicat/spec@1.0.0-rc.26
    - @saasicat/core@1.0.0-rc.26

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

- 5776198: A booking is reminded once before its add-on version's retirement takes effect

    14 days before a booking's date, the quarter-hour run reminds it once where
    staying put costs it something (`SC-BUN-056`): the replacement takes a feature
    away or lowers a quota, or is dearer for the plan the add-on runs beside at the
    date, in the rhythm the booking is billed in then, or is not sold in it. Both
    versions are priced from the catalogue as it stands for that plan, so a plan
    changed since the notice decides the price.

    - **Your port** is handed a new kind, `bundle-version-retirement-reminder`
      (`BundleVersionRetirementReminder`): the notice again, priced as the booking
      then compares, with `switchTerms`, what switching now costs, or null where
      the booking may not switch. A port that switches on `kind` adds it.
    - **Not reminded:** a booking that switched, one that has declared a
      cancellation, one whose subscription ends by the date, and one whose notice
      reached nobody. A booking whose subscription ends later can still cancel or
      switch, and is reminded.
    - **The add-on page** counts the bookings reminded beside each retired version.
    - An application with a scheduler of its own calls
      `BundleRetirementReminderService.remindDue` beside the other steps.

- 8fe675c: An add-on booking moves at its retirement's date

    A booking an add-on retirement told continues on the replacement at its date
    (`SC-BUN-049`): a run every quarter of an hour moves it, keeping its period,
    its terms and its rhythm, and writes the contract that charges it.

    - **The move and its contract are one** (`SC-BUN-050`). The contract's line
      for the booking names the replacement, marked with the retirement. Where the
      contract cannot be written — `ContractFreezeSourcePort.loadBookedBundles`
      handing no line for the replacement included — the booking goes back onto
      the version retired, and the next run makes both. Each move is audited as
      `BUNDLE_VERSION_RETIREMENT_MOVE`, and one that cannot be made, once per
      process, as `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED`, by the actor
      `job:platform:add-on-retirement-moves`.
    - **Charges wait for the move.** The charge journal charges a booking's
      periods from its date at the replacement's price, from the line the move
      writes, however late it came, and a period before the date at the version
      retired. A booking that ended, or whose subscription did, before any move
      came is not moved: its periods from the date are charged at the version it
      ran on.
    - **The promise holds** (`SC-BUN-051`). The move binds the replacement whatever
      its sale by then, and the add-on cannot be deleted while bookings still move
      onto one of its versions: `BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING`,
      with `count` and `bundleKey`.
    - **The operator sees why a notice waits** (`SC-BUN-052`, `SC-SUB-039`).
      Beside each retired version, plan and add-on alike, the ones not told yet
      are counted by what holds their notice back:
      `RetirementProgress.notToldReasons`, worded by the catalogue keys
      `common.retirementProgress.notToldBecause.*`. A booking that ended past its
      date before anything moved it counts as ended rather than overdue
      (`SC-BUN-053` supersedes `SC-BUN-047`).
    - **Ports.** `SubscriptionBundleRepository.moveToVersion(id, from, to)` is
      optional and in both shipped adapters: it writes `to` only while the booking
      is on `from`, and answers `null` otherwise. A start with confirmed terms is
      refused without it, and the persistence contract gains the gap
      `bookingsMoved`. With `versionNotices.includeCron: false`, call
      `BundleRetirementMoveService.moveDue(new Date())` from your scheduler.
    - **A booking's end** is read as `canceledEffectiveAt ?? canceledAt` by the
      charge journal too, as by every other reader: a booking on a row from before
      the two dates separated is no longer charged past its `canceledAt`.

- 8683c32: A booking may switch to its retirement's replacement before the date

    Until its date, a booking on an add-on version being retired may move to the
    replacement at once, beside the add-on's notice in the plan section and on
    `MySubscriptionBundlesPage` (`SC-BUN-054`). The switch keeps the booking, its
    period, its terms and its rhythm, and writes the contract the move at the date
    would have written, so nothing is left to move then.

    - **The price is held until the date** (`SC-BUN-055`). Where the replacement
      costs more for the plan the add-on runs beside, in the booking's rhythm, the
      contract records the difference as a generated discount line, and the charge
      journal takes it off each of the booking's periods before the date. The
      difference stays as agreed when the plan changes after the switch. Where the
      replacement costs the same or less, its price applies from the booking's next
      period.
    - **When it is open.** After a trial, for a booking that runs past the date —
      a cancellation landing after it stands — and only while neither the plan nor
      its rhythm changes before the date: a scheduled change, or a told retirement
      onto another plan, refuses it with `BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES`
      (`bundleName`, `date`); one onto another version of the same plan does not.
      Switching ends the cancellation without the minimum term.
    - **The route** is `POST /billing/subscription-bundles/:id/retirement/switch`
      with `{ bundleVersionId }`, behind `TenantAdminGuard`; a page that showed
      another version is refused with `RETIREMENT_SWITCH_CHANGED` and the retirement
      as it stands. The booking list carries `retirementSwitch`
      (`BundleRetirementSwitchTerms`): what switching now costs, and in which
      rhythm.
    - **UI.** `useTenantBilling().switchBundleToReplacement` and
      `useTenantSubscriptionBundles().switchToReplacement`; `BundleRetiredNotice`
      offers the switch with a confirmation that says what it costs until the date
      and after it, and `TenantBundleStore` emits `switch` and takes `switchingId`
      and `note`. New catalogue keys `bundleRetiredSwitch*` and
      `bundleRetiredSwitched`.
    - **The add-on list** no longer shows a retirement beside a booking whose
      subscription ends by the date: like a booking cancelled to end by then, it
      never moves (`SC-BUN-046`).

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

### Patch Changes

- d5346ea: An add-on's next version is not asked of a subscription that ends first

    A plan change, the switch to a retired plan's replacement, and a plan
    retirement's announcement and its waiting notices asked whether the version an
    add-on was told it continues on fits the plan, even where the subscription is
    cancelled to end by that version's date. The booking never reaches it, so a
    refusal there stood in the way for nothing; now a booking that ends by the date,
    or whose subscription does, is not asked about it (`SC-BUN-044`), as the move at
    the date and the early switch already decide.

- Updated dependencies [5f7a41b]
- Updated dependencies [5a4e6ca]
- Updated dependencies [d34e3e5]
- Updated dependencies [b4a961d]
- Updated dependencies [3258251]
- Updated dependencies [5776198]
- Updated dependencies [8fe675c]
- Updated dependencies [8683c32]
- Updated dependencies [cf12963]
- Updated dependencies [808cd9f]
- Updated dependencies [3496864]
    - @saasicat/spec@1.0.0-rc.25
    - @saasicat/core@1.0.0-rc.25

## 1.0.0-rc.24

### Major Changes

- 05b9e78: Keep a booked add-on and the plan it runs beside in step

    A plan change, a retirement and an add-on booking now ask one question the
    same way: can this add-on run beside that plan, allowed there, priced there in
    the rhythm the booking is billed in, and in no longer a rhythm than the plan's.
    A plan change asked only about the rhythm, so an add-on sold for one plan went
    on running after a move to another, at a price nobody had set. And a booking
    made after a change was scheduled could land on the plan that change moves to,
    since a scheduled change lands without looking at add-ons.

    - A plan change is refused while an add-on still booked on the day it lands
      cannot run on the target plan (`SC-CHG-024`): the tenant's own change, the
      plan chosen at onboarding, which is asked about today because it applies at
      once, and the early switch to the replacement of a retirement. The new code
      `BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN` names the add-on, the plan and the
      earliest day the add-on could end; the switch says the same with
      `RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW`. The rhythm part keeps
      `BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE`, which now names the add-on and that
      day too. The day is the one a cancellation would land on, never after the
      subscription ends, and both sentences say what gets past the refusal: the
      add-on cancelled, and a change taking effect on or after that day.
    - A booking, its preview, and the reinstatement of a cancelled booking refuse
      an add-on that cannot run on a plan the subscription is already set to move
      to (`SC-BUN-037`), with the new code `BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN`,
      or `BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE` where only the rhythm is in the
      way (both `planKey`, `billingCycle`, `from`): the target of a scheduled
      change from the day it lands, in the rhythm it lands in, and the replacement
      of a retirement the subscription has been told of from its date, for as long
      as the subscription is on the version retired. A reinstatement is refused,
      too, where the add-on cannot run on the plan of today.
    - A retirement is refused while a subscription it reaches still holds, at its
      date, an add-on that cannot run beside the replacement in the rhythm billed
      then (`SC-SUB-037`), with `RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES`,
      which the plan cockpit words in English and German.
    - The tenant's add-on dialog shows each reason a booking cannot be made in the
      language chosen, through the message catalogue, rather than the English the
      backend sends; two reasons with the same code are shown as two. The shipped
      sentences of `BUNDLE_INCOMPATIBLE_WITH_PLAN` and
      `BUNDLE_NOT_PRICED_FOR_THIS_PLAN` no longer show the version's id or the
      rhythm's raw value.
    - The booking preview names every reason an add-on cannot run beside the plan
      of today at once, as before. `BUNDLE_INCOMPATIBLE_WITH_PLAN` from a booking
      carries `allowedPlanKeys` as one comma-separated string, as the preview's
      always did.

    Breaking where an application wires the modules by hand or calls the booking
    service itself; `SaaSiCatModule` does all of it.

    - `TenantBillingModule.forRoot` takes `bundleRepository` beside
      `subscriptionBundleRepository`, and refuses to start with the one and
      without the other. `SaaSiCatModule` refuses a persistence bundle that has
      the bookings without the add-on versions
      (`tenant-billing.requires-bundle-catalogue`).
    - The add-on route needs `PLANS_AHEAD_TOKEN`, which `TenantBillingModule`
      exports; a module that mounts the route without tenant billing in its scope
      no longer starts.
    - `SubscriptionBundlesService.addBundleToSubscription` and
      `SubscriptionBundlePreviewContext` require `plansAhead`: what the provider
      behind `PLANS_AHEAD_TOKEN` answers for the subscription, or an empty list
      only where nothing is scheduled and no retirement was told.
    - `cancelBundleFromSubscription` requires `subscriptionId`, and
      `reactivateBundle` takes one input naming the subscription, the booking, the
      plan of today and the plans ahead. Both answer a booking of any other
      subscription as not found.

- f7839c2: Bind a plan change to the version its preview showed, or to nothing

    A plan change is previewed at one moment and submitted at another. When a
    successor's start passed in between, the change bound the version then on sale
    — at a price the customer was never shown. A plan change now names the
    version its preview showed, and the platform reads the preview again when
    it is submitted: it changes only while that version is still the one on sale,
    and binds that version and no other (`SC-CHG-023`). A change scheduled for the
    end of the term is held to the same.

    - `POST billing/plan` takes `planVersionId`, the preview's
      `target.planVersionId`. Naming none where the preview names one is refused
      with 400 `PLAN_CHANGE_VERSION_NOT_NAMED`; naming a version no longer on sale
      is refused with 409 `PLAN_CHANGE_QUOTE_CHANGED`, which carries the current
      `preview`. A change that keeps the plan on a subscription bound to a version
      keeps that version and names none, as does one where nothing reads versions;
      on a subscription bound to none, a change of rhythm names the version on
      sale. The write claims the version the change was decided from, so a change
      made by somebody else in between is refused with 409
      `SUBSCRIPTION_CHANGED` instead of being undone.
    - `@saasicat/core` adds both codes with their messages.
    - `@saasicat/ui-vue`: `useTenantBilling().changePlan` takes the version as its
      third argument, and `PlanChangePreviewShape.target` carries `planVersionId`.
    - `@saasicat/ui-vue-tenant`: `PlanChangeWizard` sends the version of the
      preview on screen, shows the preview a refusal carries, and words a refused
      change in the reader's language; its `changePlan` prop takes the version as
      its third argument.

- 49e93ab: Name the tenant when a contract is superseded or ended, so a wrong id cannot
  reach another tenant's contract

    `SubscriptionContractRepository.supersede` and `terminate` identified the
    contract by id alone. On an installation with a row policy on
    `subscription_contracts`, the policy was then the only thing keeping a wrong
    id from ending another tenant's contract.

    - `SupersedeSubscriptionContractData` and `TerminateSubscriptionContractData`
      carry `tenantId`, and both shipped adapters match it in the statement.
    - `terminate` of a contract that no contract of that tenant carries is refused
      with `SUBSCRIPTION_CONTRACT_NOT_FOUND`, where Prisma failed with its own
      error and Drizzle with a plain one.
    - `SubscriptionContractService.terminate` now requires `tenantId` in its
      input: the tenant the caller acts for. A contract of another tenant is
      answered as one that does not exist, also where it is closed already, so a
      call that leaves `tenantId` out is answered 404. `writeSuccessor` refuses a
      successor for one tenant in place of another tenant's contract.
    - The persistence contract supersedes and terminates under another tenant's
      id and expects nothing to change. A store of your own matches the tenant,
      and code that calls `supersede` or `terminate` on the port passes it.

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

- 8a3ee1d: Sell a plan version by its dates, everywhere

    Which version of a plan is on sale is now decided once, by its dates —
    published, begun, not past its last day, not ended — and the tenant's plan
    list, the plan-change preview, the public catalogue, checkout, the add-on
    preview, every booking, the offer to existing subscribers and the entitlement
    fallback all ask that question (`SC-PLAN-027`). Switches used to decide whether
    the dates were kept at all; off by default, a version published with a later
    start was sold at once, and with them on, the plan list and the preview showed
    the newest version while a booking bound its predecessor. The dates now always
    apply.

    - `@saasicat/adapter-prisma`: `schema.planVersionFields` (with `catalog` and
      `entitlement`), `tenantSubscription.activeVersionSelection`,
      `tenantSubscription.withEndsAt` and the types
      `PrismaPlanVersionFieldOptions` and `PrismaPlanVersionFieldCapabilities` are
      removed. Every plan-version model carries `validFrom`, `validUntil` and
      `endsAt`; `findActivePlanVersion`, `terminate` and `findActive` are always
      there.
    - `@saasicat/adapter-drizzle`: the `plan: { validityWindows }` option of
      `drizzlePersistence()`, the options argument of `DrizzlePlanRepository` and
      `DrizzlePlanRepositoryOptions` are removed; the entitlement read gains
      `findActive`.
    - `@saasicat/core`: `PlanVersionRepository.findLatestLive` is removed and
      `findActive` is required; `PlanCatalogReadSink.loadSnapshot(asOf)` takes the
      moment and answers `versionsOnSale` instead of `livePlanVersions`;
      `toPlanVersionRow` takes no field flags and `PlanVersionMappingFields` is
      removed; `PlanVersionRow.endsAt` is always present.
    - `@saasicat/nest`: the plan editor and checkout refuse to start over a plan
      repository without `findActivePlanVersion`. `FakePlanVersionRepository`
      drops `findLatestLive`.
    - `@saasicat/persistence-testing`: a new part, `planCatalogRead`, holds the
      catalogue read to the version a booking binds; a harness wires
      `planCatalogReadSink` or names the part in `gaps`.

    Nothing to migrate: a version without dates counts as on sale since it was
    published, and the next one published with a start date closes it on the day
    before. A superseded version is on sale only within a last day it carries, so
    ending the successor of an undated one leaves nothing on sale rather than
    bringing back the old price.

- a576414: Sell an add-on version by its dates, as a plan version is

    Which version of an add-on is on sale is now decided by its dates, as for a
    plan (`SC-BUN-035`, superseding `SC-BUN-023`): published, begun, not past its
    last day, and — once superseded — only within a last day it carries. The
    public catalogue and the upsell showed the newest published version, and a
    booking refused every superseded one, so an add-on whose successor starts next
    month could not be sold until then, while a version whose start was still to
    come could be booked at once. The public catalogue, the upsell, the add-on
    preview, checkout and a tenant's booking now read it the same way.

    - `@saasicat/adapter-prisma`: the `bundle` option of `prismaPersistence()`,
      the options argument of `PrismaBundleRepository`,
      `PrismaBundleRepositoryOptions` and `PRISMA_BUNDLE_REPOSITORY_OPTIONS` are
      removed; the dates are always written and read, so the bundle-version model
      carries `validFrom` and `validUntil` as the shipped fragment does.
    - `@saasicat/adapter-drizzle`: the `bundle` option of `drizzlePersistence()`
      and the options argument of `DrizzleBundleRepository` are removed.
    - `@saasicat/core`: `BundleRepository.findActiveBundleVersion` is required.
      A new code, `BUNDLE_VERSION_NOT_YET_ON_SALE`, refuses a booking of a version
      whose start is still to come.
    - `@saasicat/nest`: a superseded add-on version is booked until its successor
      starts. `FakePlanRepository` and `FakeBundleRepository` answer the version on
      sale by the adapters' rule, including the one for a superseded version
      without a last day. A version's start and end are days: publishing a plan or
      an add-on version with a time of day is refused with its `…_VALID_FROM_INVALID`
      or `…_VALID_UNTIL_INVALID`, which would otherwise leave the hours before it
      with neither the predecessor nor the successor on sale.
    - `@saasicat/ui-vue`: the add-on admin calls a version live while it is on
      sale — a predecessor until its successor starts, for the whole of its last
      day — rather than superseded from the moment a successor is published.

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

- 71937ba: Round money from the decimals it was written as, once, half away from zero

    Amounts the platform derives were rounded in binary floating point, so a value
    ending on half a cent went down whenever its binary form lay just below it:
    5 % of 20.10 came out as 1.00, and 11.50 net at 19 % as 13.68 gross. Offer,
    preview and contract agreed with each other and not with a decimal
    calculation of the same agreement — a cent off what an accountant or an import
    into the bookkeeping arrives at (`SC-PRIC-061`).

    - `@saasicat/core` computes money exactly: `percentOf`, `prorate`,
      `grossFromNet`, `netFromGross`, `computeIncludedVat`, `roundToCents`,
      `sumToCents` and `toCents` read each amount and rate as the decimal it
      prints as, add, multiply and divide as integers, and round once to the cent,
      half away from zero.
    - Every place the platform rounded money goes through them: a promo code's
      percentage and fixed discounts, gross and net, the tax a gross amount holds,
      proration, the offer's sums, the configurator's prices, a contract line's
      gross, the charges, and the marketing page's display.
    - A percentage promotion now takes off the discount rounded, as a promo code
      does, rather than rounding the reduced price: 5 % off 20.10 is 19.09 either
      way. The two rules differed by a cent on a half.
    - An offer priced before the upgrade keeps the amounts it was written with.
      Where its gross, or the discount a percentage promotion took off, lands on a
      half cent, concluding it is refused with `CHECKOUT_OFFER_PRICE_NOT_CURRENT`
      and the customer asks for a new offer; a contract never states other totals
      than its offer.
    - A contract written before the upgrade keeps its money. A `--full` refresh of
      one whose gross or line tax lands on a half cent reports a money change and
      is refused with `MONEY_WOULD_CHANGE`; the default refresh, features only,
      carries the money over as written.
    - `grossFromNet`, `netFromGross` and `computeIncludedVat` from
      `@saasicat/nest` are the core functions under the same names. `round2` is
      gone: import `roundToCents` from `@saasicat/core`.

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

### Minor Changes

- fe07088: Read a newer version of a subscriber's plan as an offer, classified against
  the version bound

    A subscription keeps the plan version it is bound to. A newer one is now
    readable as an offer (`SC-SUB-020`): `GET billing/version-offer` answers
    `{ offer }` with both versions side by side — features, quotas and the net
    price in each rhythm — the kind of offer, and when a switch taken now would
    take effect. `offer` is `null` where there is nothing the subscription could
    take. Every user of the tenant can read it. The switch itself is not part of
    this release.

    - The kind is judged against the version bound, not against the candidate's
      predecessor and not by the flag set at publish. A feature missing or a quota
      lower **takes something away**, whatever the price, and would take effect at
      the end of the running term — the trial end, or the later of the period end
      and the minimum term. Otherwise a price higher in any rhythm, or a rhythm no
      longer sold, is **more for more**; otherwise it is an **improvement**. Both
      would take effect at once.
    - The version offered is the one a booking made now would bind: the version
      active by its validity window where the plan repository reads windows, the
      newest live one where it does not. It is offered only when it is newer than
      the version bound, sold in the subscription's rhythm, and not on a plan in
      `selfServiceBlockedPlans`; not once a cancellation has landed, and not while
      a scheduled change of plan or rhythm has yet to land — the offer is judged
      against what the subscriber will have.
    - `classifyVersionOffer(bound, candidate)` in `@saasicat/core` is the rule, and
      `isVersionActiveAt(version, asOf)` the validity window of
      `buildActivePlanVersionWhere` for a row already read.
    - `useTenantBilling().loadVersionOffer()` in `@saasicat/ui-vue` reads it; the
      response type is `VersionOfferView` from `@saasicat/core`.

    Nothing to wire: the route comes with `tenantBilling` and reads the plan
    repository the catalogue is given. A repository without `findVersionById`
    yields no offer.

- 21ba667: Answer a request that loses a race the way the check answers it, not with a 500

    The platform checks before it writes, and where two requests pass that check
    together — two operators creating one key, a double click asking for a second
    draft, a cancellation arriving after another — the store decides. Both
    adapters then threw a plain `Error` or let the database's unique violation
    through, and the loser read a 500 that looked like a crash in the log. It now
    reads the status, code and parameters the check gives a request arriving a
    moment later.

    - `@saasicat/core` builds the refusals: `planKeyTaken`, `bundleKeyTaken`,
      `marketingProjectionTaken`, `catalogDraftExists`, `subscriptionBundleGone`,
      `subscriptionBundleAlreadyCancelled`, `subscriptionGone`,
      `noActivePlanVersion` and `planNotInCatalog`, each worded by the shipped
      English catalogue.
    - Both adapters create catalogue keys, drafts and marketing projections with
      `ON CONFLICT DO NOTHING`, so a refused create leaves a caller's transaction
      usable. `PrismaModelDelegateLike` declares `createManyAndReturn`, which
      Prisma has had since 5.14. A conflict on a unique index of your own is not
      reported as a key taken: Drizzle aims the conflict at the key, and Prisma,
      which cannot, looks the key up and otherwise fails with an error of its own.
    - The Prisma and Drizzle subscription writes refuse a missing subscription and
      a plan with no version in effect by code; a booking cancellation tells a
      booking that is gone from one cancelled first. The three configuration
      checks the Prisma write makes when it is constructed stay plain errors.
    - Onboarding answers a refusal of the store the same way on both of its
      paths; the atomic one reported it as `ONBOARDING_CREATE_FAILED` before.
    - `FakePlanRepository`, `FakeBundleRepository`,
      `FakeMarketingProjectionRepository` and `FakeSubscriptionBundleRepository`
      from `@saasicat/nest/testing` refuse the same way, and the plan fake refuses
      a second draft as the stores do.
    - The persistence contract checks these refusals by code: a taken plan or
      bundle key, a second plan or bundle draft — also two asked for at once — a
      booking that is not there or already cancelled, and a plan change for a
      tenant without a subscription or to a plan with no version in effect. A
      store of your own throws `PersistenceRefusal` for these, built with the
      functions above.

- 381c516: A retirement counts from the notice that reached the subscriber

    A retirement's date, its notice-free cancellation, its reminder and its move
    now count from its notice reaching at least one administrator of the tenant,
    not from the moment it was recorded (`SC-SUB-035`, `SC-SUB-036`). A notice the
    announcement sends at once changes nothing. Where sending failed:

    - **Nothing happens before it arrives.** No move, no reminder, no switch
      offered and nothing shown beside the plan, and the charge journal prices the
      periods from the version the subscription is on.
    - **A notice sent late names a later date:** the first end of a term at least
      three calendar months after its sending, and its last day to cancel with it.
    - **Told to nobody is not told.** For a retirement notice, a
      `SubscriptionNoticePort` answer with no recipients counts as not sent: the
      run tries again every quarter of an hour and says so in the log once a day.
      Offer notices keep their rule: nobody, and done.
    - **A subscription that left the version** before its notice could go out is
      not sent one.
    - **A replacement cannot end** while a notice onto it has not arrived:
      `PLAN_TERMINATE_WHILE_NOTICES_UNDELIVERED`, with the count.
    - **The plan cockpit** counts the subscriptions not told yet beside the retired
      version and marks them for a look, as it does a move overdue:
      `RetirementProgress.notTold`, the wording key
      `planDetail.versions.retiredProgress.notTold`. The progress chip's modifier
      class `pd-retirement-progress--overdue` is now
      `pd-retirement-progress--attention`.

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

- 2cafe45: Take a version offer: switch a subscription to a newer version of its plan

    `POST billing/version-offer/accept` takes the offer `GET billing/version-offer`
    shows (`SC-SUB-021`). The body names the version the page showed; the offer is
    read again, and the switch goes ahead only while that version is still the one
    offered — otherwise `409 VERSION_OFFER_CHANGED` with the offer as it now
    stands. The route asks for the tenant's administrator and writes an audit
    entry (`SWITCH_PLAN_VERSION`, or `SCHEDULE_PLAN_VERSION_SWITCH`).

    - **An improvement and more for more** switch at once, on the plan and in the
      rhythm the subscription has. The term and the period stay. What it costs is
      what the account charges for any contract taking effect inside a paid
      period: the difference for the rest of the period where the price in the
      subscriber's own rhythm is higher, nothing where it is not — so an
      improvement is free, and so is a version dearer only in the other rhythm.
      Where contracts are frozen, the successor contract is written at once.
    - **One that takes something away** is scheduled for the end of the term,
      bound to the version offered, and written when it comes due. It is refused
      with `400 PLAN_CHANGE_BLOCKED` (`QUOTA_OVER_TARGET`) while today's usage
      exceeds a quota it lowers, with `409 VERSION_SWITCH_AFTER_CANCELLATION`
      where a cancellation lands before it would take effect, and with
      `409 VERSION_ENDS_BEFORE_SWITCH` where the version stops being sold — its
      window closes, or an operator ended it — before then. Each side of the offer
      now carries `validUntil` and `endsAt` for that.
    - A change that names a version of the plan it keeps, and finds that version
      no longer taking bookings when it lands, keeps the version bound rather than
      binding one nobody was offered — in both adapters, held by the contract.
    - `PendingPlanMaterializationService` binds the version a due change names,
      also where the plan stays; a change that names none keeps the version bound,
      as before.
    - `useTenantBilling().acceptVersionOffer(planVersionId)` in `@saasicat/ui-vue`
      takes it and reloads; the result type is `VersionSwitchResult` from
      `@saasicat/core`.
    - The switch is written only while the subscription is as it was read. Three
      optional fields on `TenantSubscriptionWritePort` carry that:
      `expectedPlanVersionId` (on both writes) claims the row only while it is
      still bound to that version, `expectedPendingPlan` (on `schedulePlanChange`)
      only while that change — `null` for none — is still what is scheduled, and
      `quotedVersionOnly` (on `changePlanImmediate`) binds `quotedPlanVersionId`
      or nothing, instead of the version in effect. A write
      that finds any of them moved answers `claimed: false`, and the route answers
      `VERSION_OFFER_CHANGED` with the offer as it stands, or
      `SUBSCRIPTION_CHANGED`. A plan change a second administrator makes at the
      same moment is therefore refused rather than written back over.
    - Both adapters implement the three, and the persistence contract holds them
      to it: a newer version of the same plan a change was quoted at is bound; a
      binding that moved, a required version that stopped taking bookings, and a
      schedule or binding that moved under a scheduled change each claim nothing.

    **If you implement `TenantSubscriptionWritePort` yourself**, honour the three
    fields — the contract suite in `@saasicat/persistence-testing` now asks for
    them. A write that ignores them lets a version switch overwrite a plan change
    made at the same moment.

    **If your `PendingPlanQueryPort` does not return `pendingChangeVersionId`**, a
    switch taken at the end of the term comes due as a change that keeps the
    version bound — return the column, as a scheduled change to another plan
    already needs.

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

- 34cb4d4: Run every operator route the platform mounts inside the RLS bypass

    An operator's routes act for the platform rather than for a tenant, but the
    ones the platform mounts ran in whatever frame the installation opened for the
    request. Under a forced row policy the operator's tenant list, contract list
    and counts came back empty, which reads exactly like nothing (`SC-SEC-015`).

    - Every route the platform mounts behind its operator guard chain — the one
      holding `SuperAdminGuard` — runs inside the installation's `RlsBypassPort`.
      The frame follows from the chain rather than from a list, and the
      administrator check runs before it opens. A tenant's route and a public one
      are left in the frame the installation opened.
    - The materialisation of scheduled plan changes runs inside the bypass too, as
      the promo sweep and the contract refresh already do: it reads and writes
      every tenant's change.
    - `AdminBypassRlsInterceptor` takes its port as optional and runs the route as
      it is where none is bound, so a module wired by hand without `AdminModule`
      still starts. A port that is bound is called: an installation without row
      policies binds one that runs the work as it is,
      `{ runWithBypass: (work) => work() }`, not an empty object.

    - A guard chain an installation sets for a module the platform mounts —
      `adminResources.guards`, `promoCodes.adminGuards`, `adminStats.guards` —
      runs its routes in the bypass where it holds `SuperAdminGuard`; keep it in.

    The bypass frame is now the innermost frame of an operator's request, so a
    port that keeps more than the flag in it — the user, the tenant — carries that
    over rather than replacing it: `run({ ...getStore(), bypassRls: true }, fn)`.

    An installation that lifted the policy for these routes itself — around a
    repository, say — can drop that, and should: a repository that reads across
    tenants on every call does so for a tenant's request as well.

- c25f062: Show a subscriber the price of the plan version they are bound to

    The plan card read the price off the catalogue, which lists what a new
    customer pays. After a new version of the plan that is not what a subscriber
    on the older one pays, and the card showed them the newer price
    (`SC-SUB-019`).

    - `GET billing/usage` answers with `planPriceNet`: what the plan costs per
      billing cycle, net, at the version the subscription is bound to, priced by
      the rules the contract freeze bills it by. Where the plan repository does not
      read versions (`findVersionById`), or the subscription is bound to none, the
      catalogue's price stands in. It is `null` where the plan has no list price in
      the rhythm, including a version sold under a special contract, and where the
      version bound cannot be read — the plan repository does not find it, or
      finds a version of another plan. The catalogue's price there would be the
      newest one; the rest of the account still answers, and the case is logged.
    - The plan-change preview refuses a change for such a subscription with
      `BOUND_PLAN_VERSION_UNREADABLE` (422) rather than quoting it from the
      catalogue.
    - `PlanChangePreviewService.planPriceNet(subscription)` is where that is read,
      and the preview's current price comes from the same place.
    - `UsageSnapshotShape` in `@saasicat/ui-vue` carries `planPriceNet`, required:
      a fixture typed as that shape adds the field.
    - `TenantPlanSection` shows `planPriceNet` on the plan card rather than the
      catalogue's price.

### Patch Changes

- ce7241e: Keep the plan version a subscriber bought when a scheduled change only moves
  the rhythm

    A change of rhythm is scheduled for the period end, and when it came due both
    adapters bound the subscription to the newest version of the plan — a new
    price and new features the subscriber had not accepted, held by the contract
    frozen after it. Moving a subscriber to a newer version is theirs to decide
    (`SC-SUB-024`).

    - `ImmediatePlanChangeInput` carries `keepsBoundVersion`, which the platform
      sets: `true` where a scheduled change comes due, `false` for a change of
      plan and for onboarding, which sell at the version in effect. A store keeps
      the version the subscription is bound to where the flag is set and the plan
      does not change; another plan is bound to its version in effect either way.
      A store of your own reads the flag; code that builds the input passes it.
    - The plan-change preview quotes a change of rhythm at the version kept, and
      shows the price of the version bound as the current one, where the plan
      repository reads versions (`findVersionById`); a subscriber on an older
      version was quoted the catalogue's newest price, which the write no longer
      bills. It prices that version by the rules the contract freeze bills it by,
      and refuses a rhythm the version kept is not sold in with
      `PLAN_NOT_SOLD_IN_CYCLE` — rather than a free year.
    - The Prisma write claims the row only while it is bound to the version it
      read, so a switch landing between its read and its write is not written
      over; the caller is told the subscription changed. The Drizzle
      write already decides under a row lock.
    - The persistence contract checks all three: a change of rhythm keeps the
      version, a sale binds the version in effect, and another plan is bound to
      its own whatever the flag says.

- 109fcce: A deleted promo code keeps its name, and a taken name answers 400

    Creating a code under the name of a deleted one passed the platform's
    duplicate check, because `findByCode` hid deleted codes, and then ran into the
    unique index: a 500 where the platform meant to say the code exists. The name
    stays taken now, since contracts, offers and redemptions name a code by its
    text; `findByCode` returns deleted codes too, and every caller that redeems or
    previews already checks `deletedAt`. Two creates of one name that race past the
    check are answered the same way: the adapters insert with
    `ON CONFLICT DO NOTHING` and refuse with `promoCodeTaken`, and the service
    turns that into `400 PROMO_CODE_ALREADY_EXISTS`.

    The message for `PROMO_CODE_ALREADY_EXISTS` now says that a deleted code may
    carry the name, since the admin list does not show deleted codes, and the
    refusal from the duplicate check carries `params.deleted` so an interface can
    tell the two cases apart.

    The nightly expiry no longer writes to deleted codes.

    - `promoCodeTaken` is new in `@saasicat/core`.
    - A promo code repository of your own returns deleted codes from `findByCode`,
      refuses a taken name with `promoCodeTaken`, and leaves deleted codes out of
      `expireDueCodes`; the persistence contract checks all three.

- f78c15d: Keep a promo code's amounts as entered, and save every field of a change

    Both adapters rounded a promo code's discount and minimum amount with
    `toFixed(2)` before storing them, which rounds the binary double rather than
    the decimal the operator typed: 1.005 was stored as 1.00, 10.005 as 10.01. The
    decimal that was entered now goes to the column, and the admin API refuses an
    amount with more than two decimal places, or larger than its column holds
    (999,999.99 for a discount, 99,999,999.99 for a minimum), with a 400 instead of
    rounding it or failing in the database. Exponent notation such as `1e-7` is
    counted too.

    `@saasicat/adapter-drizzle` also dropped most of a change to a code: an edit of
    the discount, its type, the minimum, the plans and cycle it applies to, the
    duration, the start date and the accounting fields reported success and kept
    the old values. It now writes every field the change names.

    - `toDecimalString` is new in `@saasicat/core`: the decimal a number was
      written as, for a `numeric` column.
    - The persistence contract creates a code with amounts that binary rounding
      would send the wrong way and changes every field of one. A promo code
      repository of your own that runs the contract has to pass both.

- b17333a: Publish a draft once, and tell the second publisher so by code

    Two operators, or one double click, could publish the same plan draft with
    `@saasicat/adapter-prisma`: both requests passed the check, and the second
    overwrote when, by whom and from when the version was published, and closed its
    predecessor a second time. The same held for add-on drafts outside validity
    mode, where the two writes did not even share a transaction. Discarding a plan
    draft that was published in between reported success. Both adapters now claim
    the draft while it still is one, close the predecessor in the same
    transaction, and refuse otherwise.

    The refusal reaches the operator as the platform's own check would answer:
    `422 PLAN_VERSION_ALREADY_PUBLISHED` or `BUNDLE_VERSION_ALREADY_PUBLISHED`, and
    `404` for a version that is gone — not a 500. The English and German texts of
    the two `…_ALREADY_PUBLISHED` codes no longer say "cannot be discarded" to
    somebody who was publishing: they say the version is neither published again
    nor discarded.

    - `PersistenceRefusal` is new in `@saasicat/core`: an error an adapter throws
      when a row is no longer what its caller read, carrying the platform's code.
      `catalogVersionGone` and `catalogVersionAlreadyPublished` build the two
      catalogue cases, with the parameters each code's message interpolates.
    - `FakePlanRepository` and `FakeBundleRepository` from `@saasicat/nest/testing`
      refuse the same way: a version published once is not published again, and
      the refusal carries the code. A test of yours that published one draft twice
      through them now sees the refusal.
    - The persistence contract publishes a plan draft twice, one after the other
      and at the same moment, discards one published meanwhile, and publishes a
      version that is not there. A plan repository of your own throws
      `PersistenceRefusal` for these, or its harness declares the new gaps
      `planDraftPublish` and `planDraftDiscard`.

- c69e2af: Reverse any redemption not reversed yet, and give its slot back once

    `PromoCodesService.reverse` reversed a redemption only while its status read
    `ACTIVE`, so for one whose term had ended the answer depended on whether the
    nightly sweep had marked it `EXPIRED` yet: before the sweep its slot came back,
    after it not. And two reversals at the same moment both gave the slot back.

    - `reverse` rolls back any redemption not reversed yet, an expired one
      included, and gives its slot to the code again (`SC-PROMO-001`). It is what
      a withdrawal or a rollback calls; an ordinary end never calls it.
    - `PromoCodeRedemptionRepository.setReversed` claims: it reverses the
      redemption only while it is not reversed, in one conditional statement, and
      answers `null` where it already was. Only the reversal that wins gives the
      slot back. Both shipped adapters do; a repository of your own does the same,
      and the persistence contract runs two reversals at once against it.

- 7063891: Book an add-on once per subscription, and never one that has been deleted

    A subscription holds an add-on once, whichever version each booking names, as
    `SC-BUN-027` says. A tenant holding version 1 of an add-on could book version
    2 beside it and pay twice for what the two have in common. The booking now
    refuses that with `BUNDLE_ALREADY_SUBSCRIBED` until the first booking has
    ended, and the booking preview says so first. The tenant's add-on store says
    the add-on is booked instead of offering the newer version, and counts a
    booking cancelled for a day still to come as running, as the server does. A
    checkout offer refuses two versions of one add-on as a duplicate, when it is
    made and when it is concluded.

    A version of a deleted add-on can no longer be booked (`SC-BUN-036`). Deleting
    an add-on leaves its versions' dates as they were, and only the tenant's price
    read asked about the add-on itself. So a version still inside its window was
    booked, previewed and put into checkout offers, although the catalogue no
    longer showed it.

    - `@saasicat/core`: a new code, `BUNDLE_DELETED`, with its text in English and
      German.
    - `@saasicat/nest`: the booking and its preview refuse a deleted add-on's
      version with `BUNDLE_DELETED`. A checkout offer refuses it with
      `CHECKOUT_OFFER_BUNDLE_NOT_OFFERED` and the reason `bundle_deleted` when it
      is made, and with `CHECKOUT_OFFER_BUNDLE_VERSION_NOT_BOOKABLE` when it is
      concluded.

    Nothing changes for an application's own repositories. Bookings already
    running are left as they are, and the booking reads the add-on through
    `BundleRepository.findById`, which every repository already implements.

    A test fake of `BundleRepository` does need to answer `findById` for the
    add-on of every version it books. An answer of `null` reads as a deleted
    add-on, a fake without the method fails, and `FakeBundleRepository` from
    `@saasicat/nest/testing` answers only for add-ons given to `seedBundle`.

- e444a9b: Count across tenants inside the RLS bypass, so a booked version stays locked

    The counts an operator's screens rest on span every tenant, and the platform
    now reads them inside `RlsBypassPort`: how many subscriptions a plan version or
    an add-on version binds, the tenant column of the plan list, and the dashboard's
    subscription, promo code and audit figures. Before, they ran in the request's
    own scope. On an installation whose `subscriptions` table carries a tenant
    policy, that scope sees no rows, so every count read 0 — and a published version
    that starts in the future and has nobody on it may still be edited. The terms
    tenants had been told about, and some had accepted, could be rewritten.

    - Whether the frame lifts a policy is up to your `RlsBypassPort` and the
      database layer behind it. The middleware recipe shipped with
      `@saasicat/adapter-prisma` lifts only `find*` queries, and these are counts:
      if your adapter lifts the policy itself for them today, keep it until your
      bypass demonstrably covers `count`.
    - A `CatalogModule` or `AdminStatsModule` wired by hand needs an
      `RlsBypassPort` in scope under row-level security; without one it counts in
      the request's scope, as before. `SaaSiCatModule` provides it.

- d050e42: Run the nightly promo code sweep under the RLS bypass

    `PromoCodeExpirer` expired codes, redemptions and holds with no bypass around
    them. On an installation with a tenant policy on `promo_code_redemptions` —
    forced, in some — the run expired nothing and still reported success: a
    redemption past its end stayed active until an operator happened to open the
    code. The sweep works for the installation, not for a tenant, and now runs
    inside the `RlsBypassPort` the platform is given.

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
- Updated dependencies [e99d6c0]
- Updated dependencies [71937ba]
- Updated dependencies [42b21ab]
- Updated dependencies [c25f062]
- Updated dependencies [5a6b34a]
- Updated dependencies [536982d]
    - @saasicat/core@1.0.0-rc.24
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
    - @saasicat/spec@1.0.0-rc.23

## 1.0.0-rc.22

### Major Changes

- 82c5ab6: A bundle booking's rhythm is `MONTHLY` or `YEARLY`

    The platform writes a booking's `billingCycle` only as `MONTHLY` or `YEARLY`,
    and prices a booking by asking whether it is `YEARLY` — yet the record typed it
    as any string, so an implementation could hand back `'yearly'` and have the
    booking priced monthly without a word.

    - Breaking: `SubscriptionBundleRecord.billingCycle` and
      `CreateSubscriptionBundleData.billingCycle` are `BillingCycle | null`.
      `resolveBundlePriceNet`, `SubscriptionBundlesService.listForSubscription` and
      `SubscriptionBundlePreviewContext.billingCycle` take a `BillingCycle`.
    - Both shipped adapters read a booking through `toSubscriptionBundleRecord`,
      new in `@saasicat/core`, which refuses a stored rhythm other than the two,
      naming the row. A `SubscriptionBundleRepository` of your own can map its rows
      with it. Every read of a booking is checked, the entitlement service's
      included, so run the query in the upgrade guide before deploying: a row it
      lists stops that tenant's feature and quota checks until it is corrected.
    - Breaking: the persistence contract checks that refusal. A harness gives it
      the `setBookingCycle` seed writer, or names `foreignBookingCycleSeed` in
      `gaps`.

### Minor Changes

- 2792605: A cancelled add-on's features and quotas end on its effective date

    A contract written while an add-on's cancellation was declared recorded the
    add-on in its entitlements, and nothing wrote the contract again when the date
    arrived. Now the contract keeps the add-on's line, since it is billed until
    then, leaves it out of the entitlements it records and names it there
    (`leftOutBundleVersionIds`); the booking grants its features and quotas until
    its effective date, counted once, and from that date nothing of it is granted
    (`SC-BUN-034`). A cached answer is not served past that date either.

    - `EntitlementService.computeContractLimits` answers what a contract frozen at
      a moment records, and which add-ons it left out. The freeze calls it instead
      of `computeLimits`; a stand-in for `EntitlementService` of your own provides
      it.
    - A snapshot that names nothing as left out — written before this release, or
      by an application — covers every add-on its contract lists, as before, so a
      cancelled add-on is counted once there and kept until the contract is written
      again. The upgrade guide says how to write each one once.

- e87c321: A subscriber's account charges an immediate plan change

    The account now records what an immediate upgrade's preview quoted
    (`SC-PRIC-059`). In the same rhythm that is the difference for the rest of the
    period, beside the period's own charge. Into a longer rhythm it is the new
    period in full, less the unused rest of the one it replaces at the price in
    force just before the change, never below nothing. The renewals then run on
    from the new period. Both are `planChange` charges, derived from the contract
    and the window the change leaves behind, and the plan change route records
    them right after it writes the contract.

    A discount is charged on whole periods of the rhythm it was agreed in. The
    difference an upgrade adds carries none. At the first change of rhythm after
    it was agreed — an upgrade into a longer one, or a return at the end of a term
    — what is left of the discount is taken off the new period, once, and no more
    than that period costs (`SC-PRIC-060`).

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

- 89ee3f4: An immediate upgrade runs inside the period already paid, or starts a longer
  one today less the unused rest

    An immediate upgrade opened a new period from the day of the change, which
    moved the day the customer is billed on, while the preview charged the
    difference over the old period — two answers for one change. For a move into a
    longer rhythm the preview took the difference between a year's price and a
    month's over what was left of the month: Standard at 49 a month to Pro at 990 a
    year on day 15 of 30 was quoted at 470.50.

    - In the same rhythm the period and the billing day stay, and the difference is
      charged for what is left of it (`SC-CHG-020`, superseding `SC-CHG-003`).
    - Into a longer rhythm the new period starts today, charged in full less the
      unused rest of the old one at the price paid for it: 990 − 24.50 = 965.50
      in the example (`SC-CHG-021`). The rest is never paid out.
    - What was already paid is priced from the plan line of the contract in force,
      not from today's catalogue, so a customer bought at 19 a month is credited at
      19 after the plan went to 29. Without contracts the catalogue price stands.
    - A subscription with no period yet is charged its first period in full, and
      the preview says so.
    - `ProrationDto` gains `basis` (`difference` or `newPeriod`) and `remainderNet`;
      `computeNewPeriodCharge` is new beside `computeProration`. The plan change
      wizard shows the full price and the rest it is reduced by, with three new
      catalogue keys (`wizardNewPeriodLine`, `wizardRemainderLine`,
      `wizardConfirmDueNow`).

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

### Patch Changes

- 3663719: Answer a payment gateway that fails with SaaSiCat's own code

    When the gateway fails while opening the form for a payment method — at
    sign-up or when a tenant changes its payment method — or while reading a
    callback back, the request is refused with `PAYMENT_GATEWAY_FAILED` and the
    status 502, in the catalogue's wording. A form that failed to open records
    nothing, and a callback that could not be read claims nothing, so the gateway
    retries it. The failure's kind, code, status and request id go to the server
    log, so the request can be found at the provider; an error the adapter wrote
    itself, carrying no status, is logged with its message and stack.

    - `PAYMENT_ERROR_CODES.PAYMENT_GATEWAY_FAILED` is new, with its English and
      German message. A filter of your own that caught the gateway's errors on
      these routes is no longer needed.
    - A `PaymentGateway` of your own throws a failure as the provider reported it;
      a signature that does not verify is still `PaymentCallbackRejectedError`.

- 8fec046: A promo code redeemed at onboarding is recorded in the contract

    The contract written after onboarding redeemed a code named only the plan and
    the add-ons, at the list price. The first contract written after a redemption
    now records the code: a generated discount line with the values it was
    redeemed at, resolved against the plan the way an offer resolves it, and the
    code in `promoCodeSnapshots` (`SC-PROMO-025`). Where onboarding went into a
    trial, that is the contract written at activation. Later contracts do not
    repeat it, and a contract concluded from an offer with the code already
    records it.

    The subscriber's account takes it off: it reads each discount from the
    earliest contract that records it, not only from a contract concluded from an
    offer, so two discounts agreed at different times each run from their own
    contract, and one carried forward into later contracts does not start again
    (`SC-PRIC-057`).

    - `PromoCodesService.redeemedCodeFor(subscriptionId)` returns the code a
      subscription redeemed, with the values it was redeemed at, unless the
      redemption was reversed. An expired redemption still counts: its term ran
      from the subscription's start, before a trial, while a contract counts a
      discount from the first period that is paid.
    - `promoCodeDiscountNet` in `@saasicat/nest/promo` resolves what a code takes
      off a plan's net price; offers and contracts use it alike.
    - `@saasicat/adapter-drizzle` writes the moments the database used to fill —
      `createdAt`, `redeemedAt` and the others — on the application's clock, and
      compares a plan version's end with it. Left to the database, a session
      outside UTC put them hours off, because the canonical columns carry no time
      zone. An installation whose session runs outside UTC converts its old
      redemptions once with
      `sql/1.0-a-redemption-is-redeemed-in-utc.postgres.sql`, after the old
      version has stopped and before the new one starts.

- Updated dependencies [82c5ab6]
- Updated dependencies [3663719]
- Updated dependencies [37899b2]
- Updated dependencies [123ea4d]
    - @saasicat/core@1.0.0-rc.22
    - @saasicat/spec@1.0.0-rc.22

## 1.0.0-rc.21

### Major Changes

- 07c30c6: A contract's lines add up to its totals, and a promotion lowers a price and
  nothing else

    A contract's total was converted to gross once, from the net total, while each
    line was converted on its own. For a plan and one add-on at 19 % the lines
    missed the total by a cent in about one price pair in five: 10.02 + 10.02 net
    gave lines of 11.92 + 11.92 = 23.84 under a total of 23.85, and with a discount
    line a contract totalling 0 had lines coming to −0.01. The tax is now computed
    once on the net of the charges billed together, and each line carries its share
    of it, at most a cent from its own conversion (`SC-PRIC-050`). What a customer
    pays does not change for a contract of one rhythm.

    - A contract mixing rhythms is taxed per rhythm. A yearly plan at 100.00 with a
      monthly add-on at 10.02 states 262.04 gross — one charge of 119.00 and twelve
      of 11.92 — where a single conversion of the year's net stated 262.09.
    - Breaking: `SubscriptionContractService.create` refuses a contract whose lines
      do not add up to `subtotalNet`, `discountNet`, `totalNet` and `totalGross`,
      each line counted as often as it falls due in one period, with
      `SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP`. It refuses a negative discount,
      or a promotion or promo code snapshot resolved below zero, with
      `SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE` (`SC-PRIC-051`). Both platform paths
      always pass; an application that builds its own lines records them with
      `recordContractLinesMoney` and states its totals with `contractTotalsOf`.
    - Breaking: `recordLineItemMoney` is gone from
      `@saasicat/nest/subscription-contract`, replaced by
      `recordContractLinesMoney(lines, { currency, taxRate })`, which records the
      gross of every line of a contract at once. `PricedContractLineItem` no longer
      carries `priceGross`.
    - Breaking: `ContractFreezeSourcePort.loadBookedBundles(tenantId, cycle)` takes
      no `vatRate`, and its lines carry no `priceGross`: the platform computes the
      gross. An adapter that still declares the third parameter stops compiling,
      which is where to drop the gross it computes.
    - A checkout offer shares its lines' gross the same way, and the check that an
      offer is still priced as the catalogue prices it no longer compares a line's
      gross, which it derives. An offer stored with lines converted one by one
      still concludes.
    - A catalogue promotion never takes off more than the price it meets, and one
      that takes nothing off is not shown: `applyPromo` keeps its result between 0
      and the base price and answers `null` where nothing is taken off. A
      promotion of 150 % on a plan at 30 beside an add-on at 20 took 45, fifteen of
      them off the add-on, and the public catalogue showed a negative price.
    - Breaking: a plan's own price in a bundle version's `pricingOverrides` is held
      to two fraction digits like the version's own. An override stored with more
      keeps its offers from being concluded and is refused when a new draft copies
      it forward; the upgrade guide has the query that finds one.
    - Breaking: creating or changing a promotion refuses a value its type cannot
      take with `PROMOTION_VALUE_INVALID`: a percentage above 0 and at most 100, an
      amount above 0, an intro price of at least 0 for a whole number of months, a
      whole number of free months (`SC-MKT-026`).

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

### Minor Changes

- 877faa4: The public catalogue says what a new payment method is taken with

    A page that offers the plans is written before anybody signs up, and nothing
    told it whether a payment method would be asked for. Whether one is follows from
    `config/saas.yaml#payments.newPaymentMethods` and the gateway bound for that
    account, neither of which the page can see — so a screen that said "no payment
    method is taken" kept saying it after a gateway was bound, and the visitor found
    out at the form.

    `GET /public/marketing-catalog` now answers `newPaymentMethods`:

    ```json
    { "taken": true, "methods": ["card", "sepa_debit"] }
    ```

    It says what this installation takes a new payment method with — the account a
    sign-up's payment step and a tenant's own change both go to — in the order the
    file names the methods. Whether you run a sign-up at all is your own wiring and
    not part of the answer. Which account it is and who keeps the payment method
    stay inside: a prospect is told that a card or a direct debit will be asked for,
    not where it is kept.

    `SaaSiCatModule` wires it wherever `payments` is configured, so an application
    on the platform module has nothing to do. A `CatalogModule` mounted by hand is
    asked: `publicMarketingCatalog.newPaymentMethodsFrom` is **required** and takes
    `PaymentGatewayRegistry` or `null`. That is a compile error where the option was
    already passed, and it is deliberate — leaving it out is not silence, it
    publishes "no payment method is taken", and an application whose form takes one
    would publish the opposite of what it does. Pointed at a registry outside its
    scope, the catalogue refuses to start rather than publishing that claim.

    Where your own sign-up route wants the answer in process,
    `PaymentGatewayRegistry.forNewPaymentMethods()` from `@saasicat/nest/payments`
    is where the catalogue reads it.

    `PublicMarketingCatalogResponse` carries the field as required rather than
    optional, so a consumer that builds one itself — a test fixture, a mock of the
    endpoint — has to say what its installation does.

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

- d64bf82: Say whose payment method a gateway reference is

    A payment method is kept under the gateway's reference, and that reference is
    unique within the gateway account rather than per subscriber. One read could
    not say whose it was: `findByReference` was given the account and the reference
    alone, so on the gateway's callback — which arrives without a session, where an
    installation lifts the policy that keeps its tenants apart — it answered with
    whichever subscriber's row held the reference. That the case does not arise
    today is a property of the provider, not a promise of this platform's;
    `SC-SEC-014` is the promise it makes instead.

    - Breaking: `SubscriberPaymentMethodRepository.findByReference` takes the new
      `SubscriberPaymentMethodReference`, which carries `subscriberId`,
      `gatewayAccount` and `paymentMethodRef` together, and answers `null`
      wherever that subscriber holds nothing under the reference — another
      subscriber's payment method included.
      One argument rather than a subscriber added in front of the two strings,
      because `TransactionContext` is `unknown` and accepts a string: the
      positional form let an implementation written against the older shape
      compile untouched and read the account out of the subscriber's place. An
      object fails that implementation at the type level, which is where this
      break belongs.
    - `recordConfirmed` refuses a reference another subscriber holds, rather than
      answering `already-recorded` with that subscriber's payment method. The
      refusal is the new `ForeignPaymentMethodReferenceError` from
      `@saasicat/core`, with `isForeignPaymentMethodReferenceError` beside it; it
      carries the account and the reference and names no subscriber the caller is
      not acting for.
    - Two subscribers can reach one reference at the same time, because the lock is
      on the subscriber — so reading is not enough to decide it. An implementation
      **claims the reference with its first write**, conflict-free on that key, and
      refuses when the claim takes no row. That is now part of the port's contract:
      because the claim comes first, a refusal leaves the caller's transaction as it
      found it.
    - The two adapters differ in one stated way. `@saasicat/adapter-drizzle` names
      the reference's key as the conflict target, so a claim it skips is certainly
      that key. Prisma's `skipDuplicates` names no target, so a skipped claim is
      attributed to the reference: sound in the canonical schema, where no other
      unique key can contain the claimed row, and wrong only for a consumer that
      adds one to that table. It is not read back to confirm, because a read is
      bound by a policy on the table while the unique index is not — an
      installation that does not lift its policy for the callback would then be
      told the reference is free.
    - `@saasicat/adapter-prisma` now needs **Prisma ORM 5.14 or newer**, and says so
      as an optional `@prisma/client` peer range. The claim uses
      `createManyAndReturn`, which arrived in 5.14; the client reaches the adapter
      through a token and is typed structurally, so without the range an older one
      would typecheck, boot, and fail on the first confirmed payment method.
    - A gateway callback refused that way is logged at error level, naming the
      account, the reference and the subject the event was about. It still rolls the
      transaction back, so nothing durable would otherwise say why: by then the
      handler has marked a setup complete, or activated a whole sign-up.
    - Both shipped adapters put the subscriber into the statement rather than
      checking what came back, so a policy on the table and the query bound the
      read the same way. The persistence contract comes at the boundary from the
      wrong side — two subscribers, one reference — for the read and the write
      alike.

- abbd6ec: A tenant finds its billing under billing

    The payment method sat at the foot of the plan page, where a tenant looking for
    its billing under billing did not find it. `TenantBillingSection` in
    `@saasicat/ui-vue-tenant` holds the payment method and the billing details in
    one section an application mounts where it keeps billing (`SC-UI-025`); the
    invoices and the account arrive in it later, with nothing to change for a page
    that mounts it now.

    - `GET` and `PATCH /billing/details`, mounted with the tenant's payment method
      routes behind the same guards and the billing permission. A tenant changes
      the address and the invoice email; the street, postal code, city, country and
      invoice email can be replaced but not cleared (`SC-SUB-018`), and the legal
      name and tax identifiers are refused by name — the operator corrects them.
      `SubscriberService.changeContactOfTenant` is the rule behind the route.
    - `useTenantBillingDetails` in `@saasicat/ui-vue` reads and changes them, and
      hides itself on a 403 or 404 as the payment method does.
    - `TenantPlanSection` takes `showPaymentMethod` (default `true`); set it to
      `false` where `TenantBillingSection` is mounted, so the payment method is in
      one place.
    - `TenantPaymentMethodCard` moved to the top level:
      `@saasicat/ui-vue-tenant/TenantPaymentMethodCard.vue`. Its old path under
      `tenant-plan-section/` is gone. It styles its own text now instead of
      borrowing the plan section's, so it reads right wherever it is mounted.
    - `TenantPlanSectionI18n` gains the `billingDetails*` texts, in English and
      German.

### Patch Changes

- Updated dependencies [07c30c6]
- Updated dependencies [877faa4]
- Updated dependencies [4264bfd]
- Updated dependencies [6a83734]
- Updated dependencies [d64bf82]
    - @saasicat/core@1.0.0-rc.21
    - @saasicat/spec@1.0.0-rc.21

## 1.0.0-rc.20

### Patch Changes

- @saasicat/spec@1.0.0-rc.20
- @saasicat/core@1.0.0-rc.20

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
    - @saasicat/spec@1.0.0-rc.19

## 1.0.0-rc.18

### Patch Changes

- @saasicat/spec@1.0.0-rc.18
- @saasicat/core@1.0.0-rc.18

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

### Patch Changes

- Updated dependencies [79ec7c4]
    - @saasicat/core@1.0.0-rc.17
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
    - @saasicat/spec@1.0.0-rc.16

## 1.0.0-rc.15

### Minor Changes

- b328b35: Conclude a checkout offer with its contract in one transaction

    `CheckoutOfferService.conclude(offerId, options, within)` consumes the offer,
    writes its contract and runs the application's own writes, such as starting the
    subscription and redeeming the promo code, on one transaction. Everything that
    can refuse is checked first; a failure after that undoes all of it and leaves
    the offer open. An offer concluded already for the same tenant answers with its
    contract; for another tenant it is refused as consumed, and an offer changed
    after its checks is refused with the new `CHECKOUT_OFFER_CHANGED`.
    `SaaSiCatModule.forRoot` wires it where the persistence bundle has a contract
    repository and a transaction runner; `CheckoutOfferModule.forRoot` takes
    `conclusion` for wiring by hand.

    - `CheckoutOfferRepository.consume(id, tx?)` writes on `tx` and only while the
      offer is open, refusing it otherwise.
    - `SubscriptionContractRepository.create(data, tx?)` writes on `tx`, and
      `findByOriginalOfferId(offerId, tx?)` is new; both shipped adapters implement
      them.
    - `persistenceAdapterContract` checks both, and gains the gap
      `checkoutOffers` for a harness without a `CheckoutOfferRepository`, which
      both shipped adapters declare.

### Patch Changes

- Updated dependencies [b328b35]
    - @saasicat/core@1.0.0-rc.15
    - @saasicat/spec@1.0.0-rc.15

## 1.0.0-rc.14

### Major Changes

- a87cc4e: A plan is sold only in a rhythm it carries a price for

    A plan without a yearly price was shown at ten monthly prices a year, accepted
    by the plan change, and recorded in the contract with a plan line of 0.00.

    - `PLAN_NOT_SOLD_IN_CYCLE` is a new plan-change blocker. The plan change and
      the onboarding choice refuse such a plan, and the contract freeze refuses it
      before the contract in force is closed. A plan that is not marketed is sold
      under a special contract and is not affected.
    - `DEFAULT_YEARLY_FACTOR` and `useSubscriptionDraft`'s `yearlyFactor` are
      removed; `DraftPricing.planPriced` says whether the plan carries a price for
      the cycle, and a bundle without one is neither charged nor sent.
    - `PlanGrid`, `PublicBundleGrid` and `OnboardingConfigurator` take
      `notSoldInCycle` in their `i18n`, and `TenantPlanSectionI18n` gains
      `wizardNotSoldInCycle`. Such a card says so and cannot be chosen.
    - The promo discount the configurator shows is the server's:
      `PromoPreviewValidResponse.price.discountNet`, taken off the plan and not off
      its bundles. Changing the plan or the cycle asks the preview again.
    - The catalogue importer skips a plan without `yearlyNet` with a warning instead
      of storing ten monthly prices as its yearly price.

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

- a87cc4e: The sign-up configurator shows the yearly price the plan version carries

    `computeBreakdown` computed a yearly subtotal as the monthly price times
    `cycleDiscount`, while the offer and the contract charge the plan version's
    `yearlyNet`. A plan at 9.99 a month and 99.00 a year was shown at 99.90, and a
    promo code preview worked on that figure.

    - The yearly subtotal is the model's `yearlyNet`; the saving is twelve monthly
      prices minus it, never below zero.
    - `ConfiguratorCatalog.cycleDiscount` and
      `ConfiguratorMarketingProvider.getCycleDiscount()` are removed. Delete the
      method from a marketing provider, and display the server's breakdown or
      `model.yearlyNet` where a page computed from `cycleDiscount`.
    - A promo discount is gross, as the preview reckons it, and the breakdown takes
      it off in net, as the offer does. `RegistrationPromoPreview.discountAmount` is
      documented as that gross amount.
    - Consuming a checkout offer checks its promo code with the promo module as it
      stands then, and a code it no longer accepts refuses the offer with
      `CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED` rather than
      `CHECKOUT_OFFER_PRICE_NOT_CURRENT`, whose prices still match.

### Minor Changes

- bf2728c: Reading a plan's versions by a key no plan has answers empty

    With `planBinding: { mode: 'normalized-plan-id' }`, `PrismaPlanRepository`'s
    `listVersions`, `findCurrentDraft`, `findLatestLivePlanVersion` and
    `findActivePlanVersion`, and `PrismaPlanVersionRepository`'s `findLatestLive`
    and `findActive`, threw `Plan '…' not found.` for a key no live plan had. A
    plan removed between listing the catalogue and reading its versions turned
    publishing a bundle version into a server error, and the versions of a retired
    plan could not be listed at all.

    - A key no plan row has now reads as an empty list or `null`.
    - A retired plan's versions stay readable, as they already were in the legacy
      binding and in `@saasicat/adapter-drizzle`: the guard that decides whether a
      plan may be deleted counts them.
    - Writes to a plan that is not live still refuse. `PlanVersionsService`
      refuses to create a draft for a retired plan, or to publish one left over
      from before it was retired, with `PLAN_NOT_FOUND`: `POST /plans/:planId/versions`
      and publishing a plan version answer 404 for a retired plan, on every
      adapter.
    - The exported `PrismaPlanBindingResolver` interface gains the member
      `findStoragePlanId`; a hand-written implementation of it adds one.
    - The persistence contract checks both, so an adapter that throws for an
      unknown key, or hides a retired plan's versions, now fails it.

### Patch Changes

- Updated dependencies [a87cc4e]
- Updated dependencies [cd89334]
- Updated dependencies [a87cc4e]
    - @saasicat/core@1.0.0-rc.14
    - @saasicat/spec@1.0.0-rc.14

## 1.0.0-rc.13

### Major Changes

- f582840: A checkout offer is priced from the catalogue; a caller only chooses

    `POST` and `PATCH /public/checkout-offer` and `CheckoutOfferService.create` and
    `update` take a selection — `planKey`, `billingCycle`, `bundleVersionIds`,
    `promoCode`, `locale`, `validUntil` — typed as `CheckoutOfferSelection` and
    `CheckoutOfferSelectionUpdate`. The plan version on sale, the bundle prices for
    that plan, the promotion the public catalogue picks, the promo code discount
    and the installation's currency and VAT rate make up every amount on the
    stored offer. `priceBreakdown`, `lineItems`, `promotionSnapshots`,
    `promoCodeSnapshot`, `planVersionId`, `promotionId` and `bundles` are no longer
    accepted in a request.

    - A plan without a price for the rhythm, an add-on that is not on sale, not
      marketed, incompatible or not priced for the plan, and a promo code the promo
      module refuses or cannot check are refused with
      `CHECKOUT_OFFER_PLAN_NOT_OFFERED`, `CHECKOUT_OFFER_BUNDLE_NOT_OFFERED` or
      `CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED`.
    - `consume` computes the amounts again from the versions the offer froze and
      refuses one whose stored amounts differ, or that names no plan version, with
      `CHECKOUT_OFFER_PRICE_NOT_CURRENT`. An open offer created before this release
      may have to be created again.
    - `priceBreakdown.vatRate` is stated in per cent, as `config/saas.yaml` names
      it. A contract created from an offer reads either unit.
    - `CheckoutOfferModule.forRoot` requires `planRepository` and accepts
      `promotionRepository`; `SaaSiCatModule.forRoot` supplies both from the
      persistence bundle, and registers the promo module globally when checkout
      offers are on, so a promo code can be checked.

### Patch Changes

- Updated dependencies [f582840]
    - @saasicat/core@1.0.0-rc.13
    - @saasicat/spec@1.0.0-rc.13

## 1.0.0-rc.12

### Patch Changes

- d8721ab: Every operator route `SaaSiCatModule.forRoot` mounts requires the platform
  administrator

    The catalogue, discovery, the admin manifest and the settings endpoint now run
    `SuperAdminGuard` after `controller.guards`, as the administration, promo codes
    and statistics already did. `controller.guards` establishes who is calling:
    pass `[JwtAuthGuard]` or its equivalent there, not a role check, because the
    tenant manifest falls back to the same list.

    - An application that already listed `SuperAdminGuard` in `controller.guards`
      keeps working, and can drop it from there.
    - A test or smoke run that passed `controller: { guards: [] }` and called one of
      these routes now needs a signed-in platform administrator on the request.
    - An application that wires `CatalogModule`, `DiscoveryModule`,
      `AdminManifestModule`, `SettingsModule` or `PlanCatalogImporterModule` itself
      passes its whole guard chain as before, and should make sure that chain ends
      in `SuperAdminGuard`.

- d8721ab: Lasting operator actions on the platform's own routes require the second factor

    Publishing a plan or bundle version, ending a plan version, purging a plan,
    importing a catalogue, and suspending or reactivating a tenant now require a
    one-time code in the `X-Mfa-Code` header. The check sits on those handlers, so
    it holds whatever `controller.guards`, `adminResources.guards` or the chain of
    a module wired by hand contains.

    - The shipped plans and bundles pages ask for the code before each of these
      actions. The tenant pages already asked for it; a tenant-action handler
      registered for `tenants.suspend` or `tenants.reactivate` now has to pass the
      `mfaCode` it receives on to the request. `suspendTenant`, `reactivateTenant`
      and the `tenants` resource take it as their last argument.
    - An application that calls `usePlans().hardDelete`,
      `usePlanVersions().publish`, `usePlanVersions().terminateVersion`,
      `useBundleVersions().publish` or the matching resource operations itself
      asks for the code and passes it as the new last argument.
    - Every platform administrator who takes these actions needs a second factor
      set up; without one the request is refused with `MFA_NOT_SET_UP`.
    - `MfaGuard` reads the caller from `request.user.id` or `request.user.userId`,
      the pair the admin controllers already read the actor from.
    - A module carrying one of these routes that is wired without `AdminModule`
      no longer starts, because the check needs `MfaService`.
    - `mfaHeader` and `MFA_CODE_HEADER` are exported from `@saasicat/ui-vue`.
    - On the pilots, users, platform email and email history pages, a refused code
      now stays visible in the dialog that asks again.
    - @saasicat/spec@1.0.0-rc.12
    - @saasicat/core@1.0.0-rc.12

## 1.0.0-rc.11

### Patch Changes

- 6da5d86: Lift js-yaml to 4.3.2

    `@saasicat/nest` declares js-yaml as a runtime dependency and parses
    `config/saas.yaml` with it, so the bound moves for every installation that
    installs the package rather than only for this repository's own tooling.
    GHSA-2883-xcg3-v3hh (CVE-2026-84375): below 4.3.2 the parser's cap on merge
    keys does not bound the work an empty merge source causes.

    What an installation is exposed to depends on who writes the YAML it reads.
    The catalogue file is written by the operator, so the ordinary path is not
    reachable from outside; an application that hands the loader a document from
    somewhere else is, and that is the case this closes.
    - @saasicat/spec@1.0.0-rc.11
    - @saasicat/core@1.0.0-rc.11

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

- e95b629: <!-- language-history: this note names the German identifiers it removes, because a
       rename nobody can follow is not a migration instruction. -->

    Keep three promises the catalogue made and the code did not

    **A feature marked as not yet rolled out is no longer granted through a
    contract.** `SC-ENTL-003` says "never … wherever it comes from", and the filter
    sat in the aggregator, which a frozen contract does not go through: limits read
    from `entitlementSnapshot` or from contract line items were handed over as they
    stood. A successor pulled in by a `replaces` alias could arrive the same way.
    Both paths now end in one place, so no path can skip it.

    `SC-ENTL-004` said catalogue edits do not reach a running contract, which this
    makes false in one case, so it is superseded by `SC-ENTL-021`: a commercial
    edit — a price, a quota, a feature set — still leaves an agreed contract alone;
    a feature losing its code does not, because that is a statement about whether
    the capability exists rather than about what was sold.

    **A catalogue offers at most one recommended plan.** `highlight` is a boolean
    on a projection, and a projection belongs to one plan version and one language,
    so no single row could keep that promise: two rows in the same language carry
    it, or one carried in the default language reaches another language through the
    fallback that fills in a missing translation — and each row is correct on its
    own. The public catalogue decides it, because only there are the live versions,
    the requested language and the fallback known at once. A row written for the
    language that was asked for wins; failing that, the first plan the catalogue
    offers. The others keep their card and lose the mark. `SC-MKT-009` is
    superseded by `SC-MKT-022`, which says which one wins. The SuperAdmin's
    mock-up of that page applies the same rule from `@saasicat/core`, so it stops
    showing two cards the website will never show both of.

    Two consequences worth naming. The editor no longer refuses a second
    recommended projection — a check there sees neither which version is live nor
    the fallback, so it refused on rows the editor does not display and still let
    two cards through. And add-on projections, which that check happened to cover,
    are constrained by nothing again; no requirement ever covered them, and nothing
    in the repository reads the flag for an add-on.

    **German out of what ships**, and a guard so it stays out. `SC-LANG-011`
    promised English — code, comments, documentation, developer-facing errors,
    release notes and the command-line tools — and nothing measured it, so it
    drifted where nothing is reread: the type definitions `@saasicat/spec` hands
    CommonJS consumers, a CLI conventions document whose worked example ran a
    German command, a worked example in the backend guide whose every label was
    German, the schema comments a consumer copies, comments quoting German captions
    across the admin screens, and four German names in a shipped public API on
    `TenantDetailPage` (the `stammdaten` slots and props are now `master-data`).

    **Six refusal codes a consumer could not resolve.** `ERROR_MESSAGES_EN` is
    `Record<PlatformErrorCode, string>`, so the compiler holds the catalogue and
    the code set together — for codes that are in `PLATFORM_ERROR_CODES`.
    `REDUNDANT_FEATURES`, `MINIMUM_TERM_BINDS`, `SUBSCRIPTION_CHANGED`,
    `NO_SUBSCRIPTION`, `CANCELLATION_TERMS_CHANGED` and
    `BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED` were thrown or pushed as bare string
    literals and were in neither, so a tenant met a refusal their app had no text
    for. All six are declared now, in English and German. Seven bundle-preview
    templates also named values the preview never passed — a translating consumer
    rendered `{bundleVersionId}` at the reader — and `SubscriptionBundlePreviewIssue`
    gained the `params` field its plan-change sibling already had.

    The guard that would have caught them read one preview service; it reads both,
    and refuses a service that contributes nothing to the scan, so a rename cannot
    quietly take one out while the other holds the count up.

    What the guard measures is named in its own header rather than implied: it
    reads the file types that carry prose and holds them against a list of German
    words that cannot be English. A file that is a translation catalogue says so in
    its first lines. It is a floor and not a sweep — the word list is finite, and
    `.yaml`, `.json` and the example's shell and Docker files are outside its reach
    today.

- c351b6b: Compare a plan version on every quota it carries, not on three keys by name

    `classifyPlanDiff` compared `maxUsers`, `maxVehicles` and `maxStorageGb` and
    nothing else, so a quota an installation defines for itself — NotesApp's
    `notesMax`, a club's `members` — could be halved and published without the
    confirmation a regression asks for. Which quotas exist comes from
    `@DefinesQuota` in the app, so a fixed set here could only ever have covered the
    ones the platform happened to have heard of. Add-on versions were already
    compared on every quota they carry; plans now use the same comparison, `-1`
    (unlimited) included. `SC-PLAN-025` moves from decided to delivered.

    A quota key is compared by own-property lookup, so an installation may name one
    `constructor` or `toString` without the side that lacks it answering from
    `Object.prototype`. Add-on version diffs, which already used this comparison,
    gain the same correction.

    **A quota value is a number, and the boundary now says so.** `@IsObject()`
    validated the container and nothing in it, so `{ "users": "100" }` reached the
    service, the repository and the JSON column. Two things went wrong downstream
    and the second is the worse one: the comparison read `"50"` against `"100"` as
    _strings_, so halving an allowance classified as an improvement and published
    with nothing asked — and "unlimited" is `=== -1` at every enforcement site,
    which `"-1"` is not, so an unlimited quota written as a string became
    `max !== -1` and `used + delta > "-1"`: every request refused, for a tenant who
    had bought no limit at all.

    Plan and add-on version drafts now insist on an integer of at least -1 per key,
    which is the shape `plan-catalog.schema.json` has always stated for the same
    field — the catalogue-import path was validated by that schema all along, and
    the admin route is catching up. The comparison reads both sides as numbers
    regardless, because rows written before this exist; a value that cannot be read
    as a finite one counts as a regression, since not knowing is not evidence of an
    improvement — and `"1e999"` reads as `Infinity`, which would otherwise beat
    every allowance there is.

    **And the defence never saw a string, because three mappers disagreed.** The
    same decision — how a quota is read out of a JSON column — was written three
    times: `plan-mapping` dropped every non-number, so a legacy `{"users": "100"}`
    reached the version diff as _absent_ and replacing it with 50 read as 0 → 50, an
    improvement; the adapters' `toQuotaMap` cast the column straight through, so the
    same value reached enforcement as a string, and `"-1"` turned an unlimited quota
    into a limit that refused everything; `subscription-contract-mapping` dropped it
    too, taking an allowance somebody had bought out of their own contract.

    `readQuotaValue` and `readQuotaRecord` in `@saasicat/core` are that reading,
    once. A number written as a string is that number. What cannot be read as a
    finite number keeps its key: dropping it would make the quota _absent_, and
    absent means undeclared, which `enforceLimit` answers with a 500 — so a corrupt
    row would have refused the tenant every operation on that dimension. A quota
    that is declared and cannot be read is the other requirement, `SC-ENTL-010`:
    it blocks nobody. Wherever a quota is computed with it becomes `-1`, the value
    every enforcement site short-circuits on and one that survives the JSON column
    a contract snapshot lives in; in the catalogue row it stays `NaN`, because only
    the diff has to tell "the plan did not have this quota" from "the plan had
    something nobody can read", and it reports the value that was actually there.

    The cost is stated rather than hidden: a corrupt value reads as unlimited to
    anything that renders it. What `SC-ENTL-010` also asks for — the gap reported
    for review — is not done, because these functions are framework-free and have
    nowhere to log.

    The change record keeps the value as it stood rather than the reading.
    `publishedChanges` is persisted to a JSON column, and neither `NaN` nor
    `Infinity` is a JSON value: normalising into the record would have written
    `null` on exactly the rows where an operator has to see what was really there.

    **Breaking.** `PlanVersionFields` now takes `quotas: Record<QuotaKey, number>`
    in place of the three flat fields, and a quota change is reported as
    `quotas.<key>` rather than `maxUsers`. Anything reading a `VersionChange.field`
    — a label map, a report over stored `publishedChanges` — follows the same
    rename. Rows published before this change keep the field names they were
    written with.

    Two admin-UI label maps follow: `regressionFields.quotasLowered` /
    `quotasRaised` and `diffFields.maxUsers` / `maxStorageGb` are replaced by one
    `quota` entry that takes the key. The platform names no quota, because the
    installation owns the vocabulary; an app that wants its own word for one passes
    it through the `fieldLabels` prop.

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

- 6d9a238: A value in `config/saas.yaml` may name an environment variable

    `monthly: ${NOTICE_DAYS}` — written into the file and resolved from the
    environment when the platform reads it, so one file serves local development and
    production, wired differently by the deployment rather than by a second file.
    `${NOTICE_DAYS:-0}` declares a default for a variable that is unset or empty.

    The reference is resolved **before** the schema looks, so a variable standing
    in for `monthly` is held to `integer, minimum: 0` like a number typed into the
    file. The resolved text is read as the type the field declares: `14` becomes the
    integer 14 where the field takes one, and `1234` stays the string `"1234"` where
    `app.version` takes a string. Three things stop the boot, each with the field,
    the variable and the way out in one sentence, and all of them at once rather
    than one per restart:

    - a variable nobody set and no default in the file;
    - a value that does not fit the field — `NOTICE_DAYS=abc` is refused rather than
      becoming `NaN` or `0`, and the reading is strict: `1.5`, `1e3` and a leading
      space are not integers;
    - a variable whose name says it holds a credential — `SECRET`, `TOKEN`,
      `PASSWORD`, a `PRIVATE_KEY`, an `API_KEY`. A value the file resolves is shown
      on the login page, quoted in errors and recorded; a secret stays in the
      environment and is read where it is used, which is what `setupTokenEnvVar`
      and its kind carry: the name of a variable, not its value. Recognition is by
      name, so a credential under an innocuous name is not caught, and a key is
      refused only when a qualifier says what kind it is.

    References are resolved for the installation's own file only.
    `loadPlanCatalogFromString` takes an `env` option and, without one, refuses a
    document that carries a reference — so the catalogue import, which loads an
    uploaded body through it, cannot be used to read the server's environment. The
    refusal is a `PlanCatalogValidationError`, and the import already answers 400 to
    that. A document without a reference loads exactly as before.

    **A value that already contains the text `${NAME}` changes meaning.** A plan
    tagline reading `Save ${AMOUNT}` used to be that text; it is now a reference to
    a variable called `AMOUNT`, and there is no escape that writes a literal
    `${NAME}` — the boot refuses the document, naming the field and the variable,
    so the change is loud rather than silent. Rewrite the text. A `$` that opens no
    well-formed reference — `$5`, `${`, `${9}` — is ordinary text as before.

    Inside a YAML flow collection a bare `${X}` is a nested mapping to the parser,
    so quote it there: `asTarget: ['${ENTERPRISE_PLAN}']`. See "A value may name an
    environment variable" in
    [`docs/guides/wire-the-backend.md`](https://github.com/uelker70/saasicat/blob/main/docs/guides/wire-the-backend.md).

- ed7cee4: One edit is recorded once, however many replicas start on it

    Several replicas of one installation starting together after one edit of
    `config/saas.yaml` each read the same record, each found the same difference,
    and each wrote a change row and mailed every address under
    `notifications.settingsChanged` — three replicas and two addresses made six
    mails for one edit, and three changes for an operator to acknowledge one by
    one. Now only the start that replaces the record writes the change and tells
    people; the others read again, find the record already saying what they run,
    and say nothing. A replica running a different file than the one that won has
    a difference of its own and records it.

    **The port's two writes are guarded.** `AppliedSettingsPort`, new in the 1.0
    line, changes shape for that:

    - `writeApplied(record, expectedFingerprint)` replaces the record only while it
      still carries the fingerprint the caller read — `null` where it read no
      record — and answers whether it did.
    - `recordChange(change, record, expectedFingerprint)` appends the change and
      replaces the record it supersedes in one transaction, both or neither, under
      the same guard; it answers the stored change, or `null` where another start
      got there first.

    `prismaPersistence()` and `drizzlePersistence()` implement both, and the
    executable contract in `@saasicat/persistence-testing` holds every adapter to
    them, concurrently and against a real database.

    **The list of changes reads in the order the record moved.** `settings_changes`
    gains `seq`, numbered by the database at the write that records each change,
    and `listChanges` orders by it instead of by `noticedAt`. That moment is the
    recording start's own clock — the recorder now reads it right before writing
    rather than when the start began — but a start delayed between its clock and
    its write could still land after another's move and be listed before it. The
    number is assigned inside the write, under the row lock the guard takes, so it
    cannot. Run `sql/1.0-a-settings-change-carries-its-order.postgres.sql` once,
    the same way as the other files; it is safe to run again, numbers rows recorded
    before it in the order they were listed until now, and does nothing on a
    database created from the reference schema. On the Prisma path, `SettingsChange`
    gains `seq Int @unique @default(autoincrement())` — copy it from
    `prisma-fragments/12-applied-settings.prisma`. An `AppliedSettingsPort` you
    wrote yourself against an earlier candidate needs the two signatures; nothing
    else moves, and no migration is involved — the guard uses the columns the
    tables already have.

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

### Patch Changes

- Updated dependencies [7c7b06c]
- Updated dependencies [d4b294e]
- Updated dependencies [e95b629]
- Updated dependencies [5936288]
- Updated dependencies [c351b6b]
- Updated dependencies [ed7cee4]
- Updated dependencies [3a700a4]
    - @saasicat/spec@1.0.0-rc.10
    - @saasicat/core@1.0.0-rc.10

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

## 1.0.0-rc.8

### Minor Changes

- 1e9b842: Plan change preview issues are now translatable

    The blockers and warnings a plan change preview returns used to be English
    sentences with their numbers already baked in — "Current usage 11 exceeds the
    target limit 5 (vehicles)". They travel in a 200 response, so no error handling
    could reach them, and a tenant read them in English whatever language they had
    chosen. No client could rebuild the sentence, because the values existed only
    inside it.

    Every issue now carries a code from `BILLING_ERROR_CODES` and the values it
    talks about in `params`, and both catalogues carry the text. Three codes that
    were constructed per case collapsed into one each with a parameter:
    `QUOTA_OVER_TARGET` takes the quota key, `PLAN_LOCKED` and
    `PLAN_NOT_SELF_SERVICE` needed none. `PlanChangePreviewIssue` gained the
    optional `params` field, and `@saasicat/ui-vue` exports
    `PlanChangePreviewIssueShape` for consumers rendering the list themselves.

    `resolveErrorMessage` accepts a body whose `code` is any string, so a consumer
    can pass an issue through the same ladder as every other coded failure without
    casting: their own catalogue, the shipped one for the active locale, then the
    English message the backend sent, then the bare code. Interpolation reads
    `params` first and the top-level body second.

    Rendering an issue's `message` directly still works and still returns English.
    Consumers who want the tenant's language read `code` and `params` instead —
    `examples/notesapp` shows the seam.

    Once an issue is said in the tenant's language, the shipped sentence has to say
    as much as the English prose it replaces. Two of them did not.

    `PLAN_NOT_SELF_SERVICE` read "{planKey} is not activated via self-service." —
    an installation's internal key, and no hint of what to do next. Its text now
    names the plan and gives the instruction the preview's prose gave, and every
    site raising it carries `planName`: the catalogue name where a catalogue is
    loaded, the key where the refusal is decided before one is read.

    The plan-change preview's booked-bundle blocker has its own code,
    `BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE`. It shared `BUNDLE_CYCLE_EXCEEDS_PLAN`
    with the booking route, whose sentence states the rule for a booking nobody has
    made yet — so the shared text could name neither the day the booking runs to
    nor the one action that clears it. A consumer switching on
    `BUNDLE_CYCLE_EXCEEDS_PLAN` in a **plan-change** preview reads the new code
    instead; the booking and bundle-preview routes are unchanged.

    And the language itself was the wizard's own choice rather than the app's.
    `TenantPlanSectionI18n` and `PlanChangeWizardI18n` gained `issueMessages`, the
    per-code texts the plan-change wizard renders its blockers and warnings from.
    The wizard used to choose between the two shipped catalogues itself, so an app
    adding a language through `additionalLocales` — or passing its own `i18n` map —
    got its wording on the controls and German or English underneath them, with
    nowhere to say otherwise. Blockers now come out of the same object as every
    other string. Apps that pass a partial `i18n` need no change; one that builds a
    whole map by hand adds the field, and an untranslated code still falls back
    through the shipped English text to the `message` the backend sent.

- a3a298e: Booking an add-on now asks for the tenant administrator role

    Three routes on the subscription-bundles controller change what a tenant pays —
    booking an add-on, cancelling one and reactivating one — and they carried no
    role check. The class had `ComposedTenantAuthGuard` alone, which establishes who
    is calling and for which tenant but says nothing about what they may do, and the
    factory's `extraGuards` parameter defaulted to an empty list. An installation
    that did not think to pass a role guard let every signed-in user of the tenant
    buy and cancel add-ons.

    The neighbouring `TenantBillingController` names `TenantAdminGuard` on seven
    routes for the same class of action, so the default was the defect rather than
    the consumers' omission — and no consumer passed one.

    Reading the booked add-ons, looking up a price and previewing a booking stay
    open to every authenticated tenant user. Someone who cannot see what a booking
    would cost cannot decide to ask an administrator for it.

    **If your application let non-administrators book add-ons, they now receive
    `403 TENANT_ADMIN_REQUIRED`.** Applications that already send a role — the
    example does — need no change. `extraGuards` still works and still composes:
    whatever you pass is applied on top.

    A repository test now holds the wider rule rather than a list of the three:
    every route on that controller that changes something asks for the role, unless
    it is named as an exception with the reason it writes nothing.

### Patch Changes

- Updated dependencies [1e9b842]
    - @saasicat/core@1.0.0-rc.8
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

- 9e42ff1: A notice period belongs to a rhythm, not to a platform

    `cancellationNoticeDays` took one number for every subscription and now takes
    one per rhythm — `{ monthly, yearly }`, both defaulting to `0`. One number could
    not be right for both: a fortnight of notice on a yearly contract is unusual,
    and three months on a monthly one is void against a consumer under §309 Nr. 9
    BGB. No ceiling is enforced, because the platform cannot know whether an
    installation serves consumers or businesses. The rhythm that decides is the
    subscription's, not the plan's, and a rhythm nobody configured is owed nothing
    rather than inheriting the other one.

    A notice longer than the billing period was neither reachable nor honoured: the
    deadline it computed had always passed, so every declaration counted as late,
    and the remedy was exactly one period — 60 days of notice on a monthly cycle
    gave the customer between 31 and 60 days depending on the day they declared. A
    cancellation now lands on the first period end that actually serves the notice.

    An add-on has no notice period, which was already the behaviour and is now the
    decision: cancelling one takes effect at the end of its own period, or its
    minimum term, or the plan's end — whenever it is declared. A test refuses any
    reference to the notice machinery from the bundle path.

### Patch Changes

- Updated dependencies [2754055]
- Updated dependencies [d492281]
- Updated dependencies [89eed2b]
- Updated dependencies [9b5ca2f]
    - @saasicat/spec@1.0.0-rc.7
    - @saasicat/core@1.0.0-rc.7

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

### Patch Changes

- Updated dependencies [a56af36]
    - @saasicat/core@1.0.0-rc.6
    - @saasicat/spec@1.0.0-rc.6

## 1.0.0-rc.5

### Patch Changes

- @saasicat/spec@1.0.0-rc.5
- @saasicat/core@1.0.0-rc.5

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

- 09fa5f1: **Correction to the 1.0.0-rc.0 notes on the enforcement-chain check.** They said neither known
  consumer was affected because every `@RequireFeature` sat in a file that also binds a feature
  guard. One consumer binds a feature guard of its own — a class that enforces the annotation
  through `EntitlementService` but is not the platform's — and the check recognises a guard only
  by `FEATURE_GUARD_MARKER`, so that application stopped booting with "63 annotated route(s) have
  no feature guard in front of them". The way out was already in the message and is now in
  [`docs/guides/upgrade-to-1.0.md`](https://github.com/uelker70/saasicat/blob/main/docs/guides/upgrade-to-1.0.md):
  put `static readonly [FEATURE_GUARD_MARKER] = true` on a guard that really enforces
  `@RequireFeature`, or set `enforcementChainCheck: false` for a guard bound as a global `APP_GUARD`.
- ed230d3: The rules that decide whether a version may be published are written once now,
  not once per entity.

    Plans and bundles asked the same five questions of a publish — is there a start,
    is it a date, is it after the predecessor's, does it meet a predecessor that
    ends, is the end after the start — in sixty-five lines each, differing only in
    which error code they named. Nothing changes for a caller: the codes, the
    messages and the extra fields on the gapless refusal are the same on both
    routes. What changes is that a correction now lands in one place; the second
    copy carried a comment saying "analogous to Plan" instead of the reasoning, and
    that is what a divergence looks like before it happens.

    The bundle DTOs lost the same kind of repetition. Their constraints are composed
    from named decorators (`IsBoundedText`, `IsDecimalAmountOrNull`,
    `IsIsoDateOrNull`, `IsFeatureKeyList`, `IsSortOrder`) and the two version-draft
    DTOs share a base class for everything except the feature list, which is what
    actually separates them. One drift is fixed on the way: the update route's price
    and feature errors carried no message, so the same bad payload came back
    explained on create and unexplained on update. Both explain now.

- Updated dependencies [ed230d3]
- Updated dependencies [ed230d3]
- Updated dependencies [ed230d3]
    - @saasicat/spec@1.0.0-rc.4
    - @saasicat/core@1.0.0-rc.4

## 1.0.0-rc.3

### Patch Changes

- @saasicat/spec@1.0.0-rc.3
- @saasicat/core@1.0.0-rc.3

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
    - @saasicat/spec@1.0.0-rc.2
    - @saasicat/core@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- Updated dependencies [8aced6f]
    - @saasicat/core@1.0.0-rc.1
    - @saasicat/spec@1.0.0-rc.1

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

### Patch Changes

- Updated dependencies [9449492]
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
    - @saasicat/types@0.27.0
    - @saasicat/spec@0.27.0

## 0.26.1

### Patch Changes

- @saasicat/spec@0.26.1
- @saasicat/types@0.26.1

## 0.26.0

### Minor Changes

- bea2423: Let the caller of `buildLabel` choose the number locale and the currency.

    The promo label was formatted in German and worded in English — `25 % once`,
    `1.234,56 € for the first month` — and the `€` was written into the string by
    hand. That is not an internal debug string: `PromoCodesService.preview()` puts
    it on the wire as `label`, so an app that renders the promo preview shows it to
    the customer in checkout. A German product got English words, an English one
    got German digit grouping, and everybody got euros.

    `buildLabel` now takes a third, optional argument:

    ```ts
    buildLabel(promo, 'MONTHLY', { locale: 'en-US', currency: 'USD' });
    // '$30.00 once' — was '30,00 € once' regardless of what you asked for
    ```

    `locale` is a BCP-47 tag and decides grouping, the decimal separator and where
    the symbol sits; `currency` is an ISO-4217 code and decides the symbol and the
    number of decimals — two for EUR, none for JPY, because the minor-unit count
    belongs to the currency rather than to this function. Percentages follow the
    locale too, so `en-US` writes `25%` closed up where `de-DE` writes `25 %`. An
    unusable locale tag raises a `RangeError` instead of quietly falling back to
    another one.

    **Nothing moves unless you pass the argument.** The defaults are the previous
    `de-DE` and `EUR`, down to the bytes: `Intl` separates a number from its unit
    with a non-breaking space, so every such space in the formatted number is
    folded to a plain one — the old string-concatenated output used a plain space,
    and an invisible character that shifts with the runtime's ICU version has no
    business travelling over the wire.

    `PromoCodesService.preview()` still calls `buildLabel` with the defaults, so
    the `label` in a promo preview response is unchanged. What is not solved here
    is the language of the words: `once`, `for the first month` and `for 6 months`
    are English and stay English, because translating them means composing the
    sentence from `valueType`, `value`, `durationType` and `durationValue` — the
    same fields the response already carries in `discount` — in the consumer's own
    i18n layer. That version drops the string from the payload and is a breaking
    change; this one is the part that fits under it.

### Patch Changes

- @saasicat/spec@0.26.0
- @saasicat/types@0.26.0

## 0.25.0

### Patch Changes

- @saasicat/spec@0.25.0
- @saasicat/types@0.25.0

## 0.24.2

### Patch Changes

- @saasicat/spec@0.24.2
- @saasicat/types@0.24.2

## 0.24.1

### Patch Changes

- @saasicat/spec@0.24.1
- @saasicat/types@0.24.1

## 0.24.0

### Patch Changes

- @saasicat/spec@0.24.0
- @saasicat/types@0.24.0

## 0.23.0

### Patch Changes

- @saasicat/spec@0.23.0
- @saasicat/types@0.23.0

## 0.22.2

### Patch Changes

- 4a0b534: Import the discovery primitives the coverage check depends on

    `FeatureGuardCoverageCheck` injects Nest's `DiscoveryService` and
    `MetadataScanner`, which exist only once `@nestjs/core`'s `DiscoveryModule` is
    imported. It was registered without it, so any application reaching that branch
    with the platform's own DiscoveryModule switched off failed to boot:
    "Nest can't resolve dependencies of the FeatureGuardCoverageCheck".

    Found by a consumer's test suite rather than ours, because the first test for
    this check constructed the class directly and never went through DI. The module
    test now asserts the import — by identity, since the platform ships a
    `DiscoveryModule` of its own and a name comparison would assert nothing.
    - @saasicat/spec@0.22.2
    - @saasicat/types@0.22.2

## 0.22.1

### Patch Changes

- 2348568: Stop warning about `globalFeatureGuard` at applications that have nothing open

    The warning added in 0.22.0 fired on the option alone, from `forRoot()` — where
    no controller exists yet, so it could only read the setting back. It therefore
    told every application using the per-controller guard pattern that it "serves
    unlicensed traffic", including the two that bind a guard on all of their
    annotated routes (22 of 22 and 18 of 18, counted). A warning that fires on a
    correct configuration is worse than none: it teaches people to scroll past
    warnings, including the ones that mean something.

    The question is now asked where it can be answered. `FeatureGuardCoverageCheck`
    runs after bootstrap, walks the controllers, and warns only about routes that
    carry `@RequireFeature` with no feature guard in front of them — naming each
    one. Silence means "checked, nothing open" rather than "did not look".

    A guard of your own that wraps `FeatureGuard`/`StaticFeatureGuard` is not
    recognised, and its routes are listed; the message says so. Naming a covered
    route costs a moment to verify, whereas staying silent about an open one is not
    recoverable.

- 854fb16: Recognise the platform's feature guards by marker rather than by class name

    `FeatureGuard` is a name any application might use for a guard of its own, and
    the coverage check added in 0.22.1 matched on it — so a same-named foreign
    guard silenced the warning while nothing enforced the entitlement. Both
    platform guards now carry a `Symbol.for` marker, which survives the duplicate
    class identity across CJS entry points that made name matching tempting in the
    first place.

    The check also treated controller helper methods as routes: a class-level
    `@RequireFeature` is inherited by all of them, so with guards bound per handler
    the helpers looked open while every real endpoint was covered. Only methods
    carrying Nest's route metadata are considered now.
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

- @saasicat/spec@0.22.0
- @saasicat/types@0.22.0

## 0.21.0

### Patch Changes

- @saasicat/spec@0.21.0
- @saasicat/types@0.21.0

## 0.20.0

### Minor Changes

- 6c0d40d: Make the error contract hold what it promises

    Breaking. A review of the error-code release found the contract stated more
    than the wire delivered.

    **`message` is now always present.** `PlatformErrorBody` declared it required,
    but 36 throw sites passed only `{ code }` — most of the registration funnel,
    every OTP failure. NestJS hands an object argument through verbatim, so those
    responses shipped without a message: a consumer typing the body read
    `undefined`, and `body.message.includes(...)` threw. A new `codedError(code,
params?)` derives the message from the shipped English catalogue, which also
    makes the fallback text identical to the shipped default by construction.

    **One params shape per code.** The same code carried different keys depending
    on which service threw it — `versionId` here, `bundleVersionId` there. Since a
    consumer's translation interpolates by key name, half the throw sites left the
    placeholder unfilled. `error-params-contract.test.js` now fails if a throw site
    omits a placeholder its template names, or if two sites disagree on a key.

    **`FEATURE_NOT_LICENSED` has one shape.** Both feature guards always emit the
    full `FeatureNotLicensedBody`; without a resolver `offers` is `[]` rather than
    absent, so a consumer can rely on the declared type. The code is now part of
    `PLATFORM_ERROR_CODES`, so an exhaustive switch covers it.

    **Renamed / split codes** — update any consumer that matches these strings:

    | before                                 | after                                                    |
    | -------------------------------------- | -------------------------------------------------------- |
    | `PLAN_VERSION_NOT_LIVE`                | `PLAN_VERSION_NOT_PUBLISHED` / `PLAN_VERSION_SUPERSEDED` |
    | `SUBSCRIPTION_BUNDLE_ALREADY_CANCELED` | `SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED`                  |
    | `SUBSCRIPTION_BUNDLE_NOT_CANCELED`     | `SUBSCRIPTION_BUNDLE_NOT_CANCELLED`                      |

    The split matters: one code covered both "was never published" and "already
    superseded", which a consumer could not tell apart.

    Also: `QUOTA_DIMENSION_UNKNOWN` is emitted instead of a bare `Error` (still
    500 — the dimension comes from the calling code, not from user input), the
    promo rate limiter sends the `retryAfterSeconds` its catalogue entry promises,
    and `requireSubscriptionPk` gained `SUBSCRIPTION_PK_MISSING` so a wiring error
    is distinguishable from a missing subscription.

    `reason` remains alongside `code` everywhere it existed.

### Patch Changes

- Updated dependencies [6c0d40d]
    - @saasicat/types@0.20.0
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

### Patch Changes

- Updated dependencies [0c17a83]
- Updated dependencies [b01eaa0]
- Updated dependencies [edfbdfe]
    - @saasicat/types@0.19.0
    - @saasicat/spec@0.19.0

## 0.18.1

### Patch Changes

- @saasicat/spec@0.18.1
- @saasicat/types@0.18.1

## 0.18.0

### Patch Changes

- @saasicat/spec@0.18.0
- @saasicat/types@0.18.0

## 0.17.0

### Minor Changes

- cbd1737: Remove consumer domain vocabulary from the platform.

    `slugify()` fell back to the literal `'verein'` when a tenant name reduced to
    nothing, and that value reaches the tenant slug during registration — so a car
    dealership or a notes app could end up on a slug from someone else's business.
    The fallback is now `'tenant'`, the platform's own term. This changes observable
    output for degenerate input (empty, whitespace-only, or a name with no ASCII
    letters).

    Two placeholder texts in the shared catalogs carried club vocabulary as their
    example — the bundle description ("for active clubs") and the marketing feature
    label ("Membership management"). Both are now domain-neutral; apps that want
    their own wording set it via `i18n.overrides`.

    Doc comments that illustrate how an app supplies its _own_ vocabulary are kept
    deliberately: they document the extension point rather than leak a domain into
    the platform.

### Patch Changes

- Updated dependencies [cbd1737]
    - @saasicat/types@0.17.0
    - @saasicat/spec@0.17.0

## 0.16.0

### Patch Changes

- @saasicat/spec@0.16.0
- @saasicat/types@0.16.0

## 0.15.1

### Patch Changes

- de0fc7c: Require `js-yaml` 4.3.1 or newer to include the fix for quadratic complexity
  in `!!omap` duplicate-key detection.
    - @saasicat/spec@0.15.1
    - @saasicat/types@0.15.1

## 0.15.0

### Minor Changes

- c970673: `SaaSiCatModule.forRoot()` can now compose the complete standard NestJS
  platform stack, including setup, admin statistics, checkout offers and
  subscription contracts.

    Standard repositories are derived from the shared persistence bundle where
    possible, while application-specific providers, imports and guards remain
    configurable. The high-level module and its typed configuration helper are
    available from both `@saasicat/nest` and `@saasicat/nest/platform`; fine-grained
    modules remain available as escape hatches.

    Intentionally unauthenticated controllers now carry a shared public-route
    marker. Global authentication guards can detect it with the exported
    `isSaaSiCatPublicRoute` helper.

### Patch Changes

- @saasicat/spec@0.15.0
- @saasicat/types@0.15.0

## 0.14.0

### Minor Changes

- 76d99a5: Bundles booked after a contract was signed now take effect immediately.

    `EntitlementService.deriveLimits` used to return a contract's frozen
    `entitlementSnapshot` verbatim and never looked at the subscription's bundle
    bookings. A bundle bought after signing therefore granted nothing until
    something re-froze the contract — and where the optional `contractFreeze` hook
    was not configured, that never happened, silently.

    Active bookings are now merged on top of the contract limits (features as a set
    union, quotas additive with `-1` dominance, `plannedOnly` features filtered out
    as on the plan path). Bundles the contract already
    accounts for — via `originalBundleVersionIds` or a bundle line item — are
    skipped, so their quotas are not counted twice. The frozen plan part stays
    untouched.

    Also: `SubscriptionBundleSnapshot` carries the new `bundleVersionId` field (used
    for that de-duplication), and a bundle mutation without a configured
    `contractFreeze` hook logs one warning per process instead of returning
    silently.

### Patch Changes

- @saasicat/spec@0.14.0
- @saasicat/types@0.14.0

## 0.13.0

### Minor Changes

- 362a1a7: Thread the caller's `TransactionContext` through the entitlement lookup ports.

    `EntitlementService.deriveLimits` used to call
    `SubscriptionContractRepository.findActiveByTenantId`,
    `SubscriptionBundleRepository.listActiveBySubscription` and
    `BundleRepository.findVersionById` without the surrounding transaction. Inside
    `enforceLimit` — which holds the subscription row lock in an interactive
    transaction — every one of those lookups therefore had to draw an **extra**
    pool connection. Once N parallel `enforceLimit` calls occupy N pool slots, the
    lookups starve, nothing ever completes and all transactions expire
    (observed in production-like load: 10 parallel creations at the limit against
    the node-pg default pool of 10 → 0/10 succeed).

    The three port methods now accept an optional trailing `tx?: TransactionContext`
    (backward compatible — existing adapters keep working unchanged), the service
    forwards its transaction, and the Prisma adapters query on the transaction
    connection when it is provided.

### Patch Changes

- Updated dependencies [362a1a7]
    - @saasicat/types@0.13.0
    - @saasicat/spec@0.13.0

## 0.12.1

### Patch Changes

- @saasicat/spec@0.12.1
- @saasicat/types@0.12.1

## 0.12.0

### Patch Changes

- @saasicat/spec@0.12.0
- @saasicat/types@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [bded377]
    - @saasicat/spec@0.11.0
    - @saasicat/types@0.11.0

## 0.10.1

### Patch Changes

- 30ec6c6: Make the plan-catalog snapshot deterministic, and close two gaps in the
  shared-CJS-bundle work.

    - `PrismaPlanCatalogReadSink` ordered plans and feature entries by `sortOrder`
      alone — not a total order, so rows sharing a value came back in whatever
      order Postgres picked, and the live plan-version query had no ordering at
      all. The snapshot feeds the admin-manifest hash, so two processes reading
      identical data disagreed on the hash: `GET /admin/manifest` and a CLI
      `manifest hash` could never be compared. All three queries now carry a
      deterministic tiebreaker.
    - The public entry list is derived from `package.json` `exports` instead of
      being repeated in the tsup config, the stub generator and the identity test.
      A new entry that was added to only some of those copies kept its own
      duplicated CJS bundle — silently reintroducing the split class identities the
      shared bundle exists to prevent. The build now fails with an actionable
      message instead.
    - `globalFeatureGuard`'s documentation named the wrong class. The option
      unbinds `StaticFeatureGuard`, not `FeatureGuard` — they are different
      classes backed by different entitlement paths — and neither the JSDoc nor
      the migration guide said that a replacement guard MUST be bound. An app
      following the old wording would have left every `@RequireFeature` route
      serving unlicensed traffic.
    - @saasicat/spec@0.10.1
    - @saasicat/types@0.10.1

## 0.10.0

### Minor Changes

- 7145f07: Make the CommonJS entry points share one set of objects, and open the seams a
  consumer app needs when its shape does not match the standard stack's defaults.
  Each of these was previously unreachable, so an app that hit one had to abandon
  `SaaSiCatModule` entirely rather than configure around it.

    - **The CJS build now emits one shared bundle** (`dist/_entries.cjs`) with a
      thin re-export per entry, instead of a separate bundle per entry. esbuild
      cannot code-split CommonJS, so every shared module used to be copied into each
      entry — and since Nest resolves providers by class reference, two copies of a
      class are two different providers. Composing `SaaSiCatModule` (from
      `./platform`) with `SetupModule` (from the root entry) failed at boot with
      "MfaService is not available in the SetupModule module". ESM was already
      code-split and unaffected. Consumers no longer need to know which entry a
      class "really" comes from.
    - Exported DI tokens that were still plain `Symbol()` are now `Symbol.for`,
      per the rule in `CONTRIBUTING.md` — 42 of them, including
      `ADMIN_MANIFEST_CONFIG`. The catalog and billing `FEATURE_UI_REGISTRY_TOKEN`
      stay deliberately distinct and are now namespaced apart rather than colliding
      by accident.
    - `@saasicat/nest/platform` additionally re-exports the modules and services an
      app composes alongside `SaaSiCatModule` (`AdminModule`, `AdminManifestModule`,
      `AdminStatsModule`, `SetupModule`, `CheckoutOfferModule`,
      `SubscriptionContractModule` and their services), so the standard stack can be
      assembled from a single import path.
    - New `globalFeatureGuard` option. The module bound `StaticFeatureGuard` as a
      global `APP_GUARD` unconditionally. Nest runs every global guard before every
      controller-local one, so apps that authenticate in a controller-local guard
      got a 403 on all feature-gated routes before authentication had run. Set
      `false` to bind the guard behind your own auth guard instead. The quota
      interceptor stays global either way — interceptors run after all guards.
    - `includeManifestController` is now passed through to `AdminManifestModule`.
      Apps serving `GET /admin/manifest` from their own controller could not
      suppress the platform one, and two controllers on one path abort the boot with
      a duplicate-route error.
    - `prismaPersistence()` accepts a `bundle` option forwarded to both bundle
      repositories it builds. Because the bundle constructs them directly rather
      than through Nest DI, the repository's `@Optional()` options provider never
      applied, leaving `validityWindows` unreachable — bundle publishes then
      silently dropped `validFrom`.

### Patch Changes

- @saasicat/spec@0.10.0
- @saasicat/types@0.10.0

## 0.9.0

### Minor Changes

- b30a110: Add a high-level SaaSiCat standard stack that wires catalog, entitlements,
  tenant billing and subscription bundles from one persistence bundle. The
  Prisma bundle now includes the canonical catalog and tenant-billing adapters,
  including a reusable subscription usage mapper and standard Admin resource
  adapter. Tenant, user, audit and subscription controllers plus promo-code CRUD
  can now be enabled with two flags. The Vue client supplies the matching
  resource loaders and actions. Existing fine-grained modules and adapter
  overrides remain available.

### Patch Changes

- Updated dependencies [b30a110]
    - @saasicat/types@0.9.0
    - @saasicat/spec@0.9.0

## 0.8.0

### Minor Changes

- 1003a52: Remove the obsolete `PlanVersionsPage`, its standard navigation manifest key,
  and the synthetic client-side catalog snapshot projection. Plan lifecycle and
  per-plan version history remain in `PlansPage`; `MarketingCatalogPage` remains
  the separate marketing projection.

    Retain the reusable catalog timeline and diff components behind a presentation
    contract that can consume immutable Publication Archive / Catalog History
    snapshots from issues #30 and #35.

### Patch Changes

- Updated dependencies [1003a52]
    - @saasicat/spec@0.8.0
    - @saasicat/types@0.8.0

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

### Patch Changes

- Updated dependencies [05729ce]
    - @saasicat/spec@0.7.0
    - @saasicat/types@0.7.0

## 0.6.0

### Minor Changes

- 0c08fc3: Remove the BusinessType catalog concept across the public contracts, NestJS
  modules, persistence adapters, UI, OpenAPI specification, and canonical database
  schema. Subscriptions now always reference a plan version; bundles remain the
  only composable catalog add-on.

### Patch Changes

- Updated dependencies [98274fe]
- Updated dependencies [0c08fc3]
    - @saasicat/spec@0.6.0
    - @saasicat/types@0.6.0

## 0.5.0

### Patch Changes

- @saasicat/spec@0.5.0
- @saasicat/types@0.5.0

## 0.4.0

### Patch Changes

- 5802454: Three wiring bugs surfaced by booting the new `examples/notesapp` reference app (the existing tests only inspected `forRoot()` results without compiling them — a Nest DI boot-smoke test now guards this):

    - `SaasPlatformModule` no longer re-exports `ADMIN_MANIFEST_CONFIG` directly — exporting an imported module's token is an `UnknownExportException` at boot; the token still travels via the exported `AdminManifestModule`.
    - `LimitExceededFilter` now matches by the realm-safe `isLimitExceededError` guard (new export) and falls back to Nest's default handling via `BaseExceptionFilter`. The previous `@Catch(LimitExceededError)` never matched throws from other sub-bundles (tsup duplicates the class per entry), turning quota hits from `@EnforceQuota` into HTTP 500 instead of 402. Register it as an `APP_FILTER` provider.
    - `@saasicat/nest/testing` re-exports `StaticEntitlementService`, `StaticFeatureGuard`, `EnforceQuotaInterceptor` and the plan-resolver token: `moduleRef.get(X)` after `createSaasPlatformTestModule` only resolves when X comes from the same bundle entry.

    Docs: quickstart corrected (`policy: 'hardCap'` — `'hard'` never existed; quota responses are HTTP 402, not 429; auth guards must be registered globally BEFORE the platform module so `request.user` is populated for the feature guard/quota interceptor).
    - @saasicat/spec@0.4.0
    - @saasicat/types@0.4.0

## 0.3.0

### Minor Changes

- d758318: PostgreSQL-first, ORM-agnostic persistence: ship the complete Prisma golden path and make its semantics verifiable.

    - **`@saasicat/adapter-prisma`** (renamed from `@saasicat/prisma`, which is now deprecated): ships every previously missing adapter — `PrismaTransactionRunner`, `PrismaSubscriptionRepository` (row-locked `findByTenantIdLocked`), `PrismaPlanVersionRepository`, the three promo repositories with atomic `claimSlot`/`releaseSlot`/`markExhaustedIfFull`, `PrismaAuditAdapter` (now targeting the canonical `audit_logs` table incl. `actorTag`), `PrismaAuditQueryAdapter`, `PrismaAuditStatsAdapter`, `PrismaSuperAdminBootstrapAdapter`, `PrismaPlanCatalogReadSink`/`ImportSink` — plus the new `prismaPersistence({ client })` bundle factory.
    - **`@saasicat/types`**: new persistence bundle contract — `SaasicatPersistenceAdapter` with core/entitlement/promo slices, `PersistenceCapabilities` + `assertPersistenceCapabilities` (fail-fast `PersistenceCapabilityError`), `PersistenceProvider<T>`; `PasswordHasher` moved here from `@saasicat/nest/registration` (re-exported there).
    - **`@saasicat/nest`**: `SaasPlatformModule.forRoot({ persistence })` consumes adapter bundles (individual `adapters` entries still override field by field) and refuses to boot entitlement without transactions + pessimistic locking.
    - **`@saasicat/persistence-testing`** (new): the executable persistence contract — one node:test suite every adapter must pass against a real database (row-lock serialization, transaction rollback, exactly-once promo claims, unique redemption guard, tenant isolation, audit/MFA roundtrips). CI runs it for adapter-prisma against PostgreSQL 16.
    - **`@saasicat/spec`**: the data model is now normatively anchored in `docs/data-model.md` + `sql/constraints.postgres.sql`, with `sql/reference-schema.postgres.sql` generated from the prisma-fragments (drift-guarded in CI). Fragment fixes: `AuditLog.actorTag` column, new fragment `10-super-admin.prisma`, `FeatureCatalogEntry.core/requires/replaces/successorKey`, missing `BusinessTypeVersion↔Subscription` opposite relation.

### Patch Changes

- Updated dependencies [d758318]
    - @saasicat/types@0.3.0
    - @saasicat/spec@0.3.0

## 0.2.1

### Patch Changes

- @saasicat/spec@0.2.1
- @saasicat/types@0.2.1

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

- Updated dependencies [db10ab9]
- Updated dependencies [c94b1fe]
    - @saasicat/spec@0.2.0
    - @saasicat/types@0.2.0
