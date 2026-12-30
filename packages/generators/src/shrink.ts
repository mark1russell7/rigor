// The shrinking of a failed point of an input family. Each dimension moves toward its target while the point still
// fails. The core is a generator: it gives each point to check, and the caller gives back `true` for a point that fails.
// Thus one core serves a check in this process and a check that waits, for example a child process.
import { checkWhole } from "./checks.ts";
import { type Dimension, type InputFamily, type LevelsDimension, type PointOf, type SpaceDimension, type ValueOf, checkDimension, dimensionMap, familyNames, hasLevels } from "./designs.ts";
import type { DistributionSpec } from "./distributions.ts";
import { distributionOf, nextDown } from "./quantiles.ts";
import { type Random, random } from "./random.ts";

/** The default count of the most checks of one shrink, with the check of the first point. */
export const SHRINK_CHECKS = 1000;

/** The default width of the last interval of a bisection, as a share of the range of a dimension that is not an integer. */
export const SHRINK_TOLERANCE = 1e-6;

/** The options of a shrink. */
export interface ShrinkOptions {
  /** The most checks of points, with the check of the first point. The default is `SHRINK_CHECKS`. */
  readonly maxChecks?: number;
  /**
   * The width of the last interval of a bisection on a dimension that is not an integer, as a share of its range. A log
   * dimension uses the range of the logarithm. The default is `SHRINK_TOLERANCE`.
   */
  readonly tolerance?: number;
  /**
   * The random source that `familyMap` got for this family. A distribution with a range for a parameter needs it, because the source
   * gives the parameter. Make it again from its seed. The shrink takes no other draws.
   */
  readonly random?: Random;
}

/** One move of a shrink: the dimension, its value before the move and its value after the move. */
export interface ShrinkStep<V = number> {
  readonly dimension: string;
  readonly from: V;
  readonly to: V;
}

/** The result of a shrink. */
export interface Shrunk<V = number> {
  /** The last point that failed. Each key of the first point stays. */
  readonly point: Readonly<Record<string, V>>;
  /** The moves, in their order. */
  readonly steps: readonly ShrinkStep<V>[];
  /** The count of checks, with the check of the first point. */
  readonly checks: number;
  /** The value `true` tells that the budget of checks ended before a round with no move. */
  readonly exhausted: boolean;
}

/** The width of the last interval of a search on the probability. The numbers of a design are multiples of 2^-53. */
const LAST_BIT = 2 ** -54;

const BELOW_ONE = 1 - 2 ** -53;

/** The share of a value that the rounding of a quantile can change. */
const ROUNDING = 1e-12;

/** This function tells if a parameter of a distribution is a range, so that a random source gives its value. */
function drawsParameter(spec: DistributionSpec): boolean {
  if (spec.family === "mixture") return spec.parts.some(({ part }) => drawsParameter(part));
  if (spec.family === "recorded") return false;
  return Object.values(spec).some((value) => Array.isArray(value));
}

/** The values that a dimension with a distribution gives, in the order of their probability. */
interface Law {
  /** This function gives the value at a number from 0 (included) to 1 (not included), as `familyMap` does. */
  readonly map: (u: number) => number;
  /** True when the values are single numbers with gaps between them. */
  readonly exact: boolean;
}

/** This function gives the law of a dimension of numbers, or `undefined` for a dimension with no distribution. */
function lawOf(family: string, dim: Dimension, r: Random | undefined): Law | undefined {
  if (dim.distribution === undefined) return undefined;
  if (r === undefined && drawsParameter(dim.distribution)) {
    throw new RangeError(`${family}.${dim.name}: a parameter of the distribution is a range. Give the random source of familyMap in the option random.`);
  }
  // A distribution with no range for a parameter takes no draws, thus each source gives the same law.
  const source = (): Random => (r ?? random(0)).fork(`dimension:${dim.name}`);
  return { map: dimensionMap(family, dim, source()), exact: dim.integer === true || distributionOf(dim.distribution, source()).discrete };
}

/** This function gives the least number whose value is `x` or more, or `undefined` when each value of the law is below `x`. */
function rankOf(law: Law, x: number): number | undefined {
  if (law.map(0) >= x) return 0;
  if (!(law.map(BELOW_ONE) >= x)) return undefined;
  let low = 0;
  let high = BELOW_ONE;
  while (high - low > LAST_BIT) {
    const mid = low + (high - low) / 2;
    if (mid === low || mid === high) break;
    if (law.map(mid) >= x) high = mid;
    else low = mid;
  }
  return high;
}

/** This function gives the value of a law nearest to 0. The end of a range stays exact when the law gives it with a rounding error. */
function lawTarget(dim: Dimension, law: Law): number {
  const zero = nearestToZero(dim);
  const rank = rankOf(law, zero);
  // The value above `zero` is the least value of the range from there. The value below it is the largest value on the other side.
  const above = rank === undefined ? undefined : law.map(rank);
  const below = rank === 0 ? undefined : law.map(rank === undefined ? BELOW_ONE : Math.max(0, Math.min(nextDown(rank), rank - LAST_BIT)));
  const best = above === undefined || (below !== undefined && below < zero && zero - below < above - zero) ? below! : above;
  return !law.exact && Math.abs(best - zero) <= ROUNDING * Math.abs(zero) ? zero : best;
}

/** This function gives the value of a range nearest to 0. */
function nearestToZero(dim: Dimension): number {
  if (dim.min > 0) return dim.min;
  if (dim.max < 0) return dim.max;
  return 0;
}

/**
 * This function gives the target of a dimension: the value of the dimension nearest to 0, or the first level of a list. With a
 * distribution, it is a value that the distribution gives. When a parameter of the distribution is a range, give `r`, the random
 * source of `familyMap`.
 */
export function shrinkTarget<D extends SpaceDimension = Dimension>(dimension: D, r?: Random): ValueOf<D> {
  const dim: SpaceDimension = dimension;
  checkDimension("shrinkTarget", dim);
  if (hasLevels(dim)) return dim.levels[0] as ValueOf<D>;
  const law = lawOf("shrinkTarget", dim, r);
  return (law === undefined ? nearestToZero(dim) : lawTarget(dim, law)) as ValueOf<D>;
}

/** This function examines a dimension and the value of the first point in it. A bad value is a `RangeError`. */
function checkValue(family: string, dim: SpaceDimension, value: unknown): void {
  checkDimension(family, dim);
  const where = `shrinkPoint: ${family}.${dim.name}`;
  if (hasLevels(dim)) {
    if (!dim.levels.includes(value)) throw new RangeError(`${where}: the value ${String(value)} is not a level.`);
    return;
  }
  if (typeof value !== "number" || !(value >= dim.min && value <= dim.max)) throw new RangeError(`${where}: the value ${String(value)} is not in the range ${dim.min} to ${dim.max}.`);
  if (dim.integer === true && !Number.isSafeInteger(value)) throw new RangeError(`${where}: the value ${value} is not an integer.`);
}

/** This function gives `log(a / b)` for `a` and `b` above 0, also when the quotient is above the largest double or below the smallest. */
function logOfRatio(a: number, b: number): number {
  const ratio = a / b;
  return ratio > 0 && ratio < Number.POSITIVE_INFINITY ? Math.log(ratio) : Math.log(a) - Math.log(b);
}

/** This function gives the geometric mean of `a` and `b` above 0. Their product can be above the largest double or below the smallest normal double. */
function geometricMean(a: number, b: number): number {
  const product = a * b;
  return product >= 2 ** -1022 && product < Number.POSITIVE_INFINITY ? Math.sqrt(product) : Math.sqrt(a) * Math.sqrt(b);
}

/** This function tells if a bisection on a dimension can stop: the values `good` and `bad` are near enough. */
function near(dim: Dimension, good: number, bad: number, tolerance: number): boolean {
  if (dim.integer === true) return Math.abs(good - bad) <= 1;
  if (dim.scale === "log") return Math.abs(logOfRatio(good, bad)) <= tolerance * logOfRatio(dim.max, dim.min);
  return Math.abs(good - bad) <= tolerance * (dim.max - dim.min);
}

/** This function gives the value between `bad` and `good` for the next check: the middle on the scale of the dimension. */
function middle(dim: Dimension, good: number, bad: number): number {
  if (dim.scale === "log") {
    const mid = geometricMean(good, bad);
    return dim.integer === true ? Math.round(mid) : mid;
  }
  return dim.integer === true ? bad + Math.trunc((good - bad) / 2) : bad + (good - bad) / 2;
}

/** The search for the edge of a failure in one dimension. A value that fails moves toward the target. */
interface Search {
  /** The value of the next check, or `undefined` when the search is near enough to the edge. */
  readonly next: () => unknown;
  /** This function takes the result of the check of the value of `next`: `true` for a point that fails. */
  readonly take: (failed: boolean) => void;
}

/** This function makes the bisection of a dimension with no distribution. The value `good` fails, and the value `bad` does not. */
function rangeSearch(dim: Dimension, good: number, bad: number, tolerance: number): Search {
  let mid = good;
  return {
    next: () => {
      if (near(dim, good, bad, tolerance)) return undefined;
      mid = middle(dim, good, bad);
      return mid === good || mid === bad ? undefined : mid;
    },
    take: (failed) => {
      if (failed) good = mid;
      else bad = mid;
    },
  };
}

/**
 * This function makes the bisection of a dimension with a distribution. It halves the probability between the two values, so each
 * check has a value that the family gives. A probability with the value `good` or `bad` needs no check.
 */
function lawSearch(dim: Dimension, law: Law, good: number, bad: number, tolerance: number): Search {
  const up = bad < good;
  let goodAt = rankOf(law, good) ?? BELOW_ONE;
  let badAt = rankOf(law, bad) ?? BELOW_ONE;
  let mid = good;
  let midAt = goodAt;
  return {
    next: () => {
      for (;;) {
        const width = Math.abs(goodAt - badAt);
        if (law.exact ? dim.integer === true && near(dim, good, bad, tolerance) : width <= tolerance && near(dim, good, bad, tolerance)) return undefined;
        midAt = badAt + (goodAt - badAt) / 2;
        if (width <= LAST_BIT || midAt === goodAt || midAt === badAt) return undefined;
        mid = law.map(midAt);
        if (up ? mid >= good : mid <= good) goodAt = midAt;
        else if (up ? mid <= bad : mid >= bad) badAt = midAt;
        else return mid;
      }
    },
    take: (failed) => {
      if (failed) [good, goodAt] = [mid, midAt];
      else [bad, badAt] = [mid, midAt];
    },
  };
}

/** This function makes the search of a list of levels: each level before the present one, in the order of the list. The first level that fails ends it. */
function levelSearch(dim: LevelsDimension, from: unknown): Search {
  const last = dim.levels.indexOf(from);
  let at = 0;
  return {
    next: () => (++at < last ? dim.levels[at] : undefined),
    take: (failed) => {
      if (failed) at = last;
    },
  };
}

/**
 * This generator is the core of a shrink. It gives each point to check, and it takes `true` back for a point that fails.
 * Its return value is the result.
 */
function* shrinkCore<D extends SpaceDimension>(family: InputFamily<D>, first: PointOf<D>, options: ShrinkOptions): Generator<PointOf<D>, Shrunk<ValueOf<D>>, boolean> {
  type V = ValueOf<D>;
  const maxChecks = options.maxChecks ?? SHRINK_CHECKS;
  const tolerance = options.tolerance ?? SHRINK_TOLERANCE;
  checkWhole("shrinkPoint", "maxChecks", maxChecks, 1);
  if (!(tolerance > 0 && tolerance < 1)) throw new RangeError(`shrinkPoint: the tolerance is above 0 and below 1, not ${tolerance}.`);
  familyNames(family);
  for (const dim of family.dimensions) checkValue(family.name, dim, first[dim.name]);
  // Each dimension with its target, its search and the test of a small move. The laws are made one time.
  const parts = family.dimensions.map((dimension) => {
    const dim: SpaceDimension = dimension;
    if (hasLevels(dim)) return { name: dim.name, target: dim.levels[0], search: (from: unknown): Search => levelSearch(dim, from), small: () => false };
    const law = lawOf(family.name, dim, options.random);
    return {
      name: dim.name,
      target: law === undefined ? nearestToZero(dim) : lawTarget(dim, law),
      search: (from: unknown, target: unknown): Search =>
        law === undefined ? rangeSearch(dim, from as number, target as number, tolerance) : lawSearch(dim, law, from as number, target as number, tolerance),
      // A move of a double within the tolerance starts no new round. Else each round can move it a little, until the budget ends.
      small: (from: unknown, to: unknown): boolean => dim.integer !== true && law?.exact !== true && near(dim, to as number, from as number, tolerance),
    };
  });
  let point = { ...first } as Readonly<Record<string, V>>;
  const steps: ShrinkStep<V>[] = [];
  let checks = 1;
  if (!(yield point)) throw new RangeError(`shrinkPoint: the first point of ${family.name} does not fail.`);
  const result = (exhausted: boolean): Shrunk<V> => ({ point, steps, checks, exhausted });
  // The function `move` keeps a value that failed, and records the step.
  const move = (name: string, from: V, to: V): void => {
    point = { ...point, [name]: to };
    steps.push({ dimension: name, from, to });
  };
  for (let moved = true; moved; ) {
    moved = false;
    for (const { name, target, search, small } of parts) {
      const from = point[name] as V;
      if (Object.is(from, target) || from === target) continue;
      if (checks >= maxChecks) return result(true);
      checks++;
      if (yield { ...point, [name]: target as V }) {
        move(name, from, target as V);
        moved = true;
        continue;
      }
      // The first value fails, and the target does not fail. The search goes to the edge of the failure between the two.
      const edge = search(from, target);
      let good = from;
      let ended = false;
      for (let mid = edge.next(); mid !== undefined; mid = edge.next()) {
        if (checks >= maxChecks) {
          ended = true;
          break;
        }
        checks++;
        const failed = yield { ...point, [name]: mid as V };
        if (failed) good = mid as V;
        edge.take(failed);
      }
      if (good !== from) {
        move(name, from, good);
        if (!small(from, good)) moved = true;
      }
      if (ended) return result(true);
    }
  }
  return result(false);
}

/**
 * This function shrinks a point of a family that fails. Each dimension moves toward `shrinkTarget`, while the point still fails.
 * - In each round, each dimension first tries its target. Then a bisection on the scale of the dimension finds the edge of the failure.
 * - With a distribution, the bisection is on the probability. Thus each value that it tries is a value that the family gives.
 * - A dimension of levels tries each level before the present one, in the order of the list.
 * - The rounds continue until a round has no move, or until the budget of checks ends.
 * - The function `fails` gives `true` for a point that fails. A first point that does not fail is a `RangeError`.
 * - The shrink has no random draws. Thus the same point and the same function give the same result.
 */
export function shrinkPoint<D extends SpaceDimension = Dimension>(family: InputFamily<D>, point: PointOf<D>, fails: (point: PointOf<D>) => boolean, options: ShrinkOptions = {}): Shrunk<ValueOf<D>> {
  const core = shrinkCore(family, point, options);
  let next = core.next();
  while (next.done !== true) next = core.next(fails(next.value) === true);
  return next.value;
}

/** This function is `shrinkPoint` for a function `fails` that gives a promise, for example a check in a child process. */
export async function shrinkPointAsync<D extends SpaceDimension = Dimension>(
  family: InputFamily<D>,
  point: PointOf<D>,
  fails: (point: PointOf<D>) => boolean | Promise<boolean>,
  options: ShrinkOptions = {},
): Promise<Shrunk<ValueOf<D>>> {
  const core = shrinkCore(family, point, options);
  let next = core.next();
  while (next.done !== true) next = core.next((await fails(next.value)) === true);
  return next.value;
}
