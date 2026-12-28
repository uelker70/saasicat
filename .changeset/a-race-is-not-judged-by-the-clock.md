---
'@saasicat/persistence-testing': patch
---

The persistence contract no longer judges a race by the clock

A scenario that shows a write does not wait for a lock gives it two seconds instead of 150
milliseconds, so a busy machine no longer turns a correct adapter red. A scenario that shows a write
does wait for a lock no longer passes on a store without locks because the second call came late: it
holds the lock for up to two seconds and fails when the call lands in that time. A call that lands
later still is not judged. Where one of two calls has to come first, the second is started once the
first has written, not after a pause.

There is nothing to do, but a run takes longer, by two seconds for each wait it shows and a little
over a minute in all. A harness may add `sessionsWaitingForALock()`, a count from
`pg_stat_activity`; such a scenario then ends as soon as the wait is seen. The README of the package
shows the query and what it needs of the pool.
