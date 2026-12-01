---
"@mark1russell7/rigor-generators": patch
---

Add `coveringSubset`: it picks few rows from some given rows, so that the picked rows hold each combination of `t` values that the given rows hold. The pick is greedy and uses no draws. The option `cost` gives the cost of each row, and the option `forbid` removes rows.
