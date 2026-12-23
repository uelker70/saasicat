---
'@saasicat/spec': patch
'@saasicat/cli': patch
---

The manifest check accepts every capability of the platform

An application that announced writing off invoices or mailing payment links was
told by `manifest check` that `invoices.write-off` and `invoices.payment-link`
violate the pattern: errors about keys the platform gave it. The check and the
manifest's JSON Schema now take a hyphen inside a word, in a capability and in a
tenant action's key (`SC-ADM-070`).

The check reads the form from the schema, so the two accept the same keys. The
schema takes underscores and more than three words now, as the check always did.

An exception you made for these two keys can go.
