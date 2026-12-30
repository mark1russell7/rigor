# @mark1russell7/rigor-generators

## 0.3.2

### Patch Changes

- 9d15679: `canonicalJson` is as fast as before version 0.3.0 again. It finds the place of a bad value only when it throws the error, and it joins the texts of an array one time. The texts and the errors are the same. A bundle with this function is 249 bytes larger.

## 0.3.1

### Patch Changes

- 8c3f856: Repair the edges and the texts of the package. No value of a seeded stream and no hash changes for a call that gave a correct result before. PATCH: before 1.0.0, a fix and a new export raise PATCH.
  
  Repairs:
  
  - `canonicalJson` writes a value of each depth. Before, some thousands of levels filled the stack. Each error now ends with the place of the value as a JSON Pointer, and the text of a string with a lone surrogate is no longer in the error.
  - `tupleCoverage`, `coveringSubset` and `breaksRule` no longer read a name of `Object.prototype`, for example `toString`, as a field of a row.
  - `sampler` and `distributionOf` accept the same specs. An unknown family, a `zipf` with more than 100,000,000 ranks and a parameter that is not finite are a `RangeError`. Beta samples with small shapes stay from 0 to 1.
  - The quantile of a `mixture` with a part that has no finite end is a number of the law, not `Infinity`.
  - A dimension with a distribution far in its upper tail gives values of the law. Before, it gave a false error. A log dimension with a wide range gives finite values below its maximum.
  - `shrinkPoint` finds the edge on a wide log range.
  - `chance`, `weighted`, `range`, `normal` and `gumbel` refuse arguments that gave `NaN` or a wrong law. `seedsFrom` refuses two seeds of one stream and more than 1,000,000 seeds.
  - `matrixRows` checks its options for each count of combinations.
  - `sample` of few items reads only those items of the list. `coveringArray` and `fnv1a32` do less work for the same result.
  
  New:
  
  - The entry `/recorded` has the recorded tables. The names stay in the root entry as deprecated exports. The table of file sizes has its MIT notice.
  - `combinations(k, t)` gives the sets of `t` of `k` numbers.
  - `tupleCoverage` and `coveringSubset` take `strength` in their options. The strength as a number before the options is deprecated.
  - `stablePick` takes a string as its seed.

## 0.3.0

### Minor Changes

- 43be5d7: The level is MINOR: before 1.0.0, a change of the output of a present seed or of a hash raises MINOR.
  
  - `canonicalJson` writes a hole of an array as `null`, as `JSON.stringify` does. Before, `[1, , 3]` gave `[1,,3]`, which is not JSON, and an array of one hole had the text and the hash of the empty array. The hash of an array with a hole changes. The text and the hash of each other value stay the same. The function also reads an array subclass with no call of its constructor.
  - `coveringRows`, `matrixRows`, `tupleCoverage`, `coveringSubset` and `breaksRule` keep two levels with the same text apart, for example `1` and `"1"`, or two objects. Before, a rule on one level also forbade the other level, and a row covered both. A value that is not a level itself still names the one level with its text. A text of two levels is now a `RangeError`, and an object names a level only by identity. `breaksRule` has the new optional argument `dimensions`.
  - `tupleCoverage` gives each missing combination its own key. A value that a list has two times counts as one level. Only levels with the same text, a name with `=` or `&` and a value with `&` get another key. A row with no field for a dimension no longer covers the level `undefined`.
  - The rules search only the dimensions that a rule names. Before, each free dimension of 4 levels between two rules made the search about 4 times longer.
  - The count of the combinations comes before the list of the sets of dimensions. Before, a space far above `COVERING_LIMIT` ended the process with no memory in place of the `RangeError`. `coveringSubset` also uses much less memory, and `productRows` returns at once when a dimension is empty.
  - The rows and the draws of `coveringArray` and `coveringRows` stay the same.
  - `below` and `int` of `Random` give each integer of a large range the same probability. Up to 2^20 integers, the draws and the numbers stay the same. From 2^20 to 2^32 integers, an uneven draw is rejected, so the later numbers of the stream can move. An accepted number of the default source stays the same. A source with numbers of more than 32 bits can give another number there. Above 2^32 integers, each number takes two draws, so the numbers change. Before, `int(0, Number.MAX_SAFE_INTEGER)` never gave an odd number.
  - `wideRandom(seed)` gives the draws of `random` from sfc32, a source with 128 bits of state and numbers of 53 bits. The README now has the limits of the default source.
  - The quantile of a recorded table and of a `zipf` law gives the smallest value whose `cdf` is the probability or more, also when a product rounds. Thus `quantile(cdf(x))` is `x` for each value of the law. Before, it was one value too high for some probabilities. For example, `quantile(0.07)` of the values 1 to 100 gave 8, not 7. A point of a design changes only when its probability is at such an edge.
  - `shrinkPoint` and `shrinkTarget` give values of the distribution of a dimension. Before, a shrink of a `zipf` law gave 36.5, and a shrink of a recorded table gave numbers between its values. A distribution with a range for a parameter needs the new option `random`, and without it the call is a `RangeError`. A dimension with no distribution shrinks as before.
  - A dimension of a family can have a list of `levels` of each type. `familyMap`, `familyPoints`, `oneAtATimePoints` and `shrinkPoint` take it, and the new `familyLevels` gives the levels of a family to `coveringRows`. The points of a dimension with a range stay the same.
  - The new `saltelliOutputs` joins `saltelliDesign` to `saltelliIndices` of `@mark1russell7/rigor-statistics`. The new `mixColumn` gives one matrix `AB_i`.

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
