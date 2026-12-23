---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/spec': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/ui-vue': minor
---

The operator sees which subscriptions run without a contract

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
