# @saasicat/payment-stripe

## What this is

The Stripe side of a SaaSiCat gateway account: one class behind the
`PaymentGateway` port, so a sign-up or a tenant takes a payment method in
Stripe's own form, SaaSiCat keeps nothing but Stripe's reference to it with
the masked details, and an invoice SaaSiCat issued is collected with it — or
paid on a page of Stripe's by whoever is sent there, where nothing collects it.

- **Stripe Checkout in `setup` mode** for the payment methods the account
  offers — `card` and `sepa_debit`. Nothing is charged: the session sets up a
  payment method for later.
- **One customer per party.** A party with no customer at the account gets one,
  under an idempotency key made of its identifier and what is being asked for
  it, so a request whose answer was lost repeats into the same customer. A
  party that already has one keeps it, and the new payment method joins the
  ones Stripe holds for it.
- **The callback is verified before a field of it is read**, with the account's
  webhook signing secret. Anything that does not verify raises
  `PaymentCallbackRejectedError`, which the platform answers with `400`.
- **`checkout.session.completed`** in setup mode becomes a confirmed payment
  method: the card's network, last four digits and expiry, or the direct
  debit's last four digits, bank code and mandate reference.
  **`checkout.session.expired`**, and a setup that produced no payment method
  — an intent back at `requires_payment_method` with the decline recorded
  against it, or `canceled` — become a setup that failed, so the sign-up can try
  again. An intent asking for a payment method with nothing recorded against it
  is one nobody has confirmed yet, and is asked about again rather than reported.
- **An invoice is collected as a payment intent confirmed off session** for the
  payment method the invoice announced, under the attempt's key as Stripe's
  idempotency key and in its metadata: a repeat of the request within Stripe's
  day of keeping the key gets the same intent, and the platform finds the
  attempt among the customer's intents by that key after it, before it sends
  anything again. A direct debit uses the mandate its setup created, and stays
  on its way while it is `processing`. A declined card or a debit the bank
  refused is answered as a failure with its reason and Stripe's code — a
  card's decline code, which names why its bank refused it —;
  `authentication_required` is a failure too, since nobody present can confirm
  it, and so is a request Stripe refused as it stands (`400`, `404`). A
  conflict with a request still running under the same key, a lock that timed
  out, a rate limit and an error of Stripe's own are raised, whichever class
  the library gives them, and the attempt is asked about after the lease. A
  currency Stripe does not take to the cent, such as `JPY` or `ISK`, is
  refused when the gateway is built: SaaSiCat computes every amount to the
  cent. An invoice in another currency than the account's is refused without a
  request, as `saasicat_other_currency`. With Stripe's creditor identifier,
  Stripe sends its own notice of each direct debit when the intent is created;
  the invoice is SaaSiCat's announcement, the lead time before. A success
  carries what Stripe received (`amount_received`), which the platform records
  as the payment, once, by the intent's id.
- **`payment_intent.succeeded`, `.processing`, `.payment_failed` and
  `.canceled`** report what became of a collection without waiting for the
  platform to ask: the intent is read again from Stripe, so an event delivered
  late or twice reports where it stands now, never a state it has left. An
  intent that carries no attempt key is not SaaSiCat's, and needs nothing.
- **A page an invoice is paid on is Stripe Checkout in `payment` mode**, for the
  amount and under the invoice's number. It names no customer, so whoever the
  link was forwarded to sees neither the subscriber's address nor a card kept for
  it. It offers the account's payment methods in the invoice's currency only,
  whatever the account's setting for Adaptive Pricing, and Stripe closes it a day
  after it opened. An invoice in another currency than the account's opens none.
  The same `payment_intent.*` events report what is paid on it. A card refused,
  or a confirmation the payer's bank still waits for, is no failure while the
  page is open, since the person can try again: such an event is answered as
  needing nothing, and names the intent in the log. Whether the page is open is
  read from its checkout session, and only for a page's payment that neither
  arrived nor is on its way.
- **`refund.created`, `.updated` and `.failed`** report a refund the operator
  made in the Dashboard, read again from Stripe with its payment intent: pending
  — or waiting for the customer's bank details — and succeeded pay the money
  out, failed and canceled give it back. A refund of a payment SaaSiCat did not
  collect needs nothing; one in a state Stripe does not document is raised, so
  Stripe delivers it again. SaaSiCat makes no refund itself.
- **`charge.dispute.created`, `.updated`, `.closed`, `.funds_withdrawn` and
  `.funds_reinstated`** report a reversal: a chargeback, or a direct debit the
  bank returned after it succeeded, which Stripe reports as a dispute too. The
  dispute is read again from Stripe with its payment intent — and, where it
  names none, its charge's —, and what it withdrew and what Stripe gave back are
  read from its balance transactions, each in total, the dispute fee left out.
  A dispute that withdrew nothing yet, such as an inquiry, and one of a payment
  SaaSiCat did not collect need nothing; one whose balance transactions are in
  another currency than it disputes is raised, so Stripe delivers it again.
- **What is answered, and what is raised.** Answered as needing nothing: a
  session the application opened for its own business at the same account, an
  event of another type, a payment method whose shape SaaSiCat has nowhere to
  put, and an event older than twelve hours about a setup that has settled on
  none of the states above. Asking again would read the same answer, and Stripe
  turns off an endpoint that keeps failing, which would take every other
  sign-up at the account with it; what is dropped that way says in its own name
  which setup it was. Raised, so that Stripe asks again: an event less than
  twelve hours old about a setup still on its way — `processing` while a
  mandate is registered, an action outstanding — because the state is read
  after the delivery and failing it is what brings the next read. Raised as
  well, as the defects they are: a completed setup session without a setup
  intent, a succeeded intent without a payment method, and a completed setup
  neither the session nor the intent names a customer on. An error from Stripe
  itself travels the same way, and the delivery is asked again. Two of those are
  also what a key missing one of the expansions produces: the succeeded intent
  without a payment method, where `payment_method` comes back as a bare id, and
  the error from Stripe, where it refuses the read rather than answering with
  one — which either expansion can cause, since both ride on the same call. A
  withheld permission does not come good on a later delivery. Read both beside
  [what a restricted key can fail](#where-the-two-secrets-come-from) before
  concluding the gateway sent something wrong.

`stripe` is a peer dependency: the consumer installs it, so there is one copy
and the optional `client` option types against theirs.

```ts
import { StripePaymentGateway } from '@saasicat/payment-stripe';

SaaSiCatModule.forRoot({
    payments: {
        gateways: {
            // The account name is the one `config/saas.yaml#payments.accounts` gives it.
            'stripe-main': new StripePaymentGateway({
                secretKey: process.env.STRIPE_SECRET_KEY,
                webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
                currency: 'EUR',
            }),
        },
    },
});
```

Point the account's webhook endpoint at `POST /webhooks/payment/stripe-main` —
behind the application's `globalPrefix` where it sets one, as the notes app does —
subscribe it to `checkout.session.completed` and `checkout.session.expired` —
and, where invoices are collected, to `payment_intent.succeeded`,
`payment_intent.processing`, `payment_intent.payment_failed`,
`payment_intent.canceled`, `refund.created`, `refund.updated`,
`refund.failed`, `charge.dispute.created`, `charge.dispute.updated`,
`charge.dispute.closed`, `charge.dispute.funds_withdrawn` and
`charge.dispute.funds_reinstated` — and create the application with
`rawBody: true` — a
signature is checked against the bytes that arrived, not against a
re-serialised object.

### One Stripe account per installation

Stripe delivers an event to every endpoint on the account subscribed to that
type, and there is no way to send it to one application's endpoint only:

> It's not possible to restrict webhook events for specific applications when
> using a single Stripe account. All events will be sent to all webhook
> endpoints on the account that listen for that event type. The recommended
> approach is to use separate Stripe accounts for each application or website.

— Stripe support, retrieved 2026-09-17.

A sibling's callback cannot move what matters: a confirmation carries its
account, its session and its subject, and one from the installation next door
matches no open setup here, so no payment method changes hands and no sign-up is
activated. What it does instead depends on what each installation runs, and the
worst of it is not a log line: an installation that has not wired
`RegistrationModule` answers a neighbour's sign-up events with `500`, Stripe
retries those and then disables the endpoint — the one carrying your own
confirmations.
[The guide](../../docs/guides/wire-the-backend.md) has the whole account, path by
path.

### Every method the file names has to be live at the account

`config/saas.yaml#payments.accounts.<name>.methods` reaches Stripe as
`payment_method_types`, unchanged, and Stripe reads that list as a whole. Name
one method the account has not activated — `sepa_debit` sitting at
`available: false` in the dashboard's payment-method settings, which is where it
stays until Stripe's own verification for it is done — and the session is refused
before it opens. Not that method: the
session. The card nobody had a problem with goes with it.

Nothing on this side can see that. The start checks the file against the bound
adapters, and neither knows what the account is cleared for, so the first sign
of it is a customer who cannot enter a payment method at all. Name what is live,
and add a method when the account is cleared for it — `methods: [card]` is the
honest starting point for an account that is not.

Stripe recommends against `payment_method_types` and points at
`payment_method_configurations` and dynamic payment methods, which decide the
list at their end. This adapter sends the list anyway, and the reason is the one
the rest of SaaSiCat is built on: `config/saas.yaml` is where an installation's
decisions live, and a list maintained in a provider's dashboard would be a second
place the same decision could be made — and disagree. The cost is the paragraph
above, and it is the cost being chosen rather than overlooked.

### Where the two secrets come from

They are not the same kind of thing, and only one of them has to be fetched by
hand.

`STRIPE_SECRET_KEY` does: no API creates an API key, so somebody reads it off
Stripe's dashboard. Stripe recommends a **restricted key** (`rk_…`) over a secret
one. What this adapter touches, so you can grant that and no more: customers
(write), payment methods (write), checkout sessions (write), setup intents
(read), payment intents (write), refunds (read), disputes (read) — and the setup
intent is read with `payment_method` and `mandate` expanded, a payment intent
with `latest_charge`, the checkout session of a page with its payment intent and
that intent's `latest_charge`, and a dispute with its charge, which Stripe lists
as their own permissions (charges, read). A key that may not read refunds or
disputes answers every refund or dispute event with an error, and Stripe
delivers it again until it gives up; nothing is paid out or taken back
meanwhile, and nothing recorded.

A key that may not create or list payment intents fails every collection, each
counted as unanswered and asked about again after the lease — which the key is
refused as well —, every quarter of an hour, until the grant is corrected.
Nothing is charged meanwhile. Exercise it once against the test account by collecting an invoice
by card and one by direct debit. Without the `latest_charge` expansion a direct
debit the bank refused names the payment intent's last error instead of the
charge's own failure code, which can be less precise about why.

A key that may not write payment methods fails nothing until a former
subscriber is reduced to what its documents need: the run detaches the payment
methods of its customer before it deletes it, Stripe refuses, and the customer
stays at Stripe with them. The subscriber's address and payment methods stay on
the platform's side too. The run logs the failure and records it in
`subscriber_shrinks`, and asks again every quarter of an hour until the grant is
corrected.

Creating the webhook endpoint through the API, as the end of this section
describes, needs its own write permission beside those.

Grant from Stripe's own list, since the expansions are the two that go missing
when the grant is derived from the calls: they are never fetched on their own, so
reading the code for permissions does not show them. A key that may not follow
the `payment_method` expansion throws where a confirmation is read — so **every
completed setup that produced a payment method** fails, which is every payment
method anybody sets up. A key that may not follow `mandate` fails nothing where
Stripe answers with a bare id, and everything that reaches that read where it
refuses it instead — a wider set than the one above, since the read runs before
the branch for a setup that failed, and before the one that answers a setup still
on its way once its event is past the twelve hours. That difference is what the
bullets below are about.

What keeps answering `200` beside that failure: an expired checkout, and any
completed session that is not a setup or carries no subject of ours, none of
which reaches the read at all; and, where the expansion comes back as a bare id
rather than the read being refused outright, a setup that failed, and one still
on its way once its event is past the twelve hours. Inside those twelve hours a
setup still on its way is a red delivery by design — the deliberate raise the
bullet below names. So a declined card gets a working "try again" from an
endpoint on which no successful setup gets through: it looks partly healthy, and
Stripe eventually disables it — taking the deliveries that did work with it.

**A grant is only proved by using it.**
Nothing at start-up can check a key — it is a string until Stripe answers — and
the call that needs the expansions runs when somebody finishes a form. Two things
make a wrong grant hard to see afterwards, so they are worth knowing before you
write one:

- **The two expansions fail differently where a withheld one comes back as a bare
  id.** `payment_method` throws when it does not resolve, so a missing permission
  shows up as a failed delivery. `mandate` appears not to: a mandate that arrives
  as a bare id leaves the payment method recorded and the delivery at `200`, with
  only the mandate reference missing from the record. A card never reads it at
  all — it records no mandate reference by design — so a card run that answers
  `200` says nothing about that permission beyond ruling out a Stripe that refuses
  the read: both expansions ride on one call, so a refusal fails a card run too.
  An account cleared for cards alone can get no further than that: check the
  grant again the day `sepa_debit` goes live, because the first direct debits
  after that are where a missing `mandate` shows up — and where the expansion
  comes back as a bare id, they show up green.
- **A status code is not the message, and the message can point the wrong way.**
  An answer that carries a code places the answer, not the fault: `404` where
  nothing is registered under the account, and `400` where a callback does not
  verify — or arrives with no raw body and a content type nothing would have
  parsed, which is not a gateway's request at all and answers with that same `400`
  and that same code. A `404` carrying no code at all is the other one: the
  endpoint is pointed at a path nothing serves, which is what a `globalPrefix`
  left out of the URL does to every delivery. The failures this section is about
  answer `500` with a bare internal error instead, and the sentence that tells
  them apart is in the application's log. A callback whose raw body the
  application did not keep, with a content type a framework parses — which
  `application/json` is — says so and asks for `rawBody: true`; it is the first
  `500` a freshly wired installation meets.
  The deliberate raise for a setup intent still settling — the ordinary course for
  a direct debit whose mandate takes hours to register — names the session and the
  intent's status, and a subject nothing here handles names the missing handler.
  The other `500`s on this path come from the defects at the top of this page,
  from Stripe itself, and from the platform's own store, which every handled event
  is written to inside one transaction. A failure inside the handler that takes
  the confirmation answers on the same delivery, as whatever that application
  answers with, while a step it defers to after the commit is logged and leaves
  the delivery green.

    A withheld permission hides among the defects and Stripe's errors, which is
    the trap. If an expansion the key may not follow comes back as a bare id — the
    reading the bullet above rests on — a withheld `payment_method` reaches the
    log as **this adapter's** own sentence:
    `Stripe reported setup intent … as succeeded without a payment method.`
    The top of this page lists that as a defect of the gateway. If Stripe refuses
    the read instead, either expansion arrives as an error of Stripe's — both ride
    on one call — which that same list files next to it. That list is where a
    reader holding one of those sentences lands, and it names this cause beside
    both: so when either appears on a key that has just been changed, suspect the
    grant before Stripe.

So exercise it against the test account once for each method the account offers,
starting with a **new sign-up** — an existing subscriber already has a customer,
and customers-write would go unexercised — and starting it with a method that
settles on the spot, a card where the account offers one. The later methods are
payment-method changes on the subscriber that sign-up creates, which is what
reuses the customer, and a direct debit whose mandate is still registering
leaves no subscriber to change. Read the answer off the payment method the
tenant is left with rather than off the delivery that produced it — the method
the sign-up recorded on the first run, and on a change, whether the method in
use was replaced. A direct debit **with** a mandate reference is the grant
proved. Without one, look further before concluding: the reference is also
absent for a mandate Stripe has not attached or one carrying no direct-debit
reference, and a grant corrected after a green delivery is proved by another
setup rather than by re-sending the same event, which is recorded already and
answers `200` unchanged. Put a different bank account through for that one: the
same payment method coming back is recorded once, so its confirmation answers
green while the row in use stays the one with no reference.

Nothing moved at all is a third answer — on a sign-up run there is no tenant
either, only the registration still sitting at `CHECKOUT_STARTED`; on a change,
the old method still in use. The platform's `PaymentEventLog` table, read from
the database, is what says why, and it says so for every subject: every event
that is not `unhandled`, and has a handler, is claimed there before that handler
runs. A row whose status reads `payment-method-setup-failed` is a setup Stripe
gave up on — a cancelled intent, a decline, an expired session. One reading
`payment-method-confirmed` while nothing moved is a confirmation this
installation had no setup open for, which gives its session back and leaves that
row's `sessionId` null — or, with its session kept, a payment method this
account had recorded before: a reference is stored once, and confirming it again
changes nothing. A confirmation that arrives after a newer one is recorded as
replaced already, since forms are not always filled in the order they are
answered. The row survives only where its transaction commits, so read its
absence against the delivery. Green: an event nobody acts on, which on this run
is a setup that never settled inside the twelve hours — where a direct-debit run
whose mandate takes its time ends up — or a payment method whose shape has
nowhere to go, each naming itself in the application's log at `debug`, which an
installation started above that level does not print. Red: one of the failures
the bullet above places, and the log line places it. That same settling setup is
red for every delivery inside the twelve hours, whatever the grant, and says so
by naming the session and the intent's status; the grant is what to suspect once
it is ruled out.

The rest of the choreography — forwarding with `stripe listen`, which secret it
signs with, re-sending an event at all — is Stripe's tooling rather than this
adapter's behaviour, and it is not written down here because it is not verified
here. How long an unsettled setup is worth asking about again is not in that
list: it is twelve hours from the moment Stripe created the event, it belongs to
this adapter, and it is at the top of this page.

What the run proves is the permission set, not the key: a restricted key belongs
to one mode, so the live key is a different object granted the same way. It is the
grant that is easy to get wrong.

`STRIPE_WEBHOOK_SECRET` does not: `POST /v1/webhook_endpoints` creates the
endpoint and returns its signing secret, so registering it — the route, and the
two event types this adapter reads — is scriptable end to end.

## What this is not

Not a billing integration. It sets up a payment method, reports what Stripe
confirmed, and collects an invoice SaaSiCat issued, or opens a page to pay it
on, when the platform asks; it draws no invoice and knows no prices. It also
takes only payment methods that are set up in one go — a mandate a bank rejects
days later is not reported here, and shows as the failure of the first debit
collected under it. Stripe Billing, Stripe's own invoices, subscriptions, Smart Retries, tax and customer
portal stay unused — SaaSiCat keeps the commercial record itself, and the
gateway holds the means of payment. It is also not a place for keys: the secret key and the
webhook secret come from the environment, because `config/saas.yaml` refuses to
carry a credential.

## Next

- [Wire the backend](../../docs/guides/wire-the-backend.md) — the payments block, the webhook route
  and the tenant's payment method
- [The subscriber owns the commercial record](../../docs/explanation/adr/0012-the-subscriber-owns-the-commercial-record.md)
  — why a payment method is a reference
