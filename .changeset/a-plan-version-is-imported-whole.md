---
'@saasicat/adapter-prisma': patch
'@saasicat/adapter-drizzle': patch
---

Import a plan version whole or not at all

`upsertPlanVersion` of both import sinks takes the version on sale off sale and writes the next one
in one transaction (`SC-PLAN-033`). A write that failed between the two left the plan without a
version on sale until the next import. The importer this package ships writes the first version of a
plan only and never met it; an application that imports later versions through the sink could.
