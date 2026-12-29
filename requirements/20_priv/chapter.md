---
title: What is kept, and what is never written down
---

Two questions a tenant and an operator both eventually ask: what does this system record about me,
and what does it throw away. The requirements below answer them, and one of them constrains
SaaSiCat itself — a record that survives has to be one that is safe to keep.

### SC-PRIV-001 — Nothing that could cause harm is written to a log

🟢 🔒 No passwords, tokens, keys, session secrets or complete sensitive payloads, and no personal data
beyond what a diagnosis needs. A production failure needs context, not secrets.

_Source:_ internal engineering guidelines

### SC-PRIV-002 — A network address is recorded as a fingerprint, never in the clear

🟢 🔒 In the anti-abuse trail and in the record of registration steps alike.

_Source:_ release 1.0.0-rc.7

### SC-PRIV-003 — Passwords and verification codes cannot be read back out of storage

🟢 🔒

_Source:_ release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/registration-helpers.test.js`
    - verifyOtpCode returns false on a broken hash (no throw)
- `packages/nest/tests/registration-service.test.js`
    - start() stores OTP only as a hash, never in plaintext

<!-- END proof -->

### SC-PRIV-004 — The record of a registration carries no address, password or code in the clear

🟢 🔒 Recording the address would make the trail itself a way to find out who has an account.

_Source:_ release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/registration-service.test.js`
    - start() stores OTP only as a hash, never in plaintext

<!-- END proof -->

### SC-PRIV-005 — Payment details are kept masked

🟢 🔒 SaaSiCat records how a tenant would pay, not enough to pay as them.

_Source:_ `docs/explanation/data-model.md`

### SC-PRIV-006 — A record that history depends on is retired, not deleted

🟢 🔒 Plans, add-ons, promotional codes and catalogue entries are withdrawn from use and kept. Only
an unpublished draft is removed outright.

_Source:_ `docs/explanation/data-model.md`

### SC-PRIV-007 — An abandoned registration is removed rather than kept in a reduced form

🟢 🔒 The address it holds is exactly the thing that has to become usable again.

_Source:_ release 1.0.0-rc.7

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/registration-service.test.js`
    - runCleanup() deletes expired, leaves active alone
    - runCleanup() frees the email again after deletion → repeated start() works

<!-- END proof -->

### SC-PRIV-008 — Failed attempts are part of the record, not only successful ones

🟢 🔒

_Source:_ `docs/explanation/data-model.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/registration-service.test.js`
    - audit: verifyOtp success → OTP_VERIFIED, wrong → OTP_VERIFY_FAILED

<!-- END proof -->

### SC-PRIV-009 — A migration that would destroy data stops and says what it found

🟢 🔒 Rather than merging rows nobody meant to merge, or discarding them. Which of two colliding
records survives is not a decision a migration takes on its own.

_Source:_ `docs/guides/upgrade-to-1.0.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - a migration that would merge rows stops instead
        - two project keys stop it, and the message names them
        - and the installation is exactly as it was afterwards
        - and the installation is exactly as it was afterwards
    - a line item learns the money it was booked with
        - a contract with ${what} stops the migration and is named

<!-- END proof -->

### SC-PRIV-010 — History is not rewritten

🟢 🔒 A period a tenant was already billed for is left as it stands, even by a correction that would
otherwise be tidier. Rewriting it changes what the record says happened.

_Source:_ #222 · `docs/guides/upgrade-to-1.0.md`

### SC-PRIV-011 — Contracts, invoices and payments outlive the tenant they were for

🟢 💰 They belong to the subscriber (`SC-SCOPE-012`) and are kept
for as long as they have to be.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/what-the-subscriber-keeps-outlives-the-deletion.test.js`
    - the subscriber's commercial record
        - outlives the tenant's deletion whole, and the charge not yet invoiced is invoiced after it
        - taken by a store stops the deletion there: the record stays open and halted, naming the
          store, and no later store erases
        - taken by a store whose count after it failed is laid at that store on the next run, before
          any later store erases
        - that grew while a store erased lost nothing, and the deletion closes
- `examples/notesapp/tests/integration/a-tenants-erasure-leaves-its-subscribers-record.integration.test.mjs`
    - the notes app's eraser on PostgreSQL
        - takes the tenant's own rows and leaves the subscriber's commercial record whole, and what
          the platform keeps of the tenant

<!-- END proof -->

### SC-PRIV-012 — A record kept for tax purposes is not deleted automatically

🟢 💰 A retention period in configuration can be set too short,
and the first one runs out years from now. Removing records whose period has passed is a later
and deliberate addition.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/what-the-subscriber-keeps-outlives-the-deletion.test.js`
    - the subscriber's commercial record
        - outlives the tenant's deletion whole, and the charge not yet invoiced is invoiced after it
        - taken by a store stops the deletion there: the record stays open and halted, naming the
          store, and no later store erases
        - taken by a store whose count after it failed is laid at that store on the next run, before
          any later store erases
        - that grew while a store erased lost nothing, and the deletion closes
- `examples/notesapp/tests/integration/a-tenants-erasure-leaves-its-subscribers-record.integration.test.mjs`
    - the notes app's eraser on PostgreSQL
        - takes the tenant's own rows and leaves the subscriber's commercial record whole, and what
          the platform keeps of the tenant

<!-- END proof -->

### SC-PRIV-013 — A subscriber with no live tenant and no claim left keeps only what its documents need

🔵 _(Superseded on 2026-12-02 by `SC-PRIV-028`.)_ 🔒 Its tenant was its only live one
(`SC-SCOPE-012`), and every contract and invoice carries its own copy of the subscriber's details
(`SC-PRIC-092`, `SC-AUD-020`). A claim is left while a charge is not yet on an invoice, while an
invoice is open, while a credit is still to be refunded, and until the latest end of the reversal
period among all its payments (`SC-PRIC-084`); until then the contact data and the gateway reference
needed to collect or refund stay. How long a payment can be reversed depends on how it was made and
is not something SaaSiCat can observe, so the installation names that period in `config/saas.yaml`,
counted from each payment. Each payment keeps the end of its period as the setting stood when the
payment was recorded, so shortening the period later never brings an earlier payment's end forward,
and a newer payment with a shorter period never ends the claim an older one still holds. The reading
errs towards keeping the data a little longer rather than losing a claim.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need

🔵 _(Superseded on 2026-12-21 by `SC-PRIV-032`.)_ 🔒 Its tenant was its only live one
(`SC-SCOPE-012`), and every contract and invoice carries its own copy of the subscriber's details
(`SC-PRIC-092`, `SC-AUD-020`). A claim is left while a charge is still to be invoiced
(`SC-PRIC-048`), while an invoice is open or still to be refunded, while a credit is still to be
paid out, and until the latest end of the reversal period among all its payments (`SC-PRIC-084`);
until then the invoice email, the address and the payment methods stay. Then the subscriber loses
its invoice email, its address but the country, every payment method and every setup of one, and the
recipients of the notices its tenants were sent. The gateway forgets it first: each of its payment
methods is detached there and the customer deleted, and the platform's own side is forgotten only
for a customer the gateway confirmed gone, so a run that stops halfway leaves nothing at a gateway
that nobody remembers. It keeps its customer number, its legal name, its tax identifiers, the checks
of its VAT id and its tax origin. What its documents carry stays with them, the address each was
delivered to included.

How long a payment can be reversed depends on how it was made and is not something SaaSiCat can
observe, so the installation names it for each payment method in `config/saas.yaml`
(`SC-CFG-039`), and each payment keeps the end of its period as the setting stood when it was
recorded: shortening the period later never brings an earlier payment's end forward, and a newer
payment with a shorter period never ends the claim an older one still holds. Nothing is forgotten
in a database the installation did not mark as its own (`SC-PRIV-021`), and nothing while a
customer is at a gateway account the file no longer names. A tenant linked or a claim arisen while
a reduction is under way ends it, and what was not yet forgotten stays. Each reduction is recorded
with the subscriber in numbers, and the subscriber's record shows what is still kept, which claim
keeps it and what was forgotten when (`SC-ADM-021`). The reading errs towards keeping the data a
little longer rather than losing a claim; a reversal that arrives after the period finds no contact
data and is the operator's to reconcile (`SC-ADM-039`).

_Source:_ #339 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need

🟢 🔒 Its tenant was its only live one (`SC-SCOPE-012`), and every
contract and invoice carries its own copy of the subscriber's details (`SC-PRIC-092`, `SC-AUD-020`).
A claim is left while a charge is still to be invoiced (`SC-PRIC-048`), while an invoice still owes
something that is not written off (`SC-PRIC-125`) or is still to be refunded, while a credit is
still to be paid out, and until the latest end of the reversal period among all its payments
(`SC-PRIC-084`); until then the invoice email, the address and the payment methods stay. Then the
subscriber loses its invoice email, its address but the country, every payment method and every
setup of one, and the recipients of the notices its tenants were sent. The gateway forgets it first:
each of its payment methods is detached there and each customer it has there deleted, and the
platform's own side is forgotten only for a customer the gateway confirmed gone, so a run that stops
halfway leaves nothing at a gateway that nobody remembers. It keeps its customer number, its legal
name, its tax identifiers, the checks of its VAT id and its tax origin. What its documents carry
stays with them, the address each was delivered to included.

How long a payment can be reversed depends on how it was made and is not something SaaSiCat can
observe, so the installation names it for each payment method in `config/saas.yaml` (`SC-CFG-039`),
and each payment keeps the end of its period as the setting stood when it was recorded: shortening
the period later never brings an earlier payment's end forward, and a newer payment with a shorter
period never ends the claim an older one still holds. Nothing is forgotten in a database the
installation did not mark as its own (`SC-PRIV-021`), and nothing while a customer is at a gateway
account the file no longer names. A tenant linked or a claim arisen while a reduction is under way
ends it, and what was not yet forgotten stays. Each reduction is recorded with the subscriber in
numbers, and the subscriber's record shows what is still kept, which claim keeps it and what was
forgotten when (`SC-ADM-021`). The reading errs towards keeping the data a little longer rather than
losing a claim; a reversal that arrives after the period finds no contact data and is the operator's
to reconcile (`SC-ADM-039`).

_Source:_ #339 (decided 2026-12-15) · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-prisma/tests/integration/rls-bypass.integration.test.js`
    - under a forced tenant policy the run reduces every tenant’s former customer, and nobody else
        - outside the bypass the policy hides every link: a subscriber with a tenant reads as one
          without
        - the run reduces the former customer of each tenant and leaves the one with a tenant whole
        - the recipients of the notices of both former tenants are forgotten, each counted
- `packages/core/tests/a-payment-is-reversible-to-the-end-of-its-last-day.test.js`
    - the end of a payment’s reversal period
        - ${what}: last day ${lastDay}
        - ends with the last moment of the day it names, in the zone
        - is counted in UTC by an installation whose file names no zone
        - is refused for ${what}
- `packages/core/tests/a-subscriber-keeps-its-data-while-a-claim-is-left.test.js`
    - what is left between a subscriber and the operator
        - is nothing where nothing is left
        - a charge not yet on an invoice › is a claim until an invoice names it
        - a charge not yet on an invoice › of nothing at all is none: a free plan never invoices it
        - a charge not yet on an invoice › of nothing beside one of 49 € is one claim, for the
          invoice they share
        - a charge not yet on an invoice › booked at two moments is two claims, one per invoice to
          come
        - an invoice › open is owed by its total
        - an invoice › paid in part is owed by what is left
        - an invoice › whose payment was reversed is owed again
        - an invoice › paid is none
        - an invoice › of nothing is none
        - an invoice › cancelled is none, its cancellation invoice too, and its open replacement
          owes
        - an invoice › open and owing ${owed} is ${claims} claim(s)
        - an amount the subscriber is owed › by an invoice whose total is negative is to be refunded
          before its credit exists
        - an amount the subscriber is owed › by that invoice’s credit is the credit’s, never both
        - an amount the subscriber is owed › as a credit with ${open} open is ${claims} claim(s)
        - a refund › ${status.toLowerCase()} at the gateway is ${claims} claim(s)
        - a refund › not yet settled is a claim of its whole amount
        - a refund › that failed holds by the credit it opened again, and by nothing else
        - a refund › of a credit already refunded once holds while it is not settled, the first not
        - a refund › of part of a credit holds beside what is still open of it
        - a payment › is a claim through the last moment of its last day
        - a payment › is none ${what}
        - a payment › made long ago by direct debit holds after a newer card payment has ended
        - is named charges first, then invoices, credits, refunds and payments
    - whether a subscriber is to be reduced
        - with ${state}: ${expected.kind}
    - where a subscriber’s reduction stands
        - a subscriber with a live tenant is live, whatever the mark says
        - a reduced subscriber says what it lost, whatever the mark says now
        - one with nothing to forget, ${what}, holds nothing
        - one reduced before that holds something again is due again
        - a claim holds it, and names itself
        - with no claim left it is due
        - in a database ${what}, one ${verdict.kind} is halted
        - a gateway account the file no longer names halts it
        - the mark is named before the gateway account
        - a begun reduction › runs, with the customers still to be forgotten at the gateway
        - a begun reduction › a run let go after a failure still runs, and names the failure
        - a begun reduction › runs on though a tenant was linked since: its close abandons it
        - a begun reduction › is halted by ${what}
    - what a reduced subscriber loses of its contact data
        - is every contact field but the country, which its tax origin needs
- `packages/core/tests/a-subscribers-reduction-as-the-operator-reads-it.test.js`
    - a claim, as the operator reads it
        - names an invoice that owes by its number, with what it owes and in which currency
        - names an invoice to refund by its number, and a credit by what is open of it
        - names a refund the gateway has not settled by its amount and currency
        - names charges on no invoice yet by the day they were booked on, in the installation’s zone
        - names the last whole day a payment can be reversed on, in the installation’s zone
        - carries no identifier of the platform’s or of a gateway
    - where a reduction stands, as the operator reads it
        - is the status as decided, for a status that says nothing more
        - writes the moments of one under way as text, with its last failure
        - says what a reduced subscriber lost, and when
    - the reductions of a subscriber, as the operator reads them
        - are handed out in the order given, with their numbers and without a reference
        - say why an abandoned one was abandoned
- `packages/core/tests/an-invoice-nobody-will-pay-is-written-off.test.js`
    - an invoice written off keeps nothing of its subscriber
        - and holds its data no longer, while what a reversal opened holds it
- `packages/nest/tests/a-payment-keeps-the-end-of-its-reversal-period.test.js`
    - a payment recorded in an installation in Berlin
        - by card keeps midnight after the last of its 120 days there
        - by direct debit keeps midnight after the last of its 397 days there
        - keeps its end where the operator shortens the period afterwards
    - the end of a reversal period
        - is counted from the day the payment was recorded on in the installation’s zone
        - is midnight there whatever the clocks did in between
        - ends at midnight after a day the clocks made shorter or longer
        - is counted in UTC where the installation names no zone
        - is the same for every moment of the day the payment was recorded on
    - a payment by a method the installation names no period for
        - keeps the longest period the installation names, and the log names the key
        - is never given a shorter period than another method’s
        - keeps the longest period known where the installation names none at all
- `packages/nest/tests/a-reversal-after-the-reduction-opens-what-was-paid.test.js`
    - a payment taken back after its subscriber was reduced
        - opens what it settled alone, writes to nobody and collects nothing
        - is written off by the operator as an entry of its own beside the earlier one
- `packages/nest/tests/a-subscriber-is-reduced-once-no-claim-is-left.test.js`
    - a subscriber with whom nothing is left
        - is reduced by one run: at the gateway first, then its contact, its payment methods and the
          recipients of its notices
        - is recorded in the audit log once, by the run, in numbers and with no person
        - is left alone by the next run: nothing is asked, begun or recorded again
        - with no customer at any gateway is reduced without one being asked
    - a subscriber something is still left with
        - keeps everything to the last moment its payment can be reversed, and is reduced at the end
          of it
        - keeps everything while its invoice still owes, whatever the day
        - keeps everything while a refund of its credit is not settled at the gateway, and is
          reduced once it succeeded
        - is no candidate while a tenant is linked to it
    - the installation's mark
        - holds every reduction in a database that is not marked: nothing is begun, no gateway is
          asked, and the log says so once a day
        - holds them in a database marked as another installation
        - changed between two customers stops before the second: the reduction stays open, let go
          for the next run
    - a gateway that does not confirm
        - leaves the platform side as it is: the failure is kept as a code, and the next run asks
          only what is left
        - in time keeps the claim until its lease runs out, so no second run asks beside the call
        - is waited for under a claim taken when the subscriber’s turn came, not when the run began:
          a second run inside the lease finds it held
        - lets go of the claim it took where it fails in a run that began long before
        - because its account is no longer configured holds the subscriber, and nothing of it is
          forgotten
    - what changed while the gateways were asked
        - a tenant linked meanwhile abandons the reduction: the contact stays, and the audit log
          says why
        - a tenant linked between the last reading and the close keeps the recipients of its notices
        - a claim that arose meanwhile abandons it: the contact stays
    - what changed between two runs
        - a tenant linked since abandons the reduction under way: no gateway is asked again, and
          what it held is kept
        - a claim arisen since abandons it the same way, and the subscriber is held from then on
    - several runs
        - at once reduce a subscriber once: each gateway customer is asked once, and one of them
          closes
        - take over a reduction a run died with once its claim is older than the lease, and not at
          the lease itself
        - go on with the other subscribers where one cannot be read
- `packages/nest/tests/an-operator-reads-what-a-subscriber-still-keeps.test.js`
    - what a subscriber without a tenant still keeps, as the operator reads it
        - is kept by a payment that can still be reversed, named by the last whole day of its period
        - is kept by an invoice that still owes, named by its number, what it owes and its currency
        - is kept by a refund the gateway has not settled, named by its amount and currency
        - is due from the moment the last reversal period ends, as the run reads it
        - says what was forgotten once the run reduced it, in numbers and with no reference
        - is held in a database that is not marked as the installation’s, as the run holds it
        - is held where a customer is at an account the installation no longer names
        - is under way after a run a gateway failed in: since when, what is left, and the failure by
          its code
        - says nothing is kept where nothing is
        - says a subscriber with a tenant is live, whatever it holds
        - refuses a subscriber there is not, by code
- `packages/nest/tests/an-operator-reads-where-a-deletion-stands.test.js`
    - what a subscriber still keeps is served beside its deletions
        - with the tenants and their billing, the route answers where the reduction stands
        - a subscriber there is not is answered as not found, by code
        - the subscriber is read outside the tenants' row-level policy
- `packages/nest/tests/the-claims-of-a-subscriber-are-read-once-for-the-run-and-the-record.test.js`
    - the verdict on a subscriber
        - is none where there is no such subscriber
        - is live while a tenant is linked, and its claims are read all the same
        - is that it holds nothing to forget, whatever claim is left
        - is held with the claims that keep it, and due once none is left
    - what keeps a subscriber
        - is a charge no invoice names yet, of its own and of no other subscriber under the
          subscription
        - is an invoice that still owes, with what it owes, and no longer its charges
        - is a payment to the last moment before its reversal period ends, and not at its end
        - is a credit still to be paid out, beside the payment that left it
    - a refund of a credit
        - not yet settled at the gateway keeps the subscriber after every payment’s period, by its
          amount
        - of the first payment keeps it just as one of the payment that left the credit
        - that succeeded keeps nothing
        - that ${what} keeps the subscriber by the credit it opened again, and by nothing else
- `packages/nest/tests/the-record-reads-what-is-written-off.test.js`
    - the claims of a former customer whose invoice is written off
        - hold the subscriber no longer for what is written off
        - hold it for what a reversal opened again after the write-off
- `packages/nest/tests/what-becomes-of-a-page-is-recorded.test.js`
    - the reversal period of a payment made on a page
        - is that of what was paid with (${type}), not of the payment method in use
        - begins when a direct debit arrives, not when it was made
        - is the longest there is where SaaSiCat does not know what was paid with, and the log says
          so
        - of a collection stays that of the payment method it was collected with
- `packages/payment-stripe/tests/a-customer-is-forgotten-at-stripe.test.js`
    - a customer is forgotten at Stripe
        - each payment method is detached, then the customer is deleted
        - a customer with no payment method is deleted all the same
    - what is gone already is done
        - a payment method Stripe no longer knows is passed over
        - a payment method that vanished between the read and the detaching is passed over
        - a customer deleted already resolves, as a repeat after a lost answer finds it
        - a run that stopped after the first payment method does the rest
    - a payment method that is no longer this customer’s
        - is not detached where it is ${what}
    - what Stripe cannot confirm is thrown, and the customer is not reported gone
        - where ${what}, with nothing asked after it
- `packages/ui-vue/tests/component/subscriber-record-shows-what-it-still-keeps.test.ts`
    - the subscriber’s record shows what the subscriber still keeps
        - a subscriber kept by its claims: the invoice with what it owes, and the last day of a
          payment’s period
        - a subscriber that was reduced: when, what it lost, and the record of it
        - a reduction held by the installation’s mark says what holds it
        - a reduction under way says since when, what is left at the gateway, and what failed last
        - a subscriber with a live tenant and no reduction recorded has no such section
        - a subscriber that came back shows the reduction abandoned for it, and no state
        - where the platform does not serve the deletions, nothing is asked and no section is shown
        - a read that fails says so in the section, and reads again on request
- `packages/ui-vue/tests/what-a-subscriber-still-keeps-is-worded.test.js`
    - where a subscriber’s reduction stands, in words
        - says nothing of a subscriber with a live tenant
        - says in one sentence that nothing is kept, and that everything is due
        - names every claim that keeps the data: the invoice and its amount, the day, never an
          identifier
        - says what holds a reduction, each reason in its own sentence
        - says since when one is under way, and only then what is left and what failed
        - says when a subscriber was reduced and what it lost, leaving out what it lost none of
        - words each state in German as well, with the field names of the master data
        - has a tone for every state it words
    - the reductions of a subscriber, in words
        - are none where none was begun
        - say of one that closed when it began and closed, and what it forgot
        - say of one under way only that it began
        - say why one was abandoned, and that it forgot nothing where it forgot nothing
        - keep the order they are given in
- `examples/notesapp/tests/integration/a-subscriber-is-reduced-once-nothing-is-left.integration.test.mjs`
    - a former customer of the notes app on PostgreSQL
        - keeps everything to the last moment its payment can be reversed, and the record names the
          last day
        - is reduced at the end of the period: the gateway first, then its contact but the country,
          its payment method and the recipient of its notice
        - keeps its commercial record, and each document the address it was delivered to
        - says in its record what was forgotten, in numbers, and the next run finds nothing to do
- `examples/notesapp/tests/integration/an-invoice-nobody-will-pay-is-written-off.integration.test.mjs`
    - an invoice of a former notes app customer written off on PostgreSQL
        - keeps the subscriber while the invoice is owed
        - is written off with its reason on the installation’s day, and the invoice stays as it was
          issued
        - is refused a second time, as an invoice that owes nothing
        - lets the next run reduce the subscriber, which keeps the entry and its reason

<!-- END proof -->

### SC-PRIV-014 — A tenant is deleted through the application, which first names what to keep

🔵 _(Superseded on 2026-11-15 by `SC-PRIV-022`.)_ 🔒 The application erases all of the tenant's data
and files, records it locks against deletion included, and provides a full export. Beforehand it
reports what the tenant has to keep for obligations of its own, such as receipts under a retention
period, and that report does not stop the deletion: keeping those records is the tenant's
obligation, not the operator's, and the read-only period of `SC-CANC-027` is the time to take them
along. SaaSiCat decides when, asks for confirmation and records that it happened. Deleting a single
record inside the application, such as a member or a case, still honours the application's own
locks.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIV-015 — A tenant's deletion leaves a record with the subscriber that names no person

🔵 _(Superseded on 2026-11-15 by `SC-PRIV-023`.)_ 🔒 What was deleted, when and by which run, as
counts per category. A deletion earlier than announced also records the announced date, the reason
and that the operator confirmed it against that date (`SC-ADM-020`). It is kept with the subscriber
rather than in the audit log, which an installation may prune.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIV-016 — Erasing a tenant's data or files is refused unless exactly one tenant is named

🟢 🔒 An empty or missing tenant identifier would reach every
tenant at once, so such a request is refused before anything is erased.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-tenant-is-erased-only-when-one-tenant-is-named.test.js`
    - a tenant identifier is checked as it was given
        - nothing given is missing
        - a value that is not text is named as such, a list of one tenant included
        - empty text and spaces alone are blank
        - a space or a line break around it is refused, not trimmed
        - the longest identifier is allowed, one character more is not
        - a slug or a uuid names one tenant
    - an eraser asks first
        - one tenant named passes
        - anything else is refused, naming the problem
        - the refusal does not repeat the value, which may be anything
- `packages/nest/tests/a-tenant-is-deleted-on-its-day-and-only-there.test.js`
    - the tenant a store is asked about
        - is never one an end names as nobody
- `examples/notesapp/tests/the-notes-app-erases-one-tenant.test.mjs`
    - the notes app's eraser
        - refuses what does not name exactly one tenant before it asks the database anything

<!-- END proof -->

### SC-PRIV-017 — A tenant is deleted only after its full export was offered in the read-only period

🔵 _(Superseded on 2026-11-15 by `SC-PRIV-024`.)_ 🔒 The offer, the reminders sent and the tenant's
acknowledgement, where it gave one, are part of the deletion record (`SC-PRIV-015`). An
acknowledgement that never comes does not stop the deletion.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

### SC-PRIV-018 — A tenant's deletion can safely run again, and is done only once every store confirms

🟢 🔒 Data and files live in different stores, and a call can time
out after it has already erased. Each eraser treats what is already gone as done, a run that stops
partway is reported and repeated rather than left half-finished, and the deletion record
(`SC-PRIV-029`) is written only when every store has confirmed. Once a run has begun the tenant is
being deleted: nobody writes to it any more, the operator acting as the tenant included
(`SC-ADM-062`). Before its first destructive call, each store counts what it is about to erase and
keeps those counts with the run, so a call whose answer was lost, and a repeat that finds the store
already empty, still leave the counts that were erased rather than a record that nothing was
deleted.

_Source:_ #276 · `docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md`

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-tenant-is-deleted-on-its-day-and-only-there.test.js`
    - the beginning of a deletion
        - records the deletion and holds the tenant back in one transaction: where it fails, neither
          stands
        - keeps what the tenant was told to keep, and stops at lines nobody can read
    - the stores
        - all count before the first erases, each in the order the application lists them
        - a count nobody can read stops the deletion before anything is erased
        - listed otherwise than when the deletion began, stop it before anything more is erased
    - a deletion broken off
        - goes on after the store that confirmed, and keeps the code of the failure, never its
          message
        - by a store that did not answer in time is left to it until the claim goes stale; the
          counts it took first stand
    - two instances at once
        - begin a deletion once, and each store is asked once
        - going on with a deletion begun before, one claims it and the other leaves it
- `packages/nest/tests/an-operator-joins-a-returning-customer.test.js`
    - a join while a deletion of either subscriber's tenants is under way
        - is refused into a subscriber whose tenant is being deleted, naming it, and nothing moves
        - is refused from a subscriber whose tenant is being deleted, naming it
        - is made once that deletion has closed
        - is made where only an unrelated subscriber's tenant is being deleted
- `examples/notesapp/tests/integration/a-tenants-erasure-leaves-its-subscribers-record.integration.test.mjs`
    - the notes app's eraser on PostgreSQL
        - erasing the tenant again is done, and changes nothing
- `examples/notesapp/tests/the-notes-app-erases-one-tenant.test.mjs`
    - the notes app's eraser
        - erasing a tenant already gone is done, and erases nothing of another

<!-- END proof -->

### SC-PRIV-019 — Once its subscription has ended, a tenant's administrator takes its full export

🔵 _(Superseded on 2026-11-14 by `SC-PRIV-020`.)_ 🔒 From the moment the end of the tenant's
subscription is recorded (`SC-CANC-027`) until its data is deleted, a user holding the tenant's
administrator role downloads the tenant's full export as one file, which the application produces.
The tenant's other users cannot, since it holds every user's data. Before the end is recorded the
export is refused with a stable code, as the tenant still works in the application; after the
deletion day it is still offered while the data is there. A suspension or a deletion under way
refuses it as it refuses every request of the tenant's users (`SC-ADM-055`). The tenant is always
the session's, never one the request names. The application is asked on every download; the download
is recorded only once the application has handed the whole file over, and the file is sent only once
its download is recorded, so a file never leaves without its record and a record never claims a file
the application did not produce. Every download is a record of its own, with its moment and who took
it, kept beside the end; it is the tenant's acknowledgement that `SC-PRIV-017` names. A download
shows that the file was produced for that request; it cannot show that it was saved.

_Source:_ #337 (decided 2026-11-12)

### SC-PRIV-020 — A tenant's administrator takes its full export, from the platform or the application

🟢 🔒 From the moment the end of the tenant's subscription is recorded (`SC-CANC-027`) until its data
is deleted, a user holding the tenant's administrator role is offered the tenant's full export as
one file, which the application produces. The tenant's other users are not, since it holds every
user's data, and neither is the operator acting as the tenant. Before the end is recorded the export
is not offered, as the tenant still works in the application; after the deletion day it is still
offered while the data is there. The tenant is always the session's, never one the request names.
The application either hands the file over for the platform to serve, or declares that it delivers
the export from a download of its own; it does not start with neither, nor with a declaration naming
anybody else as delivering it. Where the platform serves the file, a suspension or a deletion under
way refuses the download as it refuses every request of the tenant's users (`SC-ADM-062`), and any
other download outside these rules is refused with a stable code; the application is asked on every
download, the download is recorded only once the application has handed the whole file over, and the
file is sent only once its download is recorded, so a file never leaves without its record and a
record never claims a file the application did not produce. Where the application delivers it, who
may download it from its own route is the application's to decide, and the platform records a
download once the application reports that the whole file has gone out, at least one byte of it —
only for the session's tenant, taken by its administrator rather than the operator, with an end
recorded; otherwise it records nothing and says why with a stable code. There the file has left
before its record is written, so a download that broke off, or that the application does not report,
leaves no record. On either path a `HEAD`, which carries no file, is answered `405` and records
nothing. Either way every download recorded is a record of its own, with its moment, who took it and
its size, kept beside the end; it is the tenant's acknowledgement that `SC-PRIV-024` names. A
download shows that the file was produced or delivered for that request; it cannot show that it was
saved.

_Source:_ #337 (decided 2026-11-12) · #512 (decided 2026-11-14)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-ended-subscription-names-its-days-and-offers-the-export.test.js`
    - the export is offered to the administrator only where the route serves it
        - read-only for an ended subscription whose end is recorded, the export wired: offered
        - to the administrator of a pilot, who is told no day: offered once its end is recorded
        - to a user who is not the administrator: not offered
        - where the application wired no export: not offered
        - while the end is not recorded yet: not offered
        - a suspended tenant whose subscription ended: not offered
        - a tenant being deleted whose subscription ended: not offered
        - read-only for an unpaid invoice alone: not offered
        - an open tenant: not offered
        - asked without saying who asks, as an untyped caller may: not offered
- `packages/nest/tests/a-route-that-costs-money-asks-for-the-role.test.js`
    - who of a tenant may do what
        - the reads that are the administrator's alone are these, and ask for the role
- `packages/nest/tests/a-tenant-takes-its-export-before-its-deletion.test.js`
    - a tenant's administrator takes its export once its subscription ended
        - the file goes out as the application produced it, under its name
        - the download is recorded beside the end, with the moment, who took it and the bytes handed
          out
        - and written to the audit log under a key the audit page can name
        - the route records who took it from the session
        - a session without an email is still recorded by the user it names, whatever context the
          request claims
        - every download is a record of its own, the oldest first
        - the application is asked again for every download
        - is still offered after the deletion day, while the data is there
        - of two ended subscriptions, the latest end is the one the download is recorded for
    - the export is offered only once an end is recorded
        - a tenant that is open is refused, and the application is not asked
        - a tenant read-only for an unpaid invoice, with no end, is refused
        - a tenant held for an ended subscription whose end is not recorded yet is refused
        - an end whose reason was lifted offers nothing any more
    - a file never leaves without its record, and no record claims a file not produced
        - an application that fails is refused with a stable code, and nothing is recorded
        - an answer whose content is not bytes is refused, and nothing is recorded
        - a media type a header cannot carry is refused before anything is recorded
        - an empty file is refused, and nothing is recorded
        - an answer without a file name is refused, and nothing is recorded
        - a download that cannot be recorded sends no file and writes no audit entry
        - an audit log that fails leaves the download recorded and sent
    - one export of a tenant at a time, since each is held in memory as a whole
        - a second request while the first is produced is refused, and the application is asked once
        - once the first has arrived, the next request is served
        - where the application failed, the next request is served
        - where the download could not be recorded, the next request is served
        - another tenant is not held up by one being produced
    - the export is the session's tenant's alone
        - a request naming another tenant anywhere but its session is answered for its session
        - another tenant's end, recorded under a reason of its own, offers its own export only
        - a reason naming another tenant's subscription offers nothing
    - the file name the application gives is not trusted for the header
        - path separators, quotes and line breaks are replaced
        - an empty name is offered as the export
    - where the route is checked
        - it carries no access mark, so a read-only tenant reads it as a GET
        - it stays behind the tenant's guard and the administrator's
        - a user of the tenant without the role is refused, and its administrator let through
        - a tenant read-only because its subscription ended is let through
        - a tenant whose subscription ended and that is suspended is refused
        - a tenant whose subscription ended and that is being deleted is refused
    - the operator does not take the export in the tenant’s name
        - a user holding SUPER_ADMIN is refused with a code of its own, and nothing is asked or
          recorded
        - the operator the application's check let through as acting is refused, whatever role the
          session carries
        - a request the application checked as a tenant user’s is not taken for the operator’s
        - is not offered the export on either read of the tenant’s state
    - the state a user reads offers the export exactly where the route serves it
        - for the administrator, offered where it is served and nowhere else
        - for a user without the role, offered nowhere, and served nowhere
        - for the operator, offered nowhere, and served nowhere
        - where the application wired no export, nothing is offered
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the application's export, which the ends cannot start without
        - serving tenants without it, the start is refused with one sentence naming the option, the
          port and why
        - given, nothing is refused
        - without tenant billing, it is not asked for
        - tenant billing wired by hand with the ends and without it does not start, naming the
          option and the port
        - given, the route is mounted and the export is asked through the port given
    - the declaration that the application delivers the export itself
        - stands in for the port: nothing is refused
        - naming anybody else as delivering it, the start is refused in one sentence naming the
          application
        - tenant billing wired by hand with a declaration naming anybody else does not start
        - the refusal of a start with neither names both ways
        - mounts no route of the platform for the export, and asks no port
        - hands the application the service it records each delivered download through
        - where the platform serves the export, its route is mounted and no such service handed out
        - tenant billing wired by hand with it mounts no route for the export either
- `packages/nest/tests/the-application-delivers-the-tenants-export.test.js`
    - the application records a download it delivered in full
        - it is recorded beside the end, with the moment, who took it from the session and the bytes
          that went out
        - the application is answered the download as recorded
        - and written to the audit log as a download the platform serves is
        - every delivery is a record of its own, the oldest first
        - is still recorded after the deletion day, while the data is there
        - of two ended subscriptions, the latest end is the one the download is recorded for
        - one at a time is the application’s to keep: two deliveries reported together are both
          recorded
        - an audit log that fails leaves the download recorded, and says so in the server log
        - a download that cannot be recorded is thrown as it is, and writes no audit entry
    - a delivery is recorded only once an end is recorded
        - ${state}: refused as not offered, and nothing is recorded or audited
        - an end whose reason was lifted records nothing any more
    - only a whole file is recorded
        - one byte is a file, and is recorded
        - ${what}: refused as an export not delivered, and nothing is recorded or audited
    - a HEAD carries no file, so it records nothing
        - ${method}: refused as the method the export is not taken by, and nothing is recorded or
          audited
    - the operator does not record a download in the tenant’s name
        - a user holding SUPER_ADMIN is refused with a code of its own, and nothing is recorded
        - the operator the application's check let through as acting is refused, whatever role the
          session carries
        - a request the application checked as a tenant user’s is recorded as the administrator’s
        - a user of the tenant without the administrator’s role is refused, and nothing is recorded
        - a session that names no user is refused, and nothing is recorded
    - the state a user reads says who delivers the export
        - to the administrator, the application, where it delivers the export
        - to the administrator, the platform, where it serves the export
        - to anybody who is not offered the export, nobody
        - while no end is recorded, nobody
    - the download recorded is the session's tenant's alone
        - a request naming another tenant anywhere but its session is answered for its session
        - another tenant's end, recorded under a reason of its own, records its own download only
- `packages/nest/tests/the-compiler-asks-for-what-serving-tenants-needs.test.js`
    - the options of an application that serves tenants
        - compile with the declaration that the application delivers the export itself
        - do not compile with a declaration naming anybody else as delivering it
- `packages/nest/tests/the-days-and-downloads-of-an-ended-subscription-are-shown.test.js`
    - the operator's page names the day and every download of the export
        - the deletion day, and every download with its moment and who took it, the oldest first
- `packages/nest/tests/the-tenants-export-over-http.test.js`
    - the tenant's export over HTTP, on Express and on Fastify
        - a GET hands the administrator the file and records the download
        - the operator the application says is acting as the tenant is refused, and nothing is asked
          or recorded
        - a user holding SUPER_ADMIN is refused as the operator
        - a HEAD is refused with the method the route allows, and asks and records nothing
- `packages/ui-vue-tenant/tests/component/a-held-back-tenant-reads-why.test.ts`
    - the tenant's export, taken from the banner
        - is offered to its administrator as a button named for what it downloads, reached from the
          keyboard
        - downloads the export and saves it under the name the server offers
        - is busy while it downloads, and cannot be pressed a second time meanwhile
        - is offered to nobody the server does not say may take it
        - refused, says why in the sentence each refusal is worded with, never its code
        - refused in German, says why in German
        - failed without a code the platform words, says the export did not arrive, and leaves the
          banner as it was
        - refused with a code the platform does not word, says the export did not arrive rather than
          the code
        - where the connection breaks, says the export did not arrive
    - the tenant's export, where the application delivers it
        - the button starts the application's own download, and nothing is loaded from the platform
        - is busy while the application's download runs, and cannot be pressed a second time
          meanwhile
        - where the application's download fails, says the export did not arrive and leaves the
          banner as it was
        - where the platform serves it, the button downloads it as before and the application's
          action is not started
        - where nothing listens, says so in the console once the export is offered, before anybody
          presses
        - where nothing listens, pressing says the export did not arrive, and nothing is loaded from
          the platform
        - where the export is not offered, nothing is said in the console, whether or not anything
          listens

<!-- END proof -->

### SC-PRIV-021 — A tenant is deleted only in the database its installation marked as its own

🟢 🔒 The database carries the identifier of its installation,
which the operator sets with a command, and every process names the identifier of the
environment it runs in. A deletion runs only where both name the same; otherwise nothing is
deleted, and the run says why. Until the operator has marked the database nothing is deleted at
all, and a tenant whose deletion day has come is shown as due and halted, which is how an
operator sees what would be deleted before the terms name the deletion period. Marking the
database, and marking it again with another identifier as after restoring a backup into another
environment, takes the second factor. The brake protects against a process meant for another
environment; one whose environment was copied from production, identifier included, passes it.

_Source:_ #338 (decided 2026-11-14 and 2026-11-15)

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/default-doctor-checks.test.js`
    - InstallationMarkDoctorCheck
        - is silent where the database is this environment’s
        - warns, before the first mark, that nothing is deleted until the operator marks it
        - is an error where the database is another installation’s, naming both
        - is an error where the mark cannot be read, and fine where nothing is deleted at all
- `packages/cli/tests/installation-cli-flow.test.js`
    - installation mark
        - asks for the second factor and the confirmation before it writes, and marks as the
          operator
        - writes nothing where ${step} refuses
        - refuses another installation’s mark without --replace, naming it, and replaces it with
        - refuses an identifier that is not this environment’s, and writes nothing
        - prints what marking came to
    - installation status
        - says for each verdict what it means and what changes it, as text and as JSON
- `packages/core/tests/an-installation-deletes-only-in-the-database-it-marked.test.js`
    - an installation identifier is checked as it was given
        - nothing given is missing
        - a value that is not text is named as such
        - empty text and spaces alone are blank
        - a space before or after is refused, not trimmed
        - the longest identifier is allowed, one character more is not
        - letters, digits, dots, dashes and underscores make an identifier
        - it begins with a letter or a digit
        - a path separator is no part of one
        - a long run of text ending in a bad character is answered at once
    - a deletion compares the environment with the mark
        - a database nobody marked is unmarked, and names what this environment expects
        - the same identifier matches
        - another case is another identifier, never the same one
        - a backup of production restored into staging differs
- `packages/core/tests/where-a-tenants-deletion-stands.test.js`
    - what holds a due deletion before it begins
        - an unmarked database holds it on its day, naming what the process expects
        - a database marked for another installation names both identifiers
        - before its day it is scheduled, with what would hold it were the day today
        - before its day with nothing that would hold it, the forecast is empty
        - every reason that holds is named, in the order the run asks them
        - ${name} is held by that alone
        - a marked database, a subscriber and no contract past the end leave it due
        - the mark alone holds where the database is not the installation’s, and names why
- `packages/nest/tests/a-held-deletion-is-said-once-a-day.test.js`
    - the installation mark that holds every due deletion
        - is said once on the deletion day, however often the run comes, and again on the next
        - is said again at once where another tenant falls due
        - is said again at once where the database is marked as another installation
- `packages/nest/tests/a-tenant-is-deleted-on-its-day-and-only-there.test.js`
    - the installation mark in front of the run
        - over a database unmarked, or marked as another installation, nothing begins and the log
          says so once for the run
        - a mark changed while a deletion is under way stops it before the next store, and the
          record stays open
- `packages/nest/tests/an-operator-resumes-a-halted-deletion.test.js`
    - what the operator is shown of a halted deletion
        - why it cannot be resumed beside the counts, and no fingerprint, where the database is
          ${what}
    - what the operator resumes is what they were shown
        - is refused where the database is ${what} since, whatever else is wrong with it
    - a deletion the operator resumed
        - that another resumed first and a run halted again is refused over the mark where the
          database is ${what} by then
- `packages/nest/tests/the-compiler-asks-for-what-serving-tenants-needs.test.js`
    - the options of an application that serves tenants
        - compile with the environment's identifier passed as the environment gives it
        - do not compile with the ends named and the deletion left out
        - do not compile with the deletion named and the environment's identifier left out
- `packages/nest/tests/the-installation-is-marked-before-anything-is-deleted.test.js`
    - the identifier of this process's environment, which a start serving tenants names
        - left out, not given or not an identifier, the start is refused, naming the option, its
          source and the command
        - says what is wrong with the value, without repeating it
        - an identifier is enough, as long as the rules allow
        - with nowhere to read the mark from, the start is refused, naming both places
        - the bundle's store of the mark, or one named, is enough
        - without tenant billing, nothing is asked for
        - the start itself is refused, not a later run
        - tenant billing wired by hand is refused the same way
        - a start that serves tenants compares with the identifier its environment names
    - whether the database belongs to this environment
        - unmarked until the operator marks it
        - matches once it is marked as this environment
        - differs where production's backup was restored into staging
    - marking the database
        - is refused with any identifier but this environment's, and writes nothing
        - writes the mark once, with when and by whom, and audits it once
        - marking twice at once in one process lands once and audits once
        - marked as another installation, it is refused and names the mark that stands
        - another installation marking between the read and the write is refused the same way
        - the mark stands where the audit log cannot be written, and the failure is logged
    - replacing the mark, as after restoring production's backup into staging
        - replaces it with this environment, and audits the old and the new
        - with nothing to replace, it marks
        - where this environment stands already, it changes nothing
        - a mark changed between the read and the write is refused, and nothing is written
        - a mark set by another installation between the read and the write is refused as moved
- `packages/nest/tests/where-a-deletion-stands-is-read-naming-no-person.test.js`
    - a deletion not begun, on the tenant page
        - over an unmarked database on its day is halted, naming the identifier to mark it with;
          marked, it is due
        - before its day is scheduled, with what would hold it were the day today
        - is halted while a contract concluded since runs past the end, and due where the contract
          ended with it
        - is halted where the tenant has no subscriber to keep the record with
        - names every reason that holds it, in the order the run asks them
        - is due, not held, where the change of plan has no run that would make it
        - is due, not held, where the tenant whose change of plan is due never had a contract
        - names its day all the same while the platform holds it, ${what}: due and held on it,
          forecast before it
        - is nothing to come where the reason holding the tenant was lifted, though its end stands
        - is nothing to come for a tenant whose subscription never ended
- `packages/ui-vue/tests/component/tenant-detail-shows-where-its-deletion-stands.test.ts`
    - the tenant detail shows where the tenant's deletion stands
        - $label: its pill and what it says
        - a retried deletion names its last failure, by store, step and code
        - a halted deletion lists every reason, in the order the run asks them
        - before its day, it says what would hold the deletion were the day today
        - a begun deletion leads into the record kept with its subscriber
        - a deletion not yet begun has no record to lead into
        - a tenant with no deletion to come shows no section
        - a tenant the application does not have shows no section
        - a read that fails says so, and asks again on retry
        - without the capability, nothing is asked and no section is shown
- `packages/ui-vue/tests/where-a-deletion-stands-is-worded.test.js`
    - every reason that holds a deletion, with what it names
        - a deletion due on an unmarked database says how to mark it, with its identifier
        - a database marked as another installation names both identifiers
        - three reasons at once are three sentences, in the order the run asks them
        - a pilot, a suspension, and that a pilot cannot be told say from the day on what the next
          run does once they are gone
        - a change of plan that is due says what the deletion would lose, where to read why it
          fails, and what the next run does once it is made
        - an account that cannot be read says that nobody would know what is lost, where to read
          why, and what the next run does once it can be
        - before the day they are the forecast alone: no run deletes the tenant next
        - a contract beside the pilot says nothing of the next run, and each stays its own sentence
        - before its day, what would hold it is the forecast, said as one
        - a store that took part of the commercial record is named, with each part before and after
        - a loss the operator accepted is not named as missing again, only what fell after it
        - a commercial record found short with no store to lay it at says so without one
        - in German, the same reason in German, with the same identifier

<!-- END proof -->

### SC-PRIV-022 — A tenant is erased by the application's stores, after it was told what to keep

🟢 🔒 The application erases all of the tenant's data and files, store
by store, records it locks against deletion included, and provides a full export (`SC-PRIV-020`).
Beforehand it reports what the tenant has to keep for obligations of its own, such as receipts under
a retention period, as lines of a category and a count. Those lines appear in the banner of the
read-only period, in every reminder (`SC-CANC-038`) and in the deletion record (`SC-PRIV-029`), and
they do not stop the deletion: keeping those records is the tenant's obligation, not the operator's,
and the read-only period of `SC-CANC-027` is the time to take them along. SaaSiCat decides when and
records that it happened. The confirmation it deletes on is the installation's, given once by
marking its database (`SC-PRIV-021`), not one asked for each deletion. Deleting a single record
inside the application, such as a member or a case, still honours the application's own locks.

_Source:_ #338 (decided 2026-11-15)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-tenant-is-deleted-on-its-day-and-only-there.test.js`
    - a tenant whose subscription ended
        - is not deleted in the last second before its day in the installation zone, and is on the
          first
        - is deleted where its day passed already
        - is not deleted where the reason holding it to reading was lifted, though its end stands
        - is held back from then on, even from the operator acting as it and only reading
        - is not deleted by an earlier end, its day past, while a later reason names an end not
          recorded yet
        - held by two ends of one moment, is deleted on the later of their days
        - has nothing erased and no record begun where it has no subscriber to keep the record with
    - the beginning of a deletion
        - keeps what the tenant was told to keep, and stops at lines nobody can read
    - the quarter-hourly run
        - sets the deletions off without waiting for them, starts no second beside the first, and
          reduces the subscribers once they are through
- `packages/nest/tests/a-tenant-is-reminded-before-its-deletion.test.js`
    - what a reminder tells the tenant to keep
        - carries the application's lines, to the port and into the record
        - a report that fails fails the reminder of its end alone, and the next run sends it with
          the lines
        - lines the report gets wrong fail the reminder as a report that fails does
        - a report that does not answer fails the reminder in time, so the run that records the ends
          is not held up
- `packages/nest/tests/a-tenant-reads-what-it-keeps.test.js`
    - a tenant in its read-only period reads what it keeps
        - every user of the tenant is answered the lines as the application reported them
        - the tenant is the session’s: one named by the request is neither asked for nor answered
        - an open tenant keeps nothing to be told of, and the application is not asked
        - a tenant read-only for an unpaid invoice alone is not being deleted: nothing, unasked
        - an ended subscription beside an unpaid invoice is asked for
    - what the application fails to answer is shown as no lines, and said in the log
        - a report that throws: no lines, a sentence with its code, nothing of what it threw
        - lines without their English label: no lines, a sentence with the problem, no label
        - an answer that is no list at all: no lines
        - a report that never answers is given up on after the time allowed
        - the time allowed is short enough for a page to wait on
    - where the route is checked
        - it carries no access mark: the tenant’s state decides, as for every read
        - it stays behind the tenant’s guard, and asks no role of the tenant’s user
        - a read-only tenant’s user without any role is let through
        - a suspended tenant is refused, as on every route but its state
        - a tenant being deleted is refused
    - where the route is mounted
        - beside the deletion of tenants
        - nowhere a subscription’s end is kept
- `packages/nest/tests/an-operator-is-shown-a-deletion-before-beginning-it.test.js`
    - where the application does not say what the tenant keeps
        - ${what}: no preview, and the log names no data of the tenant
        - it is waited for as long as allowed, and no longer
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the application's stores a tenant is erased from, which the ends cannot start without
        - wired, nothing is refused, and the run is there to be called
        - the run reads pilots from the subscriptions the application wired, and holds one
        - a change of plan that is due holds the deletion where the application passes the port that
          names due changes
        - and holds none where it does not, since nobody would make it: the tenant’s account is
          brought up to date and its deletion begins
        - the page and the operator’s own deletion ask the wired account whether it can be read
        - the state a tenant reads and the operator’s page read pilots from them too, where ${who}
          delivers the export
        - a suspension is recorded in a transaction of the runner the deletion begins through;
          without tenant billing there is none, and it is recorded
        - the operator’s own deletion reads the application’s stores, begins in a transaction of the
          runner the run begins through, and is audited
        - a halted deletion is resumed over the application’s stores, counted inside its bypass, and
          audited
        - subscriptions a pilot cannot be read from are refused at the start, and not asked for
          where no tenant is deleted
        - erasers missing, none listed, one named twice or named with no stable key: the start is
          refused in one sentence naming the option and the requirement
        - erasers a factory builds are held to the same once built, before anything runs
        - without the report of what a tenant keeps, the start is refused, naming the option and the
          port
        - with nowhere to record a deletion or to find its subscriber, the start is refused; the
          bundle's, or one named, is enough
        - with nowhere to record the reduction of a subscriber, the start is refused, naming the
          option and the bundle's member; either is enough
        - where tenants are served, the run that reduces subscribers is composed, and the
          quarter-hourly run is handed it
        - tenant billing wired by hand is refused the same way, naming each option it lacks
- `packages/nest/tests/the-compiler-asks-for-what-serving-tenants-needs.test.js`
    - the options of an application that serves tenants
        - do not compile with the deletion named and the erasers or the report of what is kept left
          out
- `packages/ui-vue/tests/what-a-tenant-keeps-is-read-once-in-its-language.test.js`
    - what the tenant keeps, as a page reads it
        - read once an end holds the tenant to reading, under the prefix the app gives
        - read as soon as the state, read later, says so
        - not read again when the page reads the state again
        - not read again when the state leaves the read-only period and comes back to it
        - a tenant ${why} is not asked, and shows no lines
        - lines read show no more once the tenant is suspended
        - where the route is not there, nothing to show and no error
        - where the application gave nothing to show, nothing to show and no error
        - an answer that is not lines is an error, and nothing is shown
        - a failure of the server is an error, and nothing is shown
    - a line's label, in the reader's language
        - ${locale}: ${why}
- `packages/ui-vue-tenant/tests/component/a-held-back-tenant-reads-why.test.ts`
    - the banner of a tenant whose subscription ended, on what it keeps itself
        - tells every user, not only its administrator, what to keep and how many, beneath the
          reasons
        - to a German reader, in the application's German words where it gives them, else in
          English, and counts as German writes them
        - shows no list where the application %s
        - while suspended, neither asks nor shows what it keeps
        - where it cannot be read, leaves the banner as it was and says nothing of the failure
        - is asked once for the page, not with each read of the state every minute

<!-- END proof -->

### SC-PRIV-023 — A tenant's deletion leaves a record with the subscriber that names no person

🔵 _(Superseded on 2026-12-14 by `SC-PRIV-029`.)_ 🔒 What was deleted, when and by which run, as
counts per category. A deletion earlier than announced also records the announced date, the reason
and that the operator confirmed it against that date (`SC-ADM-020`). Where the tenant was suspended
at some moment between the end of its subscription and the beginning of its deletion, so that its
export could not be taken then, the record says so. It is kept with the subscriber rather than in
the audit log, which an installation may prune. The rows the platform keeps of the tenant beyond its
deletion — its holds, its end and the day it was told, the downloads of its export and the notices
it was sent — keep the role somebody acted in, the tenant's administrator, the operator or a run,
rather than who it was; a hold keeps its kind and its days but not its note, which is free text and
may name anybody; and a notice keeps how many it went to rather than to whom.

_Source:_ #338 (decided 2026-11-15)

### SC-PRIV-029 — A tenant's deletion leaves a record with the subscriber that names no person

🟢 🔒 What was deleted, when and by which run, as counts per category. A deletion earlier than
announced also records the announced date, the kind of legal reason and the operator's reason as
written, and when the operator confirmed it against that date (`SC-ADM-020`); the reason is the one
text in the record the platform cannot check for a person, and the operator is asked to name none. A
deletion the platform held past its day (`SC-PRIV-030`) also records from when a run first found it
held on or after that day, or the operator confirming it where no run had, and by what; where the
operator then deleted it on purpose, the kind and text of the reason and when it was confirmed.
Where the tenant was suspended at some moment between the end of its subscription and the beginning
of its deletion, so that its export could not be taken then, the record says so. It is kept with the
subscriber rather than in the audit log, which an installation may prune. The rows the platform
keeps of the tenant beyond its deletion — its holds, its end and the day it was told, the downloads
of its export and the notices it was sent — keep the role somebody acted in, the tenant's
administrator, the operator or a run, rather than who it was; a hold keeps its kind and its days but
not its note, which is free text and may name anybody; and a notice keeps how many it went to rather
than to whom.

_Source:_ #339 (decided 2026-11-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/cli/tests/tenants-delete-now-cli-flow.test.js`
    - what the command reaches and what it says
        - names nobody of the tenant, in text and in JSON, before, refused and after
- `packages/cli/tests/tenants-resume-deletion-cli-flow.test.js`
    - what the command reaches and what it says
        - names nobody of the tenant, in text and in JSON
- `packages/core/tests/a-deletion-record-is-read-back-as-it-was-kept.test.js`
    - a deletion record read back
        - has its stores in their order, each with its own counts, and the kept lines apart
        - reads a day kept as text as the same day
        - a failure written is read back as it was
        - what held it past its day is read back as it was found, or as nothing
        - the operator's own deletion is read back as they confirmed it, or as a run's
        - each time it was resumed is read back in its order, with the loss accepted or without one
        - the one halt a record keeps is read back as it was
        - the count rows to write say what each is
        - refuses a value the platform never writes, naming its row
- `packages/core/tests/a-person-becomes-the-role-it-acted-in.test.js`
    - a person in a row that outlives its tenant becomes the role it acted in
        - a run is the run, whichever column it wrote
        - the command line is the operator, whichever column it wrote
        - a suspension recorded from the web is the operator
        - any other hold recorded from the web is the run
        - a hold lifted from the web is the operator
        - an ended subscription’s reason lifted from the web is the tenant administrator, who came
          back
        - an end recorded from the web is the tenant administrator
        - an announcement from the web is the tenant administrator
        - a download from the web is the tenant administrator
        - a row that names a role already, as the rows of a deleted tenant do, keeps it, whichever
          column
        - a tag of no known kind is read as the web, never kept
- `packages/nest/tests/a-deleted-tenant-leaves-roles-not-persons.test.js`
    - the rows a deleted tenant leaves
        - name the role somebody acted in, and a notice how many it went to, never who
        - keep who acted where the transaction that closes the deletion fails, and the next run
          closes it
        - lift every reason still open but the deletion’s own, as the run, once the deletion closes
        - keep the operator’s lift of a suspension that lands while the deletion closes, as the
          operator’s
        - leave the operator's own words in the record of a deletion they began
- `packages/nest/tests/a-fake-store-keeps-what-held-a-deletion-as-the-tables-do.test.js`
    - the fake store of deletions keeps what held one past its day
        - as it was found, and nothing where nothing is given
        - refuses ${what}, and begins nothing
    - the fake store of deletions keeps what the operator did
        - their own deletion as they confirmed it, and nothing where a run began it
- `packages/nest/tests/a-pilot-or-a-suspended-tenant-is-held-on-its-day.test.js`
    - ${what} whose deletion day comes
        - no longer held after it, is deleted by the next run, and its record says what had held it
          since when
    - a hold that comes in while the run is at the tenant
        - a finding another instance kept meanwhile is the one the record carries
- `packages/nest/tests/a-tenant-takes-its-export-before-its-deletion.test.js`
    - an export whose deletion begins while it is produced is not handed out
        - a deletion ${closed ? 'closed' : 'under way'} by the time the file arrives: refused,
          nothing recorded or audited
        - another tenant's export produced at the same time is handed out and recorded
- `packages/nest/tests/an-operator-brings-a-deletion-forward.test.js`
    - a deletion the operator confirmed
        - is recorded with the operator by role, their reason as written and what the tenant keeps
        - closes the tenant for everybody, the operator acting as it included, and erases nothing
          yet
        - is carried out by the next run, weeks before the day, and nothing kept names who confirmed
          it
        - is written to the audit log after it began: who, which day and what kind, never the reason
        - stands where the audit log cannot be written, and the log says so
        - needs no audit log
        - can be confirmed until the last moment before the day, and a while after it was shown
        - is not confirmed at the first moment of the day, which is the run’s
- `packages/nest/tests/an-operator-deletes-a-held-tenant-past-its-day.test.js`
    - a held tenant the operator deletes past its day
        - ${what}: its record says since when a run had found it held and by what, and why the
          operator let it go on
        - ${what}: where no run had found it, its record says it was held from the confirmation on
        - ${what}: the next run erases and closes it while that still holds, and nothing kept names
          who confirmed it
        - found held as a pilot, though nobody can tell any more whether it is one: the finding
          stands
        - found held as a pilot and suspended by now: the record keeps the finding, the audit log
          what held it then
        - what held it past the day of an earlier end is not said of the one that decides
        - the kind of reason ${category} is taken
        - a suspended one is closed for everybody from then on, the operator acting as it included
- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - what is read of a deletion the operator began
        - before its day: under way on the tenant’s page and in its subscriber’s record, with why
          and when, and by nobody’s name
        - held past its day: the same routes, which say since when and on which day it was found
          held
        - carried out: the subscriber’s record still says all of it, the tenant’s page is gone
        - stands where the audit log cannot be written
- `packages/nest/tests/an-operator-is-shown-a-deletion-before-beginning-it.test.js`
    - what the operator is shown before the deletion day
        - nobody who took the export is named
- `packages/nest/tests/an-operator-resumes-a-halted-deletion.test.js`
    - a halted deletion whose commercial record is still short
        - goes on once the loss is accepted, its record keeping the counts before, accepted and
          after, when and why
    - a deletion the operator resumed
        - names who resumed it in the audit log alone, with the store and what was missing, never
          the reason
        - that the operator had begun keeps their words of then beside those of now
- `packages/nest/tests/the-application-delivers-the-tenants-export.test.js`
    - a delivery reported once the deletion has begun is not recorded
        - a deletion under way, however long ago the download started: refused, nothing recorded or
          audited
        - another tenant's delivery is still recorded
- `packages/nest/tests/where-a-deletion-stands-is-read-naming-no-person.test.js`
    - a deletion done, on the record of its subscriber
        - is read once the application has no tenant any more, with every store, the commercial
          record, the reminders and the downloads, naming no person
        - of a tenant that came back once, keeps the reminders and downloads of the end it was
          deleted for
        - names no person while the deletion is under way and the rows still name them
        - counts a reminder that reached nobody as 0, and one not delivered as not delivered
        - says on both pages that a suspension kept the export from being taken between the end and
          the deletion
    - what the operator did to a deletion, on its record
        - is nothing where a run began it on its day and nothing held it
        - confirmed at ${at} is of the installation’s day
        - holds what held it past its day, from the first finding on
        - holds each time they resumed it, the oldest first, with the loss they accepted and why
- `packages/ui-vue/tests/a-deletion-record-says-who-moved-it.test.js`
    - who moved a deletion, in the record
        - begun by a run, with nothing held and nothing resumed: who began it and when, and nothing
          else
        - begun early by the operator: the day they confirmed, the day announced, the kind of reason
          and the reason as written
        - confirmed on ${confirmed} against the deletion day ${DELETES_ON} reads as ${early ?
          'early' : 'once the day had come'}
        - held past its day by a pilot and a suspension, then deleted by the operator: what held it
          and since when, then their deletion
        - held only because nobody could tell whether it was a pilot: no hold is kept, and the
          operator still deleted it after the day
        - held past its day and begun by a run once nothing held it any more
        - resumed once the commercial record was whole again: the day, and that nothing was accepted
        - resumed accepting a loss: the day, each part that fell from before to what was accepted,
          and the reason as written
        - two losses accepted one after the other: the second counted from the first, each with its
          own reason
        - in the order it happened: the hold, the beginning, then each resumption
        - every kind of reason and every hold is worded, in English and in German
        - in German, the same course in German, naming roles alone
- `packages/ui-vue/tests/component/subscriber-record-shows-its-deletions.test.ts`
    - the record says who moved a deletion, when and why
        - begun early by the operator, halted and resumed twice: each step in a sentence, and each
          loss accepted as a column
        - halted for a loss, names the command that resumes it with the id of a tenant the
          application no longer has
        - held past its day and deleted by the operator: what held it and since when, and their
          deletion after the day
        - begun by a run and nothing else: that a run began it, and no column of anything accepted

<!-- END proof -->

### SC-PRIV-024 — A tenant is deleted only after its full export was offered in the read-only period

🟢 🔒 The offer, the reminders sent and the tenant's
acknowledgement, where it gave one, are part of the deletion record (`SC-PRIV-029`). An
acknowledgement that never comes does not stop the deletion. The export counts as offered from the
moment the end is recorded even where a suspension kept the tenant from taking it, and the record
says that the tenant was suspended.

_Source:_ #338 (decided 2026-11-15)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - a download of the export belongs to the end it was offered for
        - taken the moment the end was recorded, it is that end’s
        - taken a moment before, it is not: an earlier end of the subscription offered it
- `packages/nest/tests/a-tenant-is-deleted-on-its-day-and-only-there.test.js`
    - the record of when the export could be taken
        - says a suspension kept it from being taken where one held after the end
        - deletes the tenant on its day though nobody ever took its export
        - says none did where the suspension was lifted before the end
- `packages/nest/tests/an-operator-is-shown-a-deletion-before-beginning-it.test.js`
    - whether a suspension kept the export from being taken
        - one that stands, and one that was lifted after the end
        - not one lifted before the subscription ended
- `packages/nest/tests/the-days-and-downloads-of-an-ended-subscription-are-shown.test.js`
    - the operator's page names the day and every download of the export
        - a tenant that came back and ended again is listed the downloads of this end alone
- `packages/nest/tests/where-a-deletion-stands-is-read-naming-no-person.test.js`
    - a deletion done, on the record of its subscriber
        - is read once the application has no tenant any more, with every store, the commercial
          record, the reminders and the downloads, naming no person
        - of a tenant that came back once, keeps the reminders and downloads of the end it was
          deleted for
        - names no person while the deletion is under way and the rows still name them
        - counts a reminder that reached nobody as 0, and one not delivered as not delivered
        - says on both pages that a suspension kept the export from being taken between the end and
          the deletion
        - of a tenant that came back once, keeps the reminders and downloads of the end it was
          deleted for
- `packages/ui-vue/tests/component/subscriber-record-shows-its-deletions.test.ts`
    - the subscriber's record shows its tenants' deletions
        - a tenant the application no longer has, named by its id, with all that is recorded of its
          deletion
        - a deletion just begun says what is not there yet
        - a deletion halted for a lost commercial record marks the part that fell
        - a deletion still to come shows where it stands, and no record yet
        - two tenants, each with its own deletion, in the order the server gives them
        - a subscriber with no deletion says so
        - a read that fails says so, and asks again on retry
        - a subscriber the platform does not have shows nothing to delete
        - without the capability, nothing is asked and no section is shown
- `packages/ui-vue/tests/where-a-deletion-stands-is-worded.test.js`
    - what the subscriber's record keeps of a deletion
        - the export: offered since when, whether a suspension kept it, and whether the day was told
        - each store in the order it erases in, with its counts as kept and what it has done
        - the commercial record, every part before and after, the ones that fell marked
        - a loss the operator accepted is not marked as one, and the count before stays what it was
        - a commercial record not counted yet has every part, and no number
        - each reminder with its lead time, how many it reached, or that it reached nobody or was
          not delivered
        - each download with its moment, its size and the role that took it, in words

<!-- END proof -->

### SC-PRIV-025 — No invoice or suspension reaches a tenant being deleted; its close lifts the rest

🟢 🔒 Once a tenant's deletion has begun, nothing changes its reasons but the deletion itself, with
one exception, so that none is left standing, or naming a person, once the tenant is gone. An
invoice records or lifts no reason on it any more, neither through the quarter-hourly run nor
through the payment that settles it (`SC-PRIC-104`), and the operator cannot suspend it: the
deletion already holds it back more strictly than either (`SC-ADM-062`). The exception is lifting a
suspension that stands, which stays the operator's (`SC-ADM-005`), and whose record names a role
once the tenant is gone (`SC-PRIV-029`). When the deletion closes, every reason of the tenant still
open — an unpaid invoice, a suspension, the end of its subscription — is lifted by the run, and only
the deletion's own stays open, since nobody acts in a deleted tenant again. Nothing is recorded
against the tenant afterwards while its subscriber still owes: the claim itself stays in the
subscriber's ledger (`SC-PRIV-032`) and is settled without a tenant (`SC-ADM-062`).

_Source:_ #338 (decided 2026-11-16)

<!-- BEGIN proof -->

_Tested by:_

- `packages/core/tests/an-invoice-unpaid-on-its-due-date-holds-its-tenant-back.test.js`
    - the reasons a run records and lifts
        - a tenant whose deletion has begun gets no reason and loses none; another tenant does
        - a deletion reason lifted holds the rule back no more
- `packages/nest/tests/a-deleted-tenant-leaves-roles-not-persons.test.js`
    - the rows a deleted tenant leaves
        - lift every reason still open but the deletion’s own, as the run, once the deletion closes
        - keep the operator’s lift of a suspension that lands while the deletion closes, as the
          operator’s
- `packages/nest/tests/admin-resources.test.js`
    - a suspension is the platform's record
        - suspending a tenant whose deletion has begun is refused, and nothing is recorded or
          audited
        - another tenant's deletion leaves a suspension of this one as it is
- `packages/nest/tests/an-invoice-unpaid-on-its-due-date-holds-its-tenant-back.test.js`
    - a tenant whose deletion has begun
        - gets no reason from an invoice unpaid on its due date; another tenant does
        - keeps the reason it had when its invoice is paid: the run lifts none, the close does
        - keeps the reason it had when the payment that settles its invoice comes in

<!-- END proof -->

### SC-PRIV-026 — A tenant is not deleted while a contract of it runs past the end that made it due

🟢 🔒 A tenant whose subscription ended is due for deletion on the day its end names, and its
deletion does not begin while a contract of the tenant is in force at that end or begins after it —
one concluded since, as a checkout offer may be for a tenant whose earlier contract has ended
(`SC-MKT-034`). The run holds it, writes nothing and says so in the server log, and asks again on
its next run; a contract that ended before that end, or with it, does not hold it. It holds beside
the new subscription that lifts the deletion day (`SC-CANC-039`), so that no tenant under contract
is erased for an end its contracts have moved past. Where it stops: the contracts are read just
before the deletion begins rather than in the transaction that begins it, so one concluded in that
moment is not seen, and a deletion already begun is not stopped by one concluded afterwards.

_Source:_ #338 (decided 2026-11-16)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-held-deletion-is-said-once-a-day.test.js`
    - a tenant held by a contract that runs past its end
        - is held without the application being asked what the tenant keeps
        - is held where the contract was concluded while the application answered what it keeps
        - is said once on the deletion day and again on the next
- `packages/nest/tests/a-tenant-is-deleted-on-its-day-and-only-there.test.js`
    - a tenant whose contract runs past the end that made it due
        - a contract concluded after the end, in force on the deletion day, holds the deletion:
          nothing written, nothing erased, the log says so
        - a contract beginning only after the deletion day holds it too
        - the contract the end closed, ending with it, does not hold it
        - a contract that ended before the end does not hold it
        - another tenant's contract holds only that tenant
    - a tenant held by two ends, with a contract concluded between them
        - the contract ended ${how}: deleted on the later end's day, not before, and recorded
          against it

<!-- END proof -->

### SC-PRIV-030 — The platform holds the deletion of a pilot and of a suspended tenant itself

🟢 🔒 A tenant whose subscription is a pilot, or that a suspension
holds (`SC-ADM-062`), is not deleted on its day, nor after it while that holds; the application
writes nothing for it. The run begins nothing, says so in the server log once a day, and keeps with
the end from when it first found the hold on or after the day and by what (`SC-PRIV-029`). Where
whether the subscription is a pilot is not known, because the application does not answer for it or
no longer has it, that holds the deletion too, and nothing is kept of it, since no hold was found.
The operator's page names the deletion as due and held by it (`SC-ADM-063`). Once the subscription
has ended and while such a hold stands, neither the tenant's users (`SC-CANC-037`) nor a reminder
(`SC-CANC-038`) are told a deletion day: it would be a day that does not come. A pilot that ends its
subscription is told the day all the same (`SC-CANC-021`), because the mark may be gone by then and
nothing else would have named it one. Where the operator lifts the hold after the day, the next run
deletes the tenant without another reminder; the operator can also delete it on purpose while it is
held. A hold counts only before the deletion begins. Of a suspension and the beginning of a
deletion, the one that comes second gives way: a suspension confirmed to the operator holds the
deletion, and one that comes after the beginning is refused.

Where it stops: the application marks a pilot and takes the mark off, and the platform holds no lock
on that mark. The pilot is read just before the transaction that begins the deletion, so a pilot
marked in that moment is read as coming after the beginning. A mark taken off in that moment holds
the run's deletion until the next run, and is what an operator's deletion is recorded as held by.

_Source:_ #339 (decided 2026-11-24)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-suspension-beside-a-deletion.integration.test.js`
    - a suspension at the moment the deletion begins, against PostgreSQL
        - that comes first is found by the run, which waited for it and begins nothing
        - that comes second waits for the beginning and is refused, and none is recorded
- `packages/adapter-drizzle/tests/integration/an-operator-beside-a-deletion.integration.test.js`
    - the operator and whoever else decides about the tenant at that moment, against PostgreSQL
        - the tenant came back first: the operator waits, and there is no end to delete it after
        - the operator first: the return waits, and is refused as the tenant is being deleted
        - the run first as the day comes: the operator waits, and is told it has begun
        - the operator first as the day comes: the run waits, and begins no second deletion
        - two operators: the second waits, and one deletion has begun, with the first’s reason
        - a suspension first: the operator waits, and is shown the preview that names it
        - the operator first: the suspension waits, and is refused as the deletion has begun
- `packages/adapter-prisma/tests/integration/a-suspension-beside-a-deletion.integration.test.js`
    - a suspension at the moment the deletion begins, against PostgreSQL
        - that comes first is found by the run, which waited for it and begins nothing
        - that comes second waits for the beginning and is refused, and none is recorded
- `packages/adapter-prisma/tests/integration/an-operator-beside-a-deletion.integration.test.js`
    - the operator and whoever else decides about the tenant at that moment, against PostgreSQL
        - the tenant came back first: the operator waits, and there is no end to delete it after
        - the operator first: the return waits, and is refused as the tenant is being deleted
        - the run first as the day comes: the operator waits, and is told it has begun
        - the operator first as the day comes: the run waits, and begins no second deletion
        - two operators: the second waits, and one deletion has begun, with the first’s reason
        - a suspension first: the operator waits, and is shown the preview that names it
        - the operator first: the suspension waits, and is refused as the deletion has begun
- `packages/core/tests/a-tenant-comes-back-before-its-deletion-day.test.js`
    - whether the platform holds the deletion of a tenant held back
        - of a pilot, of one it cannot tell is none, and of a suspended tenant
        - not once the operator lifted the suspension, nor once the deletion has begun
- `packages/core/tests/an-ended-subscription-is-deleted-on-a-fixed-day.test.js`
    - an end read back from a store
        - says what held its deletion past the day, or that nothing did
- `packages/core/tests/where-a-tenants-deletion-stands.test.js`
    - the platform itself holds the deletion of a pilot, of a suspended tenant and over a due change
        - ${name}: scheduled until its day, with what would hold it
        - ${name}: halted from the first moment of its day, and as long as that holds
        - ${name}: a deletion that has begun goes on
        - ${name}: the platform's own holds are named alone
        - neither a pilot nor suspended, with no change due and an account to read, the platform
          holds nothing
        - each of them is a hold it found; what it cannot tell, a pilot or the account, is none
- `packages/nest/tests/a-cancellation-announces-the-day-its-data-is-deleted.test.js`
    - a pilot that cancels
        - is told the day as every tenant is: by the account, the answer and the record
- `packages/nest/tests/a-fake-store-keeps-what-held-a-deletion-as-the-tables-do.test.js`
    - the fake store of ends keeps what held a deletion
        - once: the first finding stays
        - for no end nobody recorded, and none that is lifted
        - refuses ${what}
- `packages/nest/tests/a-pilot-or-a-suspended-tenant-is-held-on-its-day.test.js`
    - ${what} whose deletion day comes
        - is not looked at before its day, and held from the first moment of it
        - is said once a day, naming the tenant and nobody, and the first finding stays
        - no longer held on its day, is deleted on it, and nothing says it was held
        - no longer held after it, is deleted by the next run, and its record says what had held it
          since when
        - only from after its deletion began, has it go on and close
    - a deletion the platform holds for more than one reason
        - a suspended pilot is one line and one finding, naming both
        - a second hold is said at once; the finding stays the first
        - a contract holds a pilot as well: both are said, and what is kept is the pilot
        - a suspended tenant without a subscriber is said as an error, and what is kept is the
          suspension
        - a contract alone is no hold of the platform’s: nothing is kept with the end
        - over a database that is not the installation’s, the run reaches no tenant and writes
          nothing
    - a hold that comes in while the run is at the tenant
        - ${what} from while the application answers what it keeps: nothing begins, and it is kept
          and said
        - ${what} from while the application answers what it keeps: its account is not charged
        - a suspension recorded as the transaction that would begin it opens is read in it
        - a finding another instance kept meanwhile is the one the record carries
        - an end lifted meanwhile begins nothing
    - a pilot the run cannot read
        - holds every tenant due, said once a day each, and the next run that can read deletes them
        - for one tenant, holds that one and no other
        - for a suspended tenant, keeps the suspension that was found
        - only once the application answered what it keeps, holds it all the same
        - where its subscription ${what}, holds the tenant and says which subscription
        - does not stop a deletion that has begun
    - a run over many tenants
        - a hold that cannot be kept leaves that tenant to the next run, and holds up no other
        - reads the pilots among them together, a thousand at a time, not one read for each
    - an application whose port cannot read a subscription by its id
        - is refused at its start, with what to add
- `packages/nest/tests/a-subscriber-ends-at-once.test.js`
    - the day its data is deleted on, where a subscription ends at once
        - is the same for a pilot: shown, recorded and named in its notice
- `packages/nest/tests/a-tenant-is-reminded-before-its-deletion.test.js`
    - a deletion the platform holds
        - ${what}: none on its lead time's day, nothing on record, and the next run after it sends
          the one due
        - ${what} past a lead time, gone after the next: only the one due then is sent
        - for a change of plan that is due and not made is reminded all the same: a run makes the
          change, and the day comes
        - of one tenant alone holds up no reminder of another, the pilots read in one go
        - for one tenant the application cannot answer for, reminds the others, and the log says so
          without its message
    - the reminders, as the platform wires them
        - a tenant the operator suspended, and a pilot, are reminded of nothing, and one beside them
          is
- `packages/nest/tests/an-operator-brings-a-deletion-forward.test.js`
    - a tenant whose deletion the platform holds
        - a suspended one is deleted, and its record says the suspension blocked the export
        - one that was suspended after its end is recorded as blocked as well
        - ${what} is deleted, and the run carries it out
- `packages/nest/tests/an-operator-deletes-a-held-tenant-past-its-day.test.js`
    - what the operator is shown of a tenant held past its day
        - ${what}: can be deleted from the first moment of the day, as due or for a legal reason
        - ${what}: since when a run had found it held, and by what
        - a pilot before its day has been held by nothing yet
        - a pilot suspended since: both hold it, and the first finding stays
        - one nothing holds any more is the run’s: no fingerprint, the application asked nothing,
          what had held it still said
    - a held tenant the operator deletes past its day
        - ${what}: its record says since when a run had found it held and by what, and why the
          operator let it go on
        - ${what}: where no run had found it, its record says it was held from the confirmation on
        - ${what}: the next run erases and closes it while that still holds, and nothing kept names
          who confirmed it
        - found held as a pilot, though nobody can tell any more whether it is one: the finding
          stands
        - found held as a pilot and suspended by now: the record keeps the finding, the audit log
          what held it then
        - what held it past the day of an earlier end is not said of the one that decides
        - the kind of reason ${category} is taken
        - a suspended one is closed for everybody from then on, the operator acting as it included
    - what held the tenant falls after the operator looked
        - ${what} ${moment.when}: nothing begins here, and the next run deletes it as its own
        - ${what} after a run had found it: the run’s record says what had held it, and names no
          operator
    - a run that comes to the tenant after the operator began its deletion
        - ${what} it had read as held is begun: it keeps no hold and says none, and the next run
          closes it
        - ${what} held and begun while the application answers the run: the same
        - one that another run has closed since, its subscriber’s link with it, is not held for
          having no subscriber
- `packages/nest/tests/an-operator-deletes-a-tenant-through-the-administration.test.js`
    - what is read of a deletion the operator began
        - held past its day: the same routes, which say since when and on which day it was found
          held
- `packages/nest/tests/an-operator-is-shown-a-deletion-before-beginning-it.test.js`
    - what the platform holds is shown and refuses nothing
        - ${what} can be deleted, and is shown as held
- `packages/nest/tests/an-operator-suspends-a-tenant-whose-deletion-comes.test.js`
    - a suspension at the moment the deletion begins
        - that comes first is found by the run, which waited for it and begins nothing
        - that comes second waits for the beginning and is refused, and none is recorded
    - what a suspension locks
        - of two ended subscriptions, the reason of the one that decides the deletion, and no other
        - where the transaction fails, leaves no suspension behind
        - where ${what}: recorded once, and a second one finds it there
        - where no subscription ended, or its end is not recorded yet: nothing, since no deletion
          can begin
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the application's stores a tenant is erased from, which the ends cannot start without
        - the run reads pilots from the subscriptions the application wired, and holds one
        - a suspension is recorded in a transaction of the runner the deletion begins through;
          without tenant billing there is none, and it is recorded
        - subscriptions a pilot cannot be read from are refused at the start, and not asked for
          where no tenant is deleted
- `packages/nest/tests/the-days-and-downloads-of-an-ended-subscription-are-shown.test.js`
    - while the platform holds the deletion
        - of ${what}: no user is told a day, on either read, and the operator still reads it
        - of none of them: the days, and that nothing holds it
        - for a change of plan that is due and not made: the days all the same, since a run makes it
          and the tenant is deleted then
        - that its subscription cannot be read is said once a day, with the code and not the message
        - the subscription is read once, and not at all where none ended
- `packages/nest/tests/where-a-deletion-stands-is-read-naming-no-person.test.js`
    - what the operator did to a deletion, on its record
        - holds what held it past its day, from the first finding on
    - the record of a subscriber
        - reads the pilots among its tenants in one go, and one that cannot be read holds that one
          alone

<!-- END proof -->

### SC-PRIV-033 — A tenant is not deleted while a change of its plan is due and not made

🔵 _(Superseded on 2026-12-29 by `SC-PRIV-034`.)_ 💰 A subscriber chose a plan from 1 December, the
change cannot be made, and the subscription ends. From that date on nothing is charged until the
change is made (`SC-PRIC-155`), and once the tenant is deleted nothing can be charged any more. So
the deletion waits from its day on, says so in the server log once a day, and keeps with the end
from when a run first found the hold and by what (`SC-PRIV-029`). Before it begins the deletion of a
tenant nothing holds, the run charges what the tenant still owes, the periods included that the
application's renewal never opened; where that fails it does not begin, and the next run tries
again. An account that cannot be read, so that nobody can tell what is owed, holds the deletion as
well. The operator's page names either hold, and the operator may delete the tenant all the same
(`SC-ADM-075`). The day and the reminders stay as announced: a run finds the hold gone and deletes,
with nobody deciding anything in between.

Where it stops: a change that the end of the subscription settles, or that belongs to a trial, is
not waited for, since it is never made; an installation without a run that makes scheduled changes
holds nothing; a tenant that never had a contract is not held, since it was charged nothing; a
retirement's move that is due and not made does not hold, and the plan's periods from its date on
are lost, the add-ons' as well where the contract has run out since while the subscription ran on
(`SC-PRIC-154`); an installation without a journal charges nothing; a period no renewal opens any
more (`SC-PRIC-153`) is not charged by this run either; what a contract still misses at the end of
the subscription is not written any more, so an add-on in no contract is not charged, and a
withdrawn feature whose reduction is missing is charged in full; a charge that can be worked out and
not be written keeps the deletion from beginning without being named on the page, only in the server
log; and where the operator deletes the tenant, what is not charged by then is lost. The wait has no
end of its own: a change that can never be made, or an account that can never be read, holds the
tenant until the operator deletes it.

_Source:_ #339 (decided 2026-12-26)

### SC-PRIV-034 — A tenant is not deleted while a change of its plan is due and not made

🔵 _(Superseded on 2026-12-29 by `SC-PRIV-035`.)_ 💰 A subscriber chose a plan from 1 December, the
change cannot be made, and the subscription ends. From that date on nothing is charged until the
change is made (`SC-PRIC-155`), and once the tenant is deleted nothing can be charged any more. So
the deletion waits from its day on, says so in the server log once a day, and keeps with the end
from when a run first found the hold and by what (`SC-PRIV-029`). Before it begins the deletion of a
tenant nothing holds, the run charges what the tenant still owes, the periods included that the
application's renewal never opened; where that fails it does not begin, and the next run tries
again. An account that cannot be read, so that nobody can tell what is owed, holds the deletion as
well. The operator's page names either hold, and the operator may delete the tenant all the same
(`SC-ADM-075`). The day and the reminders stay as announced: a run finds the hold gone and deletes,
with nobody deciding anything in between.

Where it stops: a change that the end of the subscription settles, or that belongs to a trial, is
not waited for, since it is never made; an installation without a run that makes scheduled changes
holds nothing; a tenant that never had a contract is not held, since it was charged nothing; a
retirement's move that is due and not made does not hold: it is not made any more, and the periods
from its date on are charged as `SC-PRIC-156` says before the deletion begins; only where the
contract has run out since while the subscription ran on are they lost, the add-ons' as well
(`SC-PRIC-154`); an installation without a journal charges nothing; a period no renewal opens any
more (`SC-PRIC-153`) is not charged by this run either; what a contract still misses at the end of
the subscription is not written any more, so an add-on in no contract is not charged, and a
withdrawn feature whose reduction is missing is charged in full; a charge that can be worked out and
not be written keeps the deletion from beginning without being named on the page, only in the server
log; and where the operator deletes the tenant, what is not charged by then is lost. The wait has no
end of its own: a change that can never be made, or an account that can never be read, holds the
tenant until the operator deletes it.

_Source:_ #339 (decided 2026-12-26 and 2026-12-28)

### SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made

🟢 💰 A subscriber chose a plan from 1 December, the change cannot be made, and the subscription ends.
From that date on nothing is charged until the change is made (`SC-PRIC-155`), and once the tenant
is deleted nothing can be charged any more. So the deletion waits from its day on, says so in the
server log once a day, and keeps with the end from when a run first found the hold and by what
(`SC-PRIV-029`). Before it begins the deletion of a tenant nothing holds, the run writes the
contract an activation still owes (`SC-CHG-057`) and charges what the tenant still owes, the periods
included that the application's renewal never opened; where either fails it does not begin, and the
next run tries again. An account that cannot be read, so that nobody can tell what is owed, holds
the deletion as well. The operator's page names either hold, and the operator may delete the tenant
all the same (`SC-ADM-075`). The day and the reminders stay as announced: a run finds the hold gone
and deletes, with nobody deciding anything in between.

Where it stops: a change that the end of the subscription settles, or that belongs to a trial, is
not waited for, since it is never made; an installation without a run that makes scheduled changes
holds nothing; a tenant that never had a contract, and whose activation owes it none, is not held,
since it was charged nothing; a retirement's move that is due and not made does not hold: it is not
made any more, and the periods from its date on are charged as `SC-PRIC-156` says before the
deletion begins; only where the contract has run out since while the subscription ran on are they
lost, the add-ons' as well (`SC-PRIC-154`); an installation without a journal charges nothing; a
period no renewal opens any more (`SC-PRIC-153`) is not charged by this run either; what a contract
still misses at the end of the subscription is not written any more, unlike the contract an
activation still owes, so an add-on in no contract is not charged, and a withdrawn feature whose
reduction is missing is charged in full; a charge that can be worked out and not be written keeps
the deletion from beginning without being named on the page, only in the server log; and where the
operator deletes the tenant, what is not charged by then is lost. The wait has no end of its own: a
change that can never be made, or an account that can never be read, holds the tenant until the
operator deletes it.

_Source:_ #339 (decided 2026-12-26 and 2026-12-28)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - a deletion while the move is due: each month since costs the lower price, of the plan and
          the add-on
- `packages/adapter-prisma/tests/integration/a-plan-change-beside-another.integration.test.js`
    - a retirement’s move on its date, against PostgreSQL
        - a deletion while the move is due: each month since costs the lower price, of the plan and
          the add-on
- `packages/cli/tests/tenants-delete-now-cli-flow.test.js`
    - looking at a deletion before it is begun
        - of a tenant whose change of plan is due and not made says what deleting it loses
        - of a tenant whose account cannot be read says that nobody knows what is lost
- `packages/core/tests/where-a-tenants-deletion-stands.test.js`
    - the platform itself holds the deletion of a pilot, of a suspended tenant and over a due change
        - ${name}: scheduled until its day, with what would hold it
        - ${name}: halted from the first moment of its day, and as long as that holds
        - ${name}: a deletion that has begun goes on
        - ${name}: the platform's own holds are named alone
        - neither a pilot nor suspended, with no change due and an account to read, the platform
          holds nothing
        - each of them is a hold it found; what it cannot tell, a pilot or the account, is none
    - whether a tenant is told its deletion day
        - ${name} is ${withheld ? 'told none' : 'told the day'}
- `packages/nest/tests/a-deletion-waits-for-a-plan-change-that-is-due.test.js`
    - a change of plan that is scheduled when the deletion day comes
        - and ${what}: ${expected === HELD ? 'held' : 'deleted'}
        - the log says since when, that the deletion would lose what is owed, and where to read why
          it fails
        - and the tenant never had a contract: nothing was ever charged, so it is deleted
        - and its only contract was ended before the date of the change: it was charged once, so it
          is held
        - and another tenant’s is due: only that tenant is held
        - and the tenant is a pilot: both are said in one line and kept, the pilot first
        - and a contract runs past the end: both are said, and what is kept is the change
    - what a tenant still owes when its deletion begins
        - is charged first, once, and stays charged after the deletion
        - and cannot be charged this once: nothing begins, the log says why, and the next run
          charges and deletes
        - is charged where the renewal is behind too — ${what}: ${JSON.stringify(owed)}
        - of one tenant, not charged, holds up no other
        - is asked for only of a tenant nothing holds, and only when its deletion begins
        - ${what}: the deletion begins as on any day, and nothing is charged for it
    - an account that cannot be read when the deletion day comes
        - holds the deletion for as long as that lasts, said once a day with the way past it, and is
          kept nowhere
        - is what the page names, and the operator may delete the tenant past it
        - is charged and the tenant deleted by the next run that can read it
        - is asked by the page without charging anything
- `packages/nest/tests/a-pilot-or-a-suspended-tenant-is-held-on-its-day.test.js`
    - ${what} whose deletion day comes
        - is not looked at before its day, and held from the first moment of it
        - is said once a day, naming the tenant and nobody, and the first finding stays
        - no longer held on its day, is deleted on it, and nothing says it was held
        - no longer held after it, is deleted by the next run, and its record says what had held it
          since when
        - only from after its deletion began, has it go on and close
    - a hold that comes in while the run is at the tenant
        - ${what} from while the application answers what it keeps: nothing begins, and it is kept
          and said
        - ${what} from while the application answers what it keeps: its account is not charged
        - a suspension recorded as the transaction that would begin it opens is read in it
        - a finding another instance kept meanwhile is the one the record carries
        - an end lifted meanwhile begins nothing
- `packages/nest/tests/a-tenant-is-reminded-before-its-deletion.test.js`
    - a deletion the platform holds
        - for a change of plan that is due and not made is reminded all the same: a run makes the
          change, and the day comes
- `packages/nest/tests/an-end-leaves-the-contract-of-the-activation-to-be-written.test.js`
    - the deletion of the tenant
        - writes the contract and charges the days before it begins
        - does not begin while the contract cannot be written, says so, and begins once it can
        - is held for ${who} while the contract cannot be written, and says that and no failure
        - looking at what is not charged yet names none of those days and writes nothing
        - is held for a change of plan that was due before the end, the contract written by then
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the application's stores a tenant is erased from, which the ends cannot start without
        - a change of plan that is due holds the deletion where the application passes the port that
          names due changes
        - and holds none where it does not, since nobody would make it: the tenant’s account is
          brought up to date and its deletion begins
        - the page and the operator’s own deletion ask the wired account whether it can be read
- `packages/nest/tests/the-days-and-downloads-of-an-ended-subscription-are-shown.test.js`
    - while the platform holds the deletion
        - for a change of plan that is due and not made: the days all the same, since a run makes it
          and the tenant is deleted then
- `packages/nest/tests/the-time-since-a-retirements-date-is-charged-where-no-move-came.test.js`
    - the tenant is deleted while the move that was due has not been made
        - what is named is what is charged, ${what}: ${owed}
- `packages/nest/tests/what-a-deletion-by-hand-leaves-uncharged-is-said.test.js`
    - what is not charged yet of a tenant the operator deletes by hand
        - while a change of plan is due and not made: what is open up to its date, beside the hold
        - where the account cannot be read, no amount is claimed: null beside the hold that says so
    - what the renewal has not opened yet is said as well, with its amount
        - before a change of plan that is due: with what is open, since a charge waits for no
          renewal there
    - an amount that ends at a change of plan says so, whatever holds the deletion
        - ${what}: the hold does not name the change, the amount does
        - a tenant that never had a contract is charged nothing before or after it
    - the operator confirms the amount they were shown
        - and with the same amount it begins, charging nothing first or afterwards
- `packages/nest/tests/where-a-deletion-stands-is-read-naming-no-person.test.js`
    - a deletion not begun, on the tenant page
        - is due, not held, where the change of plan has no run that would make it
        - is due, not held, where the tenant whose change of plan is due never had a contract
- `packages/spec/tests/integration/a-migration-survives-a-second-run.integration.test.js`
    - what held a deletion past its day is kept, and what the operator did with it
        - checks that know no change of plan are widened by the constraints, and the migration run
          again keeps them wide and the row as it was
- `packages/ui-vue/tests/where-a-deletion-stands-is-worded.test.js`
    - every reason that holds a deletion, with what it names
        - a change of plan that is due says what the deletion would lose, where to read why it
          fails, and what the next run does once it is made
        - an account that cannot be read says that nobody would know what is lost, where to read
          why, and what the next run does once it can be
- `examples/notesapp/tests/integration/a-deletion-waits-for-a-plan-change-that-is-due.integration.test.mjs`
    - a tenant of the notes app whose plan change waits is due for deletion, on PostgreSQL
        - on its day the run keeps it, says why, and keeps the hold it found first
        - once the add-on has a price, the month is charged and the next run deletes it

<!-- END proof -->

### SC-PRIV-031 — A deletion halted for a lost commercial record goes on only on the operator's word

🟢 🔒 No run takes it up again by itself. The operator resumes it, with the second factor, once the
subscriber's commercial record is whole again, counted against what it was before the first store
erased, or accepts the loss with a written reason, which the deletion record keeps beside the counts
before, accepted and after. Once a loss is accepted, the record is counted against what was
accepted, so a further loss halts the deletion again.

_Source:_ #338 (decided 2026-11-17)

<!-- BEGIN proof -->

_Tested by:_

- `packages/adapter-drizzle/tests/integration/a-resumption-beside-a-run.integration.test.js`
    - a halted deletion resumed while somebody else comes to it, against PostgreSQL
        - two operators: the second waits, is told nothing is halted, and the first’s resumption
          stands
        - runs that had read it before the halt: one leaves it until the resumption is committed,
          one after counts against the loss accepted
- `packages/adapter-prisma/tests/integration/a-resumption-beside-a-run.integration.test.js`
    - a halted deletion resumed while somebody else comes to it, against PostgreSQL
        - two operators: the second waits, is told nothing is halted, and the first’s resumption
          stands
        - runs that had read it before the halt: one leaves it until the resumption is committed,
          one after counts against the loss accepted
- `packages/cli/tests/tenants-commands-as-typed.test.js`
    - tenants resume-deletion, typed into a shell
        - shown first, then confirmed with the loss accepted: the deletion is resumed
- `packages/cli/tests/tenants-resume-deletion-cli-flow.test.js`
    - looking at a halted deletion before it is resumed
        - shows what is missing, asks for the identity alone and writes nothing
    - resuming a deletion from the command line
        - with the loss accepted: kept with its reason, audited once, and the next run goes on
        - whole again: goes on without a loss or a reason
- `packages/core/tests/an-operator-deletes-a-tenant.test.js`
    - what a commercial record is counted against
        - until a loss is accepted, what it was before the first store erased: ${what}
        - once it is, what the operator accepted: that loss holds nothing, a further one does:
          ${what}
        - nothing, where no store has been asked to erase yet
- `packages/core/tests/where-a-tenants-deletion-stands.test.js`
    - a begun deletion stands where its record says
        - a halt after a loss was accepted names what is missing beyond it, not what was accepted
- `packages/nest/tests/a-fake-store-keeps-what-held-a-deletion-as-the-tables-do.test.js`
    - the fake store of deletions keeps what the operator did
        - a halted deletion is claimed by no run until they resume it, once
        - a deletion halted twice keeps both resumptions, the oldest first
        - a deletion closed, not halted or not there is not resumed
        - a deletion resumed and halted again is resumed only from the halt it stands in
        - a loss accepted with a reason ${how} is refused, and the deletion stays halted
- `packages/nest/tests/an-operator-resumes-a-halted-deletion.test.js`
    - what the operator is shown of a halted deletion
        - the store, since when, what is missing and the counts before and now, and nothing is
          written or erased
        - nothing missing once the record is whole again
        - what stands now and not what the run found, where more went missing since
        - a record that grew beside what is missing: only what fell is missing
        - one fingerprint for one state, whenever it is asked for
        - another fingerprint once the count of ${part} changed
        - another fingerprint where it was ${what} with the same counts
        - is refused where there is nothing to resume: ${what}
        - why it cannot be resumed beside the counts, and no fingerprint, where the database is
          ${what}
        - it is all read inside the bypass, and resumed inside it
    - a halted deletion whose commercial record is whole again
        - is taken up by no run until the operator resumes it
        - is resumed with no loss accepted: the halt, its failure and the claim gone, all else as it
          was
        - goes on with the next store and closes; the store that erased is not asked again
        - closes without asking a store where the last of them had erased
        - is counted once more before the next store erases, and halts where it is short again
        - keeps no loss nobody had: ${what} is refused, and it stays halted
        - is resumed where ${JSON.stringify(reason)} is given for a reason, which says nothing
    - a halted deletion whose commercial record is still short
        - is refused where the loss is not accepted (${JSON.stringify(acceptLoss)}), naming what is
          missing
        - goes on once the loss is accepted, its record keeping the counts before, accepted and
          after, when and why
        - halts again at a further loss and at nothing else, until that one is accepted too
        - is counted against the accepted loss by a run that had read it before it was halted
        - keeps no loss without a reason that can be kept: ${what}
        - keeps the reason as it was written: ${what}
    - what the operator resumes is what they were shown
        - a resumption of ${JSON.stringify(previewDigest)} is refused with the preview, and goes
          through with that one’s
        - the fingerprint of another tenant’s deletion with the same counts resumes nothing
        - nobody accepts a loss they were not shown: ${what} since
        - a record shown as whole and short again since is not resumed
        - is refused where the database is ${what} since, whatever else is wrong with it
        - is refused where there is nothing to resume any more: ${what}
        - a halt kept without the failure it was halted at is neither shown nor resumed, and nothing
          is written
        - the preview is asked for before whether the loss is accepted, and that before the reason
    - a deletion the operator resumed
        - two at once: one resumption is kept and audited, and the other is told nothing is halted
        - that another resumed first and a run halted again is refused over the mark where the
          database is ${what} by then
        - that another resumed first and a run halted again is refused with what is missing now
        - stays halted where it cannot be written, with no word of it in the audit log, and can be
          resumed then
        - names who resumed it in the audit log alone, with the store and what was missing, never
          the reason
        - whole again, the audit log says that nothing was missing
        - stands where the audit log cannot be written, and the log says so
        - needs no audit log
        - is read as under way and not as retried, and once it closed with the resumption on its
          record
        - that the operator had begun keeps their words of then beside those of now
- `packages/nest/tests/subscription-ends-are-wired-where-tenants-are-served.test.js`
    - the application's stores a tenant is erased from, which the ends cannot start without
        - a halted deletion is resumed over the application’s stores, counted inside its bypass, and
          audited
- `packages/ui-vue/tests/a-deletion-record-says-who-moved-it.test.js`
    - who moved a deletion, in the record
        - resumed once the commercial record was whole again: the day, and that nothing was accepted
        - resumed accepting a loss: the day, each part that fell from before to what was accepted,
          and the reason as written
        - two losses accepted one after the other: the second counted from the first, each with its
          own reason
    - the commercial record before, as accepted, and after
        - with no loss accepted, there is no column of what was accepted
        - each loss accepted is a column of its own, in the order accepted, between before and after
        - in German, the column of what was accepted in German
    - a deletion halted for a lost commercial record names what resumes it
        - the command on the application’s command line, with the tenant’s id, after the store and
          what fell
        - found short with no store to lay it at, the same command
        - in German, the same command
        - beside the installation’s mark, both are named, and only the lost record names the command
        - no other reason names it, in either language
- `packages/ui-vue/tests/component/subscriber-record-shows-its-deletions.test.ts`
    - the record says who moved a deletion, when and why
        - begun early by the operator, halted and resumed twice: each step in a sentence, and each
          loss accepted as a column
        - halted for a loss, names the command that resumes it with the id of a tenant the
          application no longer has
        - held past its day and deleted by the operator: what held it and since when, and their
          deletion after the day
        - begun by a run and nothing else: that a run began it, and no column of anything accepted
- `packages/ui-vue/tests/where-a-deletion-stands-is-worded.test.js`
    - every reason that holds a deletion, with what it names
        - a loss the operator accepted is not named as missing again, only what fell after it
    - what the subscriber's record keeps of a deletion
        - a loss the operator accepted is not marked as one, and the count before stays what it was
- `examples/notesapp/tests/integration/an-operator-deletes-a-tenant-from-the-command-line.integration.test.mjs`
    - the operator of the notes app at its command line, on PostgreSQL
        - resumes it where a run halted it over a lost invoice: shown first, then with the loss
          accepted

<!-- END proof -->

### SC-PRIV-027 — The deletion of a tenant ends its subscriber's link to it

🟢 🔒 The transaction that closes a tenant's deletion also ends the link between the tenant and its
subscriber, so that the subscriber keeps the tenant as one it was linked to, with when the link
ended, and has no live tenant from then on: the operator finds it among the subscribers without one
(`SC-ADM-036`), and a returning customer's new subscriber can be joined into it (`SC-ADM-027`). A
deletion that does not close leaves the link open, and another tenant's link stays as it is.

_Source:_ #338 (decided 2026-11-16)

<!-- BEGIN proof -->

_Tested by:_

- `packages/nest/tests/a-deleted-tenant-leaves-roles-not-persons.test.js`
    - the subscriber's link to a deleted tenant
        - is closed by the transaction that closes the deletion, and only by it
- `packages/nest/tests/an-operator-joins-a-returning-customer.test.js`
    - a returning customer whose earlier tenant the platform deleted
        - leaves the subscriber it had without a live tenant, its link ended as the deletion closed
        - is joined into the subscriber it had

<!-- END proof -->
