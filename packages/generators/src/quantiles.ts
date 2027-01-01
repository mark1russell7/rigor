// The cumulative distribution and the quantile of each family of `distributions.ts`. A design draws a uniform number u
// in each stratum and gives the quantile of u. So the Latin hypercube and the stratified designs work with each family.
import { betaCdf, betaShares } from "./beta.ts";
import type { DistributionSpec } from "./distributions.ts";
import { type FamilyPoint, pointOf, zipfTotals } from "./families.ts";
import { normalCdf, normalQuantile } from "./normal.ts";
import type { Random } from "./random.ts";

/** One point of a family: its parameters are fixed. */
export interface Distribution {
  /** The family of the point. */
  readonly family: DistributionSpec["family"];
  /** True when the values are a finite set, as in `zipf` and `recorded`. */
  readonly discrete: boolean;
  /** This function gives the probability of a value at or below `x`. */
  cdf(x: number): number;
  /** This function gives the smallest value whose `cdf` is `u` or more. `u` is from 0 to 1. */
  quantile(u: number): number;
}

/** One point of a family with the probability above a value. `distributionOf` gives it for each family. */
export interface TailDistribution extends Distribution {
  /**
   * This function gives the probability of a value above `x`. It is `1 - cdf(x)`, but it keeps its relative digits far in the tail.
   * There, `cdf(x)` rounds to 1, and the difference is 0.
   */
  survival(x: number): number;
  /** This function gives the smallest value whose `survival` is `s` or less. `s` is from 0 to 1. It is `quantile(1 - s)` with the digits of a small `s`. */
  survivalQuantile(s: number): number;
}

/**
 * This function gives the smallest `x` from `lo` to `hi` whose `cdf` is `u` or more, by bisection.
 * The caller makes sure that `cdf(lo)` is `u` or less and `cdf(hi)` is `u` or more.
 */
function bisect(cdf: (x: number) => number, u: number, lo: number, hi: number): number {
  for (let i = 0; i < 2000 && lo < hi; i++) {
    const mid = lo + (hi - lo) / 2;
    if (mid <= lo || mid >= hi) break;
    if (cdf(mid) >= u) hi = mid;
    else lo = mid;
  }
  return cdf(lo) >= u ? lo : hi;
}

/**
 * This function gives the smallest `x` whose `cdf` is `u` or more, when the search has no finite upper end. It looks up to the largest double.
 * The caller gives `lo` with a `cdf` of `u` or less. When no double reaches `u`, the result is `Infinity`.
 */
function bisectUp(cdf: (x: number) => number, u: number, lo: number): number {
  if (!(cdf(Number.MAX_VALUE) >= u)) return Number.POSITIVE_INFINITY;
  // The two ends have one sign, so their difference is finite.
  if (lo < 0) return cdf(0) >= u ? bisect(cdf, u, lo, 0) : bisect(cdf, u, 0, Number.MAX_VALUE);
  return bisect(cdf, u, lo, Number.MAX_VALUE);
}

/** This function gives the first index from 0 to `n - 1` that passes `test`, by bisection. After the first index, each index passes. With no such index, it gives `n`. */
function firstIndex(n: number, test: (i: number) => boolean): number {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (test(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** This function gives the next double toward minus infinity. */
export function nextDown(x: number): number {
  if (x === 0) return -Number.MIN_VALUE;
  const f = new Float64Array([x]);
  const bits = new BigInt64Array(f.buffer);
  bits[0] = x > 0 ? bits[0]! - 1n : bits[0]! + 1n;
  return f[0]!;
}

/** This function gives the next double toward plus infinity. */
export function nextUp(x: number): number {
  return -nextDown(-x);
}

/** This function examines the probability of a quantile. */
function unit(u: number): void {
  if (!(u >= 0 && u <= 1)) throw new RangeError(`quantile: u is ${u}, and it must be from 0 to 1.`);
}

/**
 * This function gives one point of a family, with its `cdf` and its `quantile`. It draws the parameters from `r` in
 * the order of `sampler`. Thus the same seed gives the same point of the family as `sampler`.
 * The values use `Math.exp`, `Math.log` or `Math.pow` when `dependsOnLibm` of the family is true.
 * - It throws a `RangeError` for the specs that `sampler` refuses.
 * - `cdf(NaN)` and `survival(NaN)` are `NaN` for each family.
 */
export function distributionOf(spec: DistributionSpec, r: Random): TailDistribution {
  return lawOf(pointOf(spec, r));
}

/** This function gives the law of one point of a family. */
function lawOf(spec: FamilyPoint): TailDistribution {
  switch (spec.family) {
    case "lognormal": {
      const { mu, sigma } = spec;
      const median = Math.exp(mu);
      return {
        family: "lognormal",
        discrete: false,
        cdf: (x) => (Number.isNaN(x) ? Number.NaN : x <= 0 ? 0 : sigma === 0 ? (x >= median ? 1 : 0) : normalCdf((Math.log(x) - mu) / sigma)),
        quantile: (u) => {
          unit(u);
          return sigma === 0 ? median : Math.exp(mu + sigma * normalQuantile(u));
        },
        // The normal law is symmetric, so the lower tail at the opposite point gives the upper tail with its digits.
        survival: (x) => (Number.isNaN(x) ? Number.NaN : x <= 0 ? 1 : sigma === 0 ? (x >= median ? 0 : 1) : normalCdf((mu - Math.log(x)) / sigma)),
        survivalQuantile: (s) => {
          unit(s);
          return sigma === 0 ? median : Math.exp(mu - sigma * normalQuantile(s));
        },
      };
    }
    case "pareto": {
      const { scale, shape } = spec;
      return {
        family: "pareto",
        discrete: false,
        cdf: (x) => (x < scale ? 0 : 1 - Math.pow(scale / x, shape)),
        quantile: (u) => {
          unit(u);
          return scale / Math.pow(1 - u, 1 / shape);
        },
        survival: (x) => (x < scale ? 1 : Math.pow(scale / x, shape)),
        survivalQuantile: (s) => {
          unit(s);
          return scale / Math.pow(s, 1 / shape);
        },
      };
    }
    case "zipf": {
      const { n, exponent } = spec;
      const totals = zipfTotals(n, exponent);
      const total = totals[n - 1]!;
      // The weights above each rank. The sum starts at the smallest weight, so a far rank keeps its digits.
      // Only the survival functions read this table, so the first call of one of them makes it.
      let table: Float64Array | undefined;
      const aboves = (): Float64Array => {
        if (table === undefined) {
          table = new Float64Array(n);
          for (let rank = n - 1; rank >= 1; rank--) table[rank - 1] = table[rank]! + Math.pow(rank + 1, -exponent);
        }
        return table;
      };
      return {
        family: "zipf",
        discrete: true,
        cdf: (x) => (x < 1 ? 0 : x >= n ? 1 : totals[Math.floor(x) - 1]! / total),
        quantile: (u) => {
          unit(u);
          // The same division as in cdf, so a probability that cdf gives finds its own rank.
          return firstIndex(n - 1, (i) => totals[i]! / total >= u) + 1;
        },
        survival: (x) => (x < 1 ? 1 : x >= n ? 0 : aboves()[Math.floor(x) - 1]! / total),
        survivalQuantile: (s) => {
          unit(s);
          const above = aboves();
          return firstIndex(n - 1, (i) => above[i]! / total <= s) + 1;
        },
      };
    }
    case "beta": {
      const { a, b } = spec;
      const cdf = (x: number): number => betaCdf(x, a, b);
      const survival = (x: number): number => (Number.isNaN(x) ? Number.NaN : x <= 0 ? 1 : x >= 1 ? 0 : betaShares(x, 1 - x, a, b).above);
      return {
        family: "beta",
        discrete: false,
        cdf,
        quantile: (u) => {
          unit(u);
          return u === 0 ? 0 : u === 1 ? 1 : bisect(cdf, u, 0, 1);
        },
        survival,
        survivalQuantile: (s) => {
          unit(s);
          return s === 1 ? 0 : s === 0 ? 1 : bisect((x) => -survival(x), -s, 0, 1);
        },
      };
    }
    case "mixture": {
      const parts = spec.parts.map(lawOf);
      const sum = spec.weights.reduce((s, weight) => s + weight, 0);
      const weights = spec.weights.map((weight) => weight / sum);
      const cdf = (x: number): number => Math.min(1, parts.reduce((s, part, i) => s + weights[i]! * part.cdf(x), 0));
      const survival = (x: number): number => Math.min(1, parts.reduce((s, part, i) => s + weights[i]! * part.survival(x), 0));
      return {
        family: "mixture",
        discrete: parts.every((part) => part.discrete),
        cdf,
        quantile: (u) => {
          unit(u);
          const ends = parts.map((part) => part.quantile(u));
          const lo = Math.min(...ends);
          const hi = Math.max(...ends);
          if (lo === hi) return hi;
          if (Number.isFinite(hi)) return bisect(cdf, u, lo, hi);
          // The quantile of one part can be above the largest double when the quantile of the mixture is not.
          return u === 1 ? hi : bisectUp(cdf, u, lo);
        },
        survival,
        survivalQuantile: (s) => {
          unit(s);
          const ends = parts.map((part) => part.survivalQuantile(s));
          const lo = Math.min(...ends);
          const hi = Math.max(...ends);
          const below = (x: number): number => -survival(x);
          if (lo === hi) return hi;
          if (Number.isFinite(hi)) return bisect(below, -s, lo, hi);
          return s === 0 ? hi : bisectUp(below, -s, lo);
        },
      };
    }
    case "recorded": {
      const sorted = [...spec.values].sort((x, y) => x - y);
      const n = sorted.length;
      const atOrBelow = (x: number): number => firstIndex(n, (i) => !(sorted[i]! <= x));
      return {
        family: "recorded",
        discrete: true,
        cdf: (x) => (Number.isNaN(x) ? Number.NaN : atOrBelow(x) / n),
        quantile: (u) => {
          unit(u);
          // The product `u * n` can round across a whole number. The same division as in cdf then moves the index to the right value.
          let i = Math.max(0, Math.ceil(u * n) - 1);
          while (i > 0 && i / n >= u) i--;
          while (i < n - 1 && (i + 1) / n < u) i++;
          return sorted[i]!;
        },
        survival: (x) => (Number.isNaN(x) ? Number.NaN : (n - atOrBelow(x)) / n),
        survivalQuantile: (s) => {
          unit(s);
          // The same division as in survival, so a probability that survival gives finds its own value.
          return sorted[firstIndex(n - 1, (i) => (n - 1 - i) / n <= s)]!;
        },
      };
    }
  }
}

/** Below this probability above a value, `remainderQuantile` works on that probability. Above it, `1 - TAIL` keeps 43 bits of the probability. */
const TAIL = 0.001;

/** This function tells if a law gives the probability above a value. */
function hasTail(d: Distribution): d is TailDistribution {
  return "survival" in d && "survivalQuantile" in d;
}

/**
 * This function gives the value of a law whose probability above it is `1 - p` of `above`, for a probability below `TAIL`.
 * `above` is the probability above `done`. It is not 0.
 */
function valueInTail(law: TailDistribution, done: number, p: number, above: number): number {
  let s = (1 - p) * above;
  // The double of p is near its decimal: at most half a step of the double away. The product rounds too. A law with steps has ties there, and a tie belongs to its lower value.
  if (law.discrete && p < 1) s += s * 2 * Number.EPSILON + (Math.min(p, 0.5) / 2) * Number.EPSILON * above;
  // Near the smallest double, the product rounds to 0, and 0 is the probability above the end of the law. Only p 1 gives that end.
  if (p < 1) s = Math.max(s, Number.MIN_VALUE);
  let value = law.survivalQuantile(s);
  // At p 0, the value is done or a value below it. The values above done start just below that probability.
  for (let step = 0; value <= done && s > Number.MIN_VALUE && step < 8; step++) {
    s = nextDown(s);
    value = law.survivalQuantile(s);
  }
  return value;
}

/**
 * This function gives a quantile of the remainder of a value after a done part: the quantile of `X - done`, given `X > done`.
 * An example is the rest of the size of a job that did a part of its work.
 *
 * - The function maps `p` onto the probabilities above `cdf(done)`, and it gives the value there, less `done`.
 * - Where the probability above the value is below 0.001, it works on that probability (`survival`). Thus the remainder keeps its digits far in the tail.
 *   The remainder is a difference of two values, so its error is relative to `done` plus the remainder.
 * - When no value of the law is above `done`, the remainder is 0.
 * - The remainder is also 0 when the probability above `done` is below the smallest double. A `lognormal` law comes there at 39 standard deviations.
 * - A probability above `done` below 1e-307 has fewer digits, and so has the remainder there.
 * - For a `p` below 1, the remainder is `Infinity` only when the value itself is above the largest double.
 * - At `p` 0, the remainder of a discrete law is the distance from `done` to the next value of the law.
 * - The remainder is not below 0.
 *
 * @param d - The law, from `distributionOf`. A law of your own with no `survival` also works. Its remainder comes from `cdf` only, so it loses its digits far in the tail.
 * @param done - The done part. It is a finite number.
 * @param p - The probability, from 0 to 1. The value 0.5 gives the median of the remainder.
 * @throws RangeError when `done` is not finite or `p` is not from 0 to 1
 */
export function remainderQuantile(d: Distribution, done: number, p: number): number {
  if (!Number.isFinite(done)) throw new RangeError(`remainderQuantile: done is ${done}, and it must be a finite number.`);
  unit(p);
  const below = d.cdf(done);
  if ((1 - p) * (1 - below) < TAIL && hasTail(d)) {
    const above = d.survival(done);
    return above <= 0 ? 0 : Math.max(0, valueInTail(d, done, p, above) - done);
  }
  if (below >= 1) return 0;
  // This path works on the probability below the value: 1 - p rounds, so for a p of 0.8 it moves a tie of a recorded law to the next value.
  let u = Math.min(1, below + p * (1 - below));
  let value = d.quantile(u);
  // At p 0, u is cdf(done), and the quantile there is done or a value below it. The values above done start just above u.
  for (let step = 0; value <= done && u < 1 && step < 8; step++) {
    u = nextUp(u);
    value = d.quantile(u);
  }
  return Math.max(0, value - done);
}
