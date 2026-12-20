# @mark1russell7/rigor-statistics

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
