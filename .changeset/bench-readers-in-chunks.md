---
"@mark1russell7/rigor-bench": patch
---

`checkFixtures` and `freshArms` read each fixture file in chunks, so a file of 2 GiB or more does not fail. The option `read` can also give chunks. `codeStamp` reads the lock file line by line. `rigor-gate-line` reads its document in chunks, and `maxLength` sets its limit. PATCH: wider options and a new optional option, before 1.0.0.
