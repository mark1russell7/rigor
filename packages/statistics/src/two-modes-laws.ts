/** The one-mode laws of `twoModesTest`: each fit gives the log density of the law at its highest likelihood. */
import { logGamma } from "@mark1russell7/rigor-generators";
import { median } from "./describe.ts";

const HALF_LOG_2PI = 0.5 * Math.log(2 * Math.PI);

/** This function gives `log(exp(a) + exp(b))`. */
export function logSumOf(a: number, b: number): number {
  const high = Math.max(a, b);
  return high === Number.NEGATIVE_INFINITY ? high : high + Math.log1p(Math.exp(Math.min(a, b) - high));
}

/** This function gives the log density of the normal law. */
export function normalLogDensity(x: number, mean: number, sd: number): number {
  const z = (x - mean) / sd;
  return -HALF_LOG_2PI - Math.log(sd) - 0.5 * z * z;
}

/** This function gives the mean and the standard deviation at the highest likelihood, with the count as the divisor. */
export function normalMle(values: readonly number[]): { readonly mean: number; readonly sd: number } {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  return { mean, sd: Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length) };
}

/** The log density of a law. */
export type LogDensity = (x: number) => number;

/** The background law of a sample: a normal law with 3 times the spread of the values. A stray value belongs to it, and not to a mode of its own. */
export function backgroundOf(values: readonly number[], minSd: number): LogDensity {
  const place = median(values);
  const sd = 3 * Math.max(normalMle(values).sd, minSd);
  return (x) => normalLogDensity(x, place, sd);
}

/** This function gives a law with a share of the background law. A share of 0 gives the law itself. */
export function withBackground(density: LogDensity, background: LogDensity, share: number): LogDensity {
  return share === 0 ? density : (x) => logSumOf(Math.log1p(-share) + density(x), Math.log(share) + background(x));
}

const total = (values: readonly number[], density: LogDensity): number => values.reduce((sum, v) => sum + density(v), 0);

function normal(values: readonly number[], minSd: number): LogDensity {
  const { mean, sd } = normalMle(values);
  const s = Math.max(sd, minSd);
  return (x) => normalLogDensity(x, mean, s);
}

/** The distances from the end of the law to the nearest value, as counts of standard deviations. A large distance is near a normal law. */
const SHIFTS = [0.05, 0.1, 0.2, 0.4, 0.7, 1, 1.5, 2.5, 4, 8, 16];

/** This function fits the log-normal law with a shift, with its long tail on the high side or on the low side. */
function shiftedLogNormal(values: readonly number[], minSd: number): LogDensity {
  const whole = normalMle(values);
  const low = Math.min(...values);
  const high = Math.max(...values);
  let best = normal(values, minSd);
  let score = total(values, best);
  for (const side of [1, -1]) {
    for (const shift of SHIFTS) {
      const end = side === 1 ? low - shift * whole.sd : high + shift * whole.sd;
      const logs = values.map((v) => Math.log(side * (v - end)));
      const { mean, sd } = normalMle(logs);
      const s = Math.max(sd, 1e-6);
      const density: LogDensity = (x) => {
        const distance = side * (x - end);
        return distance > 0 ? normalLogDensity(Math.log(distance), mean, s) - Math.log(distance) : Number.NEGATIVE_INFINITY;
      };
      const own = total(values, density);
      if (own > score) {
        best = density;
        score = own;
      }
    }
  }
  return best;
}

/** This function fits the Student t law over a grid of its degrees of freedom, each with its place and scale from the EM algorithm. */
function studentT(values: readonly number[], minSd: number): LogDensity {
  let best = normal(values, minSd);
  let score = total(values, best);
  const start = median(values);
  for (const df of [1, 2, 3, 5, 8, 15]) {
    let place = start;
    let scale = Math.max(normalMle(values).sd, minSd);
    for (let step = 0; step < 200; step++) {
      const weights = values.map((v) => (df + 1) / (df + ((v - place) / scale) ** 2));
      const sum = weights.reduce((a, b) => a + b, 0);
      const next = weights.reduce((a, w, i) => a + w * values[i]!, 0) / sum;
      const nextScale = Math.max(Math.sqrt(weights.reduce((a, w, i) => a + w * (values[i]! - next) ** 2, 0) / values.length), minSd);
      const done = Math.abs(next - place) + Math.abs(nextScale - scale) < 1e-9 * scale;
      place = next;
      scale = nextScale;
      if (done) break;
    }
    const constant = logGamma((df + 1) / 2) - logGamma(df / 2) - 0.5 * Math.log(df * Math.PI) - Math.log(scale);
    const density: LogDensity = (x) => constant - ((df + 1) / 2) * Math.log1p(((x - place) / scale) ** 2 / df);
    const own = total(values, density);
    if (own > score) {
      best = density;
      score = own;
    }
  }
  return best;
}

/** This function fits the uniform law. Each end goes out by the mean distance of two neighbours, because the law goes past its extreme values. */
function uniform(values: readonly number[], minSd: number): LogDensity {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const step = Math.max((high - low) / (values.length - 1), minSd);
  const density = -Math.log(high - low + 2 * step);
  return (x) => (x >= low - step && x <= high + step ? density : Number.NEGATIVE_INFINITY);
}

/** The one-mode laws, by their names. */
export const ONE_LAWS: {
  readonly normal: typeof normal;
  readonly uniform: typeof uniform;
  readonly "shifted log-normal": typeof shiftedLogNormal;
  readonly "Student t": typeof studentT;
} = { normal, uniform, "shifted log-normal": shiftedLogNormal, "Student t": studentT };
