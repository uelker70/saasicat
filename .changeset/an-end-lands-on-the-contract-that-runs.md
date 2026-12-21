---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/ui-vue': minor
'@saasicat/spec': minor
---

A subscription's end is written into the contract that runs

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
