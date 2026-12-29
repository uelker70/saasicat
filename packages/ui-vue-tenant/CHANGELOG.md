# @saasicat/ui-vue-tenant

## 1.0.0-rc.39

### Patch Changes

- Updated dependencies [2b8214d]
    - @saasicat/core@1.0.0-rc.39
    - @saasicat/ui-vue@1.0.0-rc.39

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

- df331e6: The tenant's pages call a plan and an add-on by their names

    The plan section, the add-ons page and the plan as it was concluded show names where a key, the id of
    a version or raw data stood. A subscription that is over says "Ended". The lines between the parts of
    the plan card are lines again; they were dots.

    **Breaking: `MySubscriptionBundlesPage` books only from `availableBundles`.** Without it, a tenant was
    asked to type the id of a version. Now the page says that there is nothing to book. Hand it the
    add-ons of `GET public/marketing-catalog`, and `currentPlanName` beside `currentPlanKey`. The prices
    in the list are written by your `formatCurrency`; without one they stand there without a currency.

    **Breaking, if you use these yourself:**

    - `PackageSnapshotPanel` has no `checkoutOfferId` any more, and shows no raw data.
    - `PriceLineItem` has `featureCount` in place of `sublabel`.
    - The class `.msb-card-key` is `.msb-card-name`.
    - Ten messages are gone from `TenantPlanSectionI18n`, seven are new and required where you build the
      whole object, and three read values they did not have before.

    The upgrade guide lists them, under "The tenant's pages call a plan and an add-on by their names".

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

- df331e6: What did not load or was not saved is said, and why

    A list that did not load looked like an empty one: promo codes, users, pilots, the audit log, email
    senders and the email history. Each now says that it did not load and why, and offers to try again.
    On the features page, an approval, a text or a scan that failed is named.

    Signing in, setting up the first account and acting on a tenant say a refusal in the language of the
    page. They showed the server's English or a bare code.

    **Look at your login adapter.** For the codes `BAD_CREDENTIALS` and `NOT_SUPER_ADMIN` the page says
    its own sentence, whatever `message` you return. Where the adapter throws what the server answered,
    the page says the platform's sentence for the server's code, not its English message. The text of the
    error itself is not shown: to say a sentence of yours, return it as `message`, with a code of your own
    or none.

    On the tenant's add-ons page, a cancellation that was refused says why.

- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [df331e6]
- Updated dependencies [823e2f1]
- Updated dependencies [29101d3]
- Updated dependencies [ac4984f]
- Updated dependencies [3454da5]
- Updated dependencies [b1751c0]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [637a405]
- Updated dependencies [6ef72db]
- Updated dependencies [203a3b3]
- Updated dependencies [9d294bb]
- Updated dependencies [ac4984f]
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
- Updated dependencies [df331e6]
- Updated dependencies [c9b0572]
- Updated dependencies [637a405]
- Updated dependencies [9d294bb]
- Updated dependencies [9d294bb]
- Updated dependencies [df331e6]
- Updated dependencies [df331e6]
- Updated dependencies [df331e6]
- Updated dependencies [203a3b3]
- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [203a3b3]
    - @saasicat/core@1.0.0-rc.38
    - @saasicat/ui-vue@1.0.0-rc.38

## 1.0.0-rc.37

### Minor Changes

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
- Updated dependencies [ceedf46]
    - @saasicat/core@1.0.0-rc.37
    - @saasicat/ui-vue@1.0.0-rc.37

## 1.0.0-rc.36

### Minor Changes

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
    - @saasicat/ui-vue@1.0.0-rc.36

## 1.0.0-rc.35

### Patch Changes

- Updated dependencies [df7afab]
- Updated dependencies [08866e5]
    - @saasicat/core@1.0.0-rc.35
    - @saasicat/ui-vue@1.0.0-rc.35

## 1.0.0-rc.34

### Minor Changes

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
    - @saasicat/core@1.0.0-rc.34
    - @saasicat/ui-vue@1.0.0-rc.34

## 1.0.0-rc.33

### Minor Changes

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
    - @saasicat/ui-vue@1.0.0-rc.33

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

- Updated dependencies [19e3b1a]
- Updated dependencies [4649257]
- Updated dependencies [cd7a85d]
- Updated dependencies [b3f8ef7]
- Updated dependencies [c91b7a1]
    - @saasicat/core@1.0.0-rc.32
    - @saasicat/ui-vue@1.0.0-rc.32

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
    - @saasicat/ui-vue@1.0.0-rc.31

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

- 7658506: A tenant finds its subscription's invoices in the billing section

    `TenantBillingSection` lists the invoices the operator issues the tenant under
    "Invoices for your subscription", with the issuer beneath — each row its own
    where more than one issued them (`SC-UI-022`). Each shows its number, issue
    date, service period, due date, total and where it stands: open, overdue, open
    in part, paid on a day, its payment reversed, to be refunded or refunded on a
    day; a cancelled invoice links to its cancellation and its replacement, and each
    of those back (`SC-UI-024`). A document is offered once it is archived, and
    "Document follows" until then; the contract confirmations stand beside them.
    Every day is the one the server names, written with your `formatDate`.

    Breaking: `TenantBillingSection` now requires `formatDate` and
    `formatCurrency`, as `TenantPlanSection` does. `useTenantInvoices` in
    `@saasicat/ui-vue` is the composable behind it, for a page of your own.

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

- ade14fa: The German texts of the tenant's screens address the reader as "Sie"
  throughout

    Eight sentences of the tenant catalogue — the plan change's first step, the
    add-ons' lead and empty state, the payment method's provider note and the
    billing details' notes — and thirty-five German refusals of
    `ERROR_MESSAGES_DE` said "du", in a pronoun or in the imperative alone, beside
    the rest, which said "Sie". They now say "Sie" too. Codes,
    placeholders and the English texts are unchanged; an application that
    overrides one of these keys keeps its own sentence.

- Updated dependencies [5908d34]
- Updated dependencies [f23a7b6]
- Updated dependencies [18a5ee7]
- Updated dependencies [7658506]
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
    - @saasicat/ui-vue@1.0.0-rc.30

## 1.0.0-rc.29

### Patch Changes

- Updated dependencies [42bcd7e]
- Updated dependencies [22a1ee7]
- Updated dependencies [c5e92a8]
- Updated dependencies [307168c]
- Updated dependencies [3cec45b]
- Updated dependencies [ae442f2]
- Updated dependencies [3853724]
- Updated dependencies [5741bd5]
- Updated dependencies [7ee72d2]
    - @saasicat/core@1.0.0-rc.29
    - @saasicat/ui-vue@1.0.0-rc.29

## 1.0.0-rc.28

### Patch Changes

- d5fdbe8: A refusal's sentence says what is true wherever the code is thrown, and a plan
  change refused for its reasons shows them

    Five shipped sentences fitted only one of the places their code is thrown, and
    a tenant read them on the others: an ended subscription "can no longer be
    changed" rather than only its plan, a blocked plan change no longer says
    "during onboarding", a cancellation that changed while ending at once is not
    called a moved date, a request without a user is not said to lack a tenant,
    and a cancelled bundle booking is not named by its internal id.

    A plan change refused at the moment it is made — a version offer taken, a
    switch to a retired version's replacement, a confirmed change in the wizard —
    now lists the reasons the refusal carries under its sentence, worded as the
    preview words its blockers; a quota used beyond what the new plan allows was
    refused with no reason on screen. `resolveErrorMessage` also gives a sentence
    that names a value the body did not bring way to the server's message, as the
    administration does, rather than showing the placeholder.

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
    - @saasicat/ui-vue@1.0.0-rc.28

## 1.0.0-rc.27

### Patch Changes

- Updated dependencies [5396ab6]
- Updated dependencies [3ab58af]
- Updated dependencies [3cca4f4]
- Updated dependencies [20c3991]
- Updated dependencies [f453f75]
- Updated dependencies [9c9f624]
- Updated dependencies [e183f06]
    - @saasicat/core@1.0.0-rc.27
    - @saasicat/ui-vue@1.0.0-rc.27

## 1.0.0-rc.26

### Minor Changes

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

### Patch Changes

- Updated dependencies [c4ad49a]
- Updated dependencies [5f9d90b]
- Updated dependencies [dd102b5]
- Updated dependencies [917b4dc]
- Updated dependencies [794227a]
- Updated dependencies [a022e70]
    - @saasicat/core@1.0.0-rc.26
    - @saasicat/ui-vue@1.0.0-rc.26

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
- Updated dependencies [d4830b7]
- Updated dependencies [808cd9f]
- Updated dependencies [3496864]
    - @saasicat/core@1.0.0-rc.25
    - @saasicat/ui-vue@1.0.0-rc.25

## 1.0.0-rc.24

### Major Changes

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

### Minor Changes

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

- 4f2c108: Offer a newer version of the plan beside it, and switch to it

    `TenantPlanSection` reads `GET billing/version-offer` and, where a newer
    version of the tenant's plan is offered, shows it beside the plan: a card with
    both versions side by side — the net price in each rhythm, each quota, the
    features added and removed — the kind of offer and when a switch would take
    effect. There is nothing to decline and no deadline; the card says the current
    version stays as long as the tenant does not switch.

    - An improvement is taken by one click. More for more and one that takes
      something away ask first, and say what the switch does: charged the prorated
      difference where the rhythm gets dearer, or taking effect at the term end.
    - The page states the outcome — switched now, or scheduled for a date — and
      the plan card names a scheduled switch as a new version rather than as a
      change to the same plan.
    - A refusal is shown in the app's language through `issueMessages`. Where the
      offer moved in the meantime, the card shows the one that now stands.
    - New catalogue keys: `versionOffer*` and `pendingVersionSwitch`, in the
      German and English defaults. An app that passes its own full `i18n` map adds
      them.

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
- Updated dependencies [22eb81c]
- Updated dependencies [c25f062]
- Updated dependencies [5a6b34a]
- Updated dependencies [536982d]
- Updated dependencies [4eae16a]
    - @saasicat/core@1.0.0-rc.24
    - @saasicat/ui-vue@1.0.0-rc.24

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

### Patch Changes

- Updated dependencies [a748f74]
- Updated dependencies [da4b3b3]
    - @saasicat/core@1.0.0-rc.23
    - @saasicat/ui-vue@1.0.0-rc.23

## 1.0.0-rc.22

### Minor Changes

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

### Patch Changes

- Updated dependencies [82c5ab6]
- Updated dependencies [3663719]
- Updated dependencies [37899b2]
- Updated dependencies [89ee3f4]
- Updated dependencies [123ea4d]
    - @saasicat/core@1.0.0-rc.22
    - @saasicat/ui-vue@1.0.0-rc.22

## 1.0.0-rc.21

### Minor Changes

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
- Updated dependencies [abbd6ec]
    - @saasicat/core@1.0.0-rc.21
    - @saasicat/ui-vue@1.0.0-rc.21

## 1.0.0-rc.20

### Patch Changes

- @saasicat/core@1.0.0-rc.20
- @saasicat/ui-vue@1.0.0-rc.20

## 1.0.0-rc.19

### Patch Changes

- Updated dependencies [99cbb89]
    - @saasicat/core@1.0.0-rc.19
    - @saasicat/ui-vue@1.0.0-rc.19

## 1.0.0-rc.18

### Patch Changes

- @saasicat/core@1.0.0-rc.18
- @saasicat/ui-vue@1.0.0-rc.18

## 1.0.0-rc.17

### Minor Changes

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
    - @saasicat/ui-vue@1.0.0-rc.17

## 1.0.0-rc.16

### Patch Changes

- Updated dependencies [6009a93]
    - @saasicat/core@1.0.0-rc.16
    - @saasicat/ui-vue@1.0.0-rc.16

## 1.0.0-rc.15

### Patch Changes

- Updated dependencies [b328b35]
    - @saasicat/core@1.0.0-rc.15
    - @saasicat/ui-vue@1.0.0-rc.15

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

### Patch Changes

- Updated dependencies [a87cc4e]
- Updated dependencies [cd89334]
- Updated dependencies [a87cc4e]
    - @saasicat/core@1.0.0-rc.14
    - @saasicat/ui-vue@1.0.0-rc.14

## 1.0.0-rc.13

### Patch Changes

- Updated dependencies [f582840]
    - @saasicat/core@1.0.0-rc.13
    - @saasicat/ui-vue@1.0.0-rc.13

## 1.0.0-rc.12

### Patch Changes

- Updated dependencies [d8721ab]
    - @saasicat/ui-vue@1.0.0-rc.12
    - @saasicat/core@1.0.0-rc.12

## 1.0.0-rc.11

### Patch Changes

- @saasicat/core@1.0.0-rc.11
- @saasicat/ui-vue@1.0.0-rc.11

## 1.0.0-rc.10

### Patch Changes

- Updated dependencies [7c7b06c]
- Updated dependencies [d4b294e]
- Updated dependencies [e95b629]
- Updated dependencies [5936288]
- Updated dependencies [c351b6b]
- Updated dependencies [ed7cee4]
- Updated dependencies [3a700a4]
    - @saasicat/core@1.0.0-rc.10
    - @saasicat/ui-vue@1.0.0-rc.10

## 1.0.0-rc.9

### Patch Changes

- Updated dependencies [16a8542]
    - @saasicat/core@1.0.0-rc.9
    - @saasicat/ui-vue@1.0.0-rc.9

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

### Patch Changes

- 1e9b842: Two tenant notice boxes get their corners back

    `TenantPlanSection`'s late-notice warning and `PlanChangeWizard`'s deferral
    block both read `var(--sa-radius-md)`. The theme's radius ladder is named by
    role rather than by size and has no `-md` step, and an undefined custom
    property makes CSS drop the declaration around it — so both elements rendered
    with square corners beside five sibling notice boxes that were rounded. They
    read `--sa-radius-badge` now, the step every other tone-surface block in the
    package already used.

    Nothing in this repository resolved those variables: the package ships its
    source, so the declarations are compiled by the consumer's bundler against the
    roles their copy of `@saasicat/ui-vue/theme.css` defines. A repository test now
    compares the roles the package reads against the roles that theme entry
    declares, and fails on a read with neither a definition nor a fallback.

- Updated dependencies [1e9b842]
    - @saasicat/core@1.0.0-rc.8
    - @saasicat/ui-vue@1.0.0-rc.8

## 1.0.0-rc.7

### Minor Changes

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

- 855f023: Let a tenant on a yearly plan choose whether an add-on is billed monthly or
  yearly, and stop quoting a price that is not the one being charged.

    A bundle's term may not outlast the plan it hangs on, so a yearly add-on beside
    a monthly plan is refused — which leaves a real choice only on a yearly plan.
    There the tenant used to get the plan's rhythm silently, with no way to ask for
    the other one, while every card read "net/month". On a yearly plan that figure
    was the monthly price and the booking was created yearly, so the number the
    tenant compared bundles by was not the number they were charged. The
    confirmation dialog did show the real amount before anyone agreed, so nobody was
    billed unannounced.

    `TenantBundleStore` now offers the rhythm above the cards, preselected to the
    plan's — a tenant who touches nothing gets exactly what they got before. The
    card's price and unit follow the selection, the booking carries it, and a bundle
    that carries no price in the selected rhythm is shown as unavailable in it
    rather than as a button the server would refuse. A booked bundle states the
    rhythm it was actually booked in, and the price it is actually billed at.

    Two prices were wrong before, and both are fixed at the source rather than in
    the view. `GET /billing/subscription-bundles` answered with the bundle's base
    **monthly** price whatever the booking was, so a bundle at 9.90 monthly and
    99.00 yearly reported 9.90 once booked yearly; it now returns `priceNet`,
    resolved for the booking's own rhythm with the plan's `BundlePricingOverride`
    applied. And the public catalogue has no tenant and therefore no plan, so it
    serves base prices and reads a bundle priced only through an override as having
    no price at all — a new `POST /billing/subscription-bundles/prices` resolves
    them for the tenant's plan, and the store prices from that.

    `SubscriptionBundleView.monthlyNet` is therefore now `priceNet: number | null`,
    and `SubscriptionBundleShape` gains `priceNet` and `billingCycle`. A consumer
    without the new prices endpoint keeps the catalogue's own figures, which is what
    every consumer had before.

    Mixed rhythms in one contract are new, and the contract snapshot accounts for
    them: each line keeps the rhythm it is billed in, and the total states one
    period of the contract's own rhythm, so a monthly add-on beside a yearly plan
    counts as often as it falls due rather than once. `ContractFreezeSourcePort`
    now says what its `cycle` argument means — the plan's, not the bookings'.

    The price lookup answers only about versions a tenant could have been shown:
    published and not superseded. A caller naming an unpublished id would otherwise
    be told its plan-specific pricing.

    A booking no longer commits the tenant to anything by default. It used to write
    a twelve-month minimum term on every add-on without an operator doing anything,
    which made the cancellation rule impossible to keep: a cancellation lands at
    `max(currentPeriodEnd, minimumTermEndsAt)`, so a monthly add-on could not be
    cancelled to its next period, and on a yearly plan the term outlasted the
    bundle's own last period. An add-on can now be cancelled at any time up to the
    moment its next period begins, effective at the end of the period it is in — so
    nothing ever has to be refunded. `defaultMinimumTermMonths` still configures a
    commitment for an operator who wants one, and it is still capped at the plan's
    end.

    On a monthly plan nothing changes and no control appears: a question with one
    answer is not a question.

### Patch Changes

- Updated dependencies [d492281]
- Updated dependencies [89eed2b]
- Updated dependencies [855f023]
- Updated dependencies [9b5ca2f]
    - @saasicat/core@1.0.0-rc.7
    - @saasicat/ui-vue@1.0.0-rc.7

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
- Updated dependencies [dbed2a9]
- Updated dependencies [b3f00dd]
    - @saasicat/core@1.0.0-rc.6
    - @saasicat/ui-vue@1.0.0-rc.6

## 1.0.0-rc.5

### Minor Changes

- 5eec494: The tenant components no longer need a UI framework

    `@saasicat/ui-vue-tenant` renders inside your application, so it stopped deciding
    what your application is built from. `quasar` is gone from its peer
    dependencies; the plan section, the plan-change wizard, the bundle store and the
    package snapshot are plain elements on the theme's CSS custom properties. If you
    installed Quasar only to embed a plan section, it can go — with
    `@quasar/vite-plugin` and the Sass setup beside it.

    Breaking for anyone who styled around the old markup or rendered the inner
    components directly: the `q-*` class names are gone, `TenantPlanCardHeader` takes
    `statusTone` instead of `statusColor`, and the feature matrix hands the
    registry's icon to a `#feature-icon` slot rather than drawing a Quasar icon name
    that needed Quasar's icon font. `docs/guides/upgrade-to-1.0.md` has the details.

    Two composables are new in `@saasicat/ui-vue`, both framework-free and both
    usable outside the tenant package: `useDialog` (focus trap, focus return,
    escape, `aria-modal`, `aria-labelledby`, scroll lock, settable teleport target)
    and `useSteps` (a linear wizard's position, its guard, and moving focus to the
    new step's heading). `bindSaThemeAttribute` joins them: it writes the one
    attribute the role tokens key off, so an app can follow the OS theme without
    installing Quasar for it.

### Patch Changes

- Updated dependencies [f9f19d0]
- Updated dependencies [5eec494]
    - @saasicat/ui-vue@1.0.0-rc.5
    - @saasicat/core@1.0.0-rc.5

## 1.0.0-rc.4

### Minor Changes

- ed230d3: Spacing, radii and tracking in the shipped components now read the design
  tokens instead of pixel literals — 1,165 declarations across both packages.

    **What moves.** Values that sat between two rungs snap to the nearer one, and
    ties round down: `gap: 6px` becomes `var(--sa-space-2)` (4px), `padding: 14px`
    becomes `var(--sa-space-4)` (12px), `border-radius: 6px` becomes
    `var(--sa-radius-control)` (7px). Nothing moves by more than 2px, and the visual
    suite confirms no page overflows at any breakpoint.

    **Why it matters to you.** These are the subpaths that ship source, so your
    build compiles them — and from here, overriding `--sa-space-*` or
    `--sa-radius-*` changes the whole surface at once rather than the one component
    that happened to read a token already. See
    [design tokens](https://github.com/uelker70/saasicat/blob/main/docs/reference/design-tokens.md).

    If you override individual component paddings in your own stylesheet, check
    them once: the value they sit next to may have shifted by a rung.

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
- Updated dependencies [ed230d3]
- Updated dependencies [ed230d3]
- Updated dependencies [ed230d3]
- Updated dependencies [ed230d3]
- Updated dependencies [ed230d3]
    - @saasicat/ui-vue@1.0.0-rc.4
    - @saasicat/core@1.0.0-rc.4

## 1.0.0-rc.3

### Patch Changes

- Updated dependencies [08d1f52]
- Updated dependencies [b1aa10e]
    - @saasicat/ui-vue@1.0.0-rc.3
    - @saasicat/core@1.0.0-rc.3

## 1.0.0-rc.2

### Patch Changes

- Updated dependencies [3ebc363]
    - @saasicat/ui-vue@1.0.0-rc.2
    - @saasicat/core@1.0.0-rc.2

## 1.0.0-rc.1

### Patch Changes

- Updated dependencies [8aced6f]
    - @saasicat/core@1.0.0-rc.1
    - @saasicat/ui-vue@1.0.0-rc.1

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
- Updated dependencies [9449492]
- Updated dependencies [9449492]
- Updated dependencies [9449492]
    - @saasicat/types@1.0.0-rc.0
    - @saasicat/ui-vue@1.0.0-rc.0
