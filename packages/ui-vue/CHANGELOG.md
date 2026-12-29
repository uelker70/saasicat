# @saasicat/ui-vue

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

- df331e6: The administration shows no raw values, and some of its messages are gone

    Promo codes, subscriptions, users and features are described in words where `PERCENT`, `ACTIVE` or
    JSON stood. The page of a promo code lists its settings and its statistics.

    **Every price stands in the currency of your settings.** The pages and forms for plans, add-ons and
    promo codes wrote "€", whatever currency `config/saas.yaml` names.

    **Look at the options you pass to `PromoCodeDetailPage`.** Without `editPlans` it lists the plans of
    a code by their keys, and `redemptionsColumns` of your own show the state of a redemption as you
    write it.

    **Breaking, if you word the administration yourself:**

    - Messages no page shows are gone from `SaMessages`, such as `common.apply` and `users.errorAction`,
      and some have a successor under another key.
    - New messages are required where you build a whole catalogue. A language you add with
      `additionalLocales` needs none of them.
    - An object of your own in place of `createSuperAdminI18n()` must have `messagesFor(locale)`.

    **Breaking, if you call `formatCurrency`:** the language and the currency are required, and it no longer
    assumes euro. `useInstallationCurrency()` is new and writes a price in the currency of your settings.

    **Breaking, if your promo codes carry fields of your own:** `PromoCodeDetailPage` printed them as JSON
    and leaves them out now. Show them in its slots `config` and `stats`.

    The upgrade guide lists every key, under "The texts of the administration are worded anew".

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

- df331e6: The dialogs and menus of the platform's pages wear the theme

    A dialog, a menu or a list that a page of the administration opens wears the theme, in light and in
    dark. The class the theme reaches them by, and one you name yourself in
    `quasarOptions.config.globalNodes.class`, only arrived at what your own pages open.

    Their text is set in the font of the page, `--sa-font-body`, those of your own pages included. It
    used to be the font of your `<body>`.

    Buttons and tabs show their label as it is written, in dialogs, on pages and in the header and the
    drawer of `AdminLayout`. Yours do as well, without `no-caps`; where you want capitals, write them.

    On the features page the state, the buttons and the badges of a row no longer lie on each other on a
    phone or a tablet, and a long key or name breaks inside its row.

- 637a405: Revoking a pilot or lifting a suspension says what becomes of the tenant's
  deletion

    A pilot is not deleted on its day after its subscription has ended, and neither
    is a suspended tenant. Once the operator revoked the one or lifted the other,
    the next run deleted the tenant for good and without another reminder, and the
    dialog did not say so. The dialogs on the pilots page, in the tenant list and on
    the tenant's page now name the day and what happens: the tenant is deleted on
    that day, the next run deletes it, or something else still holds the deletion,
    and what (`SC-ADM-071`). Where the deletion could not be read, they say so.

    The deletion is read where the manifest announces `deletions.read`, and nothing
    can be confirmed before it is. Without it, and for a subscription that runs, the
    dialogs are as they were. An application that does either in a dialog of its own
    can word it with `useDeletionHoldRelease` or `deletionHoldReleaseText`.

    The tenant's page reads the deletion it shows again once the tenant was
    suspended or reactivated.

- 9d294bb: An add-on is published at the price that is typed, and a refused entry stays in its form

    **Publishing an add-on could put the wrong price on sale.** The button published
    what was stored last. An operator who typed a new price and pressed "Publish
    version" without saving first published the old one, and a published version
    cannot be changed. The form is now stored first, and where that fails nothing is
    published. Look at the add-on versions you published from the administration:
    their prices are what new bookings pay.

    The dialog names the prices, the days, the offer and the last day the version
    before is sold, and shows what changed in features, quotas and prices, and which
    plans it can be booked with. A first version shows what it gives. With nothing
    typed the draft is read again first, so the dialog shows what somebody else
    stored meanwhile, or says that the draft was published or discarded.

    A version that costs more or takes something away could not be published from the
    administration at all, because the switch that confirms it was missing from the
    dialog. It is there.

    Amounts are typed and shown in the language of the interface, 12.345,67 or
    12,345.67, and are readable in full at every width. An entry that cannot be used
    is said at its field when you leave it, and saving or publishing brings you to
    the first one. A version needs a change note to be published. Creating an add-on
    says what is missing instead of offering a disabled button. Where only the first
    version was refused, a second attempt no longer tries to create the add-on
    again, and closing the form shows the add-on that exists. "Discard" stands only
    at a draft, since the server refuses it for a scheduled version.

    ENTER confirms the six digits of the second factor.

    The fields of the pricing page keep the focus while you type. Each is stored
    when you leave it, or with ENTER, and only if it changed. Two fields filled in
    quickly no longer create two entries. Switching the plan, the version or the
    language stores what is typed where it was typed: top features left open while
    switching were written to the other version. A refused entry, a top feature as
    well, stays in its field with the reason beside it, and is said once more when
    you go on to another plan or leave the page.

    In the dark theme the calendar button of a date field can be seen. The token
    `--sa-touch-target` holds the least size a finger hits a control at.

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

- df331e6: The line under the name says "Administration"

    Where your application names nothing of its own, the sign-in page and the menu say "Administration"
    under its name, in the language of the page. They said "SuperAdmin" in every language.

    **Do this:** where your `config/saas.yaml` says `label: SuperAdmin`, delete the line. It was the
    example in the schema, and it stands before the new word on the sign-in page. A label of your own
    stays. See 'The sign-in page says "Administration" under the name' in `docs/guides/upgrade-to-1.0.md`.

- 9d294bb: The list of plans fits the window, and the plans page can be moved

    Reading the list of plans meant scrolling sideways on most screens. It is a
    table where there is room for one, a closer table where there is less, and one
    card per plan on a tablet and a phone, with every value under its name and
    buttons a finger can hit. A card leaves out the buttons that are disabled. A
    screen reader is told the name of each value at every width. The number of
    tenants stands with the plan, and list, matrix and review write it as the
    operator's language does.

    On a phone every page leaves more of the screen to its content: one margin
    around the page and one inside a section, in place of four that added up. The
    page controls below a list no longer run off the left edge there.

    The editor and the review of a plan version open below the address the plans
    page is mounted at. They led to `/admin/plans` even where an application had
    moved the page, so the wizard left the new address, or found no page where
    `/admin/plans` was not mounted. Mount `adminPages.PlansPage` at the new address;
    `standardAdminChildren()` adds the two steps there. The admin guide shows it,
    and what to list for any other component. Opened without a draft — a bookmark, a
    reload, the way back after a save — either step leads to the list of plans.

    An application that lists the plans page and its two steps in routes of its own
    no longer sees the list above the open step.

    The review of a version says why the server refused to save or publish it, where
    it stayed silent. A new version whose publishing was refused can be published
    from there again; the second attempt no longer tries to create it once more. The
    browser's way forward no longer opens a draft under another plan than its own.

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

- df331e6: The notice of a live installation and of a lock can be seen

    Two strips of `AdminLayout` stood hidden behind its header: the one that says this is live operation,
    and the one that says tenants are locked out (`SC-ADM-030`). They stand in the header now, which is
    taller while one is shown. The first no longer begins with "PRODUCTION"; its whole text is
    `shell.header.productionWarning`.

- ac4984f: The versions of a plan read in their columns

    On the page of a plan, the table of versions stood on top of itself: days and prices broke in the
    middle or ran into the next column, because hints and marks took the room of the last one. How a
    version stands is now said below its days: that it can still be edited, the day its sale ends, and
    that it was retired and how far the move has come. The last column holds buttons and nothing else.

    Every amount and every period of a version stands on one line. Where the table has less than 720px to
    itself, each version is a block of its own: its buttons beside its number, its days, its price and its
    note below. That is so on a phone, and also on most desktops, where the comparison and the open menu
    stand beside the versions: there the table begins at a window of about 1750px.

    In the timeline above the versions, the name of each version has room: the draft's was cut off in a
    window of up to 1360px.

    In the list of withdrawn features, a long reason takes several lines instead of pushing the columns
    after it out of sight. Beside the open menu every column fits from a window of 1440px on; in a
    narrower one the list still scrolls sideways.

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

- ceedf46: The administration labels every price the operator keeps as net: a plan version's price, an
  add-on's monthly and yearly price, and a promotion's fixed amount and intro price read "(netto)" in
  German and "(net)" in English. They always were net prices, and tax is added on the invoice; the
  fields now say so. An application that overrides these texts keeps its own wording.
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

## 1.0.0-rc.35

### Patch Changes

- Updated dependencies [df7afab]
- Updated dependencies [08866e5]
    - @saasicat/core@1.0.0-rc.35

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

## 1.0.0-rc.32

### Minor Changes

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

- Updated dependencies [19e3b1a]
- Updated dependencies [4649257]
- Updated dependencies [c91b7a1]
    - @saasicat/core@1.0.0-rc.32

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

- 0d81914: The German texts call the subscriber _Vertragspartner_ throughout

    Five refusal texts of `@saasicat/core` and the label of a feature withdrawal's
    reason in `@saasicat/ui-vue` still said _Abonnent_, beside _Vertragspartner_
    everywhere else. They now say _Vertragspartner_ as well, and a repository test
    holds every shipped source to the one word. An application that overrides one
    of those texts keeps its own wording.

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

- 5741bd5: `mountWithQuasar` renders every Quasar component and directive

    `@saasicat/ui-vue/testing/mount-with-quasar` registered 21 of Quasar's
    components and one directive, so a page tested with it that used another —
    `q-tabs`, `q-tooltip`, `q-drawer`, `q-td`, `v-ripple` — rendered an unknown
    element where the component belonged, and a test reading the page found
    nothing there and could pass. It now registers every component and directive
    the installed Quasar exports, as `@quasar/vite-plugin` resolves them in an
    application, and provides a `ResizeObserver` that reports nothing where the
    test environment has none, as jsdom does, since Quasar's layout and tabs
    observe their size from the moment they mount; it stays installed for the rest
    of the test file.

    A test of your own can turn red with this, and rightly: what a component that
    was not registered held — a tooltip's text, an inactive tab panel, a popup
    proxy's content — stood in the page as plain children and was found, and now
    the test sees what the application shows, which is nothing until it opens.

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

- d0892a6: The administration words a refusal in the language its interface is in

    A refusal the platform answers with a code reads in German or English, as the
    operator chose, with the values it carries — an invoice not yet archived is
    named in the operator's language, where the banner showed the server's English.
    The sentences are `@saasicat/core`'s catalogues, under
    `errors.codes` in the admin's messages, so a language an application adds can
    word them too. Where the code is not the platform's, or a value the sentence
    names did not come with the refusal, the server's message shows as before.
    `catalogueSentenceFor` in `@saasicat/core` is the step that decides it.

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
- Updated dependencies [f453f75]
- Updated dependencies [9c9f624]
- Updated dependencies [e183f06]
    - @saasicat/core@1.0.0-rc.27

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

- 794227a: `@saasicat/ui-vue` asks for Quasar `^2.32.2`, past GHSA-89vp-x45c-52cq, in which
  `openURL()` could be made to fail through DOM clobbering. Quasar 2.32 sets an
  icon's ligature name in a `span` of its own and lays a field's hint or error
  line out in the field's own height; neither moves anything on the admin's
  pages.
- a022e70: `@saasicat/ui-vue/quasar.css` imports `quasar/dist/quasar.css` instead of
  holding a copy taken when the package was built. Your bundler resolves it from
  the Quasar this package runs on, so the stylesheet always matches the
  JavaScript, whatever Quasar release your installer picks. The copy in
  `1.0.0-rc.25` held Quasar 2.24's stylesheet while a fresh install ran 2.35. The
  import you write is unchanged (ADR 0014).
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

- d4830b7: A promo code's days are read in the zone the application names

    `createSuperAdminApp({ promoCodes: { timeZone } })` names the zone a promo
    code's days are read in — the zone your server turns a picked day into an
    instant in. The list, the edit dialog and the detail page read the days in it,
    and a redemption's moment says its zone (`SC-PROMO-031`). Without it the days
    are read in UTC, as the edit dialog did already; the list, which read the
    browser's zone, reads UTC too. A code saved with something else changed sends
    neither day back, whatever zone the browser is in. A zone the browser cannot
    read stops `createSuperAdminApp` at start.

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

- 22eb81c: Show in the admin whether a version is on sale, by the rule a booking follows

    The admin answered "which version is on sale" four ways, none of them the
    platform's: plan detail and the matrix called a version live until a successor
    was published, the plan list ignored `supersededAt` and `endsAt`, the add-on
    pages dropped a last day at midnight, and the marketing page treated a version
    without a start as never valid. Every admin surface that shows where a plan or
    add-on version stands now asks `isVersionActiveAt` and says it the same way
    (`SC-PLAN-028`): a draft, on sale from a day, on sale (until its last day where
    one is known), or off sale since a day. "Live" reads "on sale" throughout, and
    "superseded" is no longer a state. Days are shown in the reader's language.

    - New in `@saasicat/ui-vue/client`: `versionSale`, `versionOnSale`,
      `versionOnSaleOrNext`, `describeVersionSale`, `formatDay` and
      `availableBundle`, and the catalogue group `common.versionSale`.
    - The plan pages offer an add-on beside the plans at its version on sale,
      otherwise its next one, and no longer offer one with neither — its empty list
      of plans read as every plan, so the matrix showed it as bookable everywhere.
    - `resolvePlans` takes `now` (a `Date`) instead of `today`, resolves `onSale`
      instead of `currentLive`, and `countPlans` answers `onSale` instead of
      `live`. `isCurrentlyValid`, `isFutureScheduled`, `isExpired` and
      `todayIsoDate` are removed.
    - Catalogue keys a consumer may have overridden:
        - `plans.list.statLive` is `statOnSale`; `chipLive`, `chipScheduled`,
          `chipDraft` and `validFrom` are gone; `chipNoLive` is `chipNothingOnSale`.
        - `plans.matrix.chipLiveVersion` and `chipDraftVersion` are one
          `chipVersion`; `chipNoLive` is `chipNothingOnSale`.
        - `plans.publishDialog.supersededNoteLead` and `supersededNoteTail` are one
          `predecessorNote`.
        - `marketing.admin.noLiveVersion` is `noVersion`; `live` is gone.
        - `bundles.status` keeps tooltips under `draft`, `scheduled`, `onSale` and
          `offSale`, and a label only for `retired`; `bundles.filter.live` and
          `superseded` are `onSale` and `offSale`; `bundles.kpis.totalSub` takes
          `{onSale}`; `bundles.statusBanner` is reduced to the sentence tails.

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

- 4eae16a: Ship the licences of the vendor files `@saasicat/ui-vue` copies

    The package copies Quasar's stylesheet (MIT) and the Material Icons font
    (Apache-2.0) into `dist/assets`, so it distributes them, and both licences ask
    for their terms to go with every copy. They now do, copied from the packages
    they come from (`SC-SEC-017`): `quasar.css.LICENSE.txt` beside the stylesheet,
    and beside the font both its own licence (`material-icons/LICENSE.txt`) and
    that of the package it ships in (`material-icons/PACKAGE-LICENSE.txt`).
    Nothing changes for an application that imports `@saasicat/ui-vue/quasar.css`
    or `icons.css`.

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

- Updated dependencies [82c5ab6]
- Updated dependencies [3663719]
- Updated dependencies [37899b2]
- Updated dependencies [123ea4d]
    - @saasicat/core@1.0.0-rc.22

## 1.0.0-rc.21

### Minor Changes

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

## 1.0.0-rc.20

### Patch Changes

- @saasicat/core@1.0.0-rc.20

## 1.0.0-rc.19

### Patch Changes

- Updated dependencies [99cbb89]
    - @saasicat/core@1.0.0-rc.19

## 1.0.0-rc.18

### Patch Changes

- @saasicat/core@1.0.0-rc.18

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

## 1.0.0-rc.16

### Patch Changes

- Updated dependencies [6009a93]
    - @saasicat/core@1.0.0-rc.16

## 1.0.0-rc.15

### Patch Changes

- Updated dependencies [b328b35]
    - @saasicat/core@1.0.0-rc.15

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

## 1.0.0-rc.13

### Patch Changes

- Updated dependencies [f582840]
    - @saasicat/core@1.0.0-rc.13

## 1.0.0-rc.12

### Patch Changes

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
    - @saasicat/core@1.0.0-rc.12

## 1.0.0-rc.11

### Patch Changes

- @saasicat/core@1.0.0-rc.11

## 1.0.0-rc.10

### Major Changes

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

### Minor Changes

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

### Patch Changes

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

- dbed2a9: Bundle actions sit with the object they act on

    The bundle detail panel edits two things — the bundle and the selected version —
    and it offered four action clusters in three places. The one that mattered: a
    full-width footer paired "publish this version" with "soft-delete bundle". One
    releases a draft; the other destroys the bundle and every version it has. They
    looked like peers, and the delete sat in the same corner as save, a button's
    height below it.

    Publish moves up into the version editor's own action bar, beside reset and
    save, which is where the version's work already happens. Soft-delete moves into
    the card header as an icon button with a tooltip, at the bundle's own row. The
    footer is gone, because nothing acts on both columns any more. Discard stays in
    the draft banner, where it reads as part of the draft's state.

    Two things follow from having two forms in one panel: the master-data save now
    says whether there is anything to save — a marker on the section and a disabled
    button when nothing changed — and its label already named its object, so the
    version's save now does too ("Save version").

    Both confirmations on this page went through `window.confirm`. They go through
    the platform's confirm port now, like every other destructive action in the
    admin, and say what will happen: "Soft-delete bundle "Export Pro"? All 2
    version(s) leave the administration."

    **If you override the bundle messages**, two keys changed shape.
    `bundles.page.confirmSoftDelete` took `{bundleKey}` and now takes `{label}` and
    `{versions}`; `confirmDiscardVersion` takes no placeholder and gained a title
    key beside it. Overriding a message with the old placeholder renders the
    placeholder. New keys: `page.confirmSoftDeleteTitle`,
    `page.confirmDiscardVersionTitle`, `editor.saveVersion`,
    `detail.unsavedChanges`.

- b3f00dd: The admin UI brings its own framework

    `@saasicat/ui-vue` ships its components built and carries `quasar` as its own
    dependency. You can remove `quasar`, `@quasar/vite-plugin` and `sass` from your
    admin app — you were installing them to compile an application you only mount.

    **Your imports do not change.** `@saasicat/ui-vue/pages/UsersPage.vue` still
    resolves: your typechecker reads the source, your bundler loads the build.

    What changes: the Quasar plugin leaves your Vite config, four stylesheet imports
    replace the two you had (`@saasicat/ui-vue/quasar.css`, `/icons.css`,
    `/theme.css`, `/style.css`), and your brand colour moves from `$primary` in a
    Sass file to `createSuperAdminApp({ brand: { color } })` — one value that writes
    `--q-primary`, which `--sa-color-accent` already reads.
    `docs/guides/upgrade-to-1.0.md` walks all four.

    **Delete `src/styles/theme.scss`.** The six other variables it carried are gone
    too, and only one of them was ever yours. `$secondary` and `$accent` were read
    by nothing. The four status colours are the platform's own roles, and the
    scaffolder asked you to restate them — which is how they drifted: `$warning`
    was `#f59e0b` against a `--sa-color-warning` that resolves to `#b45309`, so
    `color="warning"` painted 2.15:1 on white beside a role that paints 4.8:1. The
    platform now points Quasar's status slots at `--sa-color-*-solid` itself,
    through `var()`. If you had overridden one, override that role — the suffixed
    one. Each tone has two: `--sa-color-warning` is a foreground, measured against
    the page, and goes lighter in the dark theme; `--sa-color-warning-solid` is a
    fill with white text on it, measured against that white, and is the same value
    in both. Quasar's `color=` is always the second kind.

    Quasar's stylesheet is shipped but not bundled. It restyles `html`, `body` and
    typography — 76 computed properties across every element of a page that styles
    itself — so it stays an import you write rather than one hidden inside the
    bundle. You accept that today by importing it; bundling it would mean you could
    no longer decline.

    Measured on the example admin, freshly built: 1.80 MB of output, 11 page chunks,
    and the component styles in a single stylesheet rather than one per page. The
    total does not shrink, and that is the honest result — the Material Icons font
    is 0.37 MB of it either way. It used to come from the `@quasar/extras` you
    installed; now it comes from inside this package. The saving is three fewer
    packages in your lockfile and a build that no longer compiles Sass, not bytes.

### Patch Changes

- Updated dependencies [a56af36]
    - @saasicat/core@1.0.0-rc.6

## 1.0.0-rc.5

### Minor Changes

- f9f19d0: Every icon in the admin UI is now a `q-icon` with a Material Icons name. The 51
  hand-drawn `<svg>` glyphs are gone.

    **Why it matters to you.** The package drew its own icons in 17 files while
    asking Quasar for the same pictures in 112 other places, and it had never chosen
    between the two — both arrived together when the package was extracted, and
    nobody looked again. The result was drift a reader cannot see from one file: one
    checkmark existed in three different geometries, and at 11px in three different
    stroke widths, so the same tick did not look the same on two pages. Twenty-six of
    the 51 declared nothing about themselves to a screen reader — not on the glyph
    and not on a wrapper — where `q-icon` marks every one decorative. And none of the
    51 set `stroke-linecap`, which the geometry they were copied from is drawn for, so
    every one rendered with cut ends and sharp corners.

    **What changed for you.** The glyphs are Material's now, so they read a little
    heavier than the thin strokes they replace, most visibly at 10 and 11px. If you
    styled one by element — `.pd-timeline-hint svg` and its kin — target `.q-icon`
    instead. The lock on a blocked delete no longer carries its own `opacity: 0.4`
    on top of the disabled button's, which had it rendering at roughly 0.24 against
    the surface, below the 3:1 a graphical element needs.

    `@saasicat/ui-vue-tenant` is untouched. It renders inside your application and
    brings no UI framework (ADR 0010), so its four glyphs stay hand-drawn — and the
    guard that keeps Quasar out of it now also refuses the `@quasar/*` scope, which
    is how the shared icon geometry would have crept back in.

    `saasicat/no-restricted-components` refuses a raw `<svg>` in this package,
    including under `src/ui/` where the path escape had been covering one.

    **The plans page reports its successes through the notify port.** Its seven
    confirmations — plan created, draft saved, version published, plan deleted and
    their kin — went through a page-local toast component that reimplemented what
    `useSuperAdminNotify()` already does for every other page, down to its own
    `setTimeout` that nothing cleared on unmount. They now go through the port, so a
    `notify` you provide to `createSuperAdminApp()` receives them like the rest, and
    the `.sa-plans__toast` classes are gone. This surfaced because taking 510 lines
    of hand-drawn markup out of the package pushed that file to the top of the
    `<style>`-share ratchet without adding a single line of CSS — the file was the
    second-worst already, and the ratchet was pointing at something real.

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

- @saasicat/core@1.0.0-rc.5

## 1.0.0-rc.4

### Minor Changes

- ed230d3: Every form control and every action button in the admin UI is now a Quasar
  component: `q-input`, `q-select`, `q-checkbox`, `q-toggle`, `q-btn`.

    **Why it matters to you.** The package had eight independent `input`
    implementations and six `button` families — 784 lines of CSS reproducing what
    Quasar and the theme already give you. A field built that way misses the theme's
    corrections (dark-mode surface, focus ring, the fix for a field inside a
    teleported dialog) and every Quasar-level setting you make: an app that themed
    `$primary` or `q-field` reached the filter rows and missed the editors. Two
    inputs on one page reacted differently to the same setting, and nothing in the
    markup said which was which.

    **What changed for you.** If you styled these by selector — `.pc-input`,
    `.bve-btn`, `.bcp-btn`, `.pcd-btn`, `.sa-btn` and their kin — those classes are
    gone; style `q-input`/`q-btn`, or the design tokens, instead. Spacing shifts by
    a rung or two in places and the paginator's buttons are 4.5px taller, which is
    Quasar's hit area.

    Twenty-one native `<button>`s remain on purpose — segmented cards, chips with a
    colour mark, a bar in a chart, a disclosure trigger — and each says at the
    element why. `saasicat/no-hand-built-controls` refuses the rest.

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

- ed230d3: The marketing catalog's plan list is reordered by dragging, and every disclosure
  in the admin UI opens the way the others do.

    **Order is a gesture now, not a number.** The "Priority" column held a number
    field per row, and the list sorted by it — so moving a plan up meant working out
    which number would put it there, in a list that re-sorted under the cursor while
    you typed. A drag handle sits on the left of each row instead: drag it, or focus
    it and press ↑/↓, and the platform computes the priorities that produce that
    order. Existing values are kept and only reassigned, so the gaps an operator
    chose (100 / 50 / 10) survive; rows that keep their value are not written. Plans
    that start out tied at `0` are pulled apart on the first move, because equal
    priorities cannot carry an order. A plan with no live version has no handle: it
    cannot hold a marketing projection, so there is no priority to write.

    **The whole row opens the editor.** Clicking anywhere in a row that is not one of
    its fields opens the teaser and top-features editor; before, only a chevron at
    the far right did. The chevron is gone, and the plan cell is still the element a
    keyboard tabs to and a screen reader hears as the disclosure. A row's status —
    `live`, `hidden`, `Featured` — now sits beside the plan name rather than in a
    column of its own, which is where the bundle list already put it.

    **Accordions animate and have lost their chevron.** `AdminAccordion`'s body
    slides open and shut through `q-slide-transition` instead of appearing, so a list
    where several rows open no longer jumps; the badge deepens to report which row is
    open. This affects every surface built on it — discovery, bundles, promotions,
    the promo-code form, the setup wizard.

    New in the package: `useRowReorder` (from `@saasicat/ui-vue/vue`) for the pointer
    half of a drag, `reorderedPriorities` (from `@saasicat/ui-vue/client`) for the
    arithmetic, and a `.sa-sr-only` utility in the theme.

    **Every page now sits in the same frame.** Two pages drew their own: the
    discovery page set a 16px page padding and the marketing catalog a 24px one
    against the theme's 28px, so the heading and the content below it sat at three
    different distances from the sidebar depending on where you were. The dashboard
    had no `AdminBody` at all, so its cards ran 20px wider than every other page's.
    Both are the shared frame now, and a rule reads the theme's own `.sa-page`
    declarations to keep it that way. The bundles and discovery pages also added a
    16px gap on top of the hero's own margin, so those two put 36px between the
    heading and the content where every other page puts 20px — and the same 16px
    again between their sections. Gone; the rule covers that too.

    **The plan matrix reads like the plan list.** Its four KPIs sit in a card above
    the table, in the same rhythm as the list's, rather than bare on the page
    background. Two contrast defects that surfaced with it are fixed: the "not
    included" dash in the matrix rendered at 1.48:1, and the _Create plan_ card's
    title and subtitle at 2.0:1 and 2.5:1 on their own tint.

### Patch Changes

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

- ed230d3: `@saasicat/ui-vue/testing/mount-with-quasar` mounts a component with Quasar's
  components registered — the fixture the platform's own component tests use.

    `app.use(Quasar)` installs the plugin but registers nothing, so without it every
    `q-*` in the component under test stays an unresolved element and assertions
    pass or fail for reasons that have nothing to do with the component. Two
    packages in this repository had a byte-identical copy of it; a consumer testing
    a page they mounted needs the same one.

- Updated dependencies [ed230d3]
    - @saasicat/core@1.0.0-rc.4

## 1.0.0-rc.3

### Patch Changes

- 08d1f52: **"Weiter · Review" reaches the review again.** The plan editor navigated to `/admin/plans/review`
  while the standard route table registers `plans/version/review`, so step 2 → 3 of the plan wizard
  landed on the manifest catch-all in every consumer app. The editor pushes the registered path now,
  and a test reads every `router.push` target out of the plan pages and refuses one the route table
  does not know.
- b1aa10e: **`runAdminPagesSuite` finds the dashboard distributions again.** Phase 4 replaced the dashboard's
  hand-rolled distribution rows with `AdminSection`, and the shipped Playwright suite kept asking
  for the old `.sa-dashboard__row-head h2` — so every consumer with `expectedDistributionTitles`
  failed the dashboard test against 1.0 with "Distribution '…' missing" while the page rendered it.
  The selector is one exported constant now, and a component test asks the suite's question of the
  mounted page, so the two cannot drift apart unseen again.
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

- 9449492: **The UI package has one name for each thing again.** Its export map went from
  37 entries to 13, and the surface it hands out is now the one the architecture
  describes rather than the one that accumulated.

    **`./pages-standard/*` is gone.** It was a second spelling of `./pages/*` —
    same files, two names, and both consumer apps used both. Import from `./pages/`.

    **`./components/*` is gone.** What it published was everything that happened to
    sit in one directory: page skeleton primitives beside domain components beside
    page-private parts. The primitives are `./ui/*.vue` now — `AdminPage`,
    `AdminTable`, `AdminHero` and the rest, plus `FeatureGate` and
    `MfaPromptDialog`. The domain and page-private components are not published at
    all; they were never meant to be a public surface, and importing them tied your
    app to our internal structure.

    **Three files moved out of `./pages/`:** `AdminLayout.vue` is `./layouts/`,
    `SuperAdminLoginPage.vue` and `SuperAdminSetupWizard.vue` are `./auth/`.

    **Source subpaths end in `.vue` now** — `./pages/*.vue` rather than `./pages/*`.
    A subpath that hands out a directory hands out everything in it.

    **New: `./vue`.** The package is three layers — `client` (framework-free),
    `vue` (composables), `quasar` (bootstrap) — and until now only two of them had
    an entry. The main entry still works and is wider: it re-exports the `client`
    layer as well. `./vue` is the narrow door.

    ### Migrating

    ```bash
    npx @saasicat/cli@latest codemod v1-imports --dir=./src
    ```

    It rewrites every subpath that has a new home and reports the ones that no
    longer have one — for those, copy what you need into your own repository. Add
    `--dry-run` to see what it would do first.

    The rules come from the same table the platform's own move ran on, shipped with
    the CLI, so what your imports become cannot disagree with where the files went.
    Measured against the two apps we know: 2 imports in one, 42 in the other, and
    neither imports anything that became unreachable.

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

### Minor Changes

- 9449492: **Twelve admin primitives, and every hand-built copy of them is gone.**

    New in `@saasicat/ui-vue/ui/*.vue`:

    - `AdminBanner` — an inline notice, in one of four tones
    - `AdminErrorBanner` — the failure case of that. One prop, and it renders
      nothing when there is no error, so a page binds it unconditionally
    - `AdminEmptyState` — what a list shows when it has nothing to show
    - `AdminDialog` — the chrome under every dialog
    - `AdminFormDialog` — a dialog whose point is a write. Owns the submit
      lifecycle: disabled while pending, failure shown without closing
    - `AdminConfirmDialog` — a dialog that asks before something irreversible
    - `AdminToolbar` — the action row above a table that is not the hero
    - `AdminRowActions` — the per-row controls in a table's `row-actions` slot
    - `AdminField` / `AdminFieldGrid` — a labelled control, and the grid it sits in
    - `AdminStatusPill` — a status, as a word plus a tone

    `AdminStatusPill` is promoted out of a private directory where one page used
    it while nine other places rendered their own status display. Its `PillTone`
    type is exported from `@saasicat/ui-vue/vue`, along with `PROMO_STATUS_TONE` —
    the one status vocabulary shared across pages.

    **What this replaces.** Nineteen hand-written banners in six different colour
    recipes, nineteen raw `<q-dialog>` sites in seventeen files, five word-for-word
    copies of the same `errMsg()` helper, and the four pages that reached for
    `useQuasar()` because the confirm port had no consumer. All four numbers are now
    zero. Two dialogs keep their own submit handler on purpose: they route a failure
    to the MFA prompt or to themselves depending on the response reason, and a
    component that owns the error cannot make that split.

    **One behaviour fix rides along.** A fully redeemed promo code rendered red —
    both copies of the page's status-to-colour function fell through to `negative`
    for `EXHAUSTED`. The campaign that worked best looked like a defect. It is now
    muted.

    **Breaking: the default UI locale is English.** `DEFAULT_SA_LOCALE` was `'de'`
    and is now `'en'`. It is also the fallback for `Intl`, so an app that names no
    locale now formats dates and currency the English way as well. German remains a
    complete, first-class catalog — an app that wants it passes
    `createSuperAdminApp({ i18n: { locale: 'de' } })`, and a missing English
    translation is still a compile error.

    **Also fixed:** dialogs teleport out of the page, so the package's page-wide
    `box-sizing: border-box` never reached them. Hand-built modals each carried
    their own reset; the shared dialog chrome now carries it once.

    ***

    **Two standard pages read their data themselves.** `PromoCodesPage` and
    `AuditPage` no longer take loader or submit props — they ask the platform's
    resource registry by name. `PromoCodesPage` drops `loadPromos`, `submitCreate`,
    `submitEdit` and `submitDelete`; `AuditPage` drops `loadAudit`. An app that
    rendered either with the standard wiring can delete that wiring; an app that
    needs one call diverted passes `:resources` instead of re-supplying all of them.

    **`useResource(key, override?)`** takes a per-page override now, layered over the
    app-wide one rather than replacing it — platform, then app, then instance. An app
    that wraps an operation app-wide keeps that wrapper when a single page is pointed
    somewhere else.

    **Fixed: the audit resource sent parameters the endpoint ignores.**
    `auditResource.list` spoke `AuditQuery` (`actorTag`, `from`, `to`, paginated) at
    `GET /admin/audit`, which accepts `actor`, `action`, `entity`, `since`, `limit`
    and answers with a bare array. `AuditQuery` belongs to `AuditQueryPort`, one
    layer below HTTP — the adapter translates. Filtering the audit list by actor
    would have returned an unfiltered list that looked filtered. Nothing consumed the
    descriptor yet, so no released version shipped the wrong request; it is corrected
    before the page reaches it.

    Two consequences for anyone who did use it: `AuditListFilter` is now
    `AdminAuditListFilter`, and `useResourceList('audit')` no longer compiles —
    the operation returns an array, not a page, so `audit` is not a list resource.
    Call `useResource('audit').list(filter)`.

    **`PromoRow` lost its `[extra: string]: unknown`.** It was there so rows arriving
    through a `loadPromos` prop could carry anything an app returned. The resource
    decides the shape now, and the index signature was what kept a typo from being
    distinguishable from a field the server had started sending.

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

- f9c322d: Keep the shipped source compiling under ES2021

    Four of this package's export subpaths hand out `.vue` and `.ts` straight from
    `src/` rather than from a build — `pages/*`, `pages-standard/*`, `pages-tenant/*`
    and `components/*`. (Four more serve stylesheets: three from `src/ui/theme/`,
    which carries no TypeScript, and `sa-theme.css` from `src/pages-standard/`.)
    That is deliberate: a consumer needs the source for
    Quasar and Sass theming. The consequence is easy to miss, and 0.26.0 missed it:
    **your** `tsconfig` compiles those files, not ours. Ours says `lib: ES2023`.

    `AdminError`, new in 0.26.0, used `new Error(message, { cause })` — an ES2022
    constructor overload. Any app importing one of those subpaths with a `lib` below
    ES2022 got `error TS2554: Expected 0-1 arguments, but got 2` in a file it never
    wrote. Measured on a real consumer targeting ES2021: clean on 0.23.0, one error
    on 0.26.0.

    Two older spots had the same defect without anyone reaching them yet:
    `Object.hasOwn` in `nav-builder.ts`, and another `{ cause }` in
    `SuperAdminSetupWizard.vue`. All three are fixed. `attachCause()` in
    `src/client/attach-cause.ts` sets the property afterwards, which reads
    identically to anything inspecting `error.cause` and needs nothing above ES5.

    `AdminError` also declares `cause` now. It was only ever set at runtime, and
    `Error.cause` is itself ES2022 — so on the floor this release declares, an app
    could hand a cause in through `AdminErrorInit` and never read it back out.

    **The floor is now stated and checked.** It is **ES2021** (`lib: ES2021, DOM`),
    and `test:shipped-source` compiles the whole closure reachable from the
    source-shipping subpaths at that level in CI. It is set the way a Vite consumer
    sets it rather than to a bare language level — `isolatedModules`,
    `useDefineForClassFields` and `strictPropertyInitialization`, the last two of
    which this package's own config would otherwise leave milder than its subject.

    The directory list comes from the export map rather than from a hand-written
    list, so a new source subpath is covered the day it is added; a subpath whose
    shape the derivation cannot express fails the check instead of being skipped.

    One thing the check does not pin is the compiler version: `satisfies` in the
    shipped source needs TypeScript 4.9 or newer whatever `lib` says. **TypeScript
    5.0 or newer** is the supported minimum, stated in `CONTRIBUTING.md` — as prose,
    because verifying it would mean installing old compilers.

    Raising the floor is a breaking change for consumers below it and will be
    announced as one.

    Nothing else changes: `dist/` is built at the repo's own level as before, and
    this only constrains code that consumers compile themselves.
    - @saasicat/types@0.26.1

## 0.26.0

### Minor Changes

- b81519c: Add the theme switcher to the shell chrome. Light, dark and system were already
  implemented — `useSaTheme` has had all three states, a live `prefers-color-scheme`
  subscription and persistence for several releases — but no shipped user interface
  read them. The scheme was therefore whatever the app configured or the operating
  system reported, and unless your app carried its own toggle the operator had no
  way to choose.

    `ThemeSwitcher` now sits next to `LocaleSwitcher` in the `AdminLayout` header, on
    the login card and on the first-run setup card. It behaves like its sibling:
    `theme: { switcher: false }` removes it, a readonly `scheme` ref removes it on its
    own, and it can be imported into your own chrome from
    `@saasicat/ui-vue/components/ThemeSwitcher.vue`.

    Four related changes:

    - `theme.storageKeyPrefix` separates the persisted pick, mirroring
      `i18n.storageKeyPrefix`. Without it two admin apps on one origin share
      `saasicat.theme.scheme` and inherit each other's choice — reachable for the
      first time now that the pick can be made from the interface. The key itself is
      unchanged.
    - The Quasar bridge now tells its own writes apart from your app's. It reads
      `Dark.mode` rather than `Dark.isActive`, so `$q.dark.set('auto')` arrives as
      `'system'` instead of as whatever the machine reported at that instant; and it
      decides whether to adopt a write by whether the bridge caused it, not by
      whether the colour on screen changed. A hard `$q.dark.set(true)`/`set(false)`
      that moves `Dark.mode` — away from `'auto'`, for instance — therefore replaces
      the pick with the scheme it names even when the colour on screen does not
      change; previously such a write was mistaken for the bridge's own echo and
      dropped, and the theme then walked away from the selection at the next change
      of the operating system. The one write the bridge still cannot see is a `set()`
      that repeats the mode Quasar already holds: nothing changes for it to read, so
      set `theme.scheme` for that case.
    - The brand mark on the login and setup cards keeps its size. Adding a second
      switcher made those rows wider than the card, and a flex row takes the
      shortfall from every item that can give — the 44px mark included. Measured, it
      came out as little as 33.56px at 1440 on the setup card, and disappeared from
      the login card entirely at 320. The mark is now pinned (`flex: none`) and the
      brand text is allowed to shrink (`min-width: 0`), so the shortfall lands there
      and the text wraps. The setup card's heading block gained a class,
      `.sa-setup-headings`, so it can carry that rule.
    - The `AdminLayout` header stays inside narrow viewports. Its toolbar does not
      wrap, and the second switcher pushed the row past the edge: measured on the
      example app, the row's right edge moved from 319.4px to 382px, putting the
      sign-out button outside a 320px and a 360px viewport; a header that also
      carries a user name and an email was outside from 320px through 600px.
      Nothing scrolled to bring it back — the header is `position: fixed`, which is
      excluded from the page's scrollable overflow, so the button was simply not
      there. Below `sm` (600px) both switchers now render as icons without their
      labels, and the role badge and the user's name and email are hidden: the badge
      repeats a word the subtitle beneath the title already carries, and the name
      cost the title itself, which measured 24px — one letter — at 360. The avatar
      and the sign-out button stay, so nothing you can press is removed. From `sm`
      up the name and email are shown and truncate with an ellipsis rather than
      pushing the sign-out button along. Every control in the header now stays
      inside the viewport from 320px up; if you override `.sa-admin-badge`,
      `.sa-admin-user`, `.sa-admin-user__name` or either switcher's class, check
      them against those widths.

- b4703b7: Give the admin one error type instead of five copies of a guess

    `@saasicat/ui-vue` describes its HTTP seam as a bare function type — `HttpClient`
    is `(url, init) => Promise<HttpResponse>` and nothing more. An error can
    therefore arrive in whatever shape the consumer's client produces. Five pages
    each answered that with the same nine lines:

    ```ts
    type AxiosShape = { response?: { data?: { message?: string } } };
    (err as AxiosShape)?.response?.data?.message ??
        (err as Error)?.message ??
        msg.value.errorAction;
    ```

    That reads one shape: an axios rejection. Pass a `fetch`-based client — which
    the package's own `defaultHttpClient()` is — and the first branch never matches.
    It is not that the wording is wrong; it is that a consumer on the documented
    default contract sees the platform's generic fallback for every failure, and no
    test noticed because every fixture threw an axios-shaped object.

    `AdminError` is now the one shape, and `toAdminError()` is the one conversion
    into it. It recognises an axios rejection, any of the package's own `*ApiError`
    classes (they all carry `status`, most carry `body`), a bare `Error`, a thrown
    string, and a thrown nothing.

    **The two ideas the old helper conflated now have separate names.** `message` is
    the diagnostic — `GET /api/v1/admin/plans → HTTP 403 (PLAN_LOCKED)`, shaped like
    the one `admin-resource-client.ts` already writes, so logs read the same whichever
    layer threw. `detail` is what the failing side actually said, and it is
    `undefined` when it said nothing. Only `detail` is a candidate for showing a
    user; `adminErrorMessage(err, msgs)` is the single place that decides between it
    and a translated fallback, and it never leaks a diagnostic into the UI.

    A NestJS `ValidationPipe` rejection carries `message: string[]` — one entry per
    failed constraint. Nothing in the repository handled that: the grep for
    `Array.isArray(message)`, `message.join` and `message[0]` returned zero across
    `packages/` and `examples/`, so a malformed request rendered as a comma soup or
    fell through to the generic fallback. It is now joined deliberately, in
    `readErrorDetail()` — exported rather than private because both paths that
    build an `AdminError` have to give the same answer. They did not on the first
    attempt: the JSON helper read the body a second, narrower way and accepted only
    a string, so a validation rejection arriving through `getJson`/`postJson` lost
    its constraints and showed the generic fallback anyway. Review found it; a test
    now holds it.

    New i18n namespace `errors`, eleven keys, one per branch `adminErrorMessage` can
    take — `network`, `emptyResponse`, `unexpected`, `unauthorized`, `forbidden`,
    `notFound`, `conflict`, `validation`, `rateLimited`, `server`, and a `{status}`
    template for everything else. Nothing here restates a key `common` already owns:
    those name an action ("Failed to load"), these name a cause. German and English
    ship together, and `defineMessages` makes a missing English key a compile error.

    **Three of those keys describe the same absent status and must not be swapped.**
    A request that never left says `network` — check the connection. One the server
    accepted and answered without the body it owed says `emptyResponse` — check
    whether the change was applied, because it may well have been. A failure nobody
    knows anything about says `unexpected`. None of them has an HTTP status to
    reason from, so no number can tell them apart, and each is reached only because
    the seam that knew declared it:

    - the client that could not send the request calls `markTransportFailure()` —
      `defaultHttpClient` does it for every `fetch` rejection, and the JSON helpers
      do it for a client that reports the same by RESOLVING with `status: 0`;
    - the mutation that needed a body and did not get one wraps its sentinel in
      `markEmptyResponse()`.

    `toAdminError` reads both back through `isTransportFailure()` and
    `isEmptyResponse()`, and everything else with no status falls to `unexpected`.
    All four functions are exported, because a consumer whose own client can produce
    those cases needs the same vocabulary.

    Every one of those facts was a guess first, and each guess was wrong in a way
    its shape could not reveal:

    - **"one of ours, and `status: 0`" for an empty response.** That is a fact about
      the class, and one class hosts both kinds of throw site: `BootLoader`,
      `ManifestLoader` and `useDiscovery` raise their branded errors with whatever
      status the consumer's client reported, so a client that resolves a transport
      failure as `status: 0` — which XHR and axios do, and which the `HttpClient`
      contract permits — turned a failed read-only GET into "check whether the
      change was applied".
    - **`if (!data)` for an empty response, in all 24 mutation sentinels.** The
      helpers under them only threw at `status >= 400`, so a status-0 resolve fell
      through and `null` meant two things at once. `usePlans().create()` answered
      "the change may have been applied" for a POST that never left the machine.
      The helpers now rule that out before they read a body: `requireServerAnswer()`
      is exported for a consumer writing its own.
    - **`err instanceof TypeError` for a transport failure.** `TypeError` is also
      every ordinary null dereference, so a bug in page code was reported as a
      connection problem — `rows.map` on a `null` sent the operator after their
      router. An unrecognised `TypeError` now keeps its engine text on `message`,
      where a log reads it, and the operator is told `unexpected` rather than shown
      a stack-trace line.

    A consumer's own status-0 error is unaffected throughout: it never carried a
    brand, and its own message still outranks anything the platform would say.

    **`HttpJsonError` is now `AdminError`** — the same class object, not a subclass,
    so an existing `instanceof HttpJsonError` check keeps working and now also
    matches errors raised elsewhere in the package. Construction changed:
    `AdminError` takes one options object where `HttpJsonError` took
    `(status, code)`. Nothing in this repository or in the two sibling consumer apps
    constructs it — a response error is thrown at an app, not by one. For a
    TypeScript caller the change is a compile error; for a JavaScript one it is
    silent, producing an error with `status: 0` and no `code`. That asymmetry is the
    reason to say it here rather than to keep a compatibility constructor for a
    caller no search could find.

    **`ManifestLoader` repairs a broken ETag cache instead of reporting it.** Its two
    storage keys can come apart — a quota eviction, another tab clearing one of them
    — and the conditional request built from the surviving ETag then earns a 304 for
    a body that is gone. That used to throw `ManifestLoadError(304, '… call
clearCache() and reload')`: an instruction addressed to whoever was looking at
    the admin screen, who has neither a console nor a loader handle. The loader now
    drops the pair and repeats the request once without `If-None-Match`, which is
    the same recovery, performed where it is possible. A 304 to a request that
    carried no `If-None-Match` is a server fault and is still reported — with a
    message that says that, and no retry loop.

    Separating the two ideas above made the old behaviour visible: the instruction
    was reaching users only because it was mistaken for something the failing side
    had said, and it would have been shown in English to a German operator. Neither
    half was right, so neither was kept.

    **The diagnostics are English again, and five catalog keys are gone with
    them.** `useDiscovery`, `useCatalogEntries`, `usePromotions` and
    `useMarketingProjections` built the `message` of their branded errors through
    the i18n layer, which made it a translated sentence — German by default — while
    the brand on the class states the opposite: that this text is a diagnostic for
    the log. Both halves were wrong, and one was visible: `DiscoveryPage` renders
    that message, so a 500 reached the screen as the platform's internal wording
    rather than as the catalog's.

    The five keys that produced it are removed, because nothing reaches them any
    more and a key that silently does nothing is worse than one that is gone:
    `discovery.errorDiscoveryHttp`, `discovery.errorRescanHttp`,
    `discovery.errorCatalogHttp`, `promos.apiErrorHttpStatus` and
    `marketing.errors.projectionsApi`. An app that overrode one of them gets a
    compile error from `SaMessagesOverrides` and should drop the override: the
    sentence its users see now comes from the `errors` namespace, which is
    overridable in one place for every seam.

    **Two standard pages stop rendering `error.message`.** `DiscoveryPage` and
    `MarketingCatalogPage` put the caught error's own text in their banner; with
    diagnostics no longer translated that would have shown an English internal line
    to a German operator. Both now call `adminErrorMessage()`, which is what the
    type exists for — what the failing side said when there is such a text, the
    catalog's sentence when there is not. The remaining page-level copies belong to
    the page migration and are untouched.

    ***

    Found while building it, and the reason `isAdminError()` exists rather than a
    plain `instanceof`: **esbuild code-splits ESM but not CJS**, so `dist/index.cjs`
    and `dist/client/index.cjs` each carry their own copy of the class. Verified,
    not assumed:

    ```text
    CJS same class object:            false
    CJS instanceof across entries:    false
    ```

    An app that reaches the package through both entries holds two `AdminError`s.
    Without a brand, `toAdminError` would treat one copy's error as an unknown
    thrown value and re-wrap it — dropping the `status`, `code` and `body` it was
    carrying, which is the failure the type exists to prevent. The brand is a
    `Symbol.for` key, so every copy resolves the same symbol through the process-wide
    registry. Counter-checked by swapping it for a plain `Symbol()`: the
    cross-copy recognition test fails and the "two separate classes" test still
    passes, which is the discrimination that makes the test worth having.

    The same argument holds for the three declarations, which is why they are
    `Symbol.for` keys too: a consumer's HTTP client usually comes from `./client`
    while the page that renders the error reaches `toAdminError` through `.`, so a
    brand that did not resolve across copies would drop the fact and take the
    wording with it.

    The five page-level `errMsg()` copies are not removed here — they belong to the
    page migration. The two banners named above are changed because leaving them
    alone would have been the regression, not because the migration started.

- 17e5247: Let the shell hold the endpoint, and let an app change one call without taking
  over all of them

    `SuperAdminEndpoints` gains `projectKey`. It is app-wide and constant, which is
    why it belongs there: today every page takes it as a prop and every consumer
    passes the same value again per route, with nothing keeping the copies in step.
    Optional, defaulting to `''`, so an app that administers no catalogue need not
    name one.

    `createResourceRegistry` binds the platform's endpoint definitions to one
    `(http, context)` and hands a page the operations already knowing where they
    go. `useResource('plans')` is the whole of what a standard page needs to reach
    its data, and it is typed against the roster: `useResource('plans').update(id,
data)` carries the argument types the descriptor declares, and an unknown key is
    a compile error. The first attempt got that exactly backwards — the key
    parameter erased the operations to a constraint whose `never[]` arguments made
    every call with an argument a type error, while any misspelled resource name was
    accepted. Review caught it; both directions are now checked.

    The bootstrap installs the registry **only when the app names its client**. It
    otherwise has a `defaultHttpClient()` fallback for its own `SUPER_ADMIN_HTTP_KEY`,
    and handing that to the registry would have defeated the guarantee below from
    the inside: existing pages would keep working through their own `getAuthToken`
    options while anything reaching for `useResource()` collected 401s. Without a
    client the registry is simply absent, and `useResource` says which of the two
    reasons applies.

    **`http` is required, with no fallback.** A registry that quietly reached for
    `fetch` when nobody passed a client would send every request without the app's
    `Authorization` header, and that failure is silent: the call 401s, one card
    renders an em dash, and nothing is logged. Three such call sites existed in this
    package and had to be found by reading. The error names the two clients the
    package ships, so the fix is in the message.

    **An override wraps rather than replaces**, and that is the property a
    prop-based page cannot offer. A page that takes its behaviour as twenty-four
    function props takes all of it or none: an app needing one call diverted must
    supply the other twenty-three itself. Here it names the one:

    ```ts
    createSuperAdminApp({
        resourceOverrides: {
            planVersions: {
                ops: {
                    publish: async (next, id, options) => {
                        await recordApproval(id);
                        return next(id, { ...options, forceRegressive: false });
                    },
                },
            },
        },
    });
    ```

    Everything else keeps the platform's implementation. A resource can also be
    pointed at another path (`context: { apiBase: '/api/legacy/admin' }`) or sent
    through a different client, each on its own.

    Overriding an operation that does not exist fails at boot with the list of the
    ones that do — a typo in an override is otherwise a call that silently keeps
    the platform behaviour until someone notices the approval was never recorded.

    Also collapsed here: two copies of the endpoint-defaulting logic, in the
    bootstrap and in `createPlatformLoaders`. The compiler found them, because
    `projectKey` was added to one and not the other — which is exactly what a
    second copy of a default is for.

    Nothing is removed. Pages keep their `projectKey` prop and their endpoint
    options; this adds the place those will move to.

- 17e5247: Give a page one way to hold an async call, and one way to ask before it acts

    Two composables and a port, all additive. No page changes behaviour in this
    release; they are what the page migration will be built on.

    **`useAsyncAction`** holds the shape the pages write out by hand roughly twenty
    times: a flag set true before a call and false in `finally`, an error ref
    cleared before and written in `catch`, and a toast on one or both outcomes.
    Written out each time, the parts drift — some clear the error first and some do
    not, some toast a failure and some only render it, and each one re-derives its
    message from a raw `unknown`.

    `run` does **not** re-throw. A wrapper that recorded the failure and threw it
    again would leave every call site with the `try`/`catch` this exists to remove,
    so the outcome is in the return value: `{ ok: true, value }` or
    `{ ok: false, error }`. That is a deliberate departure from the sketch this was
    planned against, which had it returning `Promise<T>`.

    The first attempt returned `T | undefined`, and review caught that it cannot
    answer for the actions this package has most of. `softDelete`, `discardDraft`
    and `remove` resolve `Promise<void>`, so a successful call already produces
    `undefined` and "undefined means it failed" was a signal that did not exist
    there. Worse, TypeScript narrows the success branch of `void | undefined` to
    `never` — the wrong call site compiles, lints clean, and silently never runs
    its follow-up.

    The success continuation runs **before** the success toast, and `pending` is
    counted rather than set. Both came out of review: announcing success first meant
    a continuation that failed produced "Saved" and then "reload failed" in that
    order, and a second `run` before the first settled let the first one's `finally`
    clear `pending` — releasing a button that was disabled precisely to stop the
    second submit.

    It carries an `errorMessage` hook, and that is not decoration. Five call sites
    map a status and an error code to a specific sentence — a 422 carrying
    `STRICT_MODE_VIOLATIONS` reads out the violations, a 401 says the session
    expired. `AdminError` carries `status`, `code` and `body`, so that mapping is a
    pure function of the error, and the hook is where it attaches. Without it those
    five sites could not move.

    **`useAsyncData`** is the read counterpart. On failure it puts `data` back to
    `initial` rather than leaving what was there — which is what `useApiList`
    already does, and the safer of the two: stale rows under an error message read
    as current data, and nothing on the page says which reload they came from.

    Loads are numbered, so a request a filter change abandoned cannot write over the
    one that replaced it. Review found that gap: the older result won when it
    resolved last, its `finally` cleared `pending` while the newer request was still
    running, and — worst of the three — its `catch` reset `data` to `initial` and
    raised an error for a filter the operator had already left.

    **`UiConfirm`** is the seam a page asks through before doing something it cannot
    undo, alongside the notify port it mirrors. `createSuperAdminApp({ confirm })`
    replaces it; the default is Quasar's `Dialog`.

    It resolves `{ ok, value? }` rather than a boolean, and that shape came from
    counting the calls rather than from taste. Four pages reach for `useQuasar()`
    today, and between them they raise **seven** dialogs, not four. Only three are
    plain yes/no questions. Two more ask for an audit reason the backend requires
    before it will reset a password or deactivate a user, and one asks for the date
    a pilot is extended to. A port returning a boolean would have covered three of
    seven and left the other four on a direct Quasar call — which is the thing the
    port exists to remove. The wider shape matches the confirm provider
    `useTenantActionFlow` already defines, so this is one idea in the codebase
    rather than two.

    One dialog is deliberately not modelled: `UsersPage` shows a generated one-time
    password behind a single acknowledge button. It asks nothing, and giving it a
    cancel button would let an operator dismiss a password that cannot be retrieved
    again.

    The Quasar default is safe as a fallback only because it still asks. An
    implementation that resolved `{ ok: true }` outright would silently approve
    every delete, revoke and deactivation — so there is no such default, and the
    type says so.

    ***

    The package README documented the opposite of this in the section next to the
    notify port — _"Confirm dialogs inside the reference pages intentionally keep
    using Quasar's `Dialog` — the pages are the Quasar layer."_ That decision is
    reversed here, and the sentence is replaced rather than left to contradict the
    code beside it.

- 17e5247: Define an admin endpoint once — starting with the plan catalogue

    A resource is a named set of operations over `(http, ctx, ...args)`:
    framework-free, so `node --test` can drive it against `dist/` like the rest of
    the client layer. `defineResource` declares one, `bindResource` supplies
    `(http, ctx)` and hands back the callable operations.

    It exists because the same URL is currently assembled in several places.
    `catalog/plans/:planId/versions` is built by `usePlanVersions` and again by
    `useLivePlanVersions`; the JSON request/response dance around it — a `204`
    means empty, a 2xx body may not parse, `>= 400` throws with the parsed body
    attached — is written out **four** times in this package, twice byte-identically
    inside one file. That is one decision, so it is written once.

    Landing with it: `plansResource` and `planVersionsResource`, twelve operations.
    The two path stems are the server's asymmetry, not a tidiness problem — reading
    and creating versions goes through the plan, every mutation of an existing
    version addresses the version directly — and they are preserved rather than
    normalised.

    **Partial on purpose.** The roster covers the whole admin surface eventually,
    and the descriptors land family by family as the composables that own those
    endpoints are rebuilt on them. A descriptor nothing calls has nothing keeping it
    honest.

    The behaviour is deliberately identical, including two things that look like
    defects and are not fixed here: path parameters are interpolated without
    encoding, and a project key is appended to some operations and not others. Both
    are what the composables do today. Changing either would send a different
    request than the one that goes out now, which is a behaviour change and belongs
    in a change that says so.

    ***

    Found while writing it, and worth more than the descriptors: **`usePlans` and
    `usePlanVersions` had no test at all**, and they own twelve endpoints. Two
    suites now cover them.

    One drives the composable and the descriptor with the same arguments and
    compares what each puts on the wire, rather than asserting a hand-written list
    of URLs twice. It failed on the first run: `terminateVersion(versionId, endsAt)`
    takes the date as a string and wraps it as `{ endsAt }`, while the descriptor
    had been written to pass its argument through. A hand-written assertion would
    have enshrined the mistake instead of catching it.

    The other pins what each operation does with the answer — create appends,
    update replaces in place, a rejected delete leaves the row where it was, and
    `loadTenantCounts` swallows its failure on purpose without touching the page's
    error state. That half is what a rebuild could quietly change, and it is now
    held.

    Line coverage 79.53 → 82.68, functions 80.47 → 82.86. Branch measured 0.29pp
    lower; the baseline keeps its previous, stricter value rather than recording
    the looser one.

- ec0d10e: Add `useResourceList`, the typed way to page through a platform list, plus the
  first two list descriptors — `tenants` and `audit` — for it to run on.

    A list built on `useApiList` needs an endpoint per call site, which is why every
    page that renders one carries an `endpoint` prop and every consumer app spells
    `/api/v1/admin/tenants` again. `useResourceList('tenants')` asks the resource
    registry instead, which already knows the API base, the project and the locale,
    and the row type comes from the operation rather than from a type argument the
    caller asserts:

    ```ts
    const list = useResourceList('tenants', { filter, pageSize: 25 });
    // list.items is Ref<TenantDto[]> — no endpoint, no generic, no glue.
    ```

    It returns `items`, `total`, `page`, `pageSize`, `pending`, `error`, `reload`,
    `goToPage` and `setPageSize`. `error` is an `AdminError`, so a page can branch on
    `status` and `code`, and the state around the load is `useAsyncData`'s — including
    its generation guard, so two quick filter changes can no longer let the older
    answer land last, which is what happens on `useApiList` today.

    Three details worth knowing before you migrate a page:

    - **`pageSize` is an option.** A page that had a page size to apply called
      `setPageSize()` in setup — and that loads, while the first load was already
      queued, so the list fetched the same rows twice on every mount. Passing the
      size removes the second request.
    - **`page` and `pageSize` are not filter keys.** `TenantListFilter` and
      `AuditQuery` still declare them, and because a filter is serialised after the
      pagination, such a key wins on the wire while `page.value` keeps the number
      `goToPage()` set — the list then reports a page it is not showing.
      `useResourceList` refuses that filter and says so; the descriptors' filter
      types leave the two keys out.
    - **`total` is what the endpoint reports**, and falls back to the rows in hand
      when it reports nothing. Several admin controllers answer with a bare array,
      including `GET /admin/tenants`, so a paginator bound to it is showing "rows
      received" for those.

    `useApiList` is unchanged as the untyped escape hatch for an app's own endpoints,
    and `useTenants` and `useAuditEntries` keep their signatures. What both now share
    is one implementation of the query string, the page bounds and how an answer is
    read — `createAdminResourceClient` had a third copy of the "omit empty values"
    rule, and three copies of one decision is three chances for one of them to start
    sending `status=null`. `ApiListResponse` is now an alias of `ResourceListPage`
    and marked deprecated; it is the same shape, so nothing that imports it breaks.

    One edge of `useApiList` did change with that consolidation: an envelope whose
    `items` is not an array — `{ items: "three" }` — now yields an empty list
    instead of being passed to the table as rows. Everything else it sends and
    records is unchanged, and the descriptors are held to that by a test that drives
    both sides and compares what reaches the client.

- 01f963e: Ship the HTTP adapter every app was writing by hand

    `@saasicat/ui-vue` declares an `HttpClient` contract and shipped exactly one
    implementation of it: `defaultHttpClient()`, a bare `fetch` passthrough with no
    auth. Every real app therefore wrote its own — and wrote the same one. Counted
    across this repository and the three known consumer apps: **eight** hand-written
    adapters, 22 to 64 lines each. Six axios, two `fetch`. The handbook printed a
    ninth as the thing you are supposed to write, and the example app kept two
    copies of it, one for `admin/` and one for `web/`.

    They differ in the prefix they strip. That is the whole variation.

    ```ts
    // before — in every app, and in §8.1 of the handbook
    const httpClient: HttpClient = async (url, init) => {
        const stripped = url.startsWith('/api/v1') ? url.slice(7) : url;
        const r = await api.request({/* … 18 more lines … */});
    };

    // after
    const platformHttp = createAxiosHttpClient(api, { stripPrefix: '/api/v1' });
    ```

    `createAxiosHttpClient(instance, opts?)` is typed **structurally** — it declares
    the one method it uses and does not import axios, so the package still installs
    with `@saasicat/types` as its only dependency. `createFetchHttpClient(opts?)`
    takes a `baseUrl` and a per-request `headers` hook, which is what the two
    `fetch` shims needed: a token read at request time, not at construction, so a
    refresh is picked up without rebuilding the client. The hook may return a
    promise, because one of them awaits its token.

    `defaultHttpClient()` now delegates to `createFetchHttpClient()` rather than
    calling `fetch` itself. One implementation to reason about instead of two that
    drift — and it keeps the ESLint exemption for `fetch` exactly one file wide.
    It gains an `Accept: application/json` header, which is what stops a
    content-negotiating gateway from answering the admin API with HTML.

    **Neither adapter throws on an HTTP status.** The shims used
    `validateStatus: s < 500`, which let a server error escape as an axios
    rejection — a second error shape, out of the one seam whose entire purpose is to
    have one. The platform reads statuses itself: a 304 is a manifest cache hit, a
    402 carries a limit payload, a 409 a conflict. It can only do that for statuses
    it is handed. Only a transport failure rejects now, and `toAdminError()` gives
    it `status: 0`.

    The axios adapter reaches that by **adapting the rejection**, not by overriding
    `validateStatus`. The override was the first attempt and it was wrong: axios
    decides resolve-vs-reject from `validateStatus`, and its response interceptors
    are chained as `then(onFulfilled, onRejected)` — so a config that never rejects
    makes the **rejection half unreachable for every status**. That is the
    conventional place a consumer puts token refresh and retry, and an expiring
    session would have been handed to the platform as a 401 instead of being
    refreshed. The instance now runs its own chain to the end; a rejection that
    still carries a response is adapted, and only a genuine no-response failure
    escapes.

    **"Genuine" is axios's own word for it, not a shape that resembles one.** The
    escaping rejection is marked with `markTransportFailure` — so that `status: 0`
    becomes "check your connection" rather than raw error text — and which
    rejections earn that mark was measured against axios 1.18.1 driven at a real
    `node:http` server, because two readings of the same `catch` disagree and no
    amount of reasoning settles which is right. axios states the answer itself,
    in the three-way split its README documents: `response` set means the server
    answered; `request` set without it means the request was made and nothing came
    back; neither means the failure happened while the request was still being set
    up. A refused connection, a DNS failure, a timeout and an abort all land in the
    middle group, and still do when a rejection interceptor rethrows them.

    Everything else propagates unmarked and keeps its own message. That matters most
    for the case a `config`-based reading got backwards: an interceptor that handles
    a 401 and rejects with `new Error('session expired')` had those words replaced
    by the network sentence, misreporting an expired session as a broken connection.
    `config` is echoed on every axios rejection, answered ones included, and it is
    the field an interceptor is most likely to carry over — it never was a statement
    about whether a response arrived. The same now holds for the failures axios files
    under "setting up the request" (an unsupported protocol, a signal aborted before
    the call, a throwing `paramsSerializer`): their message names the actual fault,
    which beats sending an operator after their router for a configuration mistake.

    The one case nothing here can decide is a client that replaced the rejection
    without saying which case it was in — a bare `Error` out of a structural
    `AxiosLike`, or out of an interceptor. Offline and "session expired" are the
    same object down to the last own property, so the platform declines to guess and
    the message survives. A client that knows says so with `markTransportFailure`,
    which is why that is exported; `isAxiosNoResponseError(err)` is now exported too,
    for a consumer that wants the same reading in its own interceptor.

    Three details the copies got wrong, fixed here once:

    - **Prefix stripping respects path boundaries.** Four of the shims wrote
      `url.slice(7)` — a hardcoded `'/api/v1'.length`. `startsWith` alone matches
      `/api/v10/x` and would cut it to `0/x`. Caught by the test before it shipped.
    - **Response headers read under any casing.** The manifest loader asks for
      `ETag` and then again for `etag`, because it could not rely on the shims
      agreeing. Both adapters answer either.
    - **`json()` decodes the body once.** A normal axios instance has already
      decoded it, so `response.data` may be a string because the body _was_ a JSON
      string — a body of `"ready"` arrives as `ready`. Decoding that again throws,
      and a body of `"null"` would quietly become `null`. The adapter reads which of
      the two it is off the config axios echoes on the response, so `res.json()`
      yields the value that was on the wire for every instance that still runs
      axios's own response transform — the default, `responseType: 'json'`,
      `responseType: 'text'`, `transformResponse: []`, `transformResponse: null` and
      `transitional: { forcedJSONParsing: false }` alike. The last two are read from
      the same fact rather than listed: `transformResponse` is the collection axios
      hands to its own `forEach`, and `forEach` runs nothing for an empty array and
      nothing for a nullish collection, so either is proof the body was not touched.
      An **absent** `transformResponse` is not — that is a structural stand-in that
      never spoke, and it keeps being read as decoded.

        That reading stops where the transform does. An instance carrying its own
        non-empty `transformResponse` echoes the same config a stock instance
        echoes — one opaque function, same array length, same arity — and
        `[(data) => data]` and `[(data) => JSON.parse(data)]` are indistinguishable
        on the response while needing opposite answers. The only field that differs
        is `content-length`, which gzip or a chunked reply makes meaningless. So
        that instance says which it is, with the new `responseBody` option: `'raw'`
        when the pipeline hands the body over as it arrived, `'decoded'` when it
        parses, `'auto'` (the default) to read the response, which is what everyone
        who left `transformResponse` alone wants and has to configure nothing for.

        **The declaration is read before the body is looked at**, and that ordering
        is the whole point of having one. There is a second undecidable case hiding
        in the empty body: axios's transform leaves the same empty `data` behind for
        a zero-byte response and for the two bytes `""`, which are valid JSON meaning
        the empty string. Under `'auto'` the adapter reads an empty `data` as no body
        and `json()` throws, as `Response.json()` does — the honest answer when the
        two cannot be told apart. Under `'decoded'` the consumer has said `data` is
        the value, so `''` is the empty string and is handed over; under `'raw'` it
        is an empty body and still throws.

        **A body axios never turned into text is turned back.** `responseType:
`'arraybuffer'`and`'blob'`switch the decoding off the way`'text'`does;
only the shape differs, so the bytes are decoded as UTF-8 and read like any
other undecoded body.`json()`used to hand back the buffer itself and
 `text()`its serialization —`{"type":"Buffer","data":[123,…]}`for a body
reading`{"slug":"acme"}`. A `'stream'` response is refused with a message
        naming the option to change, because a stream is consumable once and never
        synchronously: returning it satisfied the type and broke the promise.

        The adapter does not force the transform off to make the answer knowable.
        That would work, and it would hand the consumer's own response interceptors
        a string where they had an object — the same mistake as the
        `validateStatus` override above, in a different place.

    `stripPrefix` accepts a list as well as a string, because one consumer strips
    `/api/v1` and then `/api` — apps there mount under both conventions. Order
    matters and the shorter prefix must come last; it is documented on the option.

    Migrated in this release: both notesapp apps, the scaffolder template, and
    handbook §8.1, which now shows the two adapters instead of printing a shim.
    Duplication across `packages/` and `examples/` moves 2.89 % → 2.85 %.

    Existing hand-written clients keep working unchanged — the contract they satisfy
    did not move.

- b64496b: Move the last hand-rolled disclosures onto `AdminAccordion`, and guard the rule

    `AdminAccordion` shipped with three of eight disclosure surfaces migrated. Two
    of the remaining five move here — the promotions list in the marketing catalog,
    whose row was a `<div>` with a click handler, and the advanced section of the
    promo-code form, whose state lived in an icon swap and nowhere else. Both are
    now a real button that reports `aria-expanded` and names the body it controls.

    The promotions list also loses a defect the two idioms hid between them: its row
    and its editor styled themselves as one joined block while the list's `6px` gap
    sat between them.

    Three surfaces stay out, each with the reason written in its own source: the
    marketing catalog's admin rows (`display: contents` cells in a six-column grid,
    with a `grid-column: 1 / -1` editor, and a header full of inputs that cannot go
    inside a `<button>`), the tenant package snapshot (outside the admin, a raw-JSON
    toggle rather than a row), and the first-run wizard's native `<details>`. The
    first two gain `aria-expanded` and `aria-controls` where they are.

    A twentieth rule in `admin-page-shell.test.ts` now fails the build on a click
    that flips a value the same template renders a body on, and on a view that
    declares itself a disclosure with a hand-written `aria-expanded` or a
    `<details>`, unless the file says why. The exemption notes are also the rule's
    fixtures: a note left behind after its surface was migrated fails too.

- b188c06: Refuse a project-scoped resource that has no project, at boot

    A shell configured without `endpoints.projectKey` bound the plan catalogue to an
    empty one, and nothing downstream objected. `?projectKey=` is a perfectly valid
    request: an admin API that filters on it answers for no project at all, so the
    catalogue rendered as an empty catalogue — no error, no empty-state hint, nothing
    saying the shell was misconfigured. The same context put `projectKey: ''` into a
    create body, where it finally failed validation, one operator action and one
    screen later than the mistake. `usePlans()` has refused this at construction from
    the start; a page reaching the same endpoints through the registry did not.

    `bindResource` now refuses it where the resource is bound — which is boot, for
    both `createResourceRegistry()` and `createSuperAdminApp()` — naming the option:

    ```text
    Resource "plans" is project-scoped, but the context it is bound to names no
    project. … Name the project this admin administers — `endpoints.projectKey` for
    createSuperAdminApp(), `context.projectKey` for createResourceRegistry().
    ```

    **Per descriptor, not per registry.** A descriptor declares `projectScoped`, and
    only those are refused. That is not a stylistic choice: of the four platform
    resources exactly one reads `ctx.projectKey`, so a demand made once for the whole
    registry would refuse an admin that lists tenants and reads the audit trail over
    a value those endpoints never send. `defineResource()` takes the declaration as
    a third argument, and a test drives every operation through a recording context
    and fails when a declaration and what the operations actually read disagree in
    either direction — so the flag cannot go stale as the roster grows.

    **What an app has to do:** name `projectKey` in the endpoints it hands
    `createSuperAdminApp()` if it also passes `http`. The scaffolded template now
    does, and `examples/notesapp/admin` — which had been running with an empty one —
    sets `projectKey: 'notesapp'`. An app that passes no `http` client gets no
    registry and needs no project.

### Patch Changes

- 7943cb6: Discovery feature cards: two meta texts move off the disabled colour.

    The separator between a feature's owner and its capability count, and the
    `n · read-only` count above the code-capability list, were painted
    `--sa-color-fg-disabled`. Nothing there is disabled — that role is the bottom of
    the palette, not the bottom of the readable text ladder — and on the card's own
    surface it measured **1.48:1** and **1.42:1**. Both now take
    `--sa-color-fg-subtle`, the quietest readable rung, at 3.50:1 and 3.35:1. They
    stay a step quieter than the line around them, which was the point of the
    distinction in the first place.

    Neither reading was a regression. They had been there since the cards were
    written, and no check had ever looked: the visual fixture handed `DiscoveryPage`
    an empty catalog, so the contrast reader saw the page's empty state and nothing
    else. It now renders real feature and quota rows, and reported both on the first
    run.

- b64496b: Make the promotions timeline bar a control, and let the rule see it

    The promotions list moved onto `AdminAccordion`, but the timeline above it kept
    its own way in: each bar opened the matching editor from a `<div>` with a click
    handler — no keyboard, nothing announceable — which is the shape that migration
    existed to remove. Each bar is now a `<button>` that reports whether the row it
    charts is open.

    The guard walked past it. It collected the states a body is rendered by from
    `v-if`/`v-else-if`/`v-show` only, and once a body is `AdminAccordion`'s the
    condition lives in an `:open` binding instead, where no `v-if` mentions it. It
    now reads those bindings too — and which props count is derived from the
    components themselves, so a second disclosure component is covered without
    anyone remembering to add it here.

    Two further defects in the same detector: tags were matched with a pattern that
    ends at the first `>` in the source, so a `v-if="rows.length > 0"` hid every
    attribute written after it on that element, `@click` included; and the rule had
    no counter-proof, which is why three rounds of it could ship believing they
    asked about disclosures while asking about spelling. Both are fixed.

- dc068a8: Give the seven design values in inline `style` attributes their tokens

    `packages/saas-platform-ui-vue/src` ships as source, so the `.vue` files a
    consumer imports carried four literal font sizes and three literal spacings in
    inline `style="…"` attributes. They now read the scale:
    `--sa-text-2xl` for the two marketing price tags, `--sa-text-2xs` for the
    version status chip, `--sa-space-3` for the hint below the "allow zero price"
    toggle and for the top margin of the promo-code duration input, and
    `--sa-gap-inline` for an optional-field hint's left margin.

    Three of the seven change rendered geometry, all by 1–2px, because the value
    that was written has no rung on the scale:

    - the `∞` in the plan-versions validity column drops from 14px to 13px. Its
      inline override sat on `.pd-arrow-inf`, and the `→` beside it on the same line
      carries the same class at `--sa-text-md` — the two were a pixel apart for no
      stated reason. The override is gone rather than tokenised.
    - two 6px margins become 8px (`--sa-space-3`, which `--sa-gap-inline` also
      resolves to): the hint below the "allow zero price" toggle in the bundle
      publish dialog, and the "optional" hint beside the quotas heading in the
      bundle create panel.

    If you override `.pd-arrow-inf`, `.bvpd__label` or `.bcp-field-hint`, those are
    the three to look at.

- 9a4d25a: Say the batch-column diagnostics in English

    Two errors an integrator reads in a browser console were German, and one JSDoc
    comment on a public prop was too. The repository requires English for
    developer-facing text; nothing checked it, so these travelled through several
    releases.

    `BatchColumnDriftError` said `Spalte "x": …` and now says `Column "x": …`. The
    non-200 diagnostic in `fetchOne` said `Spalte "x" — Endpoint /y antwortete HTTP
503` and now says `Column "x" — endpoint /y responded with HTTP 503`, which is
    the phrasing `BootLoadError` already uses. Both are `message` text, not an
    error class, code or status: a consumer that matches on the class, on
    `instanceof`, or on the status is unaffected; one that matches the German
    sentence is not, and that is the reason this is called out rather than left
    silent.

    The third is the `savePill` prop of `PlanCycleToggle`, whose JSDoc reaches a
    consumer's editor tooltip. Besides being German, it named a German label —
    `"Jährlich"` — for a pill that sits beside a _localized_ yearly label, so the
    example was wrong in every other locale as well.

    Both diagnostics are now asserted in full by the package suite rather than by a
    `/HTTP 503/` fragment, which is what let the German sit there while the test
    stayed green. The JSDoc has no such check, and no cheap honest one was added:
    the obvious umlaut scan sees neither of the two throw sites — `antwortete` has
    no umlaut — while flagging ten legitimate files, among them the `Türkçe`
    endonym and the transliteration maps.
    - @saasicat/types@0.26.0

## 0.25.0

### Minor Changes

- 1cbc4f8: `AdminAccordion` — one row-that-opens, instead of eight.

    Eight surfaces in the admin opened a body from a header, in three incompatible
    idioms, sharing no code. They agreed on nothing measurable: three header
    paddings, three body paddings, two radii, two colours for the open border, two
    transition durations, and hover feedback on exactly one of six despite five
    setting `cursor: pointer`. That is not eight decisions — it is none. There is an
    `AdminTable` and an `AdminSection`, and for "open this" there was nothing, so
    every page wrote it again.

    **The accessibility half matters more than the styling half.** Four of the eight
    were a `<div>` with a click handler: no keyboard, no `tabindex`, nothing an
    assistive technology could announce as a control. A grep for `aria-expanded`
    across the whole package returned zero. A shared component wins that argument
    once; eight surfaces had to win it eight times, and the score was 4:4.

    ```vue
    <AdminAccordion :open="openId === row.id" @update:open="select(row.id)">
        <template #header><!-- the row --></template>
        <template #header-actions><!-- controls that must NOT toggle it --></template>
        <!-- the body, rendered only while open -->
    </AdminAccordion>
    ```

    Two of its three rules are structural rather than cosmetic. `header-actions`
    renders **outside** the trigger, so a control there cannot fire the toggle on
    the way past — the discovery cards relied on an `@click.stop` for that, and
    interactive content nested in a `<button>` has no defined behaviour anyway. And
    the page keeps `open`: five of the eight take it from outside, and the bundle
    list ties opening one row to closing another and loading that bundle's versions
    — a component that owned a boolean would fight it.

    The bundle list and both discovery cards move onto it in this release. The
    remaining surfaces follow; the marketing catalogue's row lives in a CSS grid
    with `display: contents` and needs its own arrangement rather than this one.

    **The badge is the component's, the glyph is the page's.** The row icon was
    drawn three ways — a 34px accent-tinted square, a bare 22px glyph, and a bare
    20px glyph coloured through a Quasar **palette** prop (`color="negative"`, which
    reaches past the role layer entirely) — so the same kind of row did not look
    like the same kind of row from one page to the next. `#mark` takes the glyph and
    `AdminAccordion` draws the frame. `markTone` exists for the one row whose state
    the badge should report, and it moves nothing but the colour.

### Patch Changes

- @saasicat/types@0.25.0

## 0.24.2

### Patch Changes

- 9c12734: Five markers that painted white on a light colour are readable again, and the
  audit that said there were none can now see the place they were written.

    **The report was wrong, and that is the more useful half.** Its headline read
    `hard-coded hex colours 0 in 0 files` while twelve literals sat in six
    templates: three browser-chrome dots written out twice, three diff markers, and
    three `p.color ?? '#94a3b8'` fallbacks that answered one question with two
    different greys. The audit had only ever read `<style>` blocks and `<script>`
    blocks — a colour in a template belonged to no category at all. A zero that is
    wrong is worse than a number that is large, because it ends the search.

    There is now a `colours in templates` category with a floor of zero, and it
    reads the SFC's own parse rather than its text. That distinction is the whole
    value: a slot is `#actions`, an input mask is `mask="######"`, an anchor is
    `href="#top"` and a pull request is `(#124)` in a comment — none of them is a
    colour, all of them look like one to a pattern, and this repo's numbers are
    already four digits. Twenty-six cases pin both halves: what it finds, and what
    it stays quiet about.

    **The literals themselves said something.** Every one resolved to a primitive
    the theme already names, and the three in the version diff were reaching past
    the token layers because there was nothing to reach for: `feature` had a
    `-surface` and an `-fg`, `quota` and `bundle` had no `-fg`. Both are added, and
    they complete the entity family to the shape a tone has. A missing rung does not
    stay missing — it becomes a literal somewhere.

    **White does not sit on a status colour.** Every rung of `--sa-color-<tone>` and
    `-strong` is chosen to be legible _as_ a colour against its own theme's surface,
    which puts it in the middle of the lightness range — and nothing reads on the
    middle. The diff panel's marker paired `--sa-color-fg-on-accent` with
    `--sa-color-positive-strong` and measured **2.54:1 in both themes**, so it was
    never a dark-mode defect and no amount of dark-mode review would have found it.
    Its inline siblings measured 2.77:1 and 2.15:1. All of them are now the tint
    plus the tone's `-fg`, which is what that slot is for: 4.84 / 9.21 for `add`,
    5.98 / 10.80 for a feature row.

    Two more of the same family: the bundle editor's selected feature key kept the
    bare `--sa-color-accent` (2.92:1 on its own tint in dark) when the states around
    it moved to `-strong`, and a marketing chip's `<em>` held `--sa-color-fg-subtle`
    while `:hover` moved the surface underneath it to a 22 % accent tint (2.92:1).
    The `<em>` now takes no colour of its own — the mono face and the smaller step
    already set it apart, and a colour that does not follow its own background is a
    pair nothing can check.

    That shape is why these lasted. All five declared a foreground in one place and
    its background in another — one rule further down, on an ancestor, or in a
    template attribute — and the source checker needs both in one rule body to
    measure anything; the browser checker never mounted the panel and never hovers.
    The diff marker's rules now each carry both halves, so the checker reads them:
    moving the geometry off the base rule is the fix, not a tidy-up.
    - @saasicat/types@0.24.2

## 0.24.1

### Patch Changes

- db43596: The brand colour no longer disappears in dark mode.

    `--sa-color-accent` is the host's `$primary`, and it is the one role that does
    **not** change between themes — that is what a brand is. Everything around it
    does. So it reads at about 4.5:1 on a light card, near 3.4:1 on the dark theme's
    slate, and worse on a tint of itself — which is exactly what a selected state is
    made of. Six rules paired the two, and every one of them looked right in light
    mode: the promo dialog's chosen duration and plan chips, the dashboard's KPI and
    shortcut icons, a status pill, an onboarding eyebrow.

    They now use `--sa-color-accent-strong`, which the design guide already names for
    "accent text on a tint" and which mixes the brand toward the theme's own extreme
    — darker in light, lighter in dark. Branding still follows `$primary`. Measured
    on the promo dialog's selected state: 3.99 → 5.35:1 light, 3.40 → 4.20:1 dark.

    A rule in `theme-layer-discipline` fails the build on the pairing from now on.

    **Plan and tenant chips get the same treatment, and they needed it more.**
    `identityChipStyle()` painted its accent as text on an 8 % wash of that same
    accent, and it does so from an inline `style`, which beats the class rules above
    — so a plan carrying its own `color` kept the unreadable pairing. It also takes
    a colour nobody curates: a stored plan colour, or anything a consumer passes in
    `planAccents`. The text is now mixed halfway toward `--sa-color-fg-heading`,
    which is near-black in light and near-white in dark. All six colours the
    promotion editor itself stores were under 3:1 on a raised dark card (1.99–2.75)
    and four of them on a plain one; they now read 5.48–7.78. Chip backgrounds,
    borders and the plan dot are unchanged, so
    each plan keeps its identity. `theme-role-contrast` measures the helper across
    the whole sRGB cube, not a sample, because the input is not a role.

    **Quasar's own accent text is painted too.** The focused field's floating label
    and the selected item in an open select are coloured `--q-primary` by Quasar, on
    surfaces the theme darkened — the shrunk label is small text and read as
    decoration rather than as the name of the field being edited. Both now take the
    same readable role, including inside teleported
    menus — except while a field is invalid, where Quasar's error colour still wins.
    That carve-out is deliberate: the label inherits the error red from the control,
    and colouring it at all cut that inheritance, so an invalid field looked normal
    while every other error indicator stayed red.

    **Two more, reported from a running admin.** The promo dialog's status buttons
    had no styles at all and rendered as raw browser buttons on a dark dialog; they
    share the segmented-control recipe with the duration row next to them now. And
    the marketing catalogue's open editor ended on the same colour and the same
    hairline as an ordinary row, so the next plan read as part of the plan being
    edited — it is a recessed well with an accent edge and a real closing border.

- 3ab6f56: `DiscoveryPage` no longer takes the route down when the discovery payload is not
  a snapshot.

    `useDiscovery` assigns the response body with an unchecked
    `as DiscoverySnapshot`, so anything a server answers 200 with reaches the page —
    an older backend, a proxy's JSON error page, a partial response. The page read
    `props.snapshot?.app.key`: the optional chain covered `snapshot` being nullish
    and stopped there, so a body that is non-null but has no `app` threw inside a
    computed. A throw in a computed does not degrade a component, it takes the route
    down — the admin shell rendered and the content area stayed blank.

    The three fallbacks already in that file (`—`, `Discovery`, `0.0.0`) are what
    should happen instead; the chain simply did not carry that intent far enough.

    The fields are now narrowed to their **type**, not merely to "present". The type
    says `app.key` is a string; the runtime value is whatever the server sent. A
    truthy non-string — `{"app":{"key":1}}` — passes an existence check and then
    throws on `.charAt`, which is the same white screen one step further in.

- db43596: The three screens outside the admin shell are inside the theme.

    The component layer corrects Quasar's own DOM — the outlined control's
    transparent background, the 4px radii, the `#1d1d1d` card Quasar paints in dark
    mode — and it reaches that DOM through exactly two classes: `.sa-page`, rendered
    by `AdminPage`, and `.sa-portal`, which `createSuperAdminApp` sets on every
    teleported node. The login screen, the first-run setup wizard and the
    fail-closed manifest-error page render outside the shell and carried neither, so
    no rule in `ui/theme/components/` had ever applied to them. They are the screens
    a user sees before and instead of the admin.

    Measured against the visual fixture rather than read off the source: of the
    gated rules, five reached those screens once the marker was there. They now take
    the theme's body colour instead of the browser's black and its body font instead
    of Quasar's Roboto; their outlined inputs take `--sa-radius-field` and a real
    surface instead of a transparent 4px control; the focused field's label takes
    `--sa-color-accent-strong` rather than the raw brand; and the error page's card
    takes `--sa-radius-card` and the slate surface, which is what removes the
    neutral grey card from a dark page. The heading reset applies too: Quasar's
    element-level `h1` had been giving the login and error titles a 96px line box.

    Each screen keeps its own frame — its root class is more specific than
    `.sa-page`, so the login's full-viewport height and padding are untouched.

    Two consequences the marker exposed are fixed with it: the login's form now sits
    the same distance below the heading whether or not the optional subtitle is
    there (the gap used to be Quasar's stray line-height), and the error card no
    longer stretches to the full height of the page frame.

    `tests/theme-reaches-every-page.test.js` derives the reach markers from the
    stylesheets — a class the component layer only ever prefixes and never styles —
    and fails when a page under `pages-standard/` renders a root carrying none of
    them.
    - @saasicat/types@0.24.1

## 0.24.0

### Minor Changes

- 492dd21: One categorical colour ramp, contrast checks that see gradients and dialogs, and
  reflow points that agree with Quasar.

    **One identity ramp instead of five.** `PlanList`, `PlanMatrix`,
    `tenants/format.ts`, `PromoCodesPage`, `MarketingPromotionsTab` and
    `discovery-ui.ts` each carried their own six-colour palette of hex literals —
    two of them byte for byte identical, and the tenants one silently different, so
    the same plan was violet on the plans page and brand blue on the tenants page.
    There is now one ramp in the theme (`--sa-color-identity-1…6`, plus
    `-identity-neutral`), with a value per theme, and one module that reads it:

    ```ts
    import { identityAccentFor, identityChipStyle } from '@saasicat/ui-vue/client';

    const style = identityChipStyle(identityAccentFor(plan.planKey, props.planAccents, index));
    ```

    Consumer colours still win — `planAccents` takes any CSS colour, and the helpers
    mix rather than concatenate.

    The ramp ships in two forms, and which one you want depends on where the colour
    goes. `IDENTITY_ACCENTS` are token references and follow the theme — use them to
    paint. `IDENTITY_ACCENT_VALUES` are concrete colours — use them wherever the
    colour is **stored**, such as a picker whose choice is sent to an API. A test
    binds the two so they cannot drift.

    This closes the `.sa-plan-list-plan-mark` contrast exception: those accents were
    applied as inline styles built by gluing hex digits onto a colour
    (`accent + '15'`), so they could not follow the theme and the plan mark measured
    2.96:1 on a dark surface. Every rung is now chosen to be readable as text in its
    own theme.

    **Two contrast blind spots closed.**

    - Both checkers now read a **gradient's colour stops** and judge the foreground
      against each. The header, the drawer logo, both logo badges and the production
      banner had never been judged: their backgrounds are
      `var(--knob, linear-gradient(…))`, which the source checker resolved to
      `null`, and the browser one skipped any element with a `background-image`.
      It found the plan timeline's draft hatch at 2.34:1 in light and 1.34:1 in dark.
    - The browser checker now looks inside **teleported nodes**. Quasar moves every
      dialog to `<body>`, so a checker walking the page root had never judged one of
      the package's twenty-one dialog sites. It found Quasar's inactive stepper
      labels at 2.68:1, which the theme now paints from a role.

    **Reflow points agree with the thing they have to fit into.** Five of the six
    ad-hoc breakpoints (540, 600, 980, 1280 and one of the 1100s) are on Quasar's
    bands, so a component no longer reflows in a band where the host application's
    grid does not.

    The plan-version editor is the exception, and deliberately: it reflows on a
    **container query** rather than a viewport width. A viewport threshold is wrong
    in one of the admin drawer's two states by construction — with the 240px drawer
    open at 1024–1100px, `320px 1fr 360px` had only 784–860px to sit in, leaving the
    middle column at 104–180px and clipping its form controls behind
    `overflow: hidden`. If you embed `PlanVersionEditor` in a narrower shell than the
    admin's, it now stacks earlier than before; that is the point of the change.

    Two more layout fixes came with it. The plan list **scrolls horizontally**
    instead of being cut off — its six-column grid needs about 790px, and below that
    the wrapper's `overflow: hidden`, which is there for the corner radius, simply
    removed the far columns. And Quasar's **stepper** takes its colours from the
    theme: its inactive step titles were a hard-coded grey at 2.68:1 on a white card.
    The active step keeps Quasar's `text-primary` accent — that is the "you are here"
    affordance.

    **Tenant-facing fixes.** `MySubscriptionBundlesPage` takes an `http` prop like
    every other tenant component — without one it fell through to a bare `fetch()`,
    so an app using an axios adapter with an auth interceptor got an unauthenticated
    request from this page and nowhere else. `planChangeWizardI18n()` is exported,
    so mounting `PlanChangeWizard` directly no longer means reproducing a 44-key
    string mapping by hand. The marketing toolbar wraps instead of pushing content
    off the side of the page below 672px.

### Patch Changes

- @saasicat/types@0.24.0

## 0.23.0

### Minor Changes

- 4102659: Three token layers, one colour system, and a dark theme

    The admin UI shipped a token file **and** 643 literal colours, 198 `rgba()`
    literals and 23 font sizes. A reader could not tell which value was a decision
    and which was a guess, so every new page guessed again. Hex colours, `rgb()`
    and `hsl()` literals, named colours and raw font sizes are all at zero now, and
    the audit (`pnpm run tokens`) keeps them there. What it still reports is 56
    colours built in script (inline `:style` bindings) and 70 distinct pixel values
    — known debt, held under a ratchet so it can only shrink.

    **The layers.** `@saasicat/ui-vue/theme.css` is the new entry
    (`./sa-theme.css` still works and is removed in 1.0):

    - **L1 primitives** — the palette and the scales. Reference nothing.
    - **L2 roles** — `--sa-color-fg-muted`, `--sa-color-negative-surface`, … The
      only layer that differs between light and dark.
    - **L3 components** — the shell chrome, reading roles.

    A component asks for a role, never for a value. That single rule is what makes
    the dark theme one file instead of sixty-two, and it is enforced: primitives may
    reference nothing, roles may hold no literal, and nothing outside the role layer
    may name a palette colour.

    **One brand, not two.** `--sa-color-accent` reads Quasar's `--q-primary`, which
    comes from your `$primary`. Set it once and the hero, the buttons, the focus
    ring, the tinted surfaces, Quasar's own components and the tenant-facing pages
    all follow. Previously the platform painted `#3f6bff` while a scaffolded app
    painted `#1e40af`, in the same screen, because each had its own source of truth.
    To change the brand at runtime, write to the root:
    `setCssVar('primary', value, document.documentElement)`. The third argument is
    not optional — Quasar's default target is `<body>`, and the accent role is
    computed on `:root`, which cannot see a value declared below it.

    **Dark mode.** `createSuperAdminApp({ theme: { scheme: 'system' } })`, plus
    `useSaTheme()` anywhere. `'system'` follows the operating system live. Quasar's
    own `$q.dark.set(true)` flips the platform as well, so an app that already has a
    dark switch needs nothing from this. Verified on all nineteen standard pages by
    a contrast check rather than by a second set of screenshots: the canvas must get
    darker, most text colours must move, and nothing may fall under 3:1 in either
    theme.

    The stylesheet itself does **not** answer `prefers-color-scheme`, deliberately.
    It paints the platform's surfaces while Quasar paints its own cards, dialogs and
    steppers, and Quasar follows only `body--dark` — so a media query there moves
    one half of the screen and leaves the other. Following the OS lives in
    `createSaTheme`, where the bridge moves both. An app that embeds tenant pages
    and wants OS-following dark opts in with
    `bindSaThemeToDocument(createSaTheme())`.

    **Also:** the spacing, type, radius, shadow, z-index and breakpoint scales;
    `--sa-radius-pill`; and a fix for `--sa-color-fg-subtle`, which was reading
    2.56:1 on a white card — captions and price units were decoration rather than
    information.

    **Teleported dialogs and menus are themed too.** Quasar appends every dialog,
    menu and tooltip to `<body>`, outside the `.sa-page` wrapper — so the theme
    never reached them, and dialog cards kept Quasar's grey surface, its 4px radius
    and its transparent outlined inputs, while every dropdown opened a `#1d1d1d`
    panel over a slate page. `createSuperAdminApp` now marks those portals
    (`config.globalNodes.class`, appended to yours if you set one) and the theme
    addresses `.sa-page` and `.sa-portal` alike.

    Be aware of the scope: `globalNodes` is document-wide, not per-owner. Every
    portal opened inside an app bootstrapped by `createSuperAdminApp` is marked —
    including a dialog opened by a page you contribute into the admin shell. That is
    intended, because a page mounted in the shell is admin UI, and `.sa-page`
    already repaints its cards. An app that does not call `createSuperAdminApp` is
    untouched. Tooltips keep Quasar's own colours.

    **Quieter row actions.** Table row icons were three different recipes across
    five pages — two painted `primary`, two carried a per-action colour, one had its
    own class — so one table read as a row of traffic lights beside another's row of
    greys. They share `.sa-icon-btn` now: muted by default, colour reserved for the
    destructive action. Rows of actions are chrome, not announcements. And the plan
    list stretches its cells to a common height, so the hover band no longer
    notches where a column happens to be shorter.

    ## What you may need to do

    **If you embed `@saasicat/ui-vue/pages-tenant/*` in your own app**, add one
    import to that app's entry:

    ```ts
    import '@saasicat/ui-vue/theme.css';
    ```

    Those pages used to carry their own colours and their own dark theme; they read
    the shared roles now, which is what lets one `$primary` brand both surfaces. The
    stylesheet is safe to load beside your own design — every selector in it is
    either a `.sa-`-prefixed class of ours or sits under `.sa-page`, and there is no
    bare element rule.

    **If you override an `--sa-*` variable in your own CSS**, reading still works;
    setting no longer does. The old names are aliases of the roles now. Set
    `$primary` for the brand — that is the whole answer for the common case.

    To override a **role**, write both of its values, on the same selectors the
    theme uses:

    ```css
    :root {
        --sa-color-negative: #a3122b;
    }
    [data-sa-theme='dark'],
    body.body--dark {
        --sa-color-negative: #ff6b81;
    }
    ```

    A role has two values, so an override has two. `:root` alone is not enough and
    fails differently per trigger — under Quasar's `body--dark` the roles are
    declared on `<body>`, and an inherited `:root` value never reaches past that.
    See the design guide.

    **Expect a visual change.** Colours that were three near-identical greens
    collapse to one success colour, the same for the browns and the reds; the type
    scale snaps 23 sizes onto nine; and the admin adopts your `$primary` instead of
    the platform's blue.

### Patch Changes

- @saasicat/types@0.23.0

## 0.22.2

### Patch Changes

- @saasicat/types@0.22.2

## 0.22.1

### Patch Changes

- @saasicat/types@0.22.1

## 0.22.0

### Minor Changes

- 9dc78b3: Give statistics one tile and sections one surface

    Seven tile implementations existed across the admin pages. Two of them —
    `sa-discovery__kpi` and `sa-bundles__kpi` — were byte identical. Three lived in
    unscoped page-level `<style>` blocks, which is the construction that produced
    the `sa-bundles__head` leak. There was no test on any of them.

    `AdminStatistics` and `AdminKpi` replace all seven:

    ```vue
    <AdminStatistics :columns="4">
      <AdminKpi label="Live" :value="liveCount" sub="published" tone="positive" />
    </AdminStatistics>
    ```

    `action` decides interactivity: with one the tile is a `<button>` carrying
    `aria-pressed`, without one a `<div>`. The three filter strips never announced
    their selected state before. `emphasis` keeps the one difference that was
    real — filter pills colour the number, discovery and draft tiles tint the whole
    tile, because there the colour is the statement. Two tiles set that tint with
    inline `style` and were immune to theming; they use the tone now.

    **Surfaces moved one level down.** `.sa-page` was the only thing painting the
    canvas, so a page could not be transparent. The canvas now sits on the layout —
    covering the gutters beside `max-width: 1600px` too — and sections carry the
    surface, rounded, with a head that echoes the hero one shade lighter. Eight
    sections that also carried `.sa-card` painted twice; the card is gone from them,
    since a section is one.

    **Breaking for CSS overrides.** `.sa-stat*` is gone (use `AdminKpi`), and
    `components/KpiCard.vue` is deleted — it had no importer in this repo or in
    either known consumer. An app that restyled `.sa-stat__num` should move to
    `.sa-kpi__value`.

    Five radius tokens (`--sa-radius-hero|section|card|head|tile`) replace the
    scattered literals; `--sa-radius-tile` is the single declaration requirement
    every tile resolves to. `--sa-bg-surface-2` names the `#f8fafc` inset grey.

    The plans page finally has a hero subtitle.

    **`components/plan-cockpit/` is deleted** — eight files, 1745 lines. It is an
    earlier implementation of the plan drill-in that `plan-detail/` superseded:
    `PlansPage` renders `PlanDetail` for `mode === 'cockpit'`, and nothing anywhere
    imports `PlanCockpit`. Like `KpiCard.vue` it was reachable through the
    `./components/*` subpath, so it belongs in this note. The two `planDetail`
    message keys only it consumed (`kpis.noDraft`, `kpis.createNewDraft`) go with
    it.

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

- @saasicat/types@0.22.0

## 0.21.0

### Minor Changes

- 3d29936: Make the admin page structure a component contract

    The repo had already tried to hold the admin pages to one page structure, as a
    CSS naming convention: `sa-theme.css` asked pages to use `.sa-page-head`
    "instead of creating their own BEM variants". Of the eighteen pages, seven
    did. Four copied the header into their own BEM variant, four pushed it into a
    sub-component, and one shipped its title in a `<div>` with no heading element
    at all. `.sa-toolbar` had no users anywhere. A class name is advice, and advice
    does not hold a structure together.

    The structure is now three components in `components/admin-page/`, and the part
    that makes it a contract is that `title` is a required prop: a page cannot
    forget to instantiate `AdminHero` the way it could forget to add a class,
    because `vue-tsc` rejects it.

    ```vue
    <AdminPage>
      <AdminHero title="Plans & versions" subtitle="…">
        <template #actions><q-btn … /></template>
      </AdminHero>
      <AdminSection title="Active plans"> … </AdminSection>
    </AdminPage>
    ```

    `AdminHero` renders the page's only `<h1>`; `AdminSection` renders a
    `<section>` whose `aria-labelledby` points at its own `<h2>`. The wiring is the
    reason the section is a component: an unnamed `<section>` is not a landmark at
    all, and naming one by hand needs an id unique per instance — the step
    hand-written markup forgets.

    **`<main>` now exists, once.** No page rendered one, and `AdminLayout` wrapped
    the router view in a plain `<div>`, so the admin UI had no main landmark.
    `PlansPage` was the sole exception via `<q-page>`, which renders `<main>`
    itself — so moving the landmark into the layout would have nested one `<main>`
    inside another. The layout owns it now and `PlansPage` no longer uses `QPage`.

    **Breaking for CSS overrides: `.sa-toolbar` and `.sa-toolbar__search` are
    gone.** They had no users in this repo or in either known consumer. `.sa-page`
    and `.sa-section*` are new, and `.sa-page-head*` is unchanged — the classes
    stay unscoped so a consumer app can still restyle `.sa-page-head__title` from
    its own CSS.

    Page props, emits and slots are unchanged, so wrappers around the standard
    pages keep working untouched.

    **Two collisions fixed.** `.sa-bundles__head` / `__title` / `__head-actions`
    were defined in `BundlesPage`'s unscoped `<style>` but appeared nowhere in its
    own template — they styled its child header, and their only other effect was
    leaking onto `plans-page/PlanBundleOverview`, which reuses the same class
    names and got `display: flex` plus `justify-content: space-between` it never
    asked for. The rules are gone with the markup they styled.
    `MarketingCatalogPage` was the second: `mc-` is now `sa-marketing-`, and
    `plan-list/PlanList`'s `pl-` is `sa-plan-list-`, so the admin surface has one
    prefix again.

    **Also.** The first-run setup wizard's title is an `<h1>` instead of a `<div>`.
    The landing-page preview inside the marketing catalog no longer uses `<h1>` for
    its mock-up hero — assistive technology cannot tell a mock-up from the document
    around it. `bundles-page/BundlesHeader.vue` is now `BundlesToolbar.vue` (it no
    longer renders a header) and `discovery-page/DiscoveryHeader.vue` is gone,
    absorbed into the page's hero. Neither was imported outside this package.

    `tests-component/admin-page-shell.test.ts` holds the line: it mounts the
    components and then reads every page source, failing on a hand-written
    `.sa-page-head`, a stray `<h1>`, a `<main>` or a `QPage`.

### Patch Changes

- @saasicat/types@0.21.0

## 0.20.0

### Patch Changes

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

- Updated dependencies [6c0d40d]
    - @saasicat/types@0.20.0

## 0.19.0

### Patch Changes

- edfbdfe: Ship default error texts in English and German

    An error body carries a code and an English developer message. That leaves a
    consumer two bad options: show English to end users, or translate 128 strings
    before showing anything. For the 21 codes thrown as a bare `{ code }` —
    most of the registration funnel, including every OTP failure — there is no
    message at all, so the code itself was the only thing to display.

    `ERROR_MESSAGES_EN` and `ERROR_MESSAGES_DE` now ship a text per code, and
    `resolveErrorMessage` renders one: consumer override first, then the shipped
    default, then the `message` from the body, and only then the bare code. Since
    every coded exception carries a message, that last step is unreachable in
    practice — a consumer that has not yet translated a new code shows English
    prose, never `PLAN_VERSION_NOT_LIVE`.

    The English texts are derived from the messages the backend actually sends, so
    the shipped default cannot drift from the real one. Placeholders read `params`
    first and the remaining body fields second, so a value already on the wire is
    not duplicated into `params` just to be interpolated.

    `error-messages.test.js` fails if any code lacks a text in any shipped locale,
    or if two locales interpolate different values for the same code.

    `formatMessage` in `@saasicat/ui-vue` now delegates to the same implementation
    instead of keeping a byte-identical copy.

- Updated dependencies [0c17a83]
- Updated dependencies [b01eaa0]
- Updated dependencies [edfbdfe]
    - @saasicat/types@0.19.0

## 0.18.1

### Patch Changes

- 2c487b2: PilotEditDialog now uses the same class names as PilotCreateDialog. The styles
  are scoped, so the rename has no effect on consumers — it only makes visible
  that both dialogs draw the same building blocks.
- 2c487b2: The pilot dialogs now share their building blocks through one stylesheet
  instead of two identical copies. The emitted CSS is unchanged.
- 2c487b2: The promo-code dialogs now share their form body through one internal
  component. Create and edit had kept byte-identical copies of it. The public
  surface of both dialogs — props, emits, class names — is unchanged.
    - @saasicat/types@0.18.1

## 0.18.0

### Minor Changes

- ccdd7b1: Let every string follow an app-supplied language. A handful of helper modules
  still indexed the built-in catalogs by locale code — discovery status labels and
  hints, review actions, relative dates, bundle status. An app that added French
  got a French shell with 34 strings stranded in the fallback language, and
  `i18n.overrides` never reached them either, for the same reason the sidebar
  missed them before 0.17.0.

    They take the resolved catalog slice now, the way `buildRoutes()` takes `nav`:

    ```ts
    statusLabel(status, msg); // was: statusLabel(status, locale)
    formatRelative(iso, planVersions); // was: formatRelative(iso, locale)
    bundleStatusMeta(status, bundles); // was: bundleStatusMeta(status, locale)
    i18nFieldLabel(field, discovery, common); // was: i18nFieldLabel(field, locale)
    ```

    Breaking for anyone calling those four directly; the platform pages are updated.
    `builtinLocaleOf()` is gone with them — it existed only to keep those lookups
    from crashing on a locale they had no entry for.

### Patch Changes

- @saasicat/types@0.18.0

## 0.17.0

### Minor Changes

- 9ecbbff: Hand the language set to the app. The platform ships German and English and
  stops there — which of them an app offers, and which languages it adds, is now
  its own decision instead of a platform release.

    - `i18n.locales` narrows the offered set. A single entry hides the switcher, and
      the starting locale follows the selection, so an English-only app no longer
      starts in German. A stored pick for a language the app dropped is ignored.
    - `i18n.additionalLocales` adds languages the platform does not ship, each with
      its switcher label, `Intl` tag and a deep-partial catalog. Untranslated keys
      fall back to `basedOn` (default `'en'`), so a translation is usable from its
      first key onwards.
    - `i18n.storageKeyPrefix` separates apps that share one origin, mirroring
      `createPlatformLoaders`.

    Two defects surfaced on the way. `buildRoutes()` read the built-in catalogs by
    locale code, so `i18n.overrides` never reached the sidebar and an app-supplied
    language would have crashed it; it now takes the resolved `nav` catalog, which
    `AdminLayout` passes. And an active locale the catalog cannot render falls back
    instead of blanking the shell.

    Breaking: `SaLocale` is now an open string type — the two the platform ships are
    `SaBuiltinLocale`, and the guard `isSaLocale` is `isSaBuiltinLocale`. Catalog
    maps (`SA_MESSAGES`, `SA_INTL_LOCALES`, `SA_LOCALE_LABELS`) are keyed by
    `SaBuiltinLocale`.

    Known gap: a few helper modules still index the built-in catalogs directly
    (discovery status labels, relative dates, bundle status), so those strings stay
    in the fallback language for an app-supplied locale. Everything reached through
    `useSaMessages` translates fully.

### Patch Changes

- 4419016: Stop a partial boot response from taking the login card down. The card read
  `boot.project.displayName` behind an optional chain that only guarded `boot`, so
  a payload without `project` threw inside a computed and blanked the page on the
  next render — which the language switcher made easy to trigger.

    The brand projection now lives in `resolveLoginBranding()` / `isProductionBoot()`
    in the client layer, guarded and unit-tested, instead of in the SFC where it
    could not be reached by a test.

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

- Updated dependencies [cbd1737]
    - @saasicat/types@0.17.0

## 0.16.0

### Minor Changes

- f734b71: Add a language switcher to the SuperAdmin shell. The `AdminLayout` header and
  the login page (first-run setup wizard included) now render a `LocaleSwitcher`
  that lists every locale in `SA_LOCALES` by its own name, so users reach the
  English catalog without an app-side control. The pick is persisted under the
  `sa:locale` key and outranks the `i18n.locale` option on the next visit;
  `i18n.persist: false` or an app-supplied `Ref` keeps the locale under app
  control as before.
- 2ed46a4: Harden the language switcher and the storage it uses.

    `defaultKvStore()` no longer lets a browser take the app down: reading
    `globalThis.localStorage` throws `SecurityError` when site data is blocked (a
    sandboxed iframe, cookie blocking), and `typeof` evaluates that getter rather
    than guarding it. Since the locale persistence put storage on the mandatory
    boot path of `createSuperAdminApp()`, that throw meant a blank admin page.
    Access and every read/write are now guarded, so persistence degrades to a no-op
    instead — which also covers `QuotaExceededError` in Safari's private mode for
    the manifest ETag cache.

    The switcher gained an off switch: `i18n.switcher: false` for deployments that
    ship a single language. A readonly `locale` ref (typically a `computed`)
    disables it automatically — TypeScript accepts one because it ignores
    `readonly` in assignability checks, and writing to it would fail silently.

    On the login and first-run cards the switcher now sits inside the card instead
    of floating above the page, where it collided with the centered card on short
    viewports. The provider-less fallback context no longer persists, so it cannot
    make test outcomes depend on their order.

### Patch Changes

- 02ff350: Show the language switcher unless it is explicitly disabled. The injection key
  is a `Symbol.for`, so an i18n context created by an older copy of the package
  resolves in the current `LocaleSwitcher` — and that context carries no
  `switcherEnabled` field. Reading the missing field as "disabled" made every
  switcher disappear after such an upgrade with nothing logged anywhere, so only
  an explicit `false` hides it now.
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

- @saasicat/types@0.10.1

## 0.10.0

### Patch Changes

- @saasicat/types@0.10.0

## 0.9.0

### Minor Changes

- 6524f04: Require Quasar >= 2.22.0. Earlier releases are affected by the prototype
  pollution in Quasar's `extend()` utility (GHSA-3r53-75j5-3g7j), so the
  `@saasicat/ui-vue` peer range and the generated admin scaffold now start at the
  patched version. Consumers still on Quasar 2.18–2.21 need to upgrade.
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
    - @saasicat/types@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [05729ce]
    - @saasicat/types@0.7.0

## 0.6.0

### Minor Changes

- 0c08fc3: Remove the BusinessType catalog concept across the public contracts, NestJS
  modules, persistence adapters, UI, OpenAPI specification, and canonical database
  schema. Subscriptions now always reference a plan version; bundles remain the
  only composable catalog add-on.
- 1af2364: Localize the SuperAdmin UI: German (reference) and English message catalogs.

    Every hard-coded German string in the standard pages, components and composables
    now comes from a typed catalog. There is no `vue-i18n` dependency — the catalogs
    are plain typed objects, so a missing key is a compile error rather than a gap at
    runtime. German stays the default; nothing changes for existing apps that do not
    opt in.

    **Choosing the language** via `createSuperAdminApp()`:

    ```ts
    createSuperAdminApp({
        // …
        i18n: { locale: 'en' },
    });
    ```

    Pass a `Ref<SaLocale>` instead of a literal to switch at runtime (the handle
    exposes the same context as `handle.i18n`), and `i18n.overrides` to replace
    individual strings per locale without forking a page. Components read the
    catalog via `useSaMessages('<namespace>')` / `useSuperAdminI18n()`; outside a
    shell both fall back to German, so isolated mounts and unit tests need no setup.

    Switching the locale also re-renders sidebar labels and drawer sections, and
    moves date, number and currency formatting plus search/sort collation to the
    active locale.

    **Breaking (0.x minor):**

    - `DEFAULT_SECTION_ORDER` → `defaultSectionOrder(locale?)`. The drawer section
      names are locale-dependent, so a constant could not stay correct.

        ```diff
        -import { DEFAULT_SECTION_ORDER } from '@saasicat/ui-vue';
        +import { defaultSectionOrder } from '@saasicat/ui-vue';
        -buildSidebar(routes, DEFAULT_SECTION_ORDER);
        +buildSidebar(routes, defaultSectionOrder('en'));
        ```

    - `DEFAULT_PILOT_COPY` removed — the pilot dialogs resolve their defaults from
      the catalog. The `PilotCopy` type stays as the consumer override API.
    - Label-returning helpers reachable through the `./pages/*` and `./components/*`
      subpath exports take a trailing `locale` parameter and dropped their `…De`
      suffix: `formatDateDe`/`formatTsDe`/`formatRelativeDe` →
      `formatDate`/`formatTimestamp`/`formatRelative`, `BUNDLE_STATUS_META` →
      `bundleStatusMeta(status, locale)`, `STATUS_META` →
      `statusLabel(status, locale)` / `statusHint(status, locale)`.
    - Developer-facing error messages (missing `endpoint`, unregistered action
      handlers, integration bugs) are now English. They target integrators, not end
      users, so they are deliberately not translatable — update any test that
      asserts on the German wording.

    **New:**

    - `@saasicat/ui-vue/client` exports the i18n core: `SaLocale`, `SA_MESSAGES`,
      `resolveMessages`, `formatMessage`, `formatCurrency` and `defineMessages`.
    - `formatCurrency(amount, locale)` replaces nine copies of the same
      German-formatted euro helper. Whole amounts keep rendering without decimals
      (`29 €`), as before.
    - Tenant-facing pages (`@saasicat/ui-vue/pages-tenant/*`) keep their prop-based
      `TenantPlanSectionI18n` map but now ship an English default alongside the
      German one, selected by `defaultTenantPlanSectionI18n(locale)`.

### Patch Changes

- Updated dependencies [0c08fc3]
    - @saasicat/types@0.6.0

## 0.5.0

### Minor Changes

- 6c28b77: Layer the SuperAdmin UI package: framework-free client core, Quasar-free main entry, dedicated Quasar entry.

    **Breaking (0.x minor):** `createSuperAdminApp()`, `CreateSuperAdminAppOptions` and `SuperAdminAppHandle` moved from the main entry to `@saasicat/ui-vue/quasar`:

    ```diff
    -import { createSuperAdminApp } from '@saasicat/ui-vue';
    +import { createSuperAdminApp } from '@saasicat/ui-vue/quasar';
    ```

    Everything else keeps its import path — injection keys, shell option types and `buildNavigationGuard` now live in the Vue layer and stay exported from the main entry. The scaffolder template already uses the new path.

    New:

    - `@saasicat/ui-vue/client` — the framework-free core (BootLoader, ManifestLoader with ETag cache, nav builder, action registry, batch column fetcher, HTTP contract) as its own entry with zero Vue/Pinia/Quasar imports.
    - The main entry no longer executes any `quasar` import at module load — Quasar is now a truly optional peer dependency. (`pinia`/`vue-router` are still loaded by the main entry, unchanged, for the store factory and `ProjectPageHost`.)
    - UI notify port: standard pages emit toasts via the injected `UiNotify` port (`SUPER_ADMIN_NOTIFY_KEY`) instead of calling `$q.notify` directly. `createSuperAdminApp()` provides a Quasar-backed default (same behavior as before); override it with `createSuperAdminApp({ notify })`. Without a bootstrap the pages fall back to Quasar `Notify`.
    - Layer boundaries (client ← vue ← quasar/SFCs) are enforced via ESLint `no-restricted-imports` in CI.

    Scaffolder fixes (pre-existing bugs surfaced by an end-to-end build of the scaffolded app):

    - `main.ts` template passed `manifestGuard: { errorRoute }` without the required `ensureLoaded` — the scaffolded app did not compile. The template now wires the documented pattern: `services/platform-loaders.ts` (`createPlatformLoaders`) + `stores/manifest.ts` (`createManifestStore`) feed the manifest guard.
    - `vite.config.ts` template passed `sassVariables` as a plain relative path, which current sass versions resolve against the importing file inside `node_modules/quasar` — the production build failed. Now passed as an absolute `fileURLToPath` URL.

### Patch Changes

- @saasicat/types@0.5.0

## 0.4.0

### Patch Changes

- @saasicat/types@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [d758318]
    - @saasicat/types@0.3.0

## 0.2.1

### Patch Changes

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

- 32cca3b: Replace two backtracking-prone regexes with linear string scans (CodeQL `js/polynomial-redos`): the Prisma `//`-comment strip in `schema apply` and the trailing-slash trim of the billing `apiPrefix`. `@saasicat/ui-vue` now exports `trimTrailingSlashes`.
- Updated dependencies [c94b1fe]
    - @saasicat/types@0.2.0
