/**
 * The log-normal law: its fit to positive values, its distribution function and its quantiles. The file also has the
 * Kolmogorov-Smirnov distance of a list from a law, and the critical values of that distance from Stephens (1974).
 */
import { normalCdf, normalQuantile } from "@mark1russell7/rigor-generators";
import { mean, sd } from "./describe.ts";

/** A log-normal law: the logs of its values have the mean `meanLog` and the SD `sdLog`. `n` is the count of the fit. */
export interface LogNormalLaw {
  /** The mean of the logs of the values. */
  readonly meanLog: number;
  /** The standard deviation of the logs of the values. */
  readonly sdLog: number;
  /** The number of values of the fit. */
  readonly n: number;
}

/**
 * This function fits a log-normal law to the values: the mean and the sample SD of their logs (the divisor is n - 1).
 * The function throws a RangeError for fewer than 2 values or for a value that is not positive and finite. It also
 * throws for equal values, because they give no spread.
 */
export function fitLogNormal(values: readonly number[]): LogNormalLaw {
  if (values.length < 2) throw new RangeError("fitLogNormal: the list needs 2 values or more.");
  for (const v of values) if (!(v > 0 && Number.isFinite(v))) throw new RangeError("fitLogNormal: each value must be positive and finite.");
  const logs = values.map((v) => Math.log(v));
  const sdLog = sd(logs);
  if (sdLog === 0) throw new RangeError("fitLogNormal: the values are equal, so the law has no spread.");
  return { meanLog: mean(logs), sdLog, n: values.length };
}

/** This function checks the numbers of a law, and throws a RangeError for a bad law. */
function checkLaw(name: string, law: LogNormalLaw): void {
  if (!Number.isFinite(law.meanLog) || !(law.sdLog > 0 && Number.isFinite(law.sdLog))) {
    throw new RangeError(`${name}: the law needs a finite meanLog and a positive, finite sdLog.`);
  }
}

/** This function gives the share of the law at or below `x`. A value of 0 or less gives 0. */
export function logNormalCdf(law: LogNormalLaw, x: number): number {
  checkLaw("logNormalCdf", law);
  if (Number.isNaN(x)) throw new RangeError("logNormalCdf: x is not a number.");
  if (x <= 0) return 0;
  if (x === Infinity) return 1;
  return normalCdf((Math.log(x) - law.meanLog) / law.sdLog);
}

/** This function gives the `p` quantile of the law. It throws a RangeError for a `p` outside the open range (0, 1). */
export function logNormalQuantile(law: LogNormalLaw, p: number): number {
  checkLaw("logNormalQuantile", law);
  if (!(p > 0 && p < 1)) throw new RangeError("logNormalQuantile: p must be in the open range (0, 1).");
  return Math.exp(law.meanLog + law.sdLog * normalQuantile(p));
}

/**
 * This function gives the Kolmogorov-Smirnov distance D of the values from a law. D is the largest gap between two
 * shares at one point. One share is of the values at or below the point. The other is `cdf` of the law. D is from 0
 * to 1.
 * The function throws a RangeError for an empty list or for a value that is not a number. It also throws for a `cdf`
 * result outside the range from 0 to 1.
 */
export function ksDistance(values: readonly number[], cdf: (x: number) => number): number {
  if (values.length === 0) throw new RangeError("ksDistance: the list is empty.");
  for (const v of values) if (Number.isNaN(v)) throw new RangeError("ksDistance: each value must be a number.");
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  let distance = 0;
  for (let i = 0; i < n; i++) {
    const f = cdf(sorted[i]!);
    if (!(f >= 0 && f <= 1)) throw new RangeError("ksDistance: the cdf must give a share from 0 to 1.");
    distance = Math.max(distance, (i + 1) / n - f, f - i / n);
  }
  return distance;
}

/** The levels of `ksCritical`: the upper-tail significance levels of the tables of Stephens (1974). */
export type KsLevel = 0.15 | 0.1 | 0.05 | 0.025 | 0.01;

/** The critical values of the scaled D of Stephens (1974), Table 1A, for a law with known parameters (case 0). */
const KNOWN: Readonly<Record<KsLevel, number>> = { 0.15: 1.138, 0.1: 1.224, 0.05: 1.358, 0.025: 1.48, 0.01: 1.628 };

/**
 * The critical values of the scaled D of Stephens (1974), Table 1A, for case 3 (the Lilliefors test). In case 3, the
 * mean and the SD of the normal law come from the same values. The values also apply to the logs of a log-normal fit.
 */
const FITTED: Readonly<Record<KsLevel, number>> = { 0.15: 0.775, 0.1: 0.819, 0.05: 0.895, 0.025: 0.955, 0.01: 1.035 };

/** The options of `ksCritical`. */
export interface KsCriticalOptions {
  /**
   * True when the mean and the SD of the law come from the same values as the distance. For a log-normal law, they are
   * the mean and the SD of the logs. The default is false: the law is known before the values.
   */
  readonly fitted?: boolean;
}

/**
 * This function gives the critical value of the Kolmogorov-Smirnov distance D of `n` values at the significance level
 * `level`. It uses the scaled forms of Stephens (1974). A distance above this value refuses the law at that level.
 * The form for a fitted law holds only for a normal or a log-normal fit, not for other laws. The function throws a
 * RangeError for an `n` that is not a whole number of 1 or more. It also throws for a level that is not in the table.
 */
export function ksCritical(n: number, level: KsLevel = 0.05, options: KsCriticalOptions = {}): number {
  if (!(Number.isInteger(n) && n >= 1)) throw new RangeError("ksCritical: n must be a whole number of 1 or more.");
  const table = options.fitted === true ? FITTED : KNOWN;
  const value = table[level];
  if (value === undefined) throw new RangeError("ksCritical: the level must be 0.15, 0.1, 0.05, 0.025 or 0.01.");
  const root = Math.sqrt(n);
  return options.fitted === true ? value / (root - 0.01 + 0.85 / root) : value / (root + 0.12 + 0.11 / root);
}
