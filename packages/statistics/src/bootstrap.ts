/**
 * The percentile bootstrap. Each run draws n items with replacement (`below(n)` of rigor-generators, which is
 * `floor(next() * n)`), and computes the statistic of the sample. The interval is two quantiles of the statistics.
 * With the same seed, the draws are equal to the draws of the copies in highways, packing and layout-contract.
 * `bootstrapTwo` draws two independent samples in each run: first the items of `a`, then the items of `b`.
 * `bootstrapLeastSquares` draws whole rows, and gives one interval for each coefficient from the same draws.
 * `bootstrapLeastSquaresReplicates` gives the coefficients of each of these runs.
 *
 * `sampleTotalInterval` gives the interval of a population total from a sample without replacement.
 */
import { type Random, random } from "@mark1russell7/rigor-generators";
import { type QuantileMethod, median, quantileSorted, sorted } from "./describe.ts";
import { normalCdf, normalQuantile } from "./probability.ts";
import { type LeastSquaresOptions, checkedShape, fitRows } from "./regression.ts";

export interface BootstrapOptions {
  /** The number of samples. The default is 10 000. */
  readonly runs?: number;
  /** The level of the interval. The default is 0.95. */
  readonly level?: number;
  /** The seed of the draws. The default is 1. */
  readonly seed?: number | string;
  /** The quantile method of the two ends of the interval. The default is linear. */
  readonly method?: QuantileMethod;
  /**
   * The quantiles of the two ends, in place of `level`, for example [0.025, 0.975] or an interval with one side.
   * The default is from the level: (1 - level) / 2 and 1 - (1 - level) / 2. In floating point, (1 - 0.95) / 2 is
   * not 0.025, so a copy that writes 0.025 needs this option to give the same numbers.
   */
  readonly ends?: readonly [number, number];
  /**
   * The value of a claim to test, for example 0 for "no difference". With this option, the interval also gives `pAbove`
   * and `pBelow` from the same draws, so the ends do not change. The default is no value and no p.
   */
  readonly against?: number;
  /**
   * The bias correction of Efron (1981). The default is false: the percentile interval. Since 0.2.41.
   *
   * - With true, the share `p` of the finite runs below the estimate gives `z0 = normalQuantile(p)`. A run equal to the estimate counts as one half.
   * - Each end `a` of the interval becomes the quantile `normalCdf(2 * z0 + normalQuantile(a))` of the runs. When `p` is 0.5, the ends do not change.
   * - The share is kept in the range `1 / (2n)` to `1 - 1 / (2n)` for `n` finite runs. Thus `z0` is finite.
   * - Use it for a statistic whose runs are biased from the estimate. An example is the kink of the maximum of two equal chances.
   *   In the tests of `survivalBootstrap`, the maximum of two equal chances is in 277 of 300 intervals with it, and in 266 without it.
   * - The interval keeps `level`, the level that you ask for. The option `against` does not change.
   * - If the estimate is not finite, the option does nothing.
   */
  readonly biasCorrected?: boolean;
  /**
   * The factor that moves each run toward the estimate before the interval and the p are read. The default is 1: no change. Since 0.2.46.
   *
   * - Each finite run `v` becomes `estimate + shrink * (v - estimate)`. The order of the runs does not change, so the bias correction and the
   *   counts of `against` read the same runs. The ends and the two p come from the moved runs.
   * - A value below 1 narrows the interval, and a value above 1 widens it. The value is a finite number above 0.
   * - Use it when the measured coverage of the interval is not the level.
   * - For a median of 12 values, the spread of the bootstrap runs is 5 % (normal law) to 11 % (log-normal law) above the spread of the sample median.
   * - The percentile interval of the difference of two such medians holds the true value in 0.96 to 0.97 of the samples at the level 0.95.
   *   `medianDifferenceShrink` is the factor that corrects it.
   * - If the estimate is not finite, the option does nothing.
   */
  readonly shrink?: number;
}

/**
 * The factor `shrink` that gives the percentile interval of the difference of two medians its level. Since 0.2.46.
 *
 * Take two samples of 12 values from one normal law. The interval of `bootstrapTwo` at the level 0.95 holds the true difference of 0
 * in 0.9645 of 24 000 samples (1000 runs each). With the factor 0.93, it holds the value in 0.951.
 * At 6 values, the shares are 0.960 and 0.950. At 25 values, they are 0.970 and 0.956.
 * A factor near 0.92 gives 0.95 at 12 values. A t law of 3 degrees of freedom and a log-normal law also need 0.92 to 0.93.
 * So 0.93 is the measured middle. The factor comes from simulated samples, not from a theory.
 * A law with a different shape, or a much larger sample, can need another value.
 */
export const medianDifferenceShrink = 0.93;

/** The two bootstrap p of the option `against`. The smallest p is 1 / (finite + 1), so a family correction needs enough runs. */
export interface SideP {
  /** The value of the option `against`. */
  readonly against: number;
  /** The p of the claim "the statistic is above `against`": (1 + the finite runs at or below `against`) / (finite + 1). */
  readonly pAbove: number;
  /** The p of the claim "the statistic is below `against`": (1 + the finite runs at or above `against`) / (finite + 1). */
  readonly pBelow: number;
}

export interface Interval extends Partial<SideP> {
  /** The statistic of all the data. */
  readonly estimate: number;
  /** The low end of the interval. */
  readonly low: number;
  /** The high end of the interval. */
  readonly high: number;
  /** The two-sided level of the interval, for example 0.95. */
  readonly level: number;
  /** The number of bootstrap runs. */
  readonly runs: number;
  /** The number of runs whose statistic is a finite number. Only these runs make the interval. */
  readonly finite: number;
  /** The seed as a 32-bit number. */
  readonly seed: number;
}

/**
 * A percentile bootstrap interval of `statistic` over `data`. A run whose statistic is not finite (NaN or an
 * infinity) does not count. When no run is finite, low and high are equal to the estimate.
 */
export function bootstrap<T>(data: readonly T[], statistic: (sample: readonly T[]) => number, options: BootstrapOptions = {}): Interval {
  if (data.length === 0) throw new RangeError("bootstrap: the data is empty.");
  const n = data.length;
  const sample = new Array<T>(n);
  return percentile(
    "bootstrap",
    options,
    (r) => {
      for (let i = 0; i < n; i++) sample[i] = data[r.below(n)] as T;
      return statistic(sample);
    },
    () => statistic(data),
  );
}

/**
 * A percentile bootstrap interval of `statistic` over two independent samples `a` and `b`. Use it when the two
 * samples are not paired, for example two arms of a benchmark. Each run draws `a.length` items of `a` with
 * replacement, and then `b.length` items of `b` with replacement. All the draws come from one stream of
 * `random(seed)`. The statistic reads the two drawn samples. The estimate is the statistic of all of `a` and `b`. A
 * run whose statistic is not finite does not count. When no run is finite, low and high are equal to the estimate.
 */
export function bootstrapTwo<A, B>(
  a: readonly A[],
  b: readonly B[],
  statistic: (a: readonly A[], b: readonly B[]) => number,
  options: BootstrapOptions = {},
): Interval {
  if (a.length === 0) throw new RangeError("bootstrapTwo: the first sample is empty.");
  if (b.length === 0) throw new RangeError("bootstrapTwo: the second sample is empty.");
  const na = a.length;
  const nb = b.length;
  const sampleA = new Array<A>(na);
  const sampleB = new Array<B>(nb);
  return percentile(
    "bootstrapTwo",
    options,
    (r) => {
      for (let i = 0; i < na; i++) sampleA[i] = a[r.below(na)] as A;
      for (let i = 0; i < nb; i++) sampleB[i] = b[r.below(nb)] as B;
      return statistic(sampleA, sampleB);
    },
    () => statistic(a, b),
  );
}

/**
 * A bootstrap interval of the ratio `median(numerator) / median(denominator)` of two independent samples. The
 * interval is the uncertainty of the ratio of the two medians. It is not the spread of the samples. A run whose
 * denominator median is 0 is not finite, so it does not count.
 */
export function bootstrapMedianRatio(numerator: readonly number[], denominator: readonly number[], options: BootstrapOptions = {}): Interval {
  return bootstrapTwo(numerator, denominator, (a, b) => median(a) / median(b), options);
}

/**
 * A percentile bootstrap interval of each coefficient of the least-squares fit of `y` on the rows of `x`. Each run
 * draws `n` row indexes with replacement, and fits the drawn rows and their `y` values. All the intervals come from
 * the same draws. The estimate of each interval is the coefficient of the fit of all the data. A run with a singular
 * design gives NaN coefficients, so it does not count. The shape errors are the errors of `leastSquares`.
 */
export function bootstrapLeastSquares(
  x: readonly (readonly number[])[],
  y: readonly number[],
  options: BootstrapOptions & LeastSquaresOptions = {},
): Interval[] {
  const intercept = options.intercept ?? true;
  const k = checkedShape("bootstrapLeastSquares", x, y, intercept);
  return percentiles("bootstrapLeastSquares", options, k, rowDraws(x, y, intercept, k), () => fitRows(x, y, intercept, k).coefficients);
}

/** The coefficients of each run of a bootstrap of a least-squares fit. */
export interface LeastSquaresReplicates {
  /** The coefficients of the fit of all the rows. */
  readonly estimate: number[];
  /** The coefficients of each run with a design of full rank, in the order of the runs. */
  readonly replicates: number[][];
  /** The number of runs, with the runs that do not count. */
  readonly runs: number;
  /** The seed of the draws, as a number. */
  readonly seed: number;
}

/**
 * The coefficients of each run of `bootstrapLeastSquares`, with the same draws for the same seed. Thus the
 * percentiles of column `j` of the replicates are the ends of interval `j`. A row of the replicates keeps the
 * correlation of the coefficients. Thus a caller can give the doubt of each value that the coefficients calculate
 * together. A run with a singular design gives NaN coefficients, so it is not a replicate.
 */
export function bootstrapLeastSquaresReplicates(
  x: readonly (readonly number[])[],
  y: readonly number[],
  options: Pick<BootstrapOptions, "runs" | "seed"> & LeastSquaresOptions = {},
): LeastSquaresReplicates {
  const name = "bootstrapLeastSquaresReplicates";
  const intercept = options.intercept ?? true;
  const k = checkedShape(name, x, y, intercept);
  const { runs } = settings(name, options);
  const r = random(options.seed ?? 1);
  const draw = rowDraws(x, y, intercept, k);
  const replicates: number[][] = [];
  for (let i = 0; i < runs; i++) {
    const coefficients = draw(r);
    if (coefficients.every(Number.isFinite)) replicates.push(coefficients);
  }
  return { estimate: fitRows(x, y, intercept, k).coefficients, replicates, runs, seed: r.seed };
}

/**
 * This function gives one run of a bootstrap of a least-squares fit. The run draws `n` row indexes with
 * replacement, and fits the drawn rows and their `y` values. The caller examined the shape with `checkedShape`.
 */
function rowDraws(x: readonly (readonly number[])[], y: readonly number[], intercept: boolean, k: number): (r: Random) => number[] {
  const n = x.length;
  const sampleX = new Array<readonly number[]>(n);
  const sampleY = new Array<number>(n);
  return (r) => {
    for (let i = 0; i < n; i++) {
      const row = r.below(n);
      sampleX[i] = x[row] as readonly number[];
      sampleY[i] = y[row] as number;
    }
    return fitRows(sampleX, sampleY, intercept, k).coefficients;
  };
}

/** The checked options of a bootstrap. The index does not export it. `separable.ts` uses it. */
export interface Settings {
  readonly runs: number;
  readonly lowEnd: number;
  readonly highEnd: number;
  readonly level: number;
  readonly method: QuantileMethod;
  readonly against: number | undefined;
  readonly biasCorrected: boolean;
  /** The factor of the option `shrink`. A copy of `Settings` that has no such field means 1. */
  readonly shrink?: number;
}

/**
 * This function examines the options of a bootstrap, and gives the defaults. It throws a RangeError for each fault.
 * The index does not export it. `separable.ts` uses it.
 */
export function settings(name: string, options: BootstrapOptions): Settings {
  const runs = options.runs ?? 10_000;
  if (!Number.isSafeInteger(runs) || runs < 1) throw new RangeError(`${name}: runs is a whole number of 1 or more, not ${runs}.`);
  const tail = (1 - (options.level ?? 0.95)) / 2;
  const [lowEnd, highEnd] = options.ends ?? [tail, 1 - tail];
  if (!(lowEnd >= 0 && lowEnd < highEnd && highEnd <= 1)) throw new RangeError(`${name}: the ends are 0 <= low < high <= 1, not ${lowEnd} and ${highEnd}.`);
  const level = options.ends ? highEnd - lowEnd : (options.level ?? 0.95);
  if (!(level > 0 && level < 1)) throw new RangeError(`${name}: level is more than 0 and less than 1, not ${level}.`);
  const against = options.against;
  if (against !== undefined && !Number.isFinite(against)) throw new RangeError(`${name}: against is a finite number, not ${against}.`);
  const shrink = options.shrink ?? 1;
  if (!(shrink > 0 && Number.isFinite(shrink))) throw new RangeError(`${name}: shrink is a finite number above 0, not ${shrink}.`);
  return { runs, lowEnd, highEnd, level, method: options.method ?? "linear", against, biasCorrected: options.biasCorrected ?? false, shrink };
}

/** This function gives the two p of the option `against`, or nothing without the option. With no finite run, each p is 1. */
function sides(values: readonly number[], against: number | undefined): SideP | Record<string, never> {
  if (against === undefined) return {};
  let atOrBelow = 0;
  let atOrAbove = 0;
  for (const v of values) {
    if (v <= against) atOrBelow++;
    if (v >= against) atOrAbove++;
  }
  const n = values.length + 1;
  return { against, pAbove: (1 + atOrBelow) / n, pBelow: (1 + atOrAbove) / n };
}

/**
 * The ends of the bias-corrected percentile interval (Efron, 1981) for the sorted finite runs `v` (refer to `biasCorrected`).
 * A run equal to the estimate counts as one half below it. The share is kept from `1 / (2n)` to `1 - 1 / (2n)`.
 */
function correctedEnds(v: readonly number[], estimate: number, s: Settings): [number, number] {
  let below = 0;
  let ties = 0;
  for (const x of v) {
    if (x < estimate) below++;
    else if (x === estimate) ties++;
  }
  const n = v.length;
  const share = Math.min(1 - 1 / (2 * n), Math.max(1 / (2 * n), (below + ties / 2) / n));
  const z0 = normalQuantile(share);
  const move = (end: number): number => normalCdf(2 * z0 + normalQuantile(end));
  return [move(s.lowEnd), move(s.highEnd)];
}

/**
 * The interval of the finite statistics of the runs. When no run is finite, low and high are equal to the estimate.
 * The index does not export it. `separable.ts` uses it.
 */
export function ends(runsOf: number[], estimate: number, s: Settings, seed: number): Interval {
  const { runs, level } = s;
  const shrink = s.shrink ?? 1;
  const values = shrink === 1 || !Number.isFinite(estimate) ? runsOf : runsOf.map((x) => estimate + shrink * (x - estimate));
  const p = sides(values, s.against);
  if (values.length === 0) return { estimate, low: estimate, high: estimate, level, runs, finite: 0, seed, ...p };
  const v = sorted(values);
  const [lowEnd, highEnd] = s.biasCorrected && Number.isFinite(estimate) ? correctedEnds(v, estimate, s) : [s.lowEnd, s.highEnd];
  return { estimate, low: quantileSorted(v, lowEnd, s.method), high: quantileSorted(v, highEnd, s.method), level, runs, finite: v.length, seed, ...p };
}

/**
 * The shared part of each percentile bootstrap. It examines the options, and starts one stream of `random(seed)`.
 * Each run gives the stream to `run`, which draws the samples and returns their statistic. Then `all` gives the
 * estimate. The order of the draws is the order in `run`.
 */
export function percentile(name: string, options: BootstrapOptions, run: (r: Random) => number, all: () => number): Interval {
  const s = settings(name, options);
  const r = random(options.seed ?? 1);
  const values: number[] = [];
  for (let i = 0; i < s.runs; i++) {
    const v = run(r);
    if (Number.isFinite(v)) values.push(v);
  }
  return ends(values, all(), s, r.seed);
}

/**
 * The percentile bootstrap of `k` statistics from the same draws. Each run gives `k` statistics. Each statistic
 * has its own count of finite runs.
 */
export function percentiles(name: string, options: BootstrapOptions, k: number, run: (r: Random) => readonly number[], all: () => readonly number[]): Interval[] {
  const s = settings(name, options);
  const r = random(options.seed ?? 1);
  const values = Array.from({ length: k }, (): number[] => []);
  for (let i = 0; i < s.runs; i++) {
    const v = run(r);
    for (let j = 0; j < k; j++) if (Number.isFinite(v[j])) (values[j] as number[]).push(v[j] as number);
  }
  const estimate = all();
  return values.map((list, j) => ends(list, estimate[j] as number, s, r.seed));
}

/** A bootstrap interval of the median. */
/** One term of `minimumInterval`: the interval of a statistic, and its high end at a wider quantile. Since 0.2.42. */
export interface MinimumTerm {
  /** The low end of the interval of the term, at the quantile (1 - level) / 2. */
  readonly low: number;
  /** The high end of the interval of the term, at the quantile 1 - (1 - level) / 2. */
  readonly high: number;
  /**
   * The high end at the quantile 1 - (1 - level) / (2 k) for k terms, for example 1 - 0.05 / 4 for two terms at the level 0.95.
   * Give the same seed and the option `ends`, so the draws are the draws of `low` and `high`. A constant term gives its value three times.
   */
  readonly wideHigh: number;
}

/**
 * The interval of the minimum of some statistics, from the intervals of the statistics. Since 0.2.42.
 *
 * - A percentile interval of a minimum does not keep its level where two terms tie. It is too low there,
 *   because the minimum of the drawn terms is below the minimum of the true terms.
 *   An example is the chance `min(1, sum)` near the cap of 1, or the smaller of two equal means.
 * - The low end is the minimum of the low ends. It is above the true minimum only when the low end of the smallest true term is above that term.
 * - When the high end of one term is below the low end of each other term, that term is the minimum. Its high end is the high end.
 * - Else the terms can tie, and the high end misses when the high end of one of them misses. Then the high end is the minimum
 *   of the high ends `wideHigh`. With k terms, the k misses together have a chance of at most (1 - level) / 2 (Bonferroni).
 * - For a maximum, give the terms with the other sign and change the sign of the ends.
 * - In the test of this function, two means tie. The interval holds the true minimum in 195 of 200 samples. The percentile interval holds it in 176.
 *
 * @param terms - The interval of each term, with its wide high end
 * @returns The low and the high end of the interval of the minimum
 * @throws RangeError for no term or an end that is not finite. It also throws when low, high and wideHigh of a term are not in order
 */
export function minimumInterval(terms: readonly MinimumTerm[]): {
  /** The low end of the interval of the minimum. */
  readonly low: number;
  /** The high end of the interval of the minimum. */
  readonly high: number;
} {
  if (terms.length === 0) throw new RangeError("minimumInterval: there is no term.");
  for (const term of terms) {
    if (![term.low, term.high, term.wideHigh].every(Number.isFinite)) throw new RangeError("minimumInterval: an end is not finite.");
    if (term.low > term.high || term.high > term.wideHigh) throw new RangeError("minimumInterval: a term must have low <= high <= wideHigh.");
  }
  const low = Math.min(...terms.map((term) => term.low));
  const alone = terms.find((term, index) => terms.every((other, at) => at === index || term.high < other.low));
  const high = alone?.high ?? Math.min(...terms.map((term) => term.wideHigh));
  return { low, high };
}

export function bootstrapMedian(values: readonly number[], options: BootstrapOptions = {}): Interval {
  return bootstrap(values, median, options);
}

/**
 * A bootstrap interval of the difference `median(a) - median(b)` of two independent samples. Since 0.2.46.
 * It is `bootstrapTwo` with the option `shrink` at `medianDifferenceShrink`, so its coverage is near the level. Your own `shrink` replaces
 * that factor, and `shrink: 1` gives the plain percentile interval. The draws are the draws of `bootstrapTwo` with the same seed.
 */
export function bootstrapMedianDifference(a: readonly number[], b: readonly number[], options: BootstrapOptions = {}): Interval {
  return bootstrapTwo(a, b, (x, y) => median(x) - median(y), { ...options, shrink: options.shrink ?? medianDifferenceShrink });
}

/**
 * A cluster bootstrap: each run draws whole clusters with replacement, and the statistic reads the rows of the drawn
 * clusters. Use it when the rows of one cluster (one board, one seed, one site) are not independent. The clusters
 * are in the order of their first row.
 */
export function bootstrapClusters<T>(
  rows: readonly T[],
  cluster: (row: T) => string,
  statistic: (rows: readonly T[]) => number,
  options: BootstrapOptions = {},
): Interval {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = cluster(row);
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  const clusters = [...groups.values()];
  const result = bootstrap(clusters, (drawn) => statistic(drawn.flat()), options);
  // The estimate of all the rows in their own order, not in the order of the clusters.
  const estimate = statistic(rows);
  return result.finite === 0 ? { ...result, estimate, low: estimate, high: estimate } : { ...result, estimate };
}

/**
 * A stratified bootstrap: each run draws, inside each stratum, as many items as the stratum has, with replacement.
 * So each sample keeps the size of each stratum. Use it when the strata are fixed by the design, for example the
 * families of the inputs of a benchmark. The draws of one run go through the strata in the order of the list. With one
 * stratum, the draws are equal to the draws of `bootstrap` with the same seed. The estimate is the statistic of all
 * the strata. A run whose statistic is not finite does not count.
 */
export function bootstrapStrata<T>(
  strata: readonly (readonly T[])[],
  statistic: (samples: readonly (readonly T[])[]) => number,
  options: BootstrapOptions = {},
): Interval {
  if (strata.length === 0) throw new RangeError("bootstrapStrata: there is no stratum.");
  for (const [i, stratum] of strata.entries()) if (stratum.length === 0) throw new RangeError(`bootstrapStrata: the stratum ${i} is empty.`);
  const samples = strata.map((stratum) => new Array<T>(stratum.length));
  return percentile(
    "bootstrapStrata",
    options,
    (r) => {
      for (const [k, stratum] of strata.entries()) {
        const sample = samples[k] as T[];
        const n = stratum.length;
        for (let i = 0; i < n; i++) sample[i] = stratum[r.below(n)] as T;
      }
      return statistic(samples);
    },
    () => statistic(strata),
  );
}

export interface SampleTotalOptions extends BootstrapOptions {
  /** The number of items in the whole population, `n`. It is a whole number, and it is not less than the sample. */
  readonly population: number;
  /** The factor from the sum of the sample to the total of the population. The default is `population / values.length`. */
  readonly scale?: number;
}

/**
 * A bootstrap interval of the total of a population from a uniform sample of `m` of its `n` items, drawn without
 * replacement. The estimate is `scale * sum(values)`. Each run draws `m` values with replacement, as `bootstrap`
 * does. The deviation of each run from the sum of the sample gets the factor `scale * sqrt(1 - m / n)`, the finite
 * population correction. When `m` is `n`, the interval is the estimate.
 *
 * The sample has 2 values or more, and each value is finite. With the same seed, the result is equal to the
 * `bootstrap` of the same statistic, to the bit.
 *
 * The interval is narrow for a small sample. The draws give the variance of the sample with the divisor `m`, not
 * `m - 1`, so the width gets the factor `sqrt((m - 1) / m)`. The skew of the values adds to the miss. In the tests,
 * 400 samples of `m = 8` of `n = 40` hold the total 346 times (Wilson 0.828 to 0.895). At `m = 100` of `n = 200`,
 * the coverage agrees with 95%. For a total over the pairs of the items, use `uStatisticInterval`.
 */
export function sampleTotalInterval(values: readonly number[], options: SampleTotalOptions): Interval {
  const name = "sampleTotalInterval";
  const m = values.length;
  const n = options.population;
  if (m < 2) throw new RangeError(`${name}: the sample has 2 values or more, not ${m}.`);
  if (!Number.isSafeInteger(n) || n < m) throw new RangeError(`${name}: population is a whole number of ${m} (the sample) or more, not ${n}.`);
  for (const v of values) if (!Number.isFinite(v)) throw new RangeError(`${name}: each value is a finite number, not ${v}.`);
  const scale = options.scale ?? n / m;
  if (!(Number.isFinite(scale) && scale > 0)) throw new RangeError(`${name}: scale is a finite number more than 0, not ${scale}.`);
  const all = sum(values);
  const estimate = scale * all;
  const spread = Math.sqrt(1 - m / n) * scale;
  return bootstrap(values, (drawn) => estimate + spread * (sum(drawn) - all), options);
}

/** The sum of the values from the first to the last, as `values.reduce((s, t) => s + t, 0)`. */
function sum(values: readonly number[]): number {
  let s = 0;
  for (const v of values) s += v;
  return s;
}
