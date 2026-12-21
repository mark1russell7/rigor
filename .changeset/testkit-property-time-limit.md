---
"@mark1russell7/rigor-testkit": patch
---

New entry `/property-limit` and setup file `/property-limit/setup`. They set `interruptAfterTimeLimit` and `markInterruptAsFailure: true` in the global configuration of fast-check, so a property that runs too long gives a failed test and not a CI time-out. This also stops the shrink of a failing property. The limit is 10000 ms by default, and `RIGOR_PROPERTY_TIME_LIMIT_MS` sets it. PATCH: a new entry that changes no old export, before 1.0.0.
