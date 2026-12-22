/**
 * The descriptive statistics: the mean, the standard deviation, the median, the quantiles and a summary of a list.
 * Each function throws a RangeError for an empty list or for a value that is NaN. Thus a missing value cannot make a
 * quiet NaN in a record. Only `quantile` accepts a NaN, when its caller gives a policy for it.
 */

/** The definitions of a quantile that the engines use (Hyndman and Fan, 1996, and the names of NumPy). */
export type QuantileMethod =
  /** Type 7: a linear step between the two nearest ranks. The default of R and NumPy. */
  | "linear"
  /** Type 1: the smallest value with at least the share `p` of the values at or below it. */
  | "nearest-rank"
  /**
   * The higher of the two nearest ranks of type 7: `sorted[Math.ceil(p * (n - 1))]`. This is the method `"higher"` of
   * NumPy. The 0.5 quantile is the upper median `sorted[Math.floor(n / 2)]`. The rank `p * (n - 1)` is rounded to
   * `1e-9` before the ceiling. Thus a float error, for example `0.55 * 100 = 55.00000000000001`, does not move the rank up.
   * The rounding keeps the exact rank while `p * (n - 1) * 1e9` is below `2 ** 53`, so for `n` up to approximately 9 million.
   */
  | "higher";

/** The policies for the NaN values of a list, with the names of the `nan_policy` of SciPy. */
export type NanPolicy =
  /** A NaN throws a RangeError. The default. */
  | "raise"
  /** A NaN in the list gives the result NaN. */
  | "propagate"
  /** The function uses only the values that are not NaN. A list with no such value throws a RangeError. */
  | "omit";

/** The options of `quantile`. */
export interface QuantileOptions {
  /** This policy tells what a NaN in the list does. The default is `"raise"`. */
  readonly nan?: NanPolicy | undefined;
}

function checked(name: string, values: readonly number[]): void {
  if (values.length === 0) throw new RangeError(`${name}: the list is empty.`);
  for (const v of values) if (Number.isNaN(v)) throw new RangeError(`${name}: the list has a NaN.`);
}

function checkedShare(p: number): void {
  if (!(p >= 0 && p <= 1)) throw new RangeError(`quantile: p is from 0 to 1, not ${p}.`);
}

/** A new list with the values from the smallest to the largest. */
export function sorted(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

export function mean(values: readonly number[]): number {
  checked("mean", values);
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/**
 * This function gives the mean over time of a level from its readings, for example a gauge of memory. The level goes on a
 * straight line between two readings. Thus each reading has the weight of the time around it. Many readings in a short
 * time do not pull the mean. A missing reading does not move the mean of a steady level.
 *
 * - The times are in any unit, and no time is before the time in front of it.
 * - One reading gives its value. Readings that are all at one time give their plain mean.
 *
 * @param times - The time of each reading, in time order.
 * @param values - The value of each reading, in the same order.
 */
export function timeWeightedMean(times: readonly number[], values: readonly number[]): number {
  const n = values.length;
  if (n === 0) throw new RangeError("timeWeightedMean: the list is empty.");
  if (times.length !== n) throw new RangeError(`timeWeightedMean: the list has ${times.length} times and ${n} values. The two lengths must be equal.`);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(times[i]) || !Number.isFinite(values[i])) throw new RangeError(`timeWeightedMean: reading ${i} has a time or a value that is not finite.`);
    if (i > 0 && (times[i] as number) < (times[i - 1] as number)) throw new RangeError(`timeWeightedMean: the time of reading ${i} is before the time of reading ${i - 1}.`);
  }
  const span = (times[n - 1] as number) - (times[0] as number);
  if (span === 0) return mean(values);
  // The sum is of the differences from the first value. Thus equal values give exactly that value.
  const first = values[0] as number;
  let sum = 0;
  for (let i = 1; i < n; i++) {
    const step = (times[i] as number) - (times[i - 1] as number);
    sum += (step / span) * (((values[i - 1] as number) - first + ((values[i] as number) - first)) / 2);
  }
  return first + sum;
}

/** This function tells if each value is equal to the first value. An empty list gives true. */
export function allEqual(values: readonly number[]): boolean {
  return values.every((v) => v === values[0]);
}

/**
 * The sample standard deviation (the divisor is n - 1). It needs 2 values or more. Equal values give exactly 0. The
 * rounding of the mean gives a small number that is not 0 for some equal values, so the function examines them first.
 */
export function sd(values: readonly number[]): number {
  checked("sd", values);
  if (values.length < 2) throw new RangeError("sd: the list needs 2 values or more.");
  if (allEqual(values)) return 0;
  const m = mean(values);
  let sum = 0;
  for (const v of values) sum += (v - m) ** 2;
  return Math.sqrt(sum / (values.length - 1));
}

/**
 * The `p` quantile of a list that is already sorted. Use it when you take several quantiles of one list.
 * The linear method gives the same numbers as the copies in highways, packing and layout-contract. The
 * nearest-rank method gives the same numbers as the copies in lag, lag-hud and the backtest of highways. The
 * higher method gives the upper median of the copies in highways with `p = 0.5`.
 */
export function quantileSorted(sortedValues: readonly number[], p: number, method: QuantileMethod = "linear"): number {
  checked("quantile", sortedValues);
  checkedShare(p);
  const n = sortedValues.length;
  if (method === "nearest-rank") return sortedValues[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))] as number;
  // The rank on a grid of 1e-9, so that a float error above a whole rank does not give the next rank.
  if (method === "higher") return sortedValues[Math.ceil(Math.round(p * (n - 1) * 1e9) / 1e9)] as number;
  const at = (n - 1) * p;
  const low = Math.floor(at);
  const part = at - low;
  const a = sortedValues[low] as number;
  if (part === 0) return a;
  const b = sortedValues[low + 1] as number;
  if (a === b) return a;
  return a + part * (b - a);
}

/**
 * The `p` quantile of a list. A NaN in the list throws a RangeError, or the option `nan` gives its policy. An empty
 * list and a `p` outside 0 to 1 throw with each policy.
 */
export function quantile(values: readonly number[], p: number, method: QuantileMethod = "linear", options: QuantileOptions = {}): number {
  const { nan = "raise" } = options;
  const numbers = nan === "raise" ? values : values.filter((v) => !Number.isNaN(v));
  const missing = values.length - numbers.length;
  if (nan === "propagate" && missing > 0) {
    checkedShare(p);
    return Number.NaN;
  }
  if (missing > 0 && numbers.length === 0) throw new RangeError("quantile: each value of the list is NaN.");
  checked("quantile", numbers);
  return quantileSorted(sorted(numbers), p, method);
}

/**
 * The median: the middle value, or the midpoint `(a + b) / 2` of the two middle values. The midpoint is correctly
 * rounded. `quantile(values, 0.5)` computes `a + 0.5 * (b - a)`, which can differ from it in the last bit.
 */
export function median(values: readonly number[]): number {
  checked("median", values);
  const s = sorted(values);
  const middle = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[middle] as number) : ((s[middle - 1] as number) + (s[middle] as number)) / 2;
}

/** The summary of a list. The quartiles use the linear method. */
export interface Summary {
  /** The number of values. */
  readonly n: number;
  /** The mean of the values. */
  readonly mean: number;
  /** The sample standard deviation, or NaN for one value. */
  readonly sd: number;
  /** The smallest value. */
  readonly min: number;
  /** The 0.25 quantile. */
  readonly q1: number;
  /** The median: the 0.5 quantile. */
  readonly median: number;
  /** The 0.75 quantile. */
  readonly q3: number;
  /** The largest value. */
  readonly max: number;
  /** The interquartile range: q3 - q1. */
  readonly iqr: number;
}

export function summarize(values: readonly number[]): Summary {
  checked("summarize", values);
  const s = sorted(values);
  const q1 = quantileSorted(s, 0.25);
  const q3 = quantileSorted(s, 0.75);
  return {
    n: s.length,
    // The mean and sd of the list in its own order, so that they are equal to mean(values) and sd(values).
    mean: mean(values),
    sd: s.length < 2 ? Number.NaN : sd(values),
    min: s[0] as number,
    q1,
    median: median(s),
    q3,
    max: s[s.length - 1] as number,
    iqr: q3 - q1,
  };
}

/** The quantile summary of a list: the extremes, the quartiles and the 0.9 quantile. */
export interface QuantileSummary {
  /** The smallest value. */
  readonly min: number;
  /** The 0.25 quantile. */
  readonly p25: number;
  /** The 0.5 quantile. */
  readonly median: number;
  /** The 0.75 quantile. */
  readonly p75: number;
  /** The 0.9 quantile. */
  readonly p90: number;
  /** The largest value. */
  readonly max: number;
}

/**
 * This function gives the quantile summary of a list: min, p25, median, p75, p90 and max. The default method is the nearest
 * rank, so each number is a value of the list, and a count stays a whole number. With this method the median of a list of an even
 * length is the lower of the two middle values. Use `method: "linear"` for the numbers of `summarize`. The function throws
 * a RangeError for an empty list.
 */
export function quantileSummary(values: readonly number[], method: QuantileMethod = "nearest-rank"): QuantileSummary {
  checked("quantileSummary", values);
  const s = sorted(values);
  const at = (p: number): number => quantileSorted(s, p, method);
  return { min: s[0] as number, p25: at(0.25), median: at(0.5), p75: at(0.75), p90: at(0.9), max: s[s.length - 1] as number };
}
