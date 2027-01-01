# @mark1russell7/rigor-statistics

The statistics of measured work. It gives quantiles, bootstrap intervals, the sign test, the paired permutation test, Wilson and Clopper-Pearson intervals and the Holm correction. It gives the interval of a median from order statistics, and the central interval of a binomial count. It also gives least squares, the Pearson and rank correlations and the permutation test of a correlation. It gives the comparison with a baseline beyond the noise, and the Brier score and the log-loss of predictions.

It rates items from pairwise results with Elo, Glicko-2 and a Bradley-Terry fit. It fits response records that a browser can evaluate from plain JSON, and it gives the Sobol indices of their models.

```sh
npm install @mark1russell7/rigor-statistics
```

## Compare a candidate with a baseline

```ts
import { compareRatios, noiseFloor, noiseVerdict } from "@mark1russell7/rigor-statistics";

// The ratio candidate / baseline of each input, and the measure of 5 seeds or folds of the same run.
const noise = noiseFloor(foldMedians);           // 2 standard deviations; it needs 5 values or more
const c = compareRatios(ratios, { noise });

c.wins, c.losses, c.signP;                       // how often, by any amount
c.effect;                                        // by how much: the median, p10 and p90 of the inputs that are not ties
c.gains, c.drops;                                // how often beyond the noise, with Wilson intervals

// A difference (candidate - baseline) of each seed: beyond max(2 SD, margin)? Equal values give "no-spread".
const v = noiseVerdict(foldDiffs, { margin: 0.02 }); // give the reason of the margin from the problem of the user
v.state;                                         // "gain", "loss", "noise" or "no-spread"
```

A promotion reads `gains` against `drops` and `effect`. A sign test alone is not enough, because it counts a win of any size. Judge a change of a default against the current default, not against "no change".

## Hold a gain over time

A gate holds a gain of a measure with a ratchet. Give the readings of the measure from the oldest, for example one reading each day. The level moves only in the direction of a gain, and a reading that is worse than the level beyond the noise is a loss.

```ts
import { ratchet } from "@mark1russell7/rigor-statistics";

// The share of spans whose parent is not in the store, each day. Lower is better. A change of 0.01 or less does not matter.
const r = ratchet(dailyShares, { better: "lower", margin: 0.01 });
r.state;          // "gain", "hold", "loss" or "too-few" (fewer readings than the window)
r.level, r.limit; // the level, and the limit past which a reading is a loss
r.steps;          // the first level and each move of the level
```

- The first level is the median of the first 5 readings (`window`). The median of a later window moves the level only when it is better than the level beyond the band. So the level does not follow the noise up.
- The noise is the robust standard deviation of one reading, from the differences of the readings in a row. A step of the level is one large difference, so it does not make the band much wider.
- The band is 3 noise standard deviations (`k`), and not less than `margin`. The value is the newest reading (`recent: 1`), so one bad reading is a loss at once.
- In the tests, 0.85% of 2,000 steady normal records of 60 readings end in a false loss. A drop of 4 noise standard deviations is a loss in 73% of the records.
- To accept a worse level, start a new record and state the reason of the new start.

## Fit and show a response

The format `response-records/1` keeps the measured points of a study, a model for each measure and the held-out error of each fold. A record is plain JSON, and the functions use no Node API. Thus a browser reads a record and evaluates its models.

```ts
import { fitResponse, parseResponseRecord, sliceResponse } from "@mark1russell7/rigor-statistics";

const record = fitResponse(
  {
    schema: "response-records/1",
    name: "time of a placement",
    dimensions: [
      { id: "boxes", label: "Boxes", kind: "continuous", range: [10, 10000], unit: "", log: true },
      { id: "strategy", label: "Strategy", kind: "categorical", levels: ["shelf", "skyline"], unit: "" },
      // Only the arm "skyline" has this parameter. Each other point has null.
      { id: "depth", label: "Depth", kind: "continuous", range: [1, 8], unit: "", when: { dimension: "strategy", levels: ["skyline"] } },
    ],
    measures: [{ id: "ms", label: "Time", unit: "ms", direction: "lower" }],
    points, // { id, values, measures, group }: repeats of one input have one group
  },
  { log: ["ms"], logFloor: 0.001 },
);

// A server writes the text. A browser reads it, and it asks for one dimension with the other dimensions held.
const text = JSON.stringify(record);
const parsed = parseResponseRecord(JSON.parse(text));
if (!parsed.ok) throw new Error(JSON.stringify(parsed.faults));
const slice = sliceResponse(parsed.record, "ms", { vary: "depth", hold: { boxes: 1000 } });
slice.curve; // { at, value, low, high, nearest } along the dimension
slice.points; // the measured points with the held values
slice.error; // the held-out error of the folds
```

A test of this package compiles and starts this example, and it examines that the two texts are equal.

`fitResponse` keeps all the points of one `group` in one fold, so repeats of a group are not on both sides of a split. Each fold chooses its penalty from the other folds only. The folds thus measure the prediction of an unseen group.

There are two kinds of model. A `ridge` model is a sum of weighted terms. Each term is a product of powers of number inputs and one-hot columns of levels. A `table` model has one cell for each combination of levels. `fitResponse` gives a table when each dimension is categorical, and a ridge model in other cases.

A dimension with `when` is conditional: only some levels of its parent have the dimension. This suits a benchmark in which each arm has its own parameters. A point at another level has `null`. In a ridge model, a term with an absent dimension is 0, so the columns of the parent carry the mean of that level. A table keeps `null` in its cells. For each kind of model, `predictResponse` refuses `null` at a dimension with no condition.

To vary a conditional dimension, `sliceResponse` needs its parent at a level inside `when`. With no held value, the parent takes the most common level inside `when`. A held conditional dimension reads `null` when its parent is outside `when`.

The band of a curve is `value ± width × RMSE`, from the held-out error of the folds. On a log scale, the band is a ratio. The band has one width along the curve. It is the mean error of the model.

A measure with the field `range` keeps each view inside it, for example `[0, 1]` for a share. `sliceResponse` and `surfaceResponse` move `value`, `low` and `high` to the nearest end. Such a place has the field `clipped`, and the field `clipped` of the view counts these places. `predictResponse` gives the value that the model fitted, and a fit does not use the range. `parseResponseRecord` refuses a measured value outside the range.

The field `nearest` of each place tells how far the place is from a measurement. It goes from 0 to 1, and 0 means that a point was measured there. A viewer can fade the band away from the data. A table cell with the `fallback` value has `nearest` above 0.

### The error of one cell

Each fold keeps one error for each measure. To get the error of a chosen set of points, fit with the option `outOfFold`. Each fold then stores the prediction of each held-out point with a value, on the scale of the model. The default is off, and a record with no option has the same bytes as a record of an earlier version.

`heldOutErrorAt(record, "ms", ids)` gives the fields of `heldOutError` for these points. The baseline of a point is the mean of the training points of its fold. The set of all the points gives the pooled error of the folds, to the rounding of the sums. A test examines this at 24 seeds, with a relative tolerance of 1e-12.

### The reason that a measure is absent

A measure with `null` has no value. To tell why, declare the reasons in the field `reasons` of the data. Then map the measure to a reason in the field `absent` of the point:

```json
{
  "reasons": [{ "id": "budget", "label": "Out of budget" }],
  "points": [{ "id": "p7", "values": { "boxes": 10000 }, "measures": { "ms": null }, "absent": { "ms": "budget" } }]
}
```

`parseResponseRecord` refuses a reason on a measure with a number, and a reason with no declaration. A measure with `null` and no reason is good. `fitResponse` treats each of them as `null`, and it keeps the reasons in the record.

`sliceResponse` and `surfaceResponse` give these points in a list `absent`, beside the list `points`. Each item has `id`, `at`, `reason` and `group`. The value of `reason` is `null` when the point states no reason. Thus a chart can draw each reason apart.

### Many levels with few pairs

The default expansion has one product for each pair of levels of two dimensions. Two dimensions with 76 and 33 levels thus give 2508 products, and the limit `RESPONSE_MAX_TERMS` refuses them. With the option `interactions: "seen"`, a ridge fit keeps only the terms that are not 0 at one point or more. This choice looks only at the inputs of the points. A term with no point has the weight 0, so the choice does not change a prediction. The limit applies after the choice.

### The Sobol indices of a model

`sobolIndices(record, measure, options)` tells how much of the variance of a fitted model comes from each dimension. The first-order index `first` is the share of one dimension alone. The total index `total` also includes its interactions.

```ts
import { sobolIndices } from "@mark1russell7/rigor-statistics";

const sobol = sobolIndices(record, "ms", { n: 4096, seed: 1 });
sobol.indices;     // [{ dimension: "size", first: 0.71, total: 0.74 }, ...]
sobol.variance;    // the variance of the prediction over the input distribution
sobol.evaluations; // n * (dimensions + 2) evaluations of the model
```

- Each dimension is independent and uniform over its range or its levels. A dimension with `log` is uniform in log space.
- A conditional dimension gets an independent draw. The model gets `null` for it where `whenHolds` fails.
- The method is Monte Carlo with the matrices A, B and AB_i of Saltelli (2010). The first-order index uses the estimator of Saltelli (2010), and the total index uses the estimator of Jansen (1999).
- A constant model has the variance 0. Then each index is 0, not NaN.
- The option `scale: "model"` gives the indices on the scale of the model, for example the logarithm of a measure with a log scale.
- The option `interval` adds a percentile bootstrap interval over the N rows to each index.

A test examines models with known indices. At N = 16384, the root mean square error of an index is approximately 0.01.

`saltelliIndices(rows)` uses the same estimators on outputs that you measured, with no fitted model. `saltelliOutputs` of `@mark1russell7/rigor-generators` gives these rows from a design. Give the rows to `bootstrap` for an interval of an index.

### The fold rule

The fold rule tells if a fitted model counts. The model counts when it beats the mean on each held-out fold, and its mean skill is at the bar or above it.

```ts
import { fitResponse, foldRule, foldSkills } from "@mark1russell7/rigor-statistics";

const record = fitResponse(data, { folds: 5, seed: 1 });
const verdict = foldRule(foldSkills(record, "ms"));
verdict.verdict; // "pass", "fail" or "no read"
verdict.chance;  // 1/32: the chance that a model with no skill beats the mean on each of 5 folds
```

- The skill of a fold is `1 - mae / baselineMae`. A fold with a baseline error of 0 gives 0, because no model beats it.
- The defaults are 5 folds or more (`FOLD_RULE_MIN_FOLDS`) and a mean skill of 0.05 or more (`FOLD_RULE_BAR`).
- With fewer folds, the verdict is `no read`, not a pass and not a fail. A measure with no fold also has no read.
- `foldRule` also reads the skills of another cross-validation. It throws a RangeError for a skill that is not finite.
- The sum of `chance` over many models gives the expected count of false passes. The folds share training points, thus this value is an approximation.

## Rate items from pairwise results

A pairwise result is a comparison of two items: the first item wins, the second item wins, or a tie. Each function of this section is pure, so a log of results gives the same ratings each time.

```ts
import { bradleyTerry, eloUpdate, glicko2Update, logLoss, pairProbabilities, strengthToRating } from "@mark1russell7/rigor-statistics";

// The fit of a full log: the items are indexes from 0.
const fit = bradleyTerry(3, [
  { a: 0, b: 1, outcome: "a" },
  { a: 1, b: 2, outcome: "tie" },
  { a: 2, b: 0, outcome: "b", weight: 2 },
]);
fit.strengths, fit.se;                           // the log-strength of each item, with its standard error
fit.tie;                                         // the Davidson tie parameter
const p = pairProbabilities(fit.strengths[0], fit.strengths[1], fit.tie); // { a, b, tie }
strengthToRating(fit.strengths[0]);              // 1500 + 400 * log10(e) * strength

// One result at a time.
eloUpdate(1500, 1500, 1, { k: 32 });             // { a: 1516, b: 1484, expected: 0.5 }
glicko2Update({ rating: 1500, rd: 200, volatility: 0.06 }, [{ rating: 1400, rd: 30, score: 1 }]);
logLoss([{ p: p.a, hit: true }]);                // the probability of the observed outcome
```

`bradleyTerry` gives the maximum a posteriori fit with a normal prior on each log-strength. The prior keeps an item with only wins finite. An item with no comparison gets the prior mean and the prior SD. A constant added to each strength changes no probability. Thus only the differences have a meaning, and the prior mean sets the center.

- The default tie model is the model of Davidson (1970). The probability of a tie is `nu / (exp(d / 2) + exp(-d / 2) + nu)`, with `d` the difference of the strengths.
- With the option `ties: "half"`, a tie counts as half a win and half a loss of each item, and `tie` is 0.
- The fit uses Newton steps with a line search. The negative log posterior is convex, so the steps go to its one minimum.
- The standard errors come from the inverse of the Hessian at the fit. They include the uncertainty of the tie parameter.

`glicko2Update` gives the update of one player after one rating period (Glickman, 2012). A test examines the worked example of the paper: 1500, 200 and 0.06 against three opponents give 1464.06, 151.52 and 0.05999. `glicko2Idle` gives the growth of the RD for a period with no games.

### A large log, an ordered replay and the next pair

```ts
import { bradleyTerrySparse, choosePair, eloReplay, fitRatings, glicko2Replay, selectRatingModel } from "@mark1russell7/rigor-statistics";

const sparse = bradleyTerrySparse(10_000, picks); // the model of bradleyTerry, with memory in proportion to the pairs
sparse.bound;                                     // a bound of the distance from the exact optimum
eloReplay(3, picks, { k: 32 });                   // one Elo update for each pick, in the order of the log
glicko2Replay(3, picks);                          // one Glicko-2 rating period for each pick
const choice = selectRatingModel(3, picks);       // the model with the lowest log-loss on the last picks
fitRatings(choice.model, 3, picks);               // the log-strengths of that model
choosePair(pool, { seed: "duel-1" });             // the next pair of a duel, the same for each seed
```

`bradleyTerrySparse` has the model, the prior and the tie models of `bradleyTerry`. Its memory is in proportion to the items plus the distinct pairs. At 10,000 items, the Hessian of `bradleyTerry` has 800 MB. The sparse fit uses a few MB.

- The fit uses Newton steps, as `bradleyTerry` does. Preconditioned conjugate gradients solve each Newton system, so the fit does not factor the Hessian. One product with the Hessian reads each pair one time.
- The solve is loose far from the minimum and tight near it (an inexact Newton method). A line search with the Armijo rule makes the objective smaller at each step.
- The option `start` of both fits sets the start point. A start from the fit before the last comparisons saves steps, and the optimum does not change.
- The objective is strongly convex. Thus the norm of the gradient over the smallest prior precision is a bound of the distance from the exact optimum. The fit stops when `bound` is `tolerance` (1e-8) or less.
- A property test compares the two fits on small logs. The strengths agree to 1e-7, and the distance is at most `bound`.
- The standard errors are approximate. The variance of an item is `1 / (n * p) + (1 - 1 / n) / h`. Here `n` is the number of items of its connected group, `p` is the prior precision and `h` is the diagonal entry of the Hessian.
- These errors do not include the uncertainty of the tie parameter. On a log of 20 items and 1,500 comparisons, they are within 2 percent of the errors of `bradleyTerry`.

`eloReplay` and `glicko2Replay` read the log in its order, and the order changes the ratings. Each pick is one update, so each weight is 1. In `glicko2Replay`, each pick is one rating period of its two items.

`selectRatingModel` fits each model on the first picks of the log. It gives the log-loss of each model on the last picks, 20 percent by default. All the models use the tie parameter of the Bradley-Terry fit of the first picks. With fewer than 30 picks, the choice is `"bradley-terry"` with no test. `fitRatings` fits one model. Above `BRADLEY_TERRY_DENSE_LIMIT` items (200), it uses `bradleyTerrySparse`.

`choosePair` chooses the next pair of a duel from a pool of rated items. A draw selects the first item with the weight `1 / (1 + picks)`. The second item is the candidate with the most `pairInformation`. A recent pair loses to each pair that is not recent. The option `information` changes the value of a pair, or forbids a pair.

## Fit a separable model

A separable model is a sum of terms. Each term is a linear coefficient times a column of the design. The design reads the point and some shape values. Examples are the knee of a hinge, the exponent of a power and the capacity of a queue.

```ts
import { bootstrapSeparable, fitSeparable, rankSeparable, type SeparableModel } from "@mark1russell7/rigor-statistics";

// base + slope·x + bend·max(0, x − knee): three coefficients and one shape value.
const hinge: SeparableModel<number> = {
  terms: ["base", "slope", "bend"],
  shapes: [{ id: "knee", candidates: [2, 3, 4, 5, 6, 7, 8] }],
  design: ([knee], xs) => xs.map((x) => [1, x, Math.max(0, x - knee!)]),
};

const fit = fitSeparable(hinge, xs, y);                  // null when no combination has a finite fit
fit.coefficients, fit.shapes, fit.rss;                   // in the order of the terms and of the shapes
const b = bootstrapSeparable(hinge, xs, y, { runs: 1000, groups: loads }); // each run draws whole groups
b.intervals;                                             // the coefficients, then the shapes
rankSeparable({ line, hinge }, xs, y, { groups: loads }); // best first, by the held-out RMSE
```

- With fixed shape values, the fit of the coefficients is linear least squares with no intercept. Thus the fit searches only the shape values.
- First, the fit examines each combination of the candidates. The limit is `SEPARABLE_MAX_COMBINATIONS` (10 000).
- Then, a golden-section search refines each shape in turn, between the candidates next to its best candidate. At an end of the list, the bracket is symmetric.
- The bounds `min` and `max` of a shape clip the bracket.
- The field `edges` tells each shape at an end of its search: `"low"`, `"high"` or null. A shape at an edge is a limit of the search, not a measured value. `bootstrapSeparable` gives the edges of each replicate.
- The cycles stop when one cycle decreases the sum of squares by the share `SEPARABLE_RSS_TOLERANCE` or less, or after `SEPARABLE_MAX_CYCLES` (200).
- A design gives null when the model has no value at a point, for example at a pole. The fit skips that combination.
- The option `weights` gives a weighted fit. The weights `1 / y^2` fit the relative residuals.
- The option `atLeast` tells which values are lower bounds. An example is the memory of a process that stopped at its memory limit: the true value is at the limit or above it.
- With a bound, the fit is the maximum likelihood of normal errors with one standard deviation (a Tobit fit). A fit that drops such points gives a law that is too low near the limit.
- A held-out prediction at a bound or above it agrees with the bound, so its residual is 0. The measured points alone must fix the coefficients, else the fit is null.
- A group is a set of replicates of one load. `bootstrapSeparable` draws whole groups, and `heldOutSeparable` holds out each group together.
- `fitError` gives the mean absolute residual and the RMSE of the finite residuals. It counts each NaN as missing.

## A series in time order

A row bootstrap draws each reading alone. For a series with autocorrelation, its interval is too narrow. The moving-block bootstrap draws blocks of readings that follow each other.

```ts
import { blockLength, bootstrapMovingBlock, mean } from "@mark1russell7/rigor-statistics";

const i = bootstrapMovingBlock(series, mean, { seed: 1 }); // the block length comes from blockLength(series)
i.low, i.high, i.block;                                      // the interval and the block length that it used
bootstrapMovingBlock(series, mean, { block: 12, circular: true }); // a block can wrap from the end to the start
```

In the tests, the series are AR(1) with 200 readings and the slope 0.6. There, the 95% interval of the mean contains the true mean for 85% of the series. The row bootstrap contains it for 65%. The block length of a short series is too small, so the coverage is below 95%. At 800 readings, it is approximately 93%.

## The change of a survival chance

`survivalDifference` gives the change of the chance of a Kaplan-Meier curve between two times. The two reads share their data, so its Greenwood error includes their covariance.

```ts
import { kaplanMeier, survivalDifference } from "@mark1russell7/rigor-statistics";

const curve = kaplanMeier([{ time: 1 }, { time: 2, count: 2 }, { time: 3, censored: true }, { time: 4 }, { time: 5, censored: true }]);
const d = survivalDifference(curve, 1.5, 4); // S(1.5) - S(4) = 5/6 - 1/4 = 7/12
d?.se, d?.low, d?.high;                     // 0.2257, 0.1410 and 1: a Wald interval, clamped to 0 to 1
survivalDifference(curve, 1.5, 6);          // undefined: after the last censored time, the chance has no read
```

A caller can keep only some reads of a curve. `greenwoodRead` gives the chance and the Greenwood sum at one time. `survivalDifferenceOf` gives the result of `survivalDifference` from two reads. `survivalCombination` gives the error of a weighted sum of reads of one curve.

```ts
import { greenwoodRead, survivalCombination } from "@mark1russell7/rigor-statistics";

const a = greenwoodRead(curve, 1.5); // { time: 1.5, chance: 5/6, sum: 1/30 }
const b = greenwoodRead(curve, 4);   // { time: 4, chance: 1/4, sum: 2/3 }
const mean = survivalCombination([{ read: a!, weight: 0.5 }, { read: b!, weight: 0.5 }]);
mean.value, mean.se;                 // 13/24 and 0.1403. The interval 0.2667 to 0.8166 is not clamped
```

The delta method of `survivalCombination` does not hold for a statistic that is not smooth, for example the maximum of two chances. `survivalBootstrap` gives a percentile interval from the reads only. Each run draws each curve from the asymptotic law of the Kaplan-Meier estimate on the log scale (`survivalDraw`). The curves must be independent.

```ts
import { survivalBootstrap } from "@mark1russell7/rigor-statistics";

// The reads of two curves of independent cuts, each in the order of time. The statistic reads the last chance of each curve.
const at = (chances: readonly number[]) => chances[chances.length - 1]!;
survivalBootstrap([readsA, readsB], ([a, b]) => Math.max(at(a!), at(b!)), { runs: 10_000, seed: 1 });
```

At a kink of the statistic, for example the maximum of two equal chances, the percentile interval has less than its level. The option `biasCorrected` of each bootstrap gives the bias-corrected percentile interval (Efron, 1981). It moves the two ends by the share of the runs below the estimate. In the tests, each curve has 150 subjects. The maximum of two equal chances is in 277 of 300 intervals with it, and in 266 without it. Away from the kink, its coverage is the same as the percentile coverage. Since 0.2.41.

The option `shrink` of each bootstrap moves each run toward the estimate by a factor before the ends and the p are read. The default is 1: no change. Use it when you measure the coverage of an interval and it is not the level. At 12 values, the bootstrap runs of a median spread 5 % (normal law) to 11 % (log-normal law) wider than the sample median. So the interval of a median, or of a difference of medians, holds its true value too often. The test `median-difference-coverage.test.ts` draws 6000 pairs of 12 values from one normal law. The plain interval holds 0 in 0.961 of the pairs, and the Wilson interval of that share is above 0.95. With `medianDifferenceShrink`, the share is 0.947 and the Wilson interval holds 0.95. Since 0.2.46.

## The functions

| Function | What it gives |
| --- | --- |
| `mean`, `sd`, `median`, `summarize` | The descriptive statistics. `sd` is the sample standard deviation. |
| `timeWeightedMean(times, values)` | The mean over time of a level that was read at some times, for example a gauge of memory. The level goes on a straight line between two readings, so each reading has the weight of the time around it. |
| `quantileSummary` | The min, p25, median, p75, p90 and max of a list. The default method is the nearest rank, so each number is a value of the list. |
| `splitAtSteps(values, step)` | The clusters of positive values: a new cluster starts at each step between the sorted values that is larger than `step`, for example 0.1 for 10 %. |
| `gapReading` | The gaps between the sorted times of a list: the count of the gaps, the shortest gap and the count of gaps under a limit. |
| `runningOf`, `addToRunning`, `mergeRunning`, `runningMean`, `runningSd` | A running summary of a stream: the count, the sum, the extremes and the spread, one value at a time. `mergeRunning` joins the summaries of two parts. `runningMean` gives exactly `mean` of the values. |
| `histogramOf`, `addToHistogram`, `addAllToHistogram`, `mergeHistograms`, `histogramQuantile`, `emptyHistogram` | A histogram of a stream (DDSketch). It gives each quantile within a relative error, by the nearest-rank rule of `quantile`. The count of buckets grows with the logarithm of the range. `mergeHistograms` joins the histograms of two parts. |
| `linearHistogram(values, { lo, hi, bins, clamp })` | The counts of the values in `bins` equal parts from `lo` to `hi`. The last part holds `hi` too. A value outside the range counts in `below` or `above`, or in the end part with `clamp`. A chart draws the shape of a sample with it. |
| `quantile(values, p, method)`, `quantileSorted` | The `p` quantile, with the `"linear"` method (type 7, the default), the `"nearest-rank"` method (type 1) or the `"higher"` method (`sorted[Math.ceil(p * (n - 1))]`, as NumPy). A NaN throws. The option `quantile(values, p, method, { nan })` changes that: `"propagate"` gives NaN, and `"omit"` uses only the other values. |
| `bootstrap(data, statistic, options)` | A percentile bootstrap interval of any statistic. The options are `runs`, `level` or `ends`, `seed`, `method` and `against`. |
| The option `against` | The interval also gives `pAbove` and `pBelow`, the bootstrap p of each side of the value, from the same draws. The smallest p is 1 / (`finite` + 1). Give `holm` enough runs: with m tests at level a, `runs` is more than m / a. |
| `bootstrapMedian`, `bootstrapClusters` | The interval of the median, and a bootstrap that draws whole clusters (boards, seeds, sites). |
| `bootstrapStrata(strata, statistic, options)` | A stratified bootstrap. Each run draws inside each stratum, so each sample keeps the size of each stratum. |
| `bootstrapTwo(a, b, statistic, options)` | A bootstrap interval of a statistic of two independent samples, for example two arms of a benchmark. Each run draws all of `a`, then all of `b`. |
| `bootstrapMedianRatio(numerator, denominator, options)` | The interval of `median(numerator) / median(denominator)`. It is the uncertainty of the ratio, not the spread of the samples. |
| `bootstrapMedianDifference(a, b, options)`, `medianDifferenceShrink` | The interval of `median(a) - median(b)` with the option `shrink` at 0.93. The plain percentile interval of this difference holds the true value in 0.96 to 0.97 of the samples at the level 0.95. With the factor, it holds it in 0.95. Since 0.2.46. |
| `bootstrapMovingBlock(series, statistic, options)` | A bootstrap of a series in time order. Each run draws blocks of `block` readings that follow each other, with replacement, and cuts the joined blocks to the length of the series. With `circular`, a block can wrap from the end to the start. With `block` 1, the interval is the interval of `bootstrap`. The result gives `block` and `circular`. |
| `blockLength(series)` | The block length of a series of numbers for the moving-block bootstrap of its mean. It uses the rule of Politis and White (2004) with the correction of Patton, Politis and White (2009). The length is from 1 to `ceil(min(3 sqrt(n), n / 3))`. |
| `sampleTotalInterval(values, { population, scale })` | The interval of the total of a population from a uniform sample of `m` of its `n` items without replacement. The deviations get the finite population correction `sqrt(1 - m / n)`. `scale` is `n / m` by default. When `m` is `n`, the interval is the estimate. For a small `m`, the interval is too narrow: at `m = 8` of `n = 40`, the coverage is 0.865. For a total over pairs, use `uStatisticInterval`. |
| `uStatisticInterval(totals, { order, population, method, level, range })` | The interval of a total over all sets of `r` units of a population, for example the crossings of all pairs. The input is the total of each unit of a sample without replacement. The estimate is `S * C(n, r) / C(m, r)`. The method `"conservative"` uses the Hoeffding bound of a U-statistic with `floor(m / r)` draws and the `range` of the kernel. It holds at each `m`. The method `"tight"` uses the jackknife variance times `1 - m / n`, and the t quantile with `m - 1` degrees of freedom. This variance is exact for a linear kernel and larger for others. When all the totals are equal, the method `"tight"` uses the method `"conservative"`, or it throws without `range`. The result gives the `method` that it used. At `m = 8`, the coverage of `"tight"` is 0.885 to 0.915 for a skewed kernel. The method `"auto"` needs `range`. It uses `"tight"` from `m = U_STATISTIC_TIGHT_MIN_SAMPLE`. The calibration study `u-statistic-interval` sets this constant with `coverageMinSample`. Until a run of the study gives a value, it is infinite. |
| `leastSquares(x, y, { intercept })` | The ordinary least-squares fit of `y` on the rows of `x`, with a QR decomposition. It gives the coefficients, `residualSd`, `r2`, `n` and `k`. A singular design gives NaN coefficients. |
| `bootstrapLeastSquares(x, y, options)` | One bootstrap interval for each coefficient of `leastSquares`, from the same draws of whole rows. A singular draw does not count. |
| `bootstrapLeastSquaresReplicates(x, y, options)` | The coefficients of each run of `bootstrapLeastSquares`, with the same draws for the same seed. A row keeps the correlation of the coefficients. |
| `leaveOneOutResiduals(x, y, { intercept })` | The held-out residual of each row: `y` minus the fit of the other rows at that row, from one fit and the hat value of each row. |
| `fitRoofline(rows)`, `rooflineAt(fit, x, u)` | The fit of `y = min(a × x, b × u)` by least squares of the log residuals, for example a speed that is limited by the threads or by the memory bandwidth. The fit is exact: it examines each split of the rows in the order of `log(u / x)`, and each row on the kink. It gives `a`, `b`, `boundByX`, `logRms` and `n`. A factor that limits no row is `Infinity`. |
| `fitSeparable(model, xs, y, { weights })` | The fit of a separable model: a grid search over the candidates of its shape values, a golden-section refine, and least squares for its coefficients. |
| `bootstrapSeparable(model, xs, y, options)` | The coefficients and the shapes of each bootstrap run, and their percentile intervals. With `groups`, each run draws whole groups. Each run is a full fit. |
| `heldOutSeparable(model, xs, y, options)`, `fitError(residuals)` | The prediction of each group from the fit of the other groups, with absolute or relative residuals. The error of the finite residuals. |
| `rankSeparable(models, xs, y, options)` | The models in the order of their held-out error, best first. A model with a missing residual ranks after each model with none. |
| `bootstrapMovingBlockLeastSquares(x, y, options)` | The moving-block form of `bootstrapLeastSquares`, for rows in time order. Without `block`, the block length is `blockLength` of the residuals of the fit of all the rows. |
| `ridgeSolve(gram, moment, lambda, { free })` | The ridge coefficients from the normal equations `X'X` and `X'y`, with a Cholesky factorization. The `free` coefficients have no penalty. A matrix that is not positive definite gives NaN coefficients. |
| `signTest(better, worse, sides)`, `signTestPower(n, level)` | The sign test, and the fewest wins out of `n` that the test calls significant. |
| `pairedPermutation(candidate, baseline, options)` | The paired permutation test (random sign flips). It uses the size of each difference. |
| `signFlipTest(terms, options)` | The sign-flip test of a sum of terms, for example a weighted mean of differences. Up to `exactMax` terms (16), it reads each sign set, so the p is exact. |
| `twoSamplePermutation(a, b, options)` | The two-sample permutation test (a split of the pooled values). It reads each split when their count is `runs` or less, so the p is exact. It compares groups of different sizes, and its default statistic is the difference of the medians. |
| `correlationPermutation(a, b, options)` | The permutation test of a correlation, with a seed. The statistic is `"pearson"`, `"spearman"` or a function, for example `kendallTau`. The side is `"both"`, `"greater"` or `"less"`. When `n!` is `runs` or less, the test reads each order, so the p is exact. |
| `wilson(k, n, z)` | The Wilson interval of a proportion. |
| `wilsonSampleSize(target, expected, z, max)` | The smallest number of trials at which the Wilson lower end reaches the target, at the expected proportion. |
| `clopperPearson(k, n, level)` | The exact Clopper-Pearson interval of a proportion. Each tail outside holds `(1 - level) / 2`, so the coverage is `level` or more at each proportion. It is wider than `wilson`. |
| `proportionMean(k, n, prior)` | The posterior mean of a proportion under a Beta prior: Jeffreys (the default), (k + 1/2) / (n + 1), or Laplace, (k + 1) / (n + 2). Use it for a point value, and an interval for a bound. |
| `cohenKappa(a, b)` | The agreement of two raters beyond chance (Cohen's kappa), with the observed and the chance agreement. |
| `confusion(truth, predicted, labels)` | The confusion table of a classifier: the count of each pair of a true class and a predicted class. `labels` sets the first rows, also for a class with no items. |
| `classScores(table, z)` | The support, the hits, the recall with its Wilson interval, the precision and the F1 score of each class of a confusion table. |
| `stratifiedRecall(strata, z)` | The recall of a detector from a labeled sample with strata, with its interval and the estimated counts of the found and missed items. Each stratum gives `population`, `sample`, `found` and `missed`. Leave out `found` or `missed` when the stratum cannot have it. The interval joins the Wilson interval of each count (the MOVER method), with no random draws. A large stratum with few labels and no missed item still makes the interval wide. A bootstrap does not see that. In the tests, 1000 samples of each of three designs hold the true recall in 0.92 to 0.97 at the level 0.95. |
| `verdictCounts(verdicts)`, `labelPrecision(groups, z)` | The precision of the findings of a review from the verdicts of a person, with its Wilson interval. The undecided and the unchecked findings stay out of it, and the counts name them. |
| `precisionOrder(periods, { need, z })` | The test of the claim that one group of findings is at least as precise as a second group: in `need` periods, and over all periods together. |
| `entropy(probabilities)` | The entropy of a discrete distribution, in bits. One sure outcome gives 0, and `n` equal outcomes give `log2(n)`. |
| `informationGain(prior, likelihood)` | The expected information gain of an observation about a discrete variable, in bits: the mutual information of the two. `likelihood[h][x]` is the probability of the outcome `x` for the value `h`. A diagnosis uses it to choose the next test. |
| `bayesRisk(probabilities, loss)`, `answerValue(prior, likelihood, loss)`, `fixedAnswerValue(prior, likelihood, loss, fixed)`, `rankQuestions(candidates, outcomes, loss)` | The expected value of an answer: the decrease of the expected loss of the best action that an observation gives. A loss is `"log"` or a table of the loss of each action for each value. With the log loss, the value is `informationGain`. `rankQuestions` puts the question with the largest value first. With `fixed`, the asker takes a fixed row of the table after each answer, not the best row. |
| `polyaPredictive(base, a, same, earlier)`, `polyaLogLikelihood(observations, base, a)`, `fitConcentration(units, { low, high })` | The Dirichlet-multinomial law of repeated observations of one unit. A small concentration `a` makes repeats agree, and `Infinity` makes them independent. The fit gives the `a` with the largest likelihood, or `Infinity`. |
| `fitGammaRates(units, { low, high })`, `gammaPoissonLogLikelihood(units, shape, mean)`, `pooledRate(unit, law)` | The gamma-Poisson law of the counts of units with their own rates. Each unit is a `count` in an `exposure`. The fit gives the shape and the mean of the gamma law of the rates, or the shape `Infinity` for one rate. The pooled rate `(count + shape) / (exposure + shape / mean)` moves a unit with a small exposure toward the mean. |
| `pooledRateUpper(unit, law, level = 0.95)` | An upper bound of the rate of a unit: the quantile `level` of the gamma law of its rate after its count, with the shape `shape + count` and the rate `shape / mean + exposure`. A plan for a bad case takes it in place of the pooled rate, which is a mean. Since 0.2.27. |
| `gammaCdf(x, shape, rate)`, `gammaQuantile(p, shape, rate)` | The distribution function and the quantile of the gamma law with the mean `shape / rate`. A series gives the lower tail and a continued fraction gives the upper tail, so a level near 1 keeps its digits. Since 0.2.27. |
| `gammaTail(x, shape, rate)` | The chance of a value of more than `x` under the gamma law. It is `1 - gammaCdf`, but a small chance keeps its digits. Since 0.2.49. |
| `chiSquareP(statistic, df)`, `chiSquareFit(observed, expected, fitted)` | The p of a chi-square statistic, and Pearson's test of observed counts against expected counts. Each parameter that comes from the same data (`fitted`) removes a degree of freedom. Use `dispersionTest` for expected counts below 5. Since 0.2.49. |
| `equalShares(groups)` | The chi-square test that groups have the same chance of a failure. Each group gives its `failures` and its `tries`. Since 0.2.49. |
| `geometricFit(runs, { share, minExpected })` | The test that the counts of successes between two failures follow the geometric law. A small p shows a chance that changed, or failures in groups. The result has the bins. Since 0.2.49. |
| `cusumPlan(healthy, faulty, runLength)`, `cusumAlarm(failed, plan)` | The CUSUM detector of a change of the chance of a failure from `healthy` to `faulty`, with a mean of `runLength` tries or more between two false alarms. `cusumAlarm` gives the index of the try of the first alarm, or -1. Since 0.2.49. |
| `fitTwoLevelGammaRates(units, { low, high })` | The two-level gamma-Poisson fit of units in groups. Each unit has a `group`. Each group with events gets its own gamma law, and each unit gets its pooled rate toward the law of its group. A group with no event gets its pooled mean toward the law of the groups, so its units do not get the rate 0. |
| `crossedEffects(values, { steps })` | The fit of values with two crossed groups, for example a gate and a CPU model, by partial pooling. `predict(row, column, { level, of })` gives the law of the next value or of the mean of a cell. A new row or column starts from the mean of all values, with a wider interval. |
| `thinUnits(units, draw)`, `thinningHoldout(units, methods, { draw, rounds })` | A holdout of rates when the record has only the total count of each unit. Each event goes to the fit half or the score half by a draw. Each method gives rates from the fit half, and the Poisson log-likelihood and the squared error of the score half score them. `seen` scores only the units with events in the fit half, and `lost` counts the units with the rate 0 and events in the score half. |
| `splitHoldout(fit, score, methods)` | The holdout of rates on a split that the caller gives, with the scores of `thinningHoldout`. Each unit has a fit part and a score part, each a count in its own exposure. For a split over time, the fit part has the early years and the score part has the later years. Then the events of one cluster stay in one part, and a change of the rates over time lowers the scores. |
| `dispersionTest(counts, { exposures, draws, seed, maxWork, method, maxPartitions })` | The test of one rate for the counts of some cells, for example the events of each year. The statistic is the Pearson sum. Given the total, seeded draws of the multinomial law give the p value `(hits + 1) / (draws + 1)`, so the test holds for small counts. The expected count of a cell is in proportion to its exposure. The test has one side: counts that are too even give a p value near 1. The work is the draws times the total, one uniform draw for each event of each draw. An input of more than `maxWork` uniform draws (default `DISPERSION_MAX_WORK`, 2^26) throws a `RangeError`. Since 0.2.26, the method `exact` gives the exact p for equal exposures: a sum over the partitions of the total, with no draws. The method `auto` uses it when the count of the partitions is `maxPartitions` or less. |
| `medianInterval(values, level)` | The distribution-free interval of a median, from two order statistics. It gives `low`, `high`, the `rank` of `low` and the `coverage`. |
| `quantileInterval(values, p, level)` | The distribution-free interval of a quantile, from two order statistics. A side with no rank is infinite. The values must be independent draws. |
| `quantileSamples(p, level)` | The fewest independent values that give a quantile an upper bound. At the level 0.95: 72 values for p95, 368 for p99 and 3,688 for p99.9. |
| `poissonInterval(k, exposure, level)` | The exact Garwood interval of a rate: `k` events in an exposure. Each tail outside holds `(1 - level) / 2`, so a small count gets a wide interval. |
| `binomialInterval(n, p, level)`, `negativeBinomialInterval(successes, p, level)` | The central interval of a binomial count, and of a count of failures before `successes` successes. Each tail outside holds `(1 - level) / 2` or less. |
| `negativeBinomialQuantile(q, successes, p)`, `negativeBinomialCdf(k, successes, p)` | The quantile and the distribution function of a count of failures before `successes` successes. Since 0.2.49. |
| `holm(pValues, level)` | The Holm correction of a family of tests. |
| `binomialTest(k, n, p, side)` | The p of the exact one-sided binomial test of `k` successes in `n` trials. The side `"less"` gives `P(X <= k)`, and `"greater"` gives `P(X >= k)`. |
| `poissonBinomial(ps)`, `poissonBinomialTest(k, ps, side)` | The exact law of the count of successes of independent trials with the chances `ps`, and the p of its one-sided test. |
| `weightedBernoulliTest(threshold, ps, weights, options)` | The bounds `low` and `high` of the chance that the sum of the weights of the successes reaches `threshold`. Each weight goes onto a grid, down for `low` and up for `high`. |
| `setsReliability(sets, chances, ring, { atLeast, maxSteps })` | The chance that at least `atLeast` sets of parts work, when the sets share parts, and the importance of each part. The arithmetic is a parameter. Past `maxSteps`, the error of the `Result` holds an interval of the value. |
| `coverageMinSample(cells, { level, alpha, pooledLow })` | The smallest sample size `m` from which an interval method keeps its level, from the hits of seeded cells. A size qualifies when the cells with a sample of that size or more pass two tests. No cell rejects `level` in `binomialTest` after `holm` at `alpha`, and the `wilson` lower end of the pooled hits is `pooledLow` or more. The set is closed upward: the result is the smallest `m` such that each size of `m` or more qualifies. `blocking` gives the largest size that fails. When the largest size fails, the result is `Infinity`. Fix the bar before the run. |
| `partialConjunction(pValues, need)` | The p of the claim that at least `need` of these tests have a real effect. |
| `pearson(a, b)` | The Pearson correlation of two lists of finite numbers. A list with no spread gives 0. It keeps its value at the ends of the range of a double. |
| `correlationRatio(values, labels)` | The correlation ratio `eta2` of values in groups: the part of their variance that the groups explain. `eps2` is its bias-corrected form, which is approximately 0 when the groups have no effect. Equal values give 0. |
| `spearman`, `kendallTau`, `ranks` | The rank correlations, with mean ranks for ties. `spearman` is equal to `pearson` of the ranks, to the bit. |
| `compareRatios`, `noiseFloor`, `noiseVerdict` | The comparison with a baseline, the noise floor of the 5-seed rule with a margin of practical effect, and the state of a difference over the seeds. |
| `binomialSampleSize({ claim, actual, alpha, power })` | The smallest count of cases for an exact one-sided binomial test of the share `actual` against the share `claim`, with the count of successes that rejects the claim and the two chances. There is no normal approximation. The power goes up and down with the count, so a larger count can miss the power. |
| `optionFloor({ sigma, delta, tests, alpha, power })`, `tQuantile(p, df)` | The fewest values for each of two options, so that one test of a Bonferroni family finds a difference of `delta` with the stated power, from the Student t law. It assumes unpaired groups of equal size and equal `sigma`. The quantile of the Student t law: below 1e5 degrees of freedom a bisection of the shares of the law, from 1e5 the Cornish-Fisher series. The tests hold a relative error below 1e-10 from `p` of 0.5 + 1e-9 to 1 - 1e-12. |
| `twoModesTest(groups, { minShare, minSeparation, minGain, minSd, background })` | A held-out test that tells two modes from one wide or skew law. Each group is held out in turn, and the fits of two modes and of one mode score its values. The result has the gain, the best one-mode law and the reason. |
| `twoNormals(values, { minSd, background })` | The fit of two normal laws to a sample, with the share, the mean and the spread of each mode, the cut between them and their separation. It always gives two modes: `twoModesTest` tells if they are real. |
| `meanInterval(values, level)` | The two-sided interval of the mean with the Student t law: the mean plus or minus `t * sd / sqrt(n)`. The level 0.9 uses the one-sided 0.95 quantile. |
| `modifiedZ(values, { cut, side })` | The robust z-score of each value, `0.6745 * (value - median) / MAD`, and the outliers above the cut. The default cut 3.5 is the cut of Iglewicz and Hoaglin. |
| `robustScale(values)` | The robust standard deviation of a sample: the MAD divided by 0.6745, or 1.253314 times the mean absolute deviation when the MAD is 0. |
| `ratchet(readings, { better, window, recent, k, margin })` | The level of a measure over time that moves only in the direction of a gain, the band of its noise, and the state of the newest readings: `gain`, `hold`, `loss` or `too-few`. Each step reads only the readings up to its own reading. |
| `normalCdf(x)`, `normalQuantile(p)` | The distribution function of the standard normal law and its quantile (AS 241 of Wichura). Both keep their relative digits in the lower tail, to `p = 1e-300`. |
| `millsRatio(z)` | The Mills ratio of the standard normal law: the share above `z` over the density at `z`. |
| `logGamma(x)`, `logBeta(a, b)` | The logs of the gamma and beta functions. `logBeta` keeps the digits of its value when a parameter is near 1e13. There, the sum of `logGamma` loses all of them. |
| `betaShares(x, y, a, b)` | The shares of the beta law below and above a point, with the methods of TOMS 708 (as `pbeta` of R). Give the point `x` and its distance `y = 1 - x` from 1, so a point near 1 keeps its digits. The relative error of each share is below 1e-12 for parameters from 0.01 to 1e13. For a parameter `a` below 0.01, the error of the smaller share grows as `1e-15 / a`. The Student t law with `df` degrees of freedom has its shares between `-t` and `t` and above `\|t\|` in `betaShares(t^2 / (df + t^2), df / (df + t^2), 0.5, df / 2)`. |
| `betaCdf(x, a, b)` | The share of the beta law below `x`: `betaShares` with `1 - x`. |
| `modeCount(values, { minShare, valleyRatio })` | The count of the modes of a sample, from a kernel density estimate. |
| `smoothLawScores(values)`, `bestSmoothLaw(values)` | The mean log density of the uniform, normal, exponential, log-normal and Pareto laws at their fits, and the best of them. |
| `fitLogNormal(values)`, `logNormalCdf(law, x)`, `logNormalQuantile(law, p)` | The log-normal law: the mean and the sample SD of the logs, with the count of the fit. Its distribution function and its quantiles. A test recovers the parameters of a seeded sample. |
| `ksDistance(values, cdf)`, `ksCritical(n, level, { fitted })` | The Kolmogorov-Smirnov distance of the values from a law, and its critical value from the scaled forms of Stephens (1974). Give `fitted: true` when the mean and the SD of a normal or log-normal law come from the same values (the Lilliefors test). A test holds the refusal share near 5% at the level 0.05. |
| `kaplanMeier(observations)` | The Kaplan-Meier survival curve of times to an event, with right censoring and grouped counts. Each step has its Greenwood standard error. |
| `survivalAt(curve, time)`, `survivalQuantile(curve, p)` | The chance that the time is more than `time`, and the earliest time with a chance of `p` or less. After the data, each one gives `undefined`: no read. |
| `survivalBand(curve, time, z)` | The pointwise interval of the chance at `time`, from the Greenwood standard error on the scale `log(-log(chance))`. Its ends are in the range 0 to 1. The default `z` is `Z95`. After the data, it gives `undefined`: no read. |
| `survivalQuantileInterval(curve, p, z)` | The interval of the `p` quantile (Brookmeyer and Crowley), from the band of `survivalBand`. An end with no value is `undefined`, for example the upper end with many censored times. The chance `p` of the 90th percentile is 0.1. |
| `survivalDifference(curve, from, to, z)` | The chance at `from` minus the chance at `to`, with its Greenwood standard error and the covariance of the two reads. The interval is a pointwise Wald interval on the plain scale, clamped to 0 to 1, or to -1 to 0 if `from` is after `to`. The default `z` is `Z95`. After the data, it gives `undefined`: no read. Since 0.2.37. |
| `greenwoodRead(curve, time)` | The chance of a curve at `time` and the Greenwood sum `V(time)` to `time`. After the data, it gives `undefined`: no read. Since 0.2.38. |
| `survivalDifferenceOf(from, to, z)` | The result of `survivalDifference` from two reads of one curve, with no curve. Since 0.2.38. |
| `survivalCombination(terms, z)` | A weighted sum of the chances of reads of one curve, with its Greenwood standard error. The covariance of two reads is `S(a) * S(b) * V(min(a, b))`. The interval is a Wald interval, not clamped. The default `z` is `Z95`. Since 0.2.38. |
| `survivalDraw(reads, r)`, `survivalBootstrap(curves, statistic, options)` | One parametric draw of a curve from its Greenwood reads, and the percentile interval of a statistic of independent curves from these draws. Use it for a statistic that is not smooth, for example a maximum. At a kink of the statistic, the percentile coverage is less than the level. The option `biasCorrected` holds the level better there. |
| `brier`, `calibration` | The Brier score of predictions, and the hit rate of each stated level. |
| `reliability(forecasts, { bins })`, `calibrationError(forecasts, { bins })` | The hit rate of each bin of equal width from 0 to 1, with its Wilson interval, and the expected calibration error. The default is 10 bins. A p of 1 is in the last bin. Use them for continuous probabilities. |
| `totalCalibration(forecasts)` | The count of hits of independent predictions against the sum of their chances: `expected`, `hits`, `sd`, `z`, `within2`, and exact p values. |
| `reliabilityTest(forecasts, { bins, minCount, level })` | The bins of `reliability`, each with a test of its calibration. Each bin with `minCount` (default 30) or more predictions gets the exact two-sided p of `totalCalibration`. The Holm correction over these bins gives `adjusted` and `reject` at `level` (default 0.05). |
| `vectorScaling(classes, forecasts, { form, priorSd })` | The fit of a recalibration map for a classifier with more than two classes. Each class gets a slope and a bias on the log of its probability. The form `"scalar"` gives one slope for all classes. A probability of 0 stays 0. |
| `scaledProbabilities(probabilities, scaling)` | The probabilities of one forecast after the map of `vectorScaling`. |
| `logLoss(forecasts)` | The mean log-loss of predictions, with the natural log. A p of 0 for a hit gives Infinity. |
| `eloExpected(ra, rb, { scale, base })`, `eloUpdate(ra, rb, score, { k, scale, base })` | The expected score of the first item, and the ratings of a pair after one result. The defaults are 400, 10 and a `k` of 32. |
| `glicko2Update(player, games, { tau, tolerance })`, `glicko2Idle(player)` | The Glicko-2 rating, RD and volatility after one rating period, and after a period with no games. The default `tau` is 0.5. |
| `bradleyTerry(items, comparisons, options)` | The Bradley-Terry fit of pairwise comparisons, with a normal prior and Davidson ties. It gives the strengths, the standard errors, the tie parameter, the log-likelihood, the steps and `converged`. |
| `bradleyTerrySparse(items, comparisons, options)` | The fit of `bradleyTerry`, with memory in proportion to the distinct pairs. It also gives `bound`, `pairs` and approximate standard errors. |
| `eloReplay(items, picks, { start, k })`, `glicko2Replay(items, picks, { start, tau })` | The ratings after one update for each pick, in the order of the log. |
| `fitRatings(model, items, picks, options)`, `selectRatingModel(items, picks, options)` | The log-strengths of one rating model, and the model with the lowest log-loss on held-out picks. |
| `choosePair(items, { seed, recent, candidates, information })` | The next pair of a duel. The same seed gives the same pair. |
| `pairInformation(a, b)`, `ratingUncertainty(item)` | The expected information of a pick, `p * (1 - p) * (ua^2 + ub^2)`, and the uncertainty of one rating. |
| `pairProbabilities(sa, sb, tie)` | The probabilities of a win of each item and of a tie, from two log-strengths and the tie parameter. |
| `strengthToRating(strength, { center, scale, base })`, `ratingToStrength(rating, options)` | The rating of a log-strength, `center + scale * strength / ln(base)`, and the inverse. |
| `fitResponse(data, options)` | A record of the format `response-records/1`, with one model for each measure and held-out folds. |
| `parseResponseRecord(value)` | The examination of unknown data. It gives the record, or one fault with a path for each error. |
| `predictResponse(model, inputs)`, `heldOutError(record, measure)` | The value of a model at one set of inputs, and the error of the folds of a measure. |
| `heldOutErrorAt(record, measure, ids)` | The held-out error of a chosen set of points, from the predictions of the option `outOfFold`. |
| `sobolIndices(record, measure, options)` | The first-order and the total Sobol index of each dimension, for the model of a measure. The default N is 4096. |
| `saltelliIndices(rows)` | The first-order and the total Sobol index of each factor from the outputs of a Saltelli design. Each row is `{ a, b, ab }`. It uses the estimators of `sobolIndices` and needs no model. |
| `foldSkills(record, measure)`, `foldRule(skills, options)` | The held-out skill of each fold of a measure, and the verdict of the fold rule: `pass`, `fail` or `no read`. |
| `responseCells(record, vary, steps)` | The number of fitted places of a view, level axes included. It lets a caller bound the time of a view before the view starts. |
| `whenHolds(dimension, values)` | True when a place has the condition of a dimension. A dimension with no `when` is always present. |
| `sliceResponse(record, measure, options)`, `surfaceResponse(record, measure, options)` | A fitted curve over one dimension, or a fitted surface over two, with the matching measured points, the matching points with no value, a band and the distance to the nearest measurement. |

Each function throws a RangeError for an empty list, for a NaN and for a parameter out of its range. Thus a missing value cannot make a quiet NaN in a record.

### The limits of the shape of a sample

`modeCount` has two reads. A sample with 24 or fewer distinct values, and 4 or more copies of each value on average, gets a direct read. That read uses the counts of the values. A kernel estimate reads each other sample.

The count is the same for `x` and `-x`. Two humps join in the order of the depth of their valleys, not in the order of their positions. A test holds this on seeded random laws.

The direct read does not change with the size of the sample, so one discrete law gives one result. A test holds this table, with a gap of 100 between the groups.

| Groups of equal values | 10 values each | 50 values each | 200 values each | 1,000 values each |
| --- | --- | --- | --- | --- |
| 2 | 2 | 2 | 2 | 2 |
| 3 | 3 | 3 | 3 | 3 |
| 6 | 6 | 6 | 6 | 6 |
| 10 | 10 | 10 | 10 | 10 |
| 12 | 12 | 12 | 12 | 12 |
| 16 | 16 | 16 | 16 | 16 |
| 24 | 24 | 24 | 24 | 24 |
| 25 | 1 | 1 | 1 | 1 |

- Flat counts give one mode for each value. So a rounded uniform law with 24 or fewer steps gives one mode for each value, and two close values are two modes.
- Counts with one rise and one fall give one mode. This read needs 4 or more values. A normal law at a step of 2 SD has 3 values, so it gives 3.
- A value under 1 percent of the sample is out of this read.
- Under 1,000 values the noise of a sample can move the count of a rounded uniform law with 10 or more steps by 1.

The kernel joins more than approximately 24 evenly spaced clusters, because its grid has 96 points. A tight cluster also needs more than approximately `n ** 0.8 / 8` values in a sample of `n` values. A cluster with an SD over 5 percent of the gap to the next cluster can join it. Under these limits a test holds the count at 20 clusters. A step of rounding is no gap between clusters. So the width of the kernel stays over the median gap of the distinct values of a tight sample.

The default counts the modes that hold 10 percent of the mass. A caller who needs all modes passes a smaller `minShare`.

A small smooth sample can give a false extra mode. This table gives the share of 500 seeded samples of each law with a count of 1. A test holds it.

| Values | uniform | normal | exponential | log-normal | Pareto |
| --- | --- | --- | --- | --- | --- |
| 10 | 0.54 | 0.51 | 0.54 | 0.55 | 0.50 |
| 30 | 0.80 | 0.81 | 0.76 | 0.70 | 0.77 |
| 100 | 0.99 | 0.98 | 0.88 | 0.92 | 0.91 |
| 300 | 1.00 | 1.00 | 0.98 | 0.99 | 0.99 |
| 1,000 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |

A discrete law with one mode can also give a false count. This table gives the share of 1,000 seeded samples with a count that is not 1. A test holds it.

| Law | 100 values | 300 values | 1,000 values |
| --- | --- | --- | --- |
| Rounded normal, SD 4 | 0.003 | 0.001 | 0.001 |
| Poisson, mean 3 | 0.006 | 0.001 | 0.000 |
| Poisson, mean 10 | 0.001 | 0.000 | 0.000 |
| Binomial, 10 trials, p 0.5 | 0.008 | 0.009 | 0.001 |
| Binomial, 100 trials, p 0.5 | 0.001 | 0.000 | 0.000 |
| Poisson, mean 1 | 0.000 | 0.000 | 0.000 |
| Geometric, p 0.1 | 0.213 | 0.028 | 0.000 |

- Do not trust one count at 100 values. Use the table to find the risk.
- In the first five rows a false count is rare, and most of them are large. A bell passes the flat test, so each of its values counts as a mode.
- The kernel reads a geometric law with p 0.1 at these sizes. A false count from it is one extra mode.

`bestSmoothLaw` is not reliable under 300 values. The laws with a fitted end have a benefit at small sizes. This table gives the share of correct results for 500 seeded samples of each law. A test holds it.

| Values | uniform | normal | exponential | log-normal | Pareto |
| --- | --- | --- | --- | --- | --- |
| 10 | 0.96 | 0.01 | 0.45 | 0.02 | 0.69 |
| 30 | 1.00 | 0.30 | 0.90 | 0.25 | 0.87 |
| 100 | 1.00 | 0.68 | 0.99 | 0.71 | 0.99 |
| 300 | 1.00 | 0.85 | 1.00 | 0.99 | 1.00 |
| 1,000 | 1.00 | 0.97 | 1.00 | 1.00 | 1.00 |

The samples use a normal law with a mean of 100 and an SD of 10, where the normal and log-normal laws are close.

## The bytes of one import

The build has one file for each source file, and `package.json` states `"sideEffects": false`. So a bundler drops each file that a user does not import. The table gives the bytes of a bundle with one import, after esbuild with `minify`. The bundle holds the dependencies that it reads.

| Import | Build with one file | This build |
| --- | --- | --- |
| `median` | 755 | 332 |
| `quantile` | 1,323 | 900 |
| `holm` | 772 | 362 |
| `wilson` | 854 | 444 |

The difference is the values at the top of the other files, for example the frozen record `EMPTY_RUNNING`. A bundler cannot drop a value that comes from a call. The test `tree-shake.test.ts` holds a limit for each row. Thus a page that needs only `quantile` imports it from the main entry, and no small entry is necessary.

## Moves from the copies

The tests prove that these functions give the same numbers as the copies in the engines, to the bit:

| The copy | The function |
| --- | --- |
| `quantile` of highways, packing and layout-contract (`quantileOf`) | `quantile(values, p)` |
| `quantile` of lag and lag-hud, `percentile` of lag (with `p / 100`) | `quantile(values, p, "nearest-rank")` |
| `median` of coeval, lag, crawler and packing | `median(values)` |
| The upper median `sorted[Math.floor(n / 2)]` of highways | `quantile(values, 0.5, "higher")` |
| `bootstrapMedian` of packing | `bootstrapMedian(sortedValues, { runs, level, seed })`. Give the values sorted, because packing draws from the sorted list. |
| `bootstrapMedian` of highways | `bootstrap(values, (s) => quantile(s, 0.5), { runs, level, seed })` |
| `bootstrap` of layout-contract | `bootstrapClusters(rows, (r) => r.cluster, statistic, { runs, seed, ends: [0.025, 0.975] })` |
| `normalQuantile` of lag (Acklam, relative error below 1.2e-9) | `normalQuantile(p)`. The values change by 1.2e-9 or less, because the new function is more exact. A `p` out of 0 to 1 throws. |
| `signTestP` of packing | `signTest(better, worse)` |
| `signTestPower` of highways | `signTestPower(n, level)` |
| `wilson` of packing | `wilson(k, n, z)`. packing rounds the ends to 4 places at the call. |
| `spearman` of the highways backtest, `kendallTau` of highways | `spearman`, `kendallTau` |
| `medianInterval` of the harness and kind of systems | `medianInterval(sortedValues)`, with `low` and `high` |
| The binomial band of `targetConnections` and `negativeBinomial` of the cells of systems | `binomialInterval(n, p, cover)` and `negativeBinomialInterval(successes, p, cover)` |
| `foldSkills` of the highways space fits | `foldSkills(record, measure)` |
| The fold part of `fitCounts` of highways | `foldRule(skills).verdict === "pass"`. A skill that is not finite throws. The checks of the Sobol indices stay in highways. |
| `correlationRatio` and `saltelliIndices` of the joint bench of layout-contract | `correlationRatio(values, labels)` and `saltelliIndices(rows)`. No values, no rows and a value that is not finite throw. The last digit can differ. |
| `summarizingNumber` of collections (`count`, `sum`, `min`, `max`, `average`) | `addToRunning` in the accumulator, then `n`, `sum`, `min`, `max` and `runningMean`. The average was `sum / count`, so the bits stay. |
| `pathSetReliability` of collections | `setsReliability(paths, chances, ring)`. The value, the importance and the steps are equal, to the bit. The interval is in the error of the `Result`. |
| The recursion of `sendChance` in the availability entry of systems | `setsReliability(sets, chances, ring, { atLeast })`, with the causes and the copies as parts. The last digit can differ. |

A copy that gives NaN, 0 or `undefined` for an empty list must test the list at the call, because these functions throw.

A copy with no test for NaN sorts the list with `(a, b) => a - b`. A NaN then has no fixed place, so the result depends on the order of the list. Give `{ nan: "propagate" }` to keep a NaN in sight, or `{ nan: "omit" }` to leave it out.

`median(values)` gives the midpoint `(a + b) / 2` of the two middle values. `quantile(values, 0.5)` gives `a + 0.5 * (b - a)`. These two can differ in the last bit (at most 1 ulp). Use the function that the copy used.

## License

MIT
