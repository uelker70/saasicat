---
'@saasicat/ui-vue': patch
---

Revoking a pilot says what becomes of the tenant's deletion

A pilot is not deleted on its day after its subscription has ended. Once the
operator revoked it, the next run deleted the tenant for good and without
another reminder, while the dialog said that the subscription remains. The
dialog now names the day and what happens: the deletion applies again on that
day, the next run deletes the tenant, or something else still holds the
deletion, and what (`SC-ADM-071`). Where the deletion could not be read, it says
so.

It reads the deletion before it opens, where the manifest announces
`deletions.read`. Without it, and for a subscription that runs, the dialog is as
it was. An application that revokes pilots in a dialog of its own can word it
with `usePilotRevocation` or `pilotRevocationText`.
