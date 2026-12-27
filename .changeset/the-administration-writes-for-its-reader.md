---
'@saasicat/core': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/ui-vue': minor
---

Days, people and a generated password are written for the person reading them

Every day the administration shows is written as the operator's language writes days, where some stood
as `2026-12-31`. Whoever did something is named by their address, or as "Platform" or with "(command
line)" behind it, where the internal tag stood. The details of an entry in the audit log still show
the whole tag.

**A generated password stays until it is confirmed.** The password of a new pilot stood in a
notification for a few seconds and was then gone for good. It opens in a dialog with a button to copy
it, and the page cannot be left before it is confirmed. A reset password is shown the same way. **If
you pass a notify port of your own:** it no longer receives the password.

**The form for a pilot says that no email is sent**, since the platform sends none. If your route
sends one, override `pilots.createDialog.sectionAdminSub`.

**Breaking:** `promoMomentOf` takes the language as a third argument, `intlLocale`.

An entry of the audit log whose actor your application wrote in a form of its own has `userEmail`
`null`, where it had a piece of that text.

The upgrade guide names the messages that moved, under "The texts of the administration are worded
anew".
