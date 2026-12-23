---
'@saasicat/nest': minor
'@saasicat/core': minor
'@saasicat/spec': minor
'@saasicat/persistence-testing': minor
---

A discount comes off what it is on, and has a line of its own

A customer with the plan at 49 and an add-on at 15, free for three months, was
charged 64 less 15 off the plan. Where the add-on ended inside a month, it was
credited for days nobody had paid; where the plan was replaced, too little of it
was set off. The promotion now comes off the add-on: it costs nothing, ends
without a credit, and the plan is charged and credited at its price. What is
left of the promotion stays with the add-on when the plan turns yearly, and ends
with it (`SC-PRIC-131`, `SC-PRIC-132`).

The offer, the contract and the invoice name each discount for itself: one line
for the plan, and "DMS: 3 Monate gratis" for the add-on (`SC-PRIC-135`). An
application that reads a contract's discount finds several lines now, and adds
them up.

A contract states what one of its periods costs. A discount of 20 a month for
two months takes 40 off a year at 490, where the contract said 240, and one that
has run out takes nothing off a contract written later (`SC-PRIC-134`).

Cancelling an invoice takes back a discount on the charge that stands on another
invoice, in the same share, on the next invoice (`SC-PRIC-133`). The price held
for an add-on over an early switch comes off a short period in its share
(`SC-BUN-096`).

Contracts, offers and periods written before stay as they are, and there is no
migration. What an application that reads discount lines or the charge journal
changes is in the upgrade guide, "A discount comes off what it is on, on a line
of its own".
