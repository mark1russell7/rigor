# @mark1russell7/rigor-generators

## 0.2.10

### Patch Changes

- 5bac6ac: Add constrained spaces to the covering arrays: the option `forbid` of `coveringArray` (rules by index, `LevelRule`), `coveringRows`, `matrixRows` and `tupleCoverage`, and the function `breaksRule`. A rule names one or more dimensions with a list of values for each. No row of an array breaks a rule, and an array covers only the combinations that a permitted row can hold. With rules, `tupleCoverage` counts only the feasible combinations, and gives `infeasible` and `forbidden`. Without rules, the rows, the draws and the result do not change.
- 8b8cad7: Add `coveringSubset`: it picks few rows from some given rows, so that the picked rows hold each combination of `t` values that the given rows hold. The pick is greedy and uses no draws. The option `cost` gives the cost of each row, and the option `forbid` removes rows.
