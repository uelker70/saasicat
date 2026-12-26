---
'@saasicat/ui-vue': patch
---

The list of plans fits the window, and the plans page can be moved

Reading the list of plans meant scrolling sideways on most screens. It is a
table where there is room for one, a closer table where there is less, and one
card per plan on a tablet and a phone, with every value under its name and
buttons a finger can hit. A card leaves out the buttons that are disabled. A
screen reader is told the name of each value at every width. The number of
tenants stands with the plan, and list, matrix and review write it as the
operator's language does.

On a phone every page leaves more of the screen to its content: one margin
around the page and one inside a section, in place of four that added up. The
page controls below a list no longer run off the left edge there.

The editor and the review of a plan version open below the address the plans
page is mounted at. They led to `/admin/plans` even where an application had
moved the page, so the wizard left the new address, or found no page where
`/admin/plans` was not mounted. Mount `adminPages.PlansPage` at the new address;
`standardAdminChildren()` adds the two steps there. The admin guide shows it,
and what to list for any other component. Opened without a draft — a bookmark, a
reload, the way back after a save — either step leads to the list of plans.

An application that lists the plans page and its two steps in routes of its own
no longer sees the list above the open step.

The review of a version says why the server refused to save or publish it, where
it stayed silent. A new version whose publishing was refused can be published
from there again; the second attempt no longer tries to create it once more. The
browser's way forward no longer opens a draft under another plan than its own.
