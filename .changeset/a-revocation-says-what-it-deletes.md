---
'@saasicat/ui-vue': patch
---

Revoking a pilot or lifting a suspension says what becomes of the tenant's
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
