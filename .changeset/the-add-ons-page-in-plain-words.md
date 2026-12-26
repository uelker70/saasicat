---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/ui-vue': patch
---

The add-ons page says what happens in plain words

The texts of the add-ons page are worded for the person who sells, in English
and in German: what a field is for, when a version is on sale, what a change
means for the tenants who booked it. Several were wrong about what the platform
does: a quota the plan has as well is no longer called paid twice, because the
two add up, and an add-on without a chosen plan is said to be bookable with
every plan, which it always was. The filters for drafts and scheduled versions
find an add-on that has one beside the version on sale.

Where the server refuses an add-on or one of its versions, the page says why in
the language of the interface, and each hint of the check before publishing
names the feature, the quota or the plan it is about. The days in a refusal of a
version, of a plan as well, are written the way the reader's language writes
them; in `params` they are days now, `YYYY-MM-DD`, where they were timestamps.

The upgrade guide lists the messages that moved, for an application that words
them itself.
