/**
 * The linear fit of rows with lower bounds. The true value of such a point is at its bound or above it. An
 * example is the memory of a process that stopped at its limit. The fit is the maximum likelihood of normal errors with one
 * standard deviation (the model of Tobin, 1958). `fitSeparable` uses it for the option `atLeast`.
 *
 * The search is on the parameters of Olsen (1978): `theta = 1 / sigma` and `gamma = beta / sigma`. There, the
 * log-likelihood is concave, so each start leads to the one maximum.
 */
import { millsRatio, normalCdf } from "@mark1russell7/rigor-generators";
import { fitRows } from "./regression.ts";

/** The fit of rows with bounds. */
export interface BoundedFit {
  readonly coefficients: number[];
  /**
   * The score of the fit. A smaller score is a larger likelihood. With no bound, it is the sum of the squared
   * residuals. The formula is `m * exp(-2 * L / m) / (2 * PI * e)`, for `m` measured points and the log-likelihood `L`.
   */
  readonly score: number;
}

/** The steps of Newton stop when the next step can add this value or less to the log-likelihood. */
const GAIN_TOLERANCE = 1e-18;

/** The largest number of steps of Newton. The tests need 20 or fewer. */
const MAX_STEPS = 100;

/** A sum of squared residuals at this share of the sum of the squared values, or less, is rounding. */
const EXACT_SHARE = 1e-24;

const LOG_SQRT_2PI = Math.log(2 * Math.PI) / 2;

/** This function gives the logarithm of `normalCdf(z)`. It has no underflow for a `z` far below 0. */
function logCdf(z: number): number {
  return z < -1 ? Math.log(millsRatio(-z)) - (z * z) / 2 - LOG_SQRT_2PI : Math.log(normalCdf(z));
}

/** This function gives the density over the distribution function at `z`: the slope of `logCdf`. */
function logCdfSlope(z: number): number {
  return z < -1 ? 1 / millsRatio(-z) : Math.exp(-(z * z) / 2 - LOG_SQRT_2PI) / normalCdf(z);
}

/**
 * This function fits the coefficients of the rows `a` to the values `b`. A row with `true` in `atLeast` has a bound: its
 * value is `b[i]` or more. This function gives null when the measured rows alone do not fix the coefficients.
 */
export function fitBoundedRows(a: readonly (readonly number[])[], b: readonly number[], atLeast: readonly boolean[], k: number): BoundedFit | null {
  const measured = a.map((_, i) => i).filter((i) => !atLeast[i]);
  const m = measured.length;
  const alone = fitRows(measured.map((i) => a[i] as readonly number[]), measured.map((i) => b[i] as number), false, k).coefficients;
  if (!alone.every(Number.isFinite)) return null;
  const at = (row: readonly number[], coefficients: readonly number[]): number => row.reduce((sum, v, j) => sum + v * (coefficients[j] as number), 0);
  let square = 0;
  let rss = 0;
  for (const i of measured) {
    square += (b[i] as number) ** 2;
    rss += ((b[i] as number) - at(a[i] as readonly number[], alone)) ** 2;
  }
  // An exact fit that agrees with each bound has no larger likelihood. Its standard deviation is 0, so a search has no end.
  if (rss <= EXACT_SHARE * square && a.every((row, i) => !atLeast[i] || at(row, alone) >= (b[i] as number) - Math.sqrt(EXACT_SHARE * square))) {
    return { coefficients: alone, score: rss };
  }

  // Each column and the values get the scale 1, so the steps are safe for bytes and for milliseconds.
  const size = (values: readonly number[]): number => Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length) || 1;
  const scales = Array.from({ length: k }, (_, j) => size(a.map((row) => row[j] as number)));
  const unit = size(b);
  // One row of the search: the columns, then minus the value. Its product with (gamma, theta) is (fit - value) / sigma.
  const rows = a.map((row, i) => [...row.map((v, j) => v / (scales[j] as number)), -(b[i] as number) / unit]);
  const likelihood = (p: readonly number[]): number => {
    const theta = p[k] as number;
    if (!(theta > 0)) return Number.NEGATIVE_INFINITY;
    let sum = m * Math.log(theta);
    for (const [i, row] of rows.entries()) {
      const z = at(row, p);
      sum += atLeast[i] ? logCdf(z) : -(z * z) / 2;
    }
    return sum;
  };

  // The start is the fit that reads each bound as a measured value.
  const all = fitRows(a, b, false, k).coefficients;
  let spread = 0;
  for (const [i, row] of a.entries()) spread += ((b[i] as number) - at(row, all)) ** 2;
  const start = unit / Math.sqrt(spread / a.length);
  let p = [...all.map((v, j) => ((v * (scales[j] as number)) / unit) * start), start];
  let value = likelihood(p);
  if (!Number.isFinite(value)) return null;
  for (let step = 0; step < MAX_STEPS; step++) {
    const theta = p[k] as number;
    const slope = new Array<number>(k + 1).fill(0);
    // The curve is minus the matrix of the second derivatives. It is positive definite.
    const curve = Array.from({ length: k + 1 }, () => new Array<number>(k + 1).fill(0));
    slope[k] = m / theta;
    (curve[k] as number[])[k] = m / (theta * theta);
    for (const [i, row] of rows.entries()) {
      const z = at(row, p);
      const pull = atLeast[i] ? logCdfSlope(z) : -z;
      const bend = atLeast[i] ? pull * (z + pull) : 1;
      for (let j = 0; j <= k; j++) {
        slope[j] = (slope[j] as number) + pull * (row[j] as number);
        for (let l = 0; l <= j; l++) (curve[j] as number[])[l] = ((curve[j] as number[])[l] as number) + bend * (row[j] as number) * (row[l] as number);
      }
    }
    const move = solve(curve, slope);
    if (move === null) return null;
    // Half of the product is the gain that the quadratic model of the likelihood promises.
    if (!(at(slope, move) / 2 > GAIN_TOLERANCE * m)) break;
    let share = 1;
    let next = p.map((v, j) => v + (move[j] as number));
    let reached = likelihood(next);
    while (!(reached > value) && share > 1e-10) {
      share /= 2;
      next = p.map((v, j) => v + share * (move[j] as number));
      reached = likelihood(next);
    }
    if (!(reached > value)) break;
    p = next;
    value = reached;
  }
  const theta = p[k] as number;
  const coefficients = scales.map((scale, j) => (((p[j] as number) / theta) * unit) / scale);
  // The search has no constant term and the unit 1. The score puts the unit back.
  const score = ((m * Math.exp((-2 * value) / m)) / Math.E) * unit * unit;
  return coefficients.every(Number.isFinite) && Number.isFinite(score) ? { coefficients, score } : null;
}

/** This function solves `matrix * x = right` with the Cholesky factors. It reads the lower half of the matrix. It gives null for a matrix that is not positive definite. */
function solve(matrix: readonly (readonly number[])[], right: readonly number[]): number[] | null {
  const n = right.length;
  const factor = matrix.map((row) => [...row]);
  const x = [...right];
  for (let j = 0; j < n; j++) {
    const row = factor[j] as number[];
    for (let l = 0; l <= j; l++) {
      let sum = row[l] as number;
      for (let q = 0; q < l; q++) sum -= (row[q] as number) * ((factor[l] as number[])[q] as number);
      if (l < j) row[l] = sum / ((factor[l] as number[])[l] as number);
      else if (sum > 0) row[j] = Math.sqrt(sum);
      else return null;
    }
    for (let q = 0; q < j; q++) x[j] = (x[j] as number) - (row[q] as number) * (x[q] as number);
    x[j] = (x[j] as number) / (row[j] as number);
  }
  for (let j = n - 1; j >= 0; j--) {
    for (let q = j + 1; q < n; q++) x[j] = (x[j] as number) - ((factor[q] as number[])[j] as number) * (x[q] as number);
    x[j] = (x[j] as number) / ((factor[j] as number[])[j] as number);
  }
  return x;
}
