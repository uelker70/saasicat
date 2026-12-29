---
'@saasicat/nest': patch
---

Log a hold that nothing lifts once instead of every quarter of an hour

An invoice or a confirmation of a contract whose parties were never confirmed stays held for good.
Both runs still wrote a warning every quarter of an hour that promised another try. They now write it
once per process and say that nothing recorded later changes it. Every other hold is logged by each
run as before, and the audit log is unchanged.
