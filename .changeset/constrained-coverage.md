---
"@mark1russell7/rigor-generators": patch
---

Add constrained spaces to the covering arrays: the option `forbid` of `coveringArray` (rules by index, `LevelRule`), `coveringRows`, `matrixRows` and `tupleCoverage`, and the function `breaksRule`. A rule names one or more dimensions with a list of values for each. No row of an array breaks a rule, and an array covers only the combinations that a permitted row can hold. With rules, `tupleCoverage` counts only the feasible combinations, and gives `infeasible` and `forbidden`. Without rules, the rows, the draws and the result do not change.
