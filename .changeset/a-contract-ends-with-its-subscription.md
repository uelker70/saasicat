---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

A contract ends where its subscription ends, whichever end is written last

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
