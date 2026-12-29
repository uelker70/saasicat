---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/ui-vue': patch
---

What is due on the plan and on an add-on is made in the order of its dates

A tenant switched an add-on from 15 to 10 a month for 1 December and changed the
plan to one that includes it for 1 January. Where the platform's jobs came late
and made the change of plan first, December cost 64 instead of 59. Now whatever
is due on a plan and its add-ons, a change or a switch the tenant scheduled as
well as the move of a retired version, is made in the order of the dates,
whichever job comes first (`SC-CHG-055`). Where a step of an add-on cannot be
made, a later one of the plan stays due with the new audit reason
`add-on-step-not-made`, which the tenant's page in the administration words.

The move of a retired plan version charges what came before its date first, as a
scheduled change does. Where the account cannot be written then, the move stays
due and the next run tries it again.

A tenant who changes or activates a plan, takes a version offered, switches early,
books an add-on or ends something at once has all of it made first, and is
asked again once for all of it, with the `409` of that request.
An activation at onboarding made no move of a retirement before, and nobody
charged the days since its date. Reminders of a retirement go out after the
moves and switches of the same run.

A scheduler of your own calls the moves and the switches before the reminders. The
constructors that changed are in
[the upgrade guide](https://github.com/uelker70/saasicat/blob/main/docs/guides/upgrade-to-1.0.md#what-is-due-on-the-plan-and-on-an-add-on-is-made-in-the-order-of-its-dates).
