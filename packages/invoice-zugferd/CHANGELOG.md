# @saasicat/invoice-zugferd

## 1.0.0-rc.39

### Patch Changes

- Updated dependencies [2b8214d]
    - @saasicat/core@1.0.0-rc.39

## 1.0.0-rc.38

### Minor Changes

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

### Patch Changes

- ac4984f: A contract confirmation's columns and title keep to their place

    On the contract confirmation, the head of the minimum term ran into the net column, the rhythm ran
    into the minimum term, and the title ran past the edge of the page, because it ends in the contract's
    id. The columns now fit their text, and a head or a title wider than its place goes on in the next
    line. The same holds for an invoice's title and facts where the number's prefix is long. A word wider
    than its line, such as a long number, is broken behind the last hyphen that fits, or, where none
    does, after the last character that fits. Documents already archived stay as they were made.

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

- Updated dependencies [ed2f80e]
- Updated dependencies [0f9d14b]
    - @saasicat/core@1.0.0-rc.36

## 1.0.0-rc.35

### Patch Changes

- Updated dependencies [df7afab]
- Updated dependencies [08866e5]
    - @saasicat/core@1.0.0-rc.35

## 1.0.0-rc.34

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

- Updated dependencies [19e3b1a]
- Updated dependencies [4649257]
- Updated dependencies [c91b7a1]
    - @saasicat/core@1.0.0-rc.32

## 1.0.0-rc.31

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

- c9f2d68: A cancellation invoice and its replacement are rendered as what they are

    `SubscriptionInvoiceRecord` gains `correction`: on a cancellation invoice or a
    replacement, the invoice it corrects — its id, number and issue date —,
    whether it cancels or replaces it, and the reason given. Each line gains
    `correctedPosition`, the line it cancels or replaces. Both are `null` on an
    invoice issued for the charge journal's charges, which every stored invoice is
    until cancelling one arrives; `toSubscriptionInvoiceRecord` sets them.

    `zugferdInvoiceRenderer()` titles a cancellation "Stornorechnung", never
    "Gutschrift", states the cancelled amounts reversed on its page with nothing to
    pay, and writes its XML as a credit note (type `381`) stating them as the
    cancelled invoice did; a replacement is an invoice. Both name the invoice they
    correct by number and issue date (BT-25, BT-26) and the reason, and each line
    names the line it stands for (BT-127) (`SC-PRIC-089`). CI validates both with
    Mustang, beside a cancellation under the reverse charge.

    `@saasicat/tax-de`'s document check reads a cancellation as a credit note and
    refuses one whose type, figures, due date or reference to the corrected
    invoice are not what the invoice records, and an invoice that names one.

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

### Patch Changes

- Updated dependencies [c4ad49a]
- Updated dependencies [5f9d90b]
- Updated dependencies [dd102b5]
- Updated dependencies [917b4dc]
    - @saasicat/core@1.0.0-rc.26
