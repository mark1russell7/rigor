/**
 * The parametric bootstrap of Kaplan-Meier curves from their Greenwood reads. Use it for a statistic of curves that
 * is not smooth, for example the maximum of two chances or `min(1, sum)`. The delta method of `survivalCombination`
 * does not hold for such a statistic. The method needs no raw counts, only the reads of `greenwoodRead`.
 *
 * The method uses the asymptotic law of the Kaplan-Meier estimator. The value `log(S_hat(t)) - log(S(t))` is
 * approximately `-B(V(t))`, with `B` a standard Brownian motion and `V(t)` the Greenwood sum to `t`. Thus one draw
 * of a curve is `S_hat(t_k) * exp(-B_k)`, with `B_k = B_(k-1) + sqrt(V(t_k) - V(t_(k-1))) * N(0, 1)` and `B_0 = 0`.
 *
 * Then the draw becomes a survival curve again. Each chance goes into the range 0 to 1. Then the draw is the running
 * minimum of the chances. A chance of 0 stays 0.
 *
 * At a kink of the statistic, the percentile interval does not keep its level. The option `rescale` gives the
 * numerical delta method (Hong and Li, 2018), which is the rescaled bootstrap of Fang and Santos (2019) for these
 * draws. With the factor `s`, each run multiplies the walk by `s` and gives `D = (statistic(draw) - estimate) / s`.
 * The interval is `estimate - q_high(D)` to `estimate - q_low(D)`. At a kink, `D` has the law of the error of the
 * estimate. The reason: the noise times `s` is larger than the distance of the estimate from the kink.
 */
import type { Random } from "@mark1russell7/rigor-generators";
import { type BootstrapOptions, type Interval, percentile, percentiles } from "./bootstrap.ts";
import type { GreenwoodRead } from "./survival.ts";

/** The options of `survivalBootstrap` and `survivalBootstrapMany`. Since 0.2.41. */
export interface SurvivalBootstrapOptions extends BootstrapOptions {
  /**
   * The factor `s` of the numerical delta method, 1 or more. The default is no factor: the percentile interval.
   *
   * - With the factor, each run multiplies the Brownian walk of each draw by `s` (refer to the module).
   * - The value of a run is `estimate - (statistic(draw) - estimate) / s`. The interval is the percentile interval of these values.
   * - With `s = 1`, the interval is the basic bootstrap interval. A larger `s` holds the level at a kink of the statistic.
   * - The method needs `s` to grow with the sample size `n`, and `s / sqrt(n)` to go to 0. A good value is near `n ** 0.25`.
   * - The option `against` reads the same values as the interval. The ends can be outside the range 0 to 1, so clamp them for a chance.
   */
  readonly rescale?: number;
}

/** The checked factor of the option `rescale`, or undefined. */
function rescaleOf(options: SurvivalBootstrapOptions, name: string): number | undefined {
  const s = options.rescale;
  if (s === undefined) return undefined;
  if (!(Number.isFinite(s) && s >= 1)) throw new RangeError(`${name}: rescale is a finite number of 1 or more, not ${s}.`);
  return s;
}

/** The value of a run with the factor `s`: the estimate minus the scaled change. Without a factor, the statistic of the run. */
function reflected(value: number, estimate: number, s: number | undefined): number {
  return s === undefined ? value : estimate - (value - estimate) / s;
}

function checkReads(reads: readonly GreenwoodRead[], name: string): void {
  let previous: GreenwoodRead | undefined;
  for (const read of reads) {
    if (!(Number.isFinite(read.time) && read.time >= 0)) throw new RangeError(`${name}: a read time is not a finite number of 0 or more.`);
    if (!(read.chance >= 0 && read.chance <= 1)) throw new RangeError(`${name}: a read chance is not in the range 0 to 1.`);
    if (!(Number.isFinite(read.sum) && read.sum >= 0)) throw new RangeError(`${name}: a read sum is not a finite number of 0 or more.`);
    if (previous !== undefined) {
      if (!(read.time > previous.time)) throw new RangeError(`${name}: the read times do not increase.`);
      if (read.chance > previous.chance) throw new RangeError(`${name}: a read chance is more than the chance of the read before it.`);
      if (read.sum < previous.sum) throw new RangeError(`${name}: a read sum is less than the sum of the read before it.`);
    }
    previous = read;
  }
}

/**
 * One draw of checked reads into `out`. Each read takes one normal draw, also when its sum does not change.
 * The factor `scale` multiplies each step of the walk. Thus a draw with a factor uses the normal draws of a draw without it.
 */
function drawInto(reads: readonly GreenwoodRead[], r: Random, out: number[], scale = 1): void {
  let walk = 0;
  let sum = 0;
  let floor = 1;
  reads.forEach((read, k) => {
    walk += scale * Math.sqrt(read.sum - sum) * r.normal();
    sum = read.sum;
    // A chance of 0 stays 0. This also stops `0 * Infinity` when `exp` gets too large.
    const chance = read.chance === 0 ? 0 : Math.min(1, read.chance * Math.exp(-walk));
    floor = Math.min(floor, chance);
    out[k] = floor;
  });
}

/**
 * This function gives one parametric bootstrap draw of a Kaplan-Meier curve from its Greenwood reads.
 *
 * - The draw is `chance * exp(-B)` at each read, with `B` a Brownian motion in the Greenwood sum `V` (refer to the module).
 * - The function clamps each drawn chance to the range 0 to 1. Then it gives the running minimum, so the draw does not increase.
 * - A read with a chance of 0 gives 0. If the sum does not change between two reads, the walk does not change.
 * - Each read takes one normal draw of `r`, in the order of the reads.
 * - The method is correct only for large samples, because it uses the asymptotic law on the log scale.
 * - The function throws a RangeError if a time is not a finite number of 0 or more, or if the times do not increase.
 * - It throws a RangeError if a chance is not in the range 0 to 1, or more than the chance before it.
 * - It throws a RangeError if a sum is not a finite number of 0 or more, or less than the sum before it.
 *
 * @param reads - The reads of one curve, for example of `greenwoodRead`, in the order of time
 * @param r - The stream of random numbers, for example `random(seed)` of rigor-generators
 * @returns One drawn chance for each read, in the order of the reads
 */
export function survivalDraw(reads: readonly GreenwoodRead[], r: Random): number[] {
  checkReads(reads, "survivalDraw");
  const out = new Array<number>(reads.length);
  drawInto(reads, r, out);
  return out;
}

/**
 * This function gives the percentile bootstrap interval of a statistic of some Kaplan-Meier curves, from their Greenwood reads.
 *
 * - Each run draws each curve with `survivalDraw`, in the order of the list. Then it gives the drawn chances to `statistic`.
 * - The draws of different curves are independent. Thus the curves must come from independent samples, for example different cuts.
 * - The estimate is the statistic of the chances of the reads.
 * - The interval is a percentile interval of the statistics of the runs. The rules of the options are the rules of `bootstrap`.
 * - A run whose statistic is not finite does not count. If no run is finite, low and high are equal to the estimate.
 * - The method is correct only for large samples. It uses the asymptotic normal law of `log(S_hat)` with the Greenwood variance.
 * - For a smooth statistic of one curve, the interval is near the log-scale interval `value * exp(z * se / value)` of `survivalCombination`.
 * - At a kink of the statistic, the percentile interval does not keep its level. An example is the maximum of two equal chances.
 * - In the tests, the maximum of two equal chances of curves of 150 subjects is in 266 of 300 intervals at the level 0.95.
 * - Away from a kink, the coverage agrees with 95%. In the same tests, a maximum of two different chances is in 286 of 300 intervals.
 * - The option `rescale` gives the interval of the numerical delta method, which holds its level at a kink (refer to the module).
 *   The draws with the option use the same normal draws as the draws without it. Since 0.2.41.
 * - The function gives the same arrays to `statistic` in each run. Thus `statistic` must copy a value that it keeps.
 * - The function throws a RangeError if the list has no curve, or if a curve has a bad read (refer to `survivalDraw`).
 * - It throws a RangeError if `rescale` is not a finite number of 1 or more.
 *
 * @param curves - The reads of each curve, each list in the order of time
 * @param statistic - The statistic of the chances of each curve, in the order of the curves and of their reads
 * @param options - The runs, the level, the seed, the quantile method and the factor `rescale`, as for `bootstrap`
 * @returns The estimate and the interval
 */
export function survivalBootstrap(
  curves: readonly (readonly GreenwoodRead[])[],
  statistic: (chances: readonly (readonly number[])[]) => number,
  options: SurvivalBootstrapOptions = {},
): Interval {
  const name = "survivalBootstrap";
  if (curves.length === 0) throw new RangeError(`${name}: there is no curve.`);
  for (const reads of curves) checkReads(reads, name);
  const s = rescaleOf(options, name);
  // The estimate draws no random number. The runs with a factor need it.
  const estimate = statistic(curves.map((reads) => reads.map((read) => read.chance)));
  const draws = curves.map((reads) => new Array<number>(reads.length));
  return percentile(
    name,
    options,
    (r) => {
      curves.forEach((reads, k) => drawInto(reads, r, draws[k] as number[], s));
      return reflected(statistic(draws), estimate, s);
    },
    () => estimate,
  );
}

/**
 * This function gives the percentile bootstrap intervals of some statistics of some Kaplan-Meier curves, from the same runs.
 *
 * - Each run draws each curve as `survivalBootstrap` does, and gives the drawn chances to `statistics` one time.
 *   Thus the statistics of a run use the same draws, and one call costs the draws of one `survivalBootstrap`.
 * - The estimates are the statistics of the chances of the reads. Their count is the count of the intervals.
 * - Each run must give the same count of statistics. A value that is not finite does not count for its statistic only.
 * - With the same options, interval `j` is equal to the interval of `survivalBootstrap` with the statistic `j`.
 *   The ends of different intervals are not independent, because they come from the same draws.
 * - The rules of the method, of the options (also `rescale`) and of the arrays are the rules of `survivalBootstrap`.
 * - The function throws a RangeError if the list has no curve or a curve has a bad read. It also throws for an empty list of estimates.
 *
 * @param curves - The reads of each curve, each list in the order of time
 * @param statistics - The statistics of the chances of each curve, in the order of the curves and of their reads
 * @param options - The runs, the level, the seed, the quantile method and the factor `rescale`, as for `bootstrap`
 * @returns The estimate and the interval of each statistic, in the order of the statistics
 */
export function survivalBootstrapMany(
  curves: readonly (readonly GreenwoodRead[])[],
  statistics: (chances: readonly (readonly number[])[]) => readonly number[],
  options: SurvivalBootstrapOptions = {},
): Interval[] {
  const name = "survivalBootstrapMany";
  if (curves.length === 0) throw new RangeError(`${name}: there is no curve.`);
  for (const reads of curves) checkReads(reads, name);
  const s = rescaleOf(options, name);
  // The estimates come first, because their count is the count of the intervals. They draw no random number.
  const estimates = [...statistics(curves.map((reads) => reads.map((read) => read.chance)))];
  if (estimates.length === 0) throw new RangeError(`${name}: the statistics are an empty list.`);
  const draws = curves.map((reads) => new Array<number>(reads.length));
  return percentiles(
    name,
    options,
    estimates.length,
    (r) => {
      curves.forEach((reads, k) => drawInto(reads, r, draws[k] as number[], s));
      const values = statistics(draws);
      if (values.length !== estimates.length) throw new RangeError(`${name}: a run gives ${values.length} statistics, not ${estimates.length}.`);
      return s === undefined ? values : values.map((value, j) => reflected(value, estimates[j] as number, s));
    },
    () => estimates,
  );
}
