---
"@mark1russell7/rigor-bench": patch
---

`heapAfterGc()` starts full garbage collections until one of them frees nothing, with a cap of 10 (`maxGcs`). One collection left some KiB of garbage, and that rest moved with the modules of the child, so it added noise to a memory gate. A read is some KiB lower than before in each arm, and a watch that is open counts the added collections in its GC time. PATCH: a fix, and an optional parameter, before 1.0.0.
