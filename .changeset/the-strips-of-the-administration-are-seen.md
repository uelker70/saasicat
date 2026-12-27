---
'@saasicat/ui-vue': patch
---

The notice of a live installation and of a lock can be seen

Two strips of `AdminLayout` stood hidden behind its header: the one that says this is live operation,
and the one that says tenants are locked out (`SC-ADM-030`). They stand in the header now, which is
taller while one is shown. The first no longer begins with "PRODUCTION"; its whole text is
`shell.header.productionWarning`.
