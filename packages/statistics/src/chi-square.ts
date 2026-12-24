/**
 * The chi-square tests: a fit of counts to expected counts, a fit to the geometric law, and equal shares of groups.
 *
 * - The law of the statistic is the chi-square law of a large sample. An expected count of 5 or more keeps it accurate.
 * - `dispersionTest` reads the same Pearson sum with seeded draws, so it holds for small counts too.
 */
import { gammaTail } from "./gamma.ts";

/** The result of a chi-square test. */
export interface ChiSquare {
  /** The sum of (observed - expected)^2 / expected. */
  readonly statistic: number;
  /** The degrees of freedom. */
  readonly df: number;
  /** The chance of a statistic this large or larger when the law is true. A small value rejects the law. */
  readonly p: number;
}

function whole(name: string, what: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name}: ${what} is ${value}. It is a whole number of 0 or more.`);
}

/**
 * This function gives the upper tail of the chi-square law: the chance of a value of `statistic` or more with `df`
 * degrees of freedom. The chi-square law is the gamma law with the shape `df / 2` and the rate 1/2.
 *
 * @throws RangeError when `df` is not a whole number of 1 or more, or the statistic is negative or NaN
 */
export function chiSquareP(statistic: number, df: number): number {
  if (!Number.isSafeInteger(df) || df < 1) throw new RangeError(`chiSquareP: the degrees of freedom are ${df}. They are a whole number of 1 or more.`);
  if (!(statistic >= 0)) throw new RangeError(`chiSquareP: the statistic is ${statistic}. It is a number of 0 or more.`);
  return gammaTail(statistic, df / 2, 0.5);
}

/**
 * This function tests observed counts against expected counts (Pearson, 1900).
 *
 * @param observed - the count of each bin
 * @param expected - the expected count of each bin under the law, each more than 0
 * @param fitted - the count of parameters of the law that came from the same data. Each one removes a degree of freedom.
 * @throws RangeError when the lists have different lengths, a count is not correct, or the bins leave no degree of freedom
 */
export function chiSquareFit(observed: readonly number[], expected: readonly number[], fitted = 0): ChiSquare {
  if (observed.length !== expected.length) throw new RangeError(`chiSquareFit: there are ${observed.length} observed counts and ${expected.length} expected counts.`);
  whole("chiSquareFit", "the count of fitted parameters", fitted);
  const df = observed.length - 1 - fitted;
  if (df < 1) throw new RangeError(`chiSquareFit: ${observed.length} bins with ${fitted} fitted parameters leave no degree of freedom.`);
  let statistic = 0;
  for (const [i, count] of observed.entries()) {
    const mean = expected[i] as number;
    whole("chiSquareFit", `the observed count ${i}`, count);
    if (!(mean > 0 && Number.isFinite(mean))) throw new RangeError(`chiSquareFit: the expected count ${i} is ${mean}. It is a finite number of more than 0.`);
    statistic += (count - mean) ** 2 / mean;
  }
  return { statistic, df, p: chiSquareP(statistic, df) };
}

/** One bin of a fit: the values that it holds, its count, and its expected count. */
export interface FitBin {
  /** The value of the bin, for example `"2"`, or `"5+"` for the tail from 5. */
  readonly label: string;
  readonly observed: number;
  readonly expected: number;
}

/** The fit of counts of successes between failures to the geometric law. */
export interface GeometricFit extends ChiSquare {
  /** The chance of a failure at each try that the law uses. */
  readonly share: number;
  readonly bins: readonly FitBin[];
}

/** The options of `geometricFit`. */
export interface GeometricFitOptions {
  /** The chance of a failure at each try. The default is the estimate from the data, which removes a degree of freedom. */
  readonly share?: number;
  /** The smallest expected count of a bin. The default is 5. */
  readonly minExpected?: number;
}

/**
 * This function tests if counts of successes between two failures follow the geometric law, P(k) = f (1 - f)^k.
 * The law is true when each try fails with the same chance `f` and the tries are independent. A small `p` shows
 * that the chance changed in the period, or that the failures come in groups.
 *
 * The bins are the values 0, 1, 2 and so on, and one bin for the tail. The tail starts where a bin of one value
 * has an expected count below `minExpected`.
 *
 * @param runs - the count of successes before each failure, each a whole number of 0 or more
 * @throws RangeError when a run or an option is not correct, or the data is too small for 3 bins
 */
export function geometricFit(runs: readonly number[], options: GeometricFitOptions = {}): GeometricFit {
  const minExpected = options.minExpected ?? 5;
  if (!(minExpected > 0)) throw new RangeError(`geometricFit: the smallest expected count is ${minExpected}. It is more than 0.`);
  const n = runs.length;
  let total = 0;
  for (const [i, run] of runs.entries()) {
    whole("geometricFit", `the run ${i}`, run);
    total += run;
  }
  const share = options.share ?? n / (n + total);
  if (!(share > 0 && share < 1)) throw new RangeError(`geometricFit: the share is ${share}. It is more than 0 and less than 1. The data has ${n} runs.`);
  const tail = (from: number): number => n * (1 - share) ** from;
  let single = 0;
  while (tail(single) * share >= minExpected && tail(single + 1) >= minExpected) single += 1;
  if (single < 2) throw new RangeError(`geometricFit: ${n} runs with the share ${share.toFixed(3)} give fewer than 3 bins with an expected count of ${minExpected} or more.`);
  const observed = Array.from({ length: single + 1 }, () => 0);
  for (const run of runs) {
    const bin = Math.min(run, single);
    observed[bin] = (observed[bin] as number) + 1;
  }
  const expected = observed.map((_, bin) => (bin < single ? tail(bin) * share : tail(single)));
  const test = chiSquareFit(observed, expected, options.share === undefined ? 1 : 0);
  const bins = observed.map((count, bin) => ({ label: bin < single ? String(bin) : `${single}+`, observed: count, expected: expected[bin] as number }));
  return { ...test, share, bins };
}

/** A count of failures in a count of tries. */
export interface ShareCount {
  readonly failures: number;
  readonly tries: number;
}

/**
 * This function tests if groups have the same chance of a failure (the chi-square test of a table with 2 rows).
 * A small `p` shows that the chance is different in one group or more, for example in one period of the time.
 * A group with no tries does not count.
 *
 * @throws RangeError when a count is not correct, fewer than 2 groups have tries, or all the tries have the same result
 */
export function equalShares(groups: readonly ShareCount[]): ChiSquare {
  for (const [i, group] of groups.entries()) {
    whole("equalShares", `the count of tries of the group ${i}`, group.tries);
    whole("equalShares", `the count of failures of the group ${i}`, group.failures);
    if (group.failures > group.tries) throw new RangeError(`equalShares: the group ${i} has ${group.failures} failures in ${group.tries} tries.`);
  }
  const used = groups.filter((group) => group.tries > 0);
  const tries = used.reduce((sum, group) => sum + group.tries, 0);
  const failures = used.reduce((sum, group) => sum + group.failures, 0);
  if (used.length < 2) throw new RangeError(`equalShares: the test needs 2 groups or more with tries, not ${used.length}.`);
  if (failures === 0 || failures === tries) throw new RangeError("equalShares: all the tries have the same result, so the groups show no difference.");
  const share = failures / tries;
  let statistic = 0;
  for (const group of used) statistic += (group.failures - group.tries * share) ** 2 / (group.tries * share * (1 - share));
  const df = used.length - 1;
  return { statistic, df, p: chiSquareP(statistic, df) };
}
