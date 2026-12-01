---
"@mark1russell7/rigor-chaos": minor
---

A disk fault is now a union of one type for each kind, with the fields of the kind. The family has four new kinds: `torn-write`, `fsync-error`, `full` and `slow`. `DISK_STOP_KINDS` names the kinds that stop the process.
