# @saasicat/adapter-prisma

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

- 2b8214d: Import a plan version whole or not at all

    `upsertPlanVersion` of both import sinks takes the version on sale off sale and writes the next one
    in one transaction (`SC-PLAN-033`). A write that failed between the two left the plan without a
    version on sale until the next import. The importer this package ships writes the first version of a
    plan only and never met it; an application that imports later versions through the sink could.

- Updated dependencies [2b8214d]
    - @saasicat/core@1.0.0-rc.39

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

- df331e6: Days, people and a generated password are written for the person reading them

    Every day the administration shows is written as the operator's language writes days, where some stood
    as `2026-12-31`. Whoever did something is named by their address, or as "Platform" or with "(command
    line)" behind it, where the internal tag stood. The details of an entry in the audit log still show
    the whole tag.

    **A generated password stays until it is confirmed.** The password of a new pilot stood in a
    notification for a few seconds and was then gone for good. It opens in a dialog with a button to copy
    it, and the page cannot be left before it is confirmed. A reset password is shown the same way. **If
    you pass a notify port of your own:** it no longer receives the password.

    **The form for a pilot says that no email is sent**, since the platform sends none. If your route
    sends one, override `pilots.createDialog.sectionAdminSub`.

    **Breaking:** `promoMomentOf` takes the language as a third argument, `intlLocale`.

    An entry of the audit log whose actor your application wrote in a form of its own has `userEmail`
    `null`, where it had a piece of that text.

    The upgrade guide names the messages that moved, under "The texts of the administration are worded
    anew".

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

- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [823e2f1]
- Updated dependencies [29101d3]
- Updated dependencies [ac4984f]
- Updated dependencies [3454da5]
- Updated dependencies [b1751c0]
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
- Updated dependencies [c9b0572]
- Updated dependencies [637a405]
- Updated dependencies [9d294bb]
- Updated dependencies [df331e6]
- Updated dependencies [203a3b3]
- Updated dependencies [203a3b3]
    - @saasicat/core@1.0.0-rc.38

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

## 1.0.0-rc.36

### Patch Changes

- Updated dependencies [ed2f80e]
- Updated dependencies [0f9d14b]
    - @saasicat/core@1.0.0-rc.36

## 1.0.0-rc.35

### Patch Changes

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

- Updated dependencies [df7afab]
- Updated dependencies [08866e5]
    - @saasicat/core@1.0.0-rc.35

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
    - @saasicat/core@1.0.0-rc.34

## 1.0.0-rc.33

### Minor Changes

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

## 1.0.0-rc.32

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
- Updated dependencies [c91b7a1]
    - @saasicat/core@1.0.0-rc.32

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

### Patch Changes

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
- Updated dependencies [15cb07a]
- Updated dependencies [0d81914]
- Updated dependencies [ade14fa]
    - @saasicat/core@1.0.0-rc.30

## 1.0.0-rc.29

### Minor Changes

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

- 5396ab6: Every shipped adapter takes the client Prisma generates from the shipped
  fragments, without a cast

    The fragments declare enum columns (`PromoCodeStatus`, `SubscriptionStatus`
    and others) and `Json` columns, and a client Prisma generates from them asks
    for the enum's members and its own JSON input there. The client shapes the
    adapters take named `string` and `unknown` in those places, so
    `PrismaPromoCodeRepository`, `PrismaPromoCodeRedemptionRepository`,
    `PrismaPromoSubscriptionLookup`, `PrismaAuditAdapter` and the adapters that
    take the whole client refused a generated client, and wiring one by hand
    needed a cast. The shapes now name the unions `@saasicat/core` declares for
    those columns and a JSON input type, and `PromoCodeRowLike.createdById` is
    nullable as the column is (`SC-COMP-020`). Nothing changes at runtime.

- Updated dependencies [5396ab6]
- Updated dependencies [3ab58af]
- Updated dependencies [3cca4f4]
- Updated dependencies [20c3991]
- Updated dependencies [f453f75]
- Updated dependencies [9c9f624]
- Updated dependencies [e183f06]
    - @saasicat/core@1.0.0-rc.27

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

- Updated dependencies [c4ad49a]
- Updated dependencies [5f9d90b]
- Updated dependencies [dd102b5]
- Updated dependencies [917b4dc]
    - @saasicat/core@1.0.0-rc.26

## 1.0.0-rc.25

### Minor Changes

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
    - @saasicat/core@1.0.0-rc.25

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

- 5a6b34a: Lift row policies for the platform's cross-tenant work in the Prisma bundle

    `prismaPersistence()` created its RLS bypass inline, where no Prisma client
    could see it, and the README's recipe for applying it used `$use`, which
    Prisma 7 no longer has, and `SET LOCAL row_security = off`, which makes a
    filtered query fail rather than lift a policy (`SC-COMP-019`).

    - `rlsIntegration: true` now does the lifting. Every statement the bundle's
      adapters run inside the platform's `runWithBypass` — a read, a write, a raw
      statement, and an interactive transaction the runner or a repository opens —
      runs in one transaction with `set_config('app.bypass_rls', 'true', true)`,
      and a policy that accepts that setting beside the tenant lets it through.
      The setting ends with the transaction. The README gives the policy.
    - A statement that enters the bypass inside a transaction opened outside it is
      refused with an error, since the setting would outlast the bypass there. A
      statement on the client itself, sent from inside a transaction, runs on
      another connection and is lifted on its own; a batch carries the setting at
      its head, and a lifted statement in a batch opened on another client is
      refused.
    - `PrismaRlsBypass` is the building block: pass one as `rlsIntegration` to name
      another setting, or to run statements of your own through the same port with
      `bypass.extend(prisma)`.
    - `runWithBypass` in both shipped ports awaits the work inside the frame. A
      query builder's promise runs when it is awaited, so a query handed back
      unawaited ran after the frame had closed — outside the bypass.
    - The Drizzle bundle does not lift a policy, and its documentation no longer
      says `row_security = off` would: with row policies, bind an `RlsBypassPort`
      of your own there.

    **If you set `rlsIntegration: true` with a middleware of your own**, remove the
    middleware — the bundle now lifts the policy itself, for the platform's
    statements — and give your policies the `app.bypass_rls` clause. An
    installation with a bypass of its own, over its own tenant context, binds its
    `RlsBypassPort` in `adapters` and leaves `rlsIntegration` out.

### Minor Changes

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

- 536982d: Bound how many of the platform's transactions hold a connection at once

    Both transaction runners opened a transaction for every request that asked,
    and the Prisma runner used Prisma's defaults. The platform's transactions take
    row locks and then read further, so under a burst at a quota limit every
    pooled connection could end up held by a transaction waiting for a read that
    needed one, until Prisma's five-second `timeout` aborted them with `P2028`.

    - `prismaPersistence({ transactions })` takes `maxConcurrent`, `timeout` and
      `maxWait`; `drizzlePersistence({ transactions })` takes `maxConcurrent`.
      Transactions beyond `maxConcurrent` wait in arrival order before they open.
      Your pool size minus five is a sound start. Unset, nothing changes.
    - Wired by hand, the runners read the same options from
      `PRISMA_TRANSACTION_OPTIONS_TOKEN` and `DRIZZLE_TRANSACTION_OPTIONS_TOKEN`.
    - The bound is the pool's: every runner on one client shares it — also where
      Nest builds a runner for each module that asks for one — and a second,
      different bound for the same client is refused. The wait for a place has no
      deadline: a sustained overload queues rather than fails.
    - `concurrencyGate` and `concurrencyGateOf` in `@saasicat/core` are the queue
      both runners use.

### Patch Changes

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

### Patch Changes

- Updated dependencies [82c5ab6]
- Updated dependencies [3663719]
- Updated dependencies [37899b2]
- Updated dependencies [123ea4d]
    - @saasicat/core@1.0.0-rc.22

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

### Patch Changes

- Updated dependencies [07c30c6]
- Updated dependencies [877faa4]
- Updated dependencies [4264bfd]
- Updated dependencies [6a83734]
- Updated dependencies [d64bf82]
    - @saasicat/core@1.0.0-rc.21

## 1.0.0-rc.20

### Patch Changes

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

## 1.0.0-rc.18

### Patch Changes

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

## 1.0.0-rc.14

### Patch Changes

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

- Updated dependencies [a87cc4e]
- Updated dependencies [cd89334]
- Updated dependencies [a87cc4e]
    - @saasicat/core@1.0.0-rc.14

## 1.0.0-rc.13

### Patch Changes

- Updated dependencies [f582840]
    - @saasicat/core@1.0.0-rc.13

## 1.0.0-rc.12

### Patch Changes

- @saasicat/core@1.0.0-rc.12

## 1.0.0-rc.11

### Patch Changes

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

### Minor Changes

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
    - @saasicat/core@1.0.0-rc.10

## 1.0.0-rc.9

### Patch Changes

- Updated dependencies [16a8542]
    - @saasicat/core@1.0.0-rc.9

## 1.0.0-rc.8

### Patch Changes

- Updated dependencies [1e9b842]
    - @saasicat/core@1.0.0-rc.8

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

- 9b5ca2f: Close the last gaps in `@saasicat/adapter-drizzle`: it now serves the plan
  catalogue, the tenant's own subscription writes, and subscription contracts, so
  the persistence contract runs against it with no scenario skipped.

    `drizzlePersistence()` now returns the `catalog` and `tenantBilling` slices, so
    `SaaSiCatModule.forRoot` can discover the plan catalogue, the tenant's billing
    page and the writes behind its buttons without a consumer wiring any of it by
    hand. Four classes are new: `DrizzlePlanRepository`,
    `DrizzleTenantSubscriptionWrite`, `DrizzleSubscriptionContractRepository` and
    `DrizzleSubscriptionUsageAdapter`. The `subscriptions` query map was also
    missing nineteen canonical columns, including `currentPeriodEnd`,
    `billingAnchorDay`, `minimumTermUntil` and `trialEndsAt`; a new derived test
    compares every `pgTable` against the reference schema and fails on an omitted or
    invented column.

    The persistence contract's contract-lifecycle scenario was a placeholder that
    failed if an adapter provided the repository at all. It is now two real
    scenarios — what a contract stores and what ending one does, and how a successor
    takes over — and both adapters plus the in-memory reference implementation pass
    them.

    `@saasicat/core` gains the pieces both adapters were spelling out separately:
    `toPlanRow`, `toPlanVersionRow`, `toSubscriptionContractRecord` and
    `toContractLineItemRecord` map canonical rows to records in one place,
    `previousUtcDay` and `ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES` are the window and
    status rules the adapters share, and
    `CancelSubscriptionInput`/`CancelSubscriptionResult` name a shape that was
    written out three times. `cancelSubscription` keeps the same structural
    signature.

    Two read-then-write windows in the tenant's own writes are closed in **both**
    adapters: an ordinary cancellation no longer restates the status it read a
    moment earlier — a trial going live in between came back as `TRIAL`,
    entitlements and all — and an immediate plan change now locks the row its
    decisions come from.

    One reading changes as a consequence: a `publishedChanges` column holding
    something other than an array now reads as `null` in the plan-catalogue
    projections rather than being cast, which is what the other mappers already did.

### Patch Changes

- a472382: An adapter offers only what it can answer

    `PrismaPlanRepository` declared `findActivePlanVersion` and `terminate`
    unconditionally and threw inside them when the schema could not support them.
    Both are optional in the port, and every caller guards the way an optional
    member invites — `findActivePlanVersion?.(…) ?? findLatestLivePlanVersion?.(…)`
    in three services, `typeof this.repo.terminate !== 'function'` in
    `PlanVersionsService`. Those guards test whether a member is **there**, not
    whether it is willing, so all of them passed and the throw escaped.

    For a consumer whose schema predates the validity-window columns that meant
    HTTP 500 on the tenant bundle preview, the checkout offer and the public
    marketing catalogue, instead of the newest-live fallback the error message
    itself recommended — and a raw 500 on plan-version termination where the
    service had `PLAN_TERMINATE_NOT_IMPLEMENTED` ready.

    Both are now assigned in the constructor only when the schema carries the
    columns, which is what `PrismaBundleRepository.findActiveBundleVersion` has
    always done. No consumer on the current schema is affected.

- Updated dependencies [d492281]
- Updated dependencies [89eed2b]
- Updated dependencies [9b5ca2f]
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

## 1.0.0-rc.5

### Patch Changes

- @saasicat/core@1.0.0-rc.5

## 1.0.0-rc.4

### Patch Changes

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

- Updated dependencies [ed230d3]
    - @saasicat/core@1.0.0-rc.4

## 1.0.0-rc.3

### Patch Changes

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
    - @saasicat/core@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- Updated dependencies [8aced6f]
    - @saasicat/core@1.0.0-rc.1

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

## 0.26.1

### Patch Changes

- @saasicat/types@0.26.1

## 0.26.0

### Patch Changes

- @saasicat/types@0.26.0

## 0.25.0

### Patch Changes

- @saasicat/types@0.25.0

## 0.24.2

### Patch Changes

- @saasicat/types@0.24.2

## 0.24.1

### Patch Changes

- @saasicat/types@0.24.1

## 0.24.0

### Patch Changes

- @saasicat/types@0.24.0

## 0.23.0

### Patch Changes

- @saasicat/types@0.23.0

## 0.22.2

### Patch Changes

- @saasicat/types@0.22.2

## 0.22.1

### Patch Changes

- @saasicat/types@0.22.1

## 0.22.0

### Patch Changes

- @saasicat/types@0.22.0

## 0.21.0

### Patch Changes

- @saasicat/types@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [6c0d40d]
    - @saasicat/types@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [0c17a83]
- Updated dependencies [b01eaa0]
- Updated dependencies [edfbdfe]
    - @saasicat/types@0.19.0

## 0.18.1

### Patch Changes

- @saasicat/types@0.18.1

## 0.18.0

### Patch Changes

- @saasicat/types@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [cbd1737]
    - @saasicat/types@0.17.0

## 0.16.0

### Patch Changes

- @saasicat/types@0.16.0

## 0.15.1

### Patch Changes

- @saasicat/types@0.15.1

## 0.15.0

### Patch Changes

- @saasicat/types@0.15.0

## 0.14.0

### Patch Changes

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

## 0.12.1

### Patch Changes

- @saasicat/types@0.12.1

## 0.12.0

### Patch Changes

- @saasicat/types@0.12.0

## 0.11.0

### Patch Changes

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

## 0.8.0

### Patch Changes

- Updated dependencies [1003a52]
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
    - @saasicat/types@0.7.0

## 0.6.0

### Minor Changes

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

- 0c08fc3: Remove the BusinessType catalog concept across the public contracts, NestJS
  modules, persistence adapters, UI, OpenAPI specification, and canonical database
  schema. Subscriptions now always reference a plan version; bundles remain the
  only composable catalog add-on.

### Patch Changes

- Updated dependencies [0c08fc3]
    - @saasicat/types@0.6.0

## 0.5.0

### Patch Changes

- @saasicat/types@0.5.0

## 0.4.0

### Patch Changes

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

## 0.2.1

### Patch Changes

- @saasicat/types@0.2.1

## 0.2.0

### Patch Changes

- Updated dependencies [c94b1fe]
    - @saasicat/types@0.2.0
