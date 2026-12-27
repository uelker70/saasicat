---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/cli': patch
'@saasicat/ui-vue': patch
'@saasicat/ui-vue-tenant': patch
---

The texts say what happens, in the words of the person reading them

The texts of the administration, of the tenant's pages and of the refusals are worded anew, in
English and in German. A tenant reads of an add-on, a plan and their provider, not of a bundle, a
snapshot or a contract manager. An operator is asked for the code from the authenticator app, not for
a TOTP code. A sentence with a number in it is right for one as well.

**The English `message` of many refusals is another one.** The server takes it from the catalogue,
where it often had words of its own. Codes, statuses and values are the same: a client that compares
the text reads `code` instead.

**The command line asks "One-time code from your authenticator app: "** where it asked "TOTP-Code: ".
Change a script that waits for the old words.

If you override texts of the platform, see "The texts of the administration are worded anew" and "The
tenant's pages call a plan and an add-on by their names" in `docs/guides/upgrade-to-1.0.md`.
