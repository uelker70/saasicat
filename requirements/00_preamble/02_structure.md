## How an entry is built

Every requirement carries an identifier of the form `SC-<CHAPTER>-<NNN>`, numbered from `001`
within its chapter. Under the heading stands the promise, and under that the `_Source:_` line
naming where the decision came from — an issue number, an architecture decision record, a document
in this repository, or the release the behaviour arrived in. Where the promise is complete in its
heading, there is nothing between the two, and where its reason is not obvious that reason is the
most valuable part of the entry.

## What state an entry is in

An entry says one of four things, and which one it says decides what a reader may do with it. The
question behind the table is always the same: **may somebody rely on this?**

| State                         | Opens with                                     | May somebody rely on it?                |
| ----------------------------- | ---------------------------------------------- | --------------------------------------- |
| 🟢 Current                    | `🟢`                                           | Yes                                     |
| 🟡 Decided, not yet delivered | `🟡 _(Decided, not yet delivered.)_`           | It is settled, and it is not true yet   |
| ⚪ Draft                      | `⚪ _(Draft since YYYY-MM-DD.)_`               | No — not decided, and it may not happen |
| 🔵 Superseded                 | ``🔵 _(Superseded on YYYY-MM-DD by `SC-…`.)_`` | No — follow the successor it names      |
| 🔴 Withdrawn                  | `🔴 _(Withdrawn on YYYY-MM-DD.)_`              | No, and nothing replaces it             |

**Every entry opens with exactly one of these**, the ordinary case included. Marking only the
exceptions would be quieter, and it would mean the ordinary state is read out of a blank — and a
state read out of a blank is a state nobody checked. That is not theory: a marker wrapped across a
line break went a day unnoticed here, and two requirements counted as promises the product keeps
while nothing anywhere said otherwise.

The colour is not the state — the words are, where there are words — and the checker holds the two
together, because a colour is read faster than a sentence and a wrong one misleads whoever trusts
it. Current carries no words because it qualifies nothing: no date, no successor.

Superseded and withdrawn look alike to whoever writes them and not at all alike to whoever reads
them: one hands a reader arriving from an old reference somewhere to go, the other tells them there
is nowhere. That is why they are two states and not one.

A state carries a date because the risk each one runs is time. A draft opened a year ago and never
decided reads exactly like one opened last week, and only one of the two is still somebody's
intention.

Behind the state, an entry may say what a breach of it would cost:

| Mark | What it costs                                        |
| ---- | ---------------------------------------------------- |
| 💰   | Money or law — wrong amounts, wrong dates, wrong tax |
| 🔒   | Tenant separation, access, or somebody's data        |

Most entries carry neither, which is the ordinary case and stays quiet. Three values rather than
five, because a scale nobody can apply is a scale everybody applies differently — and an entry
without a mark is not unassessed, it is ordinary.

Beside its state, an entry that stands may say it is not true yet:

- `🟡 _(Decided, not yet delivered.)_` — the decision is settled and recorded, the implementation is
  not there yet. Only a current entry may say this: a draft is not decided, and a retired one has
  nothing left to deliver. Such entries are listed under the chapter table, because a decision
  nobody can find is a decision that gets taken twice — and because what a product has promised and
  not yet built is a question asked before somebody buys, not while they scroll.

**Identifiers are permanent and a number is never reused.** Somebody outside this repository may
have written one down, and it must never come to mean something other than it did. So a promise is
not edited into a different promise: the entry stays where it is, opens with what became of it, and
the new wording becomes a new entry with the next free number in its chapter.

A correction that leaves the promise intact — a typo, a clearer sentence, a reference following
somebody else's supersession — is made in the entry itself. What decides between the two is whether
what somebody can rely on changes.

Chapters 1 to 16 are functional: what the product does. Chapters 17 to 24 are non-functional: the
properties it has while doing it.

## Chapters and identifiers

<!-- BEGIN chapters — generated, do not edit: node scripts/requirements/index.mjs --write -->

| #   | Chapter                                      | Identifiers  | Entries |
| --- | -------------------------------------------- | ------------ | ------- |
| 1   | The product and its boundary                 | `SC-SCOPE-…` | 13      |
| 2   | Capabilities, features and quotas            | `SC-CAT-…`   | 19      |
| 3   | Plans and their versions                     | `SC-PLAN-…`  | 32      |
| 4   | Add-on bundles                               | `SC-BUN-…`   | 118     |
| 5   | Subscriptions, terms and billing periods     | `SC-SUB-…`   | 63      |
| 6   | Changing a plan                              | `SC-CHG-…`   | 57      |
| 7   | Cancelling                                   | `SC-CANC-…`  | 48      |
| 8   | Trials, pilots and negotiated arrangements   | `SC-SPEC-…`  | 13      |
| 9   | Prices, proration, tax and money             | `SC-PRIC-…`  | 157     |
| 10  | What a tenant may do at runtime              | `SC-ENTL-…`  | 29      |
| 11  | Promotional codes                            | `SC-PROMO-…` | 33      |
| 12  | Self-registration                            | `SC-REG-…`   | 24      |
| 13  | The public catalogue, checkout and contracts | `SC-MKT-…`   | 40      |
| 14  | Administration and access to it              | `SC-ADM-…`   | 80      |
| 15  | Working in the interface                     | `SC-UI-…`    | 41      |
| 16  | Configuring and running an installation      | `SC-CFG-…`   | 39      |
| 17  | Accessibility                                | `SC-A11Y-…`  | 12      |
| 18  | Language and wording                         | `SC-LANG-…`  | 16      |
| 19  | Security and keeping tenants apart           | `SC-SEC-…`   | 22      |
| 20  | What is kept, and what is never written down | `SC-PRIV-…`  | 35      |
| 21  | Answering the question afterwards            | `SC-AUD-…`   | 25      |
| 22  | Repeating an operation safely                | `SC-OPS-…`   | 18      |
| 23  | Compatibility and upgrading                  | `SC-COMP-…`  | 25      |
| 24  | Being understandable to a stranger           | `SC-READ-…`  | 8       |

Of 967 entries: 🟢 753 stand today, 🟡 15 decided but not yet delivered, ⚪ 0 drafts,
🔵 191 superseded, 🔴 8 withdrawn.

🟡 **Decided, not yet delivered** — [SC-SCOPE-012](#sc-scope-012--a-tenant-holds-the-applications-data-the-subscriber-is-the-party-to-the-contract),
[SC-PLAN-007](#sc-plan-007--publishing-says-what-changed),
[SC-SUB-017](#sc-sub-017--a-subscribers-legal-identity-can-be-corrected-not-replaced-under-a-running-contract),
[SC-CANC-027](#sc-canc-027--an-ended-subscription-leaves-the-tenant-a-period-to-read-and-export-before-its-deletion),
[SC-PRIC-021](#sc-pric-021--an-internal-account-reference-is-never-shown-to-a-customer-as-an-invoice-number),
[SC-PRIC-027](#sc-pric-027--an-invoice-carries-what-the-tax-law-of-its-issuer-requires-of-it),
[SC-PRIC-030](#sc-pric-030--a-payment-method-is-entered-in-the-gateways-own-form-and-saasicat-keeps-a-reference),
[SC-PRIC-037](#sc-pric-037--the-tax-a-subscriber-is-charged-is-decided-by-a-tax-adapter-for-the-issuer),
[SC-PRIC-038](#sc-pric-038--a-contract-and-an-invoice-record-the-tax-treatment-and-the-adapter-that-decided-it),
[SC-PRIC-039](#sc-pric-039--a-subscriber-the-tax-adapter-cannot-treat-is-refused-before-a-contract-exists),
[SC-PRIC-040](#sc-pric-040--a-tax-identifier-is-validated-before-a-tax-treatment-depends-on-it),
[SC-PRIC-042](#sc-pric-042--an-invoice-is-issued-in-the-format-its-tax-adapter-requires),
[SC-PRIC-043](#sc-pric-043--a-change-to-a-subscribers-tax-origin-applies-from-its-next-invoice),
[SC-REG-021](#sc-reg-021--a-payment-confirmation-is-verified-before-anything-is-created-from-it),
[SC-AUD-010](#sc-aud-010--a-charge-names-where-it-came-from-and-which-agreement-line-it-belongs-to)

🔵 **Superseded** — [SC-CAT-017](#sc-cat-017--a-withdrawn-feature-is-marked-wherever-a-plan-or-an-add-on-is-shown-with-what-it-includes),
[SC-PLAN-027](#sc-plan-027--the-catalogue-every-price-and-every-booking-name-the-same-version-at-the-same-moment),
[SC-BUN-097](#sc-bun-097--where-a-plans-billing-day-moves-its-add-on-pays-each-day-once),
[SC-BUN-009](#sc-bun-009--an-add-on-can-be-cancelled-at-any-time-and-ends-with-the-period-it-is-in),
[SC-BUN-063](#sc-bun-063--an-add-on-can-be-cancelled-at-any-time-and-ends-with-the-period-it-is-in),
[SC-BUN-069](#sc-bun-069--an-add-on-can-be-cancelled-at-any-time-and-ends-with-the-period-it-is-in),
[SC-BUN-073](#sc-bun-073--an-add-on-can-be-cancelled-at-any-time-and-ends-with-the-period-it-is-in),
[SC-BUN-015](#sc-bun-015--ending-with-the-plan-is-not-a-cancellation),
[SC-BUN-016](#sc-bun-016--a-tenant-reads-what-a-booking-commits-to-before-confirming-it),
[SC-BUN-065](#sc-bun-065--a-tenant-reads-what-a-booking-commits-to-before-confirming-it),
[SC-BUN-070](#sc-bun-070--a-tenant-reads-what-a-booking-commits-to-before-confirming-it),
[SC-BUN-020](#sc-bun-020--an-add-on-whose-contents-a-tenant-already-has-raises-a-warning-not-a-refusal),
[SC-BUN-068](#sc-bun-068--a-covered-add-on-is-refused-and-one-that-overlaps-in-part-is-sold-with-a-warning),
[SC-BUN-071](#sc-bun-071--a-covered-add-on-is-refused-and-one-that-overlaps-in-part-is-sold-with-a-warning),
[SC-BUN-083](#sc-bun-083--a-booking-and-an-offers-conclusion-for-one-tenant-are-decided-one-after-the-other),
[SC-BUN-086](#sc-bun-086--one-tenants-bookings-onboarding-choice-and-offer-conclusion-are-decided-in-turn),
[SC-BUN-088](#sc-bun-088--one-tenants-bookings-plan-changes-and-offer-conclusion-are-decided-in-turn),
[SC-BUN-089](#sc-bun-089--a-tenants-bookings-plan-changes-conclusion-and-runs-on-a-date-are-made-in-turn),
[SC-BUN-093](#sc-bun-093--a-tenants-bookings-plan-changes-conclusion-and-runs-on-a-date-wait-for-each-other),
[SC-BUN-094](#sc-bun-094--an-add-on-booked-before-a-contract-begins-is-in-that-contract-from-its-first-day),
[SC-BUN-072](#sc-bun-072--booking-an-add-on-ends-each-add-on-it-comes-to-hold-whole-and-credits-its-rest),
[SC-BUN-021](#sc-bun-021--an-add-on-whose-own-dependencies-nothing-covers-cannot-be-booked),
[SC-BUN-099](#sc-bun-099--an-add-on-that-needs-a-feature-nothing-brings-is-refused-as-its-preview-says),
[SC-BUN-100](#sc-bun-100--an-add-on-needing-a-feature-the-tenant-would-not-have-is-refused-as-its-preview-says),
[SC-BUN-023](#sc-bun-023--only-a-published-current-version-of-an-add-on-can-be-booked),
[SC-BUN-040](#sc-bun-040--an-add-on-retirements-date-is-an-end-of-the-bookings-own-period-three-months-on),
[SC-BUN-047](#sc-bun-047--the-operator-sees-how-far-each-add-on-retirement-has-come),
[SC-BUN-048](#sc-bun-048--a-booking-a-retirement-did-not-reach-is-not-reinstated-on-the-retired-version),
[SC-BUN-049](#sc-bun-049--a-booking-continues-on-the-replacement-at-the-date-it-was-told),
[SC-BUN-050](#sc-bun-050--a-bookings-move-and-its-contract-are-one-and-its-periods-from-the-date-wait-for-both),
[SC-BUN-052](#sc-bun-052--the-operator-sees-why-an-add-on-retirements-notice-still-waits),
[SC-BUN-054](#sc-bun-054--a-booking-may-switch-to-the-replacement-before-its-date-at-no-more-than-it-paid),
[SC-BUN-055](#sc-bun-055--an-early-switch-to-a-dearer-replacement-holds-the-add-ons-price-until-the-date),
[SC-BUN-058](#sc-bun-058--a-newer-add-on-version-is-taken-by-naming-it-the-way-its-kind-says),
[SC-BUN-059](#sc-bun-059--a-switch-taken-for-the-end-of-a-bookings-term-is-made-at-that-moment),
[SC-BUN-081](#sc-bun-081--a-switch-taken-for-the-end-of-a-bookings-term-is-made-at-that-moment),
[SC-BUN-079](#sc-bun-079--an-add-on-booking-ends-on-its-date-where-the-plan-already-includes-its-next-version),
[SC-BUN-095](#sc-bun-095--an-add-on-booking-ends-on-its-date-where-the-plan-already-holds-its-next-version),
[SC-BUN-084](#sc-bun-084--an-add-on-ends-on-its-date-only-on-the-version-and-the-switch-the-run-decided-for),
[SC-BUN-090](#sc-bun-090--a-run-ends-an-add-on-on-a-date-only-on-the-version-and-the-switch-it-decided-for),
[SC-BUN-091](#sc-bun-091--a-version-switch-moves-an-add-on-only-while-its-cancellation-stands-as-it-was-read),
[SC-BUN-087](#sc-bun-087--an-add-ons-end-and-the-record-its-credit-is-read-from-are-written-together),
[SC-BUN-067](#sc-bun-067--an-add-on-ended-at-once-and-the-contract-without-it-are-one),
[SC-BUN-098](#sc-bun-098--a-tenants-writes-and-the-runs-wait-for-each-other-and-a-plan-change-carries-its-contract),
[SC-BUN-114](#sc-bun-114--a-tenants-writes-and-the-runs-wait-for-each-other-and-a-plan-change-carries-its-contract),
[SC-SUB-012](#sc-sub-012--a-new-version-of-a-plan-does-not-move-a-customer-who-already-bought-one),
[SC-SUB-018](#sc-sub-018--a-tenant-can-change-the-address-and-email-it-is-billed-at-but-not-clear-them),
[SC-SUB-020](#sc-sub-020--a-newer-version-is-offered-classified-against-the-version-bound),
[SC-SUB-027](#sc-sub-027--a-retirements-date-is-the-end-of-a-term-at-least-three-calendar-months-away),
[SC-SUB-031](#sc-sub-031--a-subscription-continues-on-the-replacement-at-the-date-it-was-told),
[SC-SUB-054](#sc-sub-054--a-retirements-move-ends-on-its-date-the-add-ons-the-replacement-includes),
[SC-SUB-032](#sc-sub-032--a-subscriber-may-switch-to-the-replacement-early-at-no-more-than-they-paid),
[SC-SUB-035](#sc-sub-035--a-retirements-date-is-a-term-end-at-least-three-months-after-its-notice-arrived),
[SC-SUB-036](#sc-sub-036--a-retirement-waits-for-its-notice-to-reach-the-subscriber),
[SC-SUB-041](#sc-sub-041--the-operator-corrects-a-subscribers-identity-and-business-status-with-a-reason),
[SC-CHG-003](#sc-chg-003--an-immediate-upgrade-extends-the-running-term-it-does-not-restart-it),
[SC-CHG-012](#sc-chg-012--a-tenant-cannot-move-to-a-plan-whose-limits-their-usage-already-exceeds),
[SC-CHG-029](#sc-chg-029--a-plan-change-made-now-ends-each-add-on-the-new-plan-includes-and-credits-its-rest),
[SC-CHG-030](#sc-chg-030--taking-a-newer-version-or-a-replacement-early-ends-each-add-on-it-includes),
[SC-CHG-025](#sc-chg-025--a-plan-change-made-at-once-and-its-contract-are-one),
[SC-CHG-026](#sc-chg-026--a-scheduled-plan-change-takes-effect-with-its-contract-or-stays-due),
[SC-CHG-028](#sc-chg-028--a-scheduled-change-takes-effect-when-it-was-scheduled-for-however-late-it-is-made),
[SC-CHG-034](#sc-chg-034--the-contract-of-a-change-is-composed-from-what-runs-when-it-is-written),
[SC-CHG-036](#sc-chg-036--a-plan-change-made-at-once-is-written-with-its-contract-or-not-at-all),
[SC-CHG-038](#sc-chg-038--a-contract-is-composed-from-what-runs-when-it-is-written-or-not-written),
[SC-CHG-039](#sc-chg-039--each-add-on-a-new-plan-includes-ends-with-the-change-to-it-and-its-rest-is-credited),
[SC-CHG-041](#sc-chg-041--a-tenant-who-acts-while-a-change-is-due-acts-on-the-plan-it-changes-to),
[SC-CHG-042](#sc-chg-042--while-a-change-is-due-acting-and-cancelling-go-by-the-plan-it-changes-to),
[SC-CHG-044](#sc-chg-044--an-upgrade-made-before-a-late-renewal-is-quoted-for-the-period-that-runs-by-then),
[SC-CHG-046](#sc-chg-046--a-change-made-at-once-names-what-is-still-charged-for-the-time-before),
[SC-CHG-050](#sc-chg-050--a-contract-is-composed-from-what-runs-when-it-is-written-or-not-written),
[SC-CANC-041](#sc-canc-041--a-subscriptions-end-lands-on-the-contract-that-runs-not-on-one-replaced-meanwhile),
[SC-CANC-004](#sc-canc-004--where-nothing-is-left-to-run-the-cancellation-lands-now-never-in-the-past),
[SC-CANC-042](#sc-canc-042--where-nothing-is-left-to-run-the-cancellation-lands-now-not-on-a-day-gone-by),
[SC-CANC-025](#sc-canc-025--a-cancellation-is-judged-by-the-notice-period-its-contract-recorded),
[SC-CANC-026](#sc-canc-026--a-cancellation-is-judged-by-the-notice-period-the-subscriber-agreed-to),
[SC-CANC-020](#sc-canc-020--an-ended-subscription-leaves-the-tenant-a-period-to-read-and-export-before-its-deletion),
[SC-CANC-022](#sc-canc-022--a-tenant-is-reminded-before-its-data-is-deleted),
[SC-CANC-033](#sc-canc-033--an-ended-subscriptions-deletion-day-is-shown-to-the-tenant-and-to-the-operator),
[SC-CANC-028](#sc-canc-028--a-new-subscription-before-the-deletion-day-keeps-the-tenant),
[SC-CANC-034](#sc-canc-034--a-tenant-whose-subscription-ended-can-come-back-until-its-deletion-day),
[SC-PRIC-003](#sc-pric-003--this-platform-never-pays-money-back),
[SC-PRIC-076](#sc-pric-076--no-charge-is-paid-back-except-the-unused-rest-of-what-a-withdrawal-ends-at-once),
[SC-PRIC-108](#sc-pric-108--no-charge-is-paid-back-except-the-unused-rest-of-what-ends-at-once),
[SC-PRIC-008](#sc-pric-008--gross-net-and-tax-are-one-calculation-stated-once),
[SC-PRIC-009](#sc-pric-009--an-installation-sells-in-one-currency-and-applies-one-tax-rate-both-named-once),
[SC-PRIC-134](#sc-pric-134--a-contract-counts-each-discount-it-names-as-often-as-its-account-takes-it-off),
[SC-PRIC-137](#sc-pric-137--a-contract-counts-each-discount-it-names-as-often-as-its-account-takes-it-off),
[SC-PRIC-139](#sc-pric-139--a-contract-names-the-discounts-its-account-takes-off-each-as-often-as-it-does),
[SC-PRIC-016](#sc-pric-016--a-tax-rate-has-a-validity-window),
[SC-PRIC-135](#sc-pric-135--an-offer-its-contract-and-its-invoices-name-a-discount-for-each-thing-it-is-on),
[SC-PRIC-054](#sc-pric-054--every-period-of-a-subscription-is-charged-at-the-price-in-force-when-it-starts),
[SC-PRIC-149](#sc-pric-149--every-period-of-a-subscription-is-charged-at-the-price-in-force-when-it-starts),
[SC-PRIC-150](#sc-pric-150--every-period-of-a-subscription-is-charged-at-the-price-in-force-when-it-starts),
[SC-PRIC-151](#sc-pric-151--every-period-of-a-subscription-is-charged-at-the-price-in-force-when-it-starts),
[SC-PRIC-057](#sc-pric-057--a-discount-is-charged-for-the-periods-it-was-concluded-for-and-no-others),
[SC-PRIC-130](#sc-pric-130--a-discount-runs-as-concluded-and-takes-no-more-than-what-it-is-on-costs),
[SC-PRIC-131](#sc-pric-131--a-discount-runs-as-concluded-off-what-it-is-on-and-takes-no-more-than-that-costs),
[SC-PRIC-113](#sc-pric-113--a-scheduled-plan-change-is-charged-when-the-run-makes-it),
[SC-PRIC-114](#sc-pric-114--what-came-before-is-charged-before-a-change-opens-a-billing-window),
[SC-PRIC-115](#sc-pric-115--a-change-that-opens-a-billing-window-first-charges-what-came-before-it),
[SC-PRIC-059](#sc-pric-059--an-immediate-upgrade-is-charged-as-it-was-quoted),
[SC-PRIC-120](#sc-pric-120--a-tenant-coming-back-reads-what-its-first-invoice-asks-to-the-cent),
[SC-PRIC-060](#sc-pric-060--a-discount-keeps-to-its-rhythm-and-what-is-left-of-it-moves-to-the-new-period),
[SC-PRIC-022](#sc-pric-022--every-charge-of-a-subscription-is-invoiced-once-on-that-subscriptions-invoice),
[SC-PRIC-096](#sc-pric-096--every-charge-is-invoiced-once-a-counter-entry-by-the-cancellation-that-wrote-it),
[SC-PRIC-023](#sc-pric-023--invoice-numbers-have-no-gaps-within-an-installation-and-a-prefix-sets-it-apart),
[SC-PRIC-025](#sc-pric-025--an-issued-invoice-is-never-edited-a-cancellation-invoice-corrects-it),
[SC-PRIC-091](#sc-pric-091--an-issued-invoice-is-never-edited-a-cancellation-invoice-corrects-it),
[SC-PRIC-095](#sc-pric-095--an-issued-invoice-is-never-edited-its-cancellation-corrects-what-was-not-owed),
[SC-PRIC-118](#sc-pric-118--an-issued-invoice-is-never-edited-a-cancellation-corrects-it-keeping-a-reduction),
[SC-PRIC-126](#sc-pric-126--an-issued-invoice-is-never-edited-a-cancellation-corrects-it-keeping-a-reduction),
[SC-PRIC-133](#sc-pric-133--an-issued-invoice-is-never-edited-a-cancellation-corrects-it-and-its-discounts),
[SC-PRIC-119](#sc-pric-119--a-cancellation-takes-back-what-it-leaves-a-rest-credited-or-set-off-too-high),
[SC-PRIC-026](#sc-pric-026--an-invoice-carries-the-issuer-and-the-subscriber-as-they-were-on-the-day-it-was-issued),
[SC-PRIC-077](#sc-pric-077--an-invoice-carries-the-issuers-footer-as-it-was-on-the-day-it-was-issued),
[SC-PRIC-031](#sc-pric-031--a-returned-debit-or-a-chargeback-is-recorded-and-what-the-payment-settled-opens-again),
[SC-PRIC-085](#sc-pric-085--a-reversal-is-told-and-the-payment-method-it-reversed-collects-nothing-again),
[SC-PRIC-088](#sc-pric-088--reversals-of-an-invoice-end-alike-in-any-order-and-it-is-collected-again),
[SC-PRIC-079](#sc-pric-079--an-invoice-is-collected-once-it-has-reached-the-subscriber),
[SC-PRIC-080](#sc-pric-080--a-failed-collection-is-tried-once-more-and-the-subscriber-is-told-of-every-failure),
[SC-PRIC-082](#sc-pric-082--an-invoice-is-collected-as-it-or-an-announcement-after-it-says),
[SC-PRIC-099](#sc-pric-099--an-invoice-is-collected-as-it-says-and-an-entered-payment-method-collects-it),
[SC-PRIC-100](#sc-pric-100--a-subscriber-pays-what-is-open-now),
[SC-PRIC-102](#sc-pric-102--a-reversal-is-told-with-read-only-and-its-payment-method-collects-nothing-again),
[SC-PRIC-035](#sc-pric-035--an-invoice-left-unpaid-past-its-grace-period-makes-the-tenant-read-only),
[SC-PRIC-081](#sc-pric-081--an-invoice-left-unpaid-past-its-grace-period-makes-the-tenant-read-only),
[SC-PRIC-098](#sc-pric-098--an-invoice-unpaid-on-its-due-date-makes-the-tenant-read-only-until-it-is-paid),
[SC-PRIC-105](#sc-pric-105--no-plan-period-is-charged-while-the-contract-names-a-version-not-bound),
[SC-PRIC-044](#sc-pric-044--the-german-tax-adapter-covers-germany-businesses-abroad-and-small-businesses),
[SC-PRIC-047](#sc-pric-047--every-invoice-reaches-the-subscriber-by-email-with-its-file-attached),
[SC-PRIC-062](#sc-pric-062--a-period-from-a-retirements-date-is-charged-at-the-replacements-price),
[SC-PRIC-111](#sc-pric-111--a-gross-amount-due-is-quoted-only-where-it-is-the-total-of-its-invoice),
[SC-PRIC-073](#sc-pric-073--a-line-that-loses-a-withdrawn-feature-is-charged-less-for-the-time-without-it),
[SC-PRIC-146](#sc-pric-146--the-period-a-scheduled-plan-change-opens-is-charged-as-the-run-makes-the-change),
[SC-PRIC-147](#sc-pric-147--from-its-date-a-scheduled-change-costs-its-own-price-whichever-job-is-first),
[SC-ENTL-004](#sc-entl-004--once-a-contract-is-agreed-it-is-the-truth-about-what-the-tenant-may-do),
[SC-ENTL-021](#sc-entl-021--a-commercial-edit-does-not-reach-a-running-contract-a-feature-losing-its-code-does),
[SC-ENTL-023](#sc-entl-023--an-operator-carries-a-changed-vocabulary-into-running-contracts-seeing-it-first),
[SC-ENTL-028](#sc-entl-028--an-operator-carries-a-changed-vocabulary-into-running-contracts-seeing-it-first),
[SC-PROMO-008](#sc-promo-008--an-absolute-discount-stays-below-the-lowest-price-it-can-apply-to),
[SC-PROMO-025](#sc-promo-025--a-code-redeemed-without-an-offer-is-recorded-in-the-first-contract-after-it),
[SC-MKT-003](#sc-mkt-003--a-plan-or-add-on-with-no-marketing-entry-or-one-marked-hidden-is-not-shown),
[SC-MKT-009](#sc-mkt-009--at-most-one-plan-is-marked-as-the-recommended-one),
[SC-MKT-011](#sc-mkt-011--the-public-catalogue-shows-base-prices-only),
[SC-MKT-015](#sc-mkt-015--an-offer-whose-selection-does-not-cover-its-own-dependencies-is-refused),
[SC-MKT-023](#sc-mkt-023--an-offers-amounts-are-computed-from-the-catalogue-never-taken-from-the-request),
[SC-MKT-028](#sc-mkt-028--a-checkout-offer-concludes-a-first-contract-and-is-refused-beside-a-running-one),
[SC-MKT-032](#sc-mkt-032--a-concluded-offers-contract-names-the-add-ons-beside-it-those-it-includes-end),
[SC-MKT-033](#sc-mkt-033--an-offers-contract-names-the-add-ons-beside-it-those-it-includes-end-as-weighed),
[SC-ADM-061](#sc-adm-061--the-operator-deletes-a-tenant-held-past-its-day-with-the-safeguards-of-an-early-deletion),
[SC-ADM-077](#sc-adm-077--before-a-deletion-by-hand-the-operator-reads-how-much-is-not-charged-yet),
[SC-ADM-079](#sc-adm-079--before-a-deletion-by-hand-the-operator-reads-how-much-is-not-charged-yet),
[SC-ADM-022](#sc-adm-022--an-operator-lists-every-invoice-with-totals-per-period-and-tax-rate-and-exports-it),
[SC-ADM-023](#sc-adm-023--an-operator-can-list-open-items-and-every-contract-including-former-subscribers),
[SC-ADM-024](#sc-adm-024--a-suspended-tenants-users-cannot-act-and-a-read-only-tenant-cannot-write),
[SC-ADM-052](#sc-adm-052--a-suspended-tenant-cannot-act-and-a-read-only-one-writes-nothing-but-a-payment),
[SC-ADM-055](#sc-adm-055--a-suspended-tenant-cannot-act-and-a-read-only-one-writes-only-to-pay-or-to-leave),
[SC-ADM-060](#sc-adm-060--a-suspended-tenant-cannot-act-a-read-only-one-writes-only-to-pay-leave-or-return),
[SC-ADM-058](#sc-adm-058--the-operator-sees-where-a-tenants-deletion-stands),
[SC-ADM-028](#sc-adm-028--an-operator-reads-a-subscribers-charges-beside-its-tenant),
[SC-ADM-032](#sc-adm-032--the-operator-reads-a-subscribers-history-with-who-when-and-why),
[SC-ADM-033](#sc-adm-033--the-operator-reconciles-what-no-credit-matched-and-closes-each-case-with-a-note),
[SC-ADM-034](#sc-adm-034--each-invoice-on-the-tenant-page-says-what-it-corrects-and-what-cancelled-it),
[SC-ADM-037](#sc-adm-037--an-operator-reads-a-subscribers-charges-in-its-record),
[SC-ADM-044](#sc-adm-044--an-operator-lists-what-subscribers-still-owe-and-are-still-owed-across-every-tenant),
[SC-ADM-072](#sc-adm-072--the-operator-is-shown-which-paid-subscriptions-run-without-a-contract),
[SC-ADM-076](#sc-adm-076--the-operator-is-shown-a-change-of-plan-that-is-due-and-was-not-made),
[SC-ADM-047](#sc-adm-047--the-invoice-registers-export-is-one-archive-whose-bytes-repeat),
[SC-ADM-051](#sc-adm-051--an-invoice-in-the-record-names-its-replacement-and-says-where-its-payment-stands),
[SC-UI-004](#sc-ui-004--nothing-is-written-until-the-person-saves-or-publishes),
[SC-CFG-034](#sc-cfg-034--an-installation-whose-plans-live-in-the-database-reads-its-settings-from-the-file),
[SC-CFG-026](#sc-cfg-026--the-record-of-the-applied-configuration-is-a-mirror-never-a-source),
[SC-LANG-014](#sc-lang-014--a-contract-line-the-platform-writes-itself-reads-in-german-and-in-english),
[SC-SEC-003](#sc-sec-003--reads-that-legitimately-cross-tenants-are-named-as-the-exceptions-they-are),
[SC-SEC-018](#sc-sec-018--reads-that-cross-tenants-are-named-and-a-tenants-reaches-only-its-own-subscriber),
[SC-SEC-019](#sc-sec-019--reads-past-the-tenant-policy-are-named-a-tenants-reach-only-its-subscriber-and-itself),
[SC-SEC-020](#sc-sec-020--what-crosses-the-tenant-policy-is-named-a-tenants-reach-only-its-subscriber-and-itself),
[SC-PRIV-013](#sc-priv-013--a-subscriber-with-no-live-tenant-and-no-claim-left-keeps-only-what-its-documents-need),
[SC-PRIV-028](#sc-priv-028--a-subscriber-with-no-live-tenant-and-no-claim-left-keeps-only-what-its-documents-need),
[SC-PRIV-014](#sc-priv-014--a-tenant-is-deleted-through-the-application-which-first-names-what-to-keep),
[SC-PRIV-015](#sc-priv-015--a-tenants-deletion-leaves-a-record-with-the-subscriber-that-names-no-person),
[SC-PRIV-017](#sc-priv-017--a-tenant-is-deleted-only-after-its-full-export-was-offered-in-the-read-only-period),
[SC-PRIV-019](#sc-priv-019--once-its-subscription-has-ended-a-tenants-administrator-takes-its-full-export),
[SC-PRIV-023](#sc-priv-023--a-tenants-deletion-leaves-a-record-with-the-subscriber-that-names-no-person),
[SC-PRIV-033](#sc-priv-033--a-tenant-is-not-deleted-while-a-change-of-its-plan-is-due-and-not-made),
[SC-PRIV-034](#sc-priv-034--a-tenant-is-not-deleted-while-a-change-of-its-plan-is-due-and-not-made),
[SC-AUD-012](#sc-aud-012--a-contract-carries-both-parties-as-they-were-when-it-was-concluded),
[SC-AUD-015](#sc-aud-015--an-archived-invoice-is-checked-against-the-checksum-recorded-when-it-was-rendered),
[SC-OPS-013](#sc-ops-013--while-the-lock-holds-no-tenant-request-reaches-the-application),
[SC-COMP-023](#sc-comp-023--an-installation-that-books-add-ons-does-not-start-on-a-store-that-cannot-lock)

🔴 **Withdrawn** — [SC-SCOPE-004](#sc-scope-004--saasicat-does-not-take-payments),
[SC-SUB-013](#sc-sub-013--nothing-rolls-forward-onto-a-subscription-whose-cancellation-has-landed),
[SC-SUB-014](#sc-sub-014--accepting-the-same-pending-version-twice-changes-nothing),
[SC-PRIC-001](#sc-pric-001--saasicat-computes-prices-the-integrator-bills-them),
[SC-PRIC-019](#sc-pric-019--a-tenant-can-see-their-own-account),
[SC-REG-016](#sc-reg-016--the-account-the-tenant-and-the-subscription-are-created-together-or-not-at-all),
[SC-ADM-006](#sc-adm-006--two-actions-require-a-written-reason-before-they-run),
[SC-ADM-013](#sc-adm-013--a-tenant-facing-action-that-costs-money-requires-the-tenants-own-administrator)

<!-- END chapters -->
