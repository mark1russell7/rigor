/**
 * The fit of two normal laws to one sample, and a held-out test that tells two modes from one wide law. A small sample of one
 * wide or skew law often shows two groups by chance. So the test scores each law on values that its fit did not see.
 */
import { quantile } from "./describe.ts";
import { ONE_LAWS, type LogDensity, backgroundOf, logSumOf, normalLogDensity, normalMle, withBackground } from "./two-modes-laws.ts";

/** One mode of a fit of two normal laws. */
export interface NormalMode {
  /** The share of the values in the mode, from 0 to 1. */
  readonly share: number;
  /** The mean of the mode. */
  readonly mean: number;
  /** The standard deviation of the mode. */
  readonly sd: number;
}

/** The fit of two normal laws. */
export interface TwoNormals {
  /** The mode with the smaller mean. */
  readonly lower: NormalMode;
  /** The mode with the larger mean. */
  readonly upper: NormalMode;
  /** The value between the two means where a value has the same chance for each mode. A value above it is in the upper mode. */
  readonly cut: number;
  /** The distance of the means over the root of the mean of the two variances. The sum of two equal modes has two peaks above 2. */
  readonly separation: number;
  /** The log-likelihood of the values under the fit. */
  readonly logLikelihood: number;
}

/** The options of `twoNormals`. */
export interface TwoNormalsOptions {
  /**
   * The smallest standard deviation of a mode. The default is 5 % of the standard deviation of all values. Without a floor, a mode on two
   * equal values has no limit of its density. Give at least the step of the values for rounded values.
   */
  readonly minSd?: number;
  /**
   * The share of the values that belong to no mode, from 0 to 0.2. These stray values follow a normal law with 3 times the spread of all values.
   * Without it, one stray value can decide the held-out score of a law, or take a mode for itself. The default is 0.02.
   */
  readonly background?: number;
}

const mixtureLogDensity = (fit: Pick<TwoNormals, "lower" | "upper">, x: number): number =>
  logSumOf(Math.log(fit.lower.share) + normalLogDensity(x, fit.lower.mean, fit.lower.sd), Math.log(fit.upper.share) + normalLogDensity(x, fit.upper.mean, fit.upper.sd));

/** This function gives the value between the two means where the two modes have the same density times share, by bisection. */
function cutOf(lower: NormalMode, upper: NormalMode): number {
  const more = (x: number): boolean => Math.log(upper.share) + normalLogDensity(x, upper.mean, upper.sd) > Math.log(lower.share) + normalLogDensity(x, lower.mean, lower.sd);
  let low = lower.mean;
  let high = upper.mean;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (more(middle)) high = middle;
    else low = middle;
  }
  return (low + high) / 2;
}

/** The starts of the fit: the shares of the values in the lower mode. */
const STARTS = [0.15, 0.3, 0.5, 0.7, 0.85];
const STEPS = 500;

/**
 * This function fits two normal laws to a sample by the highest likelihood (the EM algorithm). It starts from five splits of the sorted values
 * and gives the best end, so it uses no random numbers. The fit always gives two modes: `twoModesTest` tells if they are real.
 *
 * @param values - The values, 4 or more, that are not all equal
 * @throws RangeError when there are fewer than 4 values, a value is not finite, all values are equal, or the floor is not above 0
 */
export function twoNormals(values: readonly number[], options: TwoNormalsOptions = {}): TwoNormals {
  if (values.length < 4) throw new RangeError(`twoNormals: the fit needs 4 values or more, not ${values.length}.`);
  for (const v of values) if (!Number.isFinite(v)) throw new RangeError(`twoNormals: each value is a finite number, not ${v}.`);
  const whole = normalMle(values);
  if (whole.sd === 0) throw new RangeError("twoNormals: all values are equal.");
  const minSd = options.minSd ?? 0.05 * whole.sd;
  const background = options.background ?? 0.02;
  if (!(background >= 0 && background <= 0.2)) throw new RangeError(`twoNormals: the share of the background is from 0 to 0.2, not ${background}.`);
  const stray = backgroundOf(values, minSd);
  if (!(minSd > 0 && Number.isFinite(minSd))) throw new RangeError(`twoNormals: the smallest standard deviation is a finite number above 0, not ${minSd}.`);
  const n = values.length;
  let best: TwoNormals | undefined;
  for (const start of STARTS) {
    const split = quantile(values, start);
    let upperShares: number[] = values.map((v) => (v > split ? 1 : 0));
    let lowerShares = upperShares.map((w) => 1 - w);
    let last = Number.NEGATIVE_INFINITY;
    let modes: [NormalMode, NormalMode] | undefined;
    for (let step = 0; step < STEPS; step++) {
      const above = upperShares.reduce((sum, w) => sum + w, 0);
      const below = lowerShares.reduce((sum, w) => sum + w, 0);
      // A mode with less than one value has no spread of its own.
      if (above < 1 || below < 1) break;
      const mode = (weights: readonly number[], total: number): NormalMode => {
        const mean = weights.reduce((sum, w, i) => sum + w * values[i]!, 0) / total;
        const variance = weights.reduce((sum, w, i) => sum + w * (values[i]! - mean) ** 2, 0) / total;
        return { share: total / (above + below), mean, sd: Math.max(Math.sqrt(variance), minSd) };
      };
      const lower = mode(lowerShares, below);
      const upper = mode(upperShares, above);
      modes = [lower, upper];
      const logs = values.map(withBackground((x) => mixtureLogDensity({ lower, upper }, x), stray, background));
      const total = logs.reduce((sum, v) => sum + v, 0);
      const sharesOf = (own: NormalMode): number[] => values.map((x, i) => Math.exp(Math.log1p(-background) + Math.log(own.share) + normalLogDensity(x, own.mean, own.sd) - logs[i]!));
      upperShares = sharesOf(upper);
      lowerShares = sharesOf(lower);
      if (total - last < 1e-9 * n) {
        last = total;
        break;
      }
      last = total;
    }
    if (modes === undefined || (best !== undefined && last <= best.logLikelihood)) continue;
    const [lower, upper] = modes[0].mean <= modes[1].mean ? modes : [modes[1], modes[0]];
    best = { lower, upper, cut: cutOf(lower, upper), separation: (upper.mean - lower.mean) / Math.sqrt((lower.sd ** 2 + upper.sd ** 2) / 2), logLikelihood: last };
  }
  if (best === undefined) throw new RangeError("twoNormals: no split of the values gives two modes.");
  return best;
}

/** The names of the one-mode laws that the test compares with: the normal, the uniform, the log-normal with a shift, and the Student t law. */
export type OneModeLaw = keyof typeof ONE_LAWS;

/** The options of `twoModesTest`. */
export interface TwoModesOptions extends TwoNormalsOptions {
  /** The smallest share of a mode. A smaller group is a tail and not a mode. The default is 0.1. */
  readonly minShare?: number;
  /** The smallest separation of the modes. The default is 2. */
  readonly minSeparation?: number;
  /** The smallest held-out gain in natural logarithms. The default is `Math.log(20)`: the held-out values are 20 times more likely under two modes. */
  readonly minGain?: number;
}

/** The result of `twoModesTest`. */
export interface TwoModesTest {
  /** The value is `true` when the gain, the shares and the separation all reach their limits. */
  readonly twoModes: boolean;
  /** The reason of the result, in one sentence. */
  readonly reason: string;
  /** The held-out log likelihood of two modes minus that of the best one-mode law. */
  readonly gain: number;
  /** The one-mode law with the best held-out score. */
  readonly bestOneMode: OneModeLaw;
  /** The held-out log likelihood of each law. */
  readonly scores: Readonly<Record<OneModeLaw | "two modes", number>>;
  /** The fit of two normal laws to all values. */
  readonly fit: TwoNormals;
}

/**
 * This function tells if a sample has two modes or one wide law. The values come in groups, for example the jobs of a gate.
 *
 * - Each group is held out in turn. Two normal laws and each one-mode law get their fit from the other groups, and the held-out group scores them.
 *   Thus the more numbers of the two-mode fit give it no benefit, and a difference between the groups counts against each law.
 * - The one-mode laws are the normal law, the uniform law, the log-normal law with a shift on each side, and the Student t law. So a skew law or a law with wide tails is not two modes.
 * - Each law has the same share of the background law, so one stray value does not decide the test.
 * - The best one-mode law on the held-out values is the baseline. This choice is a benefit for one mode.
 * - The tests hold the share of false "two modes" on seeded samples of one skew, wide or normal law.
 *
 * @param groups - The values of each group: 3 groups or more, with 4 values or more outside each group
 */
export function twoModesTest(groups: readonly (readonly number[])[], options: TwoModesOptions = {}): TwoModesTest {
  const minShare = options.minShare ?? 0.1;
  const minSeparation = options.minSeparation ?? 2;
  const minGain = options.minGain ?? Math.log(20);
  if (groups.length < 3) throw new RangeError(`twoModesTest: the test needs 3 groups or more, not ${groups.length}.`);
  if (!(minShare >= 0 && minShare < 0.5)) throw new RangeError(`twoModesTest: the smallest share is 0 or more and below 0.5, not ${minShare}.`);
  const all = groups.flat();
  const fit = twoNormals(all, options);
  const minSd = options.minSd ?? 0.05 * normalMle(all).sd;
  const background = options.background ?? 0.02;
  const names = Object.keys(ONE_LAWS) as OneModeLaw[];
  const scores: Record<OneModeLaw | "two modes", number> = { normal: 0, uniform: 0, "shifted log-normal": 0, "Student t": 0, "two modes": 0 };
  for (const [g, held] of groups.entries()) {
    const others = groups.flatMap((group, i) => (i === g ? [] : group));
    const stray = backgroundOf(others, minSd);
    const two = twoNormals(others, { minSd, background });
    const score = (density: LogDensity): number => held.reduce((sum, x) => sum + withBackground(density, stray, background)(x), 0);
    scores["two modes"] += score((x) => mixtureLogDensity(two, x));
    for (const name of names) scores[name] += score(ONE_LAWS[name](others, minSd));
  }
  const bestOneMode = names.reduce((best, name) => (scores[name] > scores[best] ? name : best));
  const gain = scores["two modes"] - scores[bestOneMode];
  const share = Math.min(fit.lower.share, fit.upper.share);
  const no =
    gain < minGain
      ? `the held-out gain ${gain.toFixed(2)} over the ${bestOneMode} law is below ${minGain.toFixed(2)}`
      : share < minShare
        ? `the smaller group has the share ${share.toFixed(3)}, below ${minShare}`
        : fit.separation < minSeparation
          ? `the separation ${fit.separation.toFixed(2)} is below ${minSeparation}`
          : undefined;
  const reason = no === undefined ? `The values have two modes: the held-out gain is ${gain.toFixed(2)} over the ${bestOneMode} law, and the separation is ${fit.separation.toFixed(2)}.` : `The values do not show two modes: ${no}.`;
  return { twoModes: no === undefined, reason, gain, bestOneMode, scores, fit };
}
