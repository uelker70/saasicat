---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
---

A command line or a job withdraws nothing from the catalogue

Every start compared the catalogue with the code it had loaded. A command line that loads part of
the application marked the features of the rest `obsolete`, sent approved ones back for review and
overwrote `var/discovery-snapshot.json`; the next start of the application did not bring them back.
A start without HTTP now only adds what is new and leaves the file as it is (`SC-CAT-019`).
`runHeadlessDiscoveryScan` still does the full comparison and writes the file.

**Breaking:** `CatalogEntryRepository` has three more methods, `addCapability`, `addFeature` and
`addQuota`, so that an entry the application writes at the same moment stays as it wrote it. The
Prisma adapter has them; a repository of your own adds them.

**Behaviour change:** a script of your own that starts your `AppModule` with
`createApplicationContext` to write the snapshot or to withdraw features calls
`runHeadlessDiscoveryScan(AppModule)` instead.

Entries an earlier command line withdrew stay withdrawn: on the administration's **Features** page
press **Reactivate**, then **Approve**.
