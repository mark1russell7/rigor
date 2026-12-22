---
"@mark1russell7/rigor-statistics": patch
---

Each bootstrap has the option `shrink`: the factor that moves each run toward the estimate before the ends and the p are read. The default is 1, so each result stays the same. `bootstrapMedianDifference(a, b, options)` is the interval of `median(a) - median(b)` with `shrink` at `medianDifferenceShrink` (0.93). The plain percentile interval of this difference holds the true value in 0.96 to 0.97 of the samples at the level 0.95, because the bootstrap runs of a median of 12 values spread 5 % to 11 % wider than the sample median. A seeded A/A coverage test shows the plain interval above the Wilson band of 0.95 and the corrected interval in it. PATCH: a new export and a new optional field, before 1.0.0.
