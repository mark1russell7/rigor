# @mark1russell7/rigor-generators

## 0.2.14

### Patch Changes

- a4447f4: `remainderQuantile` keeps its digits far in the tail of a law. Before, it worked on `1 - cdf(done)`, and that difference rounds to 0. For a Pareto law with the scale 1 and the shape 3, the median rest after 100,000 was 31,072 in place of 25,992. After 200,000 it was `Infinity`, and after 1,000,000 it was 0. `distributionOf` now gives a `TailDistribution`, a `Distribution` with two more functions: `survival(x)` gives the probability above `x`, and `survivalQuantile(s)` gives the smallest value with a survival of `s` or less. Where the probability above the result is 0.001 or more, the results do not change. The interface `Distribution` does not change, and `remainderQuantile` still takes a law of your own with no `survival`. The level is PATCH: a fix and a feature before 1.0.0.

## 0.2.13

### Patch Changes

- 815c85b: The README gives the bytes of a bundle with one import, for a build with one file and for this build. The level is PATCH: only the docs and the tests change.
- 815c85b: The README tells how a program that signs documents moves from its own canonical JSON to `canonicalJson` with the same text. A property test holds the two equal. The level is PATCH: only the docs and the tests change.

## 0.2.12

### Patch Changes

- 711a290: Each field of a result has a doc comment. A tool that reads the types can show this text. The values and the types do not
  change.

## 0.2.11

### Patch Changes

- 79fa792: The new function `remainderQuantile(d, done, p)` gives a quantile of the rest of a law after a done part: the quantile of `X - done`, given `X > done`.
- 1a29271: The statistics package has two new features. `timeWeightedMean(times, values)` gives the mean over time of a level from its readings, so a burst of readings does not pull the mean. The option `atLeast` of `fitSeparable`, `bootstrapSeparable`, `heldOutSeparable` and `rankSeparable` tells which values are lower bounds, for example the memory of a process that stopped at its limit. The fit is then the maximum likelihood of normal errors. The generators package exports `millsRatio`. PATCH: new features and a new option before 1.0.0.

## 0.2.10

### Patch Changes

- 5bac6ac: Add constrained spaces to the covering arrays: the option `forbid` of `coveringArray` (rules by index, `LevelRule`), `coveringRows`, `matrixRows` and `tupleCoverage`, and the function `breaksRule`. A rule names one or more dimensions with a list of values for each. No row of an array breaks a rule, and an array covers only the combinations that a permitted row can hold. With rules, `tupleCoverage` counts only the feasible combinations, and gives `infeasible` and `forbidden`. Without rules, the rows, the draws and the result do not change.
- 8b8cad7: Add `coveringSubset`: it picks few rows from some given rows, so that the picked rows hold each combination of `t` values that the given rows hold. The pick is greedy and uses no draws. The option `cost` gives the cost of each row, and the option `forbid` removes rows.
