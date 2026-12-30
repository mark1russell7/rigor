# @mark1russell7/rigor-statistics

## 0.2.53

### Patch Changes

- 43be5d7: The level is PATCH: the API and each digit of the output stay the same.
  
  - `sobolIndices` makes its matrices `AB_i` with `mixColumn` of `@mark1russell7/rigor-generators`, which `saltelliDesign` also uses. Before, each package had its own code for this step.
- Updated dependencies [43be5d7]
  - @mark1russell7/rigor-generators@0.3.0

## 0.2.52

### Patch Changes

- bfbab93: New function `binomialSampleSize({ claim, actual, alpha, power })`. It gives the smallest count of cases for an exact one-sided binomial test of two shares, with the count of successes that rejects the claim and the two chances. It uses no normal approximation, and the tests hold it against three published designs.

## 0.2.51

### Patch Changes

- aad967e: `parseResponseRecord` is approximately 4 times faster on large records: 22 records with 134 MB of JSON take 0.25 seconds, not 0.96 seconds, on one computer. The function makes the text of an error only for a bad point. Each fault keeps its path, its text and its place in the list.

## 0.2.50

### Patch Changes

- 65eddea: New exports `verdictCounts`, `labelPrecision` and `precisionOrder`: the precision of the findings of a review from the verdicts of a person, with its interval. They also test the claim that one group of findings is at least as precise as a second group.
- 65eddea: The README gives the bytes of one import of `quantile`, and a test holds a limit for it: 900 bytes, with no value of another function.

## 0.2.49

### Patch Changes

- 5457322: New tests of counts: `chiSquareP`, `chiSquareFit`, `equalShares` and `geometricFit`. New functions of a negative binomial count: `negativeBinomialQuantile` and `negativeBinomialCdf`. The CUSUM detector is in `cusumPlan` and `cusumAlarm`. `gammaTail` gives the upper tail of the gamma law with its digits. PATCH: compatible features before 1.0.0.
- 5457322: The README gives the bytes of one import, and a test holds them. PATCH: documentation and a test, with no change of the API.

## 0.2.48

### Patch Changes

- 7321567: `stratifiedRecall(strata, z)` gives the recall of a detector from a labeled sample with strata, with its interval. Each label counts with the rate of its stratum. The interval joins the Wilson interval of each count, so a large stratum with few labels and no missed item still makes it wide. PATCH: a new export, before 1.0.0.

## 0.2.47

### Patch Changes

- 711a290: Each field of a result has a doc comment. A tool that reads the types can show this text. The values and the types do not
  change.
- Updated dependencies [711a290]
  - @mark1russell7/rigor-generators@0.2.12

## 0.2.46

### Patch Changes

- c5cc743: Two measures of the effect of a factor. `correlationRatio(values, labels)` gives the part of the variance that the groups explain (`eta2`) and its bias-corrected form (`eps2`). `saltelliIndices(rows)` gives the first-order and the total Sobol index of each factor from the outputs of a Saltelli design, with the estimators of `sobolIndices` and no fitted model. PATCH: new features before 1.0.0.
- 79fa792: Each bootstrap has the option `shrink`: the factor that moves each run toward the estimate before the ends and the p are read. The default is 1, so each result stays the same. `bootstrapMedianDifference(a, b, options)` is the interval of `median(a) - median(b)` with `shrink` at `medianDifferenceShrink` (0.93). The plain percentile interval of this difference holds the true value in 0.96 to 0.97 of the samples at the level 0.95, because the bootstrap runs of a median of 12 values spread 5 % to 11 % wider than the sample median. A seeded A/A coverage test shows the plain interval above the Wilson band of 0.95 and the corrected interval in it. PATCH: a new export and a new optional field, before 1.0.0.
- dbf46f6: `quantile` has the option `nan` for a list with NaN: `"raise"` (the default, as before), `"propagate"` or `"omit"`. PATCH before 1.0.0: a new optional parameter, and the default keeps the behavior.
- 99dd050: `fitSeparable` and `bootstrapSeparable` tell each shape at an end of its search in the field `edges`. A shape at an edge is a limit of the search, not a measured value. PATCH before 1.0.0: a new field, with no change of the other fields.
- bf68799: `setsReliability(sets, chances, ring, options)` gives the chance that at least `atLeast` sets of parts work, when the sets share parts. It also gives the Birnbaum importance of each part. The arithmetic is a parameter, so exact fractions give an exact result. The result is a `Result` of `@mark1russell7/optional`: past `maxSteps`, the error holds an interval of the value. PATCH: a new feature before 1.0.0.
- 79fa792: The new function `crossedEffects` fits values with two crossed groups by partial pooling, and predicts a cell with few values or none. Reason: a new export, compatible with the older versions.
- bf68799: New function `survivalQuantileInterval`: the interval of a quantile of a Kaplan-Meier curve (Brookmeyer and Crowley) on the log-log scale. New function `splitAtSteps`: the clusters of positive values, split at each large step. PATCH: two new exports.
- 79fa792: The quantile summary and the gap reading. `quantileSummary(values, method)` gives min, p25, median, p75, p90 and max of a list, with the nearest rank as the default method. `gapReading(times, limit)` gives the count of the gaps between sorted times, the shortest gap and the count of the gaps under a limit. A gate of the start gap of jobs and a report of counts use them. PATCH: a new feature before 1.0.0.
- 1a29271: The statistics package has two new features. `timeWeightedMean(times, values)` gives the mean over time of a level from its readings, so a burst of readings does not pull the mean. The option `atLeast` of `fitSeparable`, `bootstrapSeparable`, `heldOutSeparable` and `rankSeparable` tells which values are lower bounds, for example the memory of a process that stopped at its limit. The fit is then the maximum likelihood of normal errors. The generators package exports `millsRatio`. PATCH: new features and a new option before 1.0.0.
- 79fa792: The new function `twoModesTest` tells two modes from one wide or skew law on held-out groups, and `twoNormals` gives the fit of two normal laws. Reason: two new exports, compatible with the older versions.
- 79fa792: The build has one output file for each source file, as `rigor-generators` has. A bundler thus drops each file that a user does not import. With esbuild, a bundle that imports only `median` goes from 731 to 337 bytes. With Rolldown, it goes from 447 to 327 bytes. No name and no signature changes. PATCH: a change of the build only.
- Updated dependencies [79fa792]
- Updated dependencies [1a29271]
  - @mark1russell7/rigor-generators@0.2.11

## 0.2.45

### Patch Changes

- 44faa53: The linear histogram: `linearHistogram(values, { lo, hi, bins, clamp })`. It gives the counts of the values in equal parts of a fixed range, and the counts below and above the range. With `clamp`, a value outside the range counts in the first or the last part. A chart draws the shape of a sample with it. PATCH: a new feature before 1.0.0.

## 0.2.44

### Patch Changes

- 62eb95b: The ratchet of a measure over time: `ratchet(readings, options)`. It gives a level that moves only in the direction of a gain, and the band of the noise of one reading. It also gives the state of the newest readings: `gain`, `hold`, `loss` or `too-few`. A gate holds a gain with it. `robustScale(values)` gives the robust standard deviation of a sample, which `modifiedZ` uses too. PATCH: a new feature before 1.0.0.

## 0.2.43

### Patch Changes

- 7dc9b67: The log-normal law: `fitLogNormal`, `logNormalCdf` and `logNormalQuantile`. The Kolmogorov-Smirnov distance `ksDistance` and its critical values `ksCritical` from Stephens (1974), for a known law and for a fitted normal or log-normal law.

## 0.2.42

### Patch Changes

- e9067bf: Add `minimumInterval` and its type `MinimumTerm`: the interval of the minimum of some statistics from the intervals of the statistics. A percentile interval of a minimum is too low where two terms tie, for example `min(1, sum)` near the cap of 1. The new interval uses the wide high end of each term at a tie (Bonferroni). Also rename a test of `survivalBootstrap`. With the bias correction, the maximum of two equal chances is closer to 95%, but less than 95%.

## 0.2.41

### Patch Changes

- ed7237a: Add the option `biasCorrected` to `BootstrapOptions`. With true, each percentile bootstrap gives the bias-corrected percentile interval (Efron, 1981). At the kink of the maximum of two equal chances, `survivalBootstrap` then holds the true value in 277 of 300 intervals, not 266. Without the option, the intervals do not change.

## 0.2.40

### Patch Changes

- 128d3f0: Add `survivalBootstrapMany`. It gives the percentile bootstrap intervals of some statistics of Kaplan-Meier curves from the same runs. Interval `j` is equal to the interval of `survivalBootstrap` with the statistic `j` and the same options. One call costs the draws of one `survivalBootstrap`. The other exports do not change.

## 0.2.39

### Patch Changes

- f4977e6: The functions `survivalDraw` and `survivalBootstrap` give a parametric bootstrap of Kaplan-Meier curves from their Greenwood reads. Use them for the interval of a statistic that is not smooth, for example the maximum of two chances.

## 0.2.38

### Patch Changes

- ee948a5: The functions `greenwoodRead`, `survivalDifferenceOf` and `survivalCombination` give the Greenwood standard error of a weighted sum of Kaplan-Meier reads, with no full curve.

## 0.2.37

### Patch Changes

- 40ae7dc: The function `survivalDifference` gives the change of one Kaplan-Meier curve between two times. It gives the Greenwood standard error with the covariance of the two reads, and a pointwise Wald interval.
