// Input families and the designs that draw their points. A design gives points of the unit cube. `familyMap`
// takes each point to a point of the family: a value from the range of each dimension.
import { checkWhole } from "./checks.ts";
import type { DistributionSpec } from "./distributions.ts";
import { distributionOf, nextDown, nextUp, type TailDistribution } from "./quantiles.ts";
import type { Random } from "./random.ts";

/** One dimension of an input family with a range of numbers. */
export interface Dimension {
  /** The name of the dimension. It is a key of each point. */
  readonly name: string;
  /** The smallest value. */
  readonly min: number;
  /** The largest value. A uniform or log dimension that is not `integer` gets values from `min` to `max`. It gets `max` only by rounding, in a range with few doubles. */
  readonly max: number;
  /**
   * The distribution of the values, cut to the range. Without it, the values are uniform in the range. In a far upper tail, the
   * probability of the range has few digits, so the dimension gives fewer different values.
   */
  readonly distribution?: DistributionSpec;
  /** With `log`, the logarithm of the value is uniform. `min` must be above 0. A dimension with a distribution has no scale. */
  readonly scale?: "linear" | "log";
  /** With `true`, each value is an integer. `min` and `max` must be integers. */
  readonly integer?: boolean;
}

/** One dimension of an input family with a list of levels, for example the names of some strategies. Each level has the same probability. */
export interface LevelsDimension<L = unknown> {
  /** The name of the dimension. It is a key of each point. */
  readonly name: string;
  /** The levels, one or more. A shrink goes toward the first level, so put the simplest level first. */
  readonly levels: readonly L[];
}

/** A dimension of each kind: a range of numbers, a distribution of numbers, or a list of levels. */
export type SpaceDimension = Dimension | LevelsDimension;

/** An input family: its name and its dimensions. By default, each dimension has numbers. */
export interface InputFamily<D extends SpaceDimension = Dimension> {
  readonly name: string;
  readonly dimensions: readonly D[];
}

/** The type of the values of a dimension: the type of its levels, or a number. */
export type ValueOf<D extends SpaceDimension> = D extends LevelsDimension<infer L> ? L : number;

/** One point of a family: one value for each dimension, by name. */
export type PointOf<D extends SpaceDimension> = Readonly<Record<string, ValueOf<D>>>;

/** One point of a family of numbers: one value for each dimension, by name. */
export type Point = PointOf<Dimension>;

/** The Saltelli design: the matrices `a` and `b`, and for each dimension `i` the matrix `ab[i]`. */
export interface SaltelliDesign<T = number> {
  /** The first matrix: one row for each point, and one column for each dimension. */
  readonly a: T[][];
  /** The second matrix, with its own draws and the same shape as `a`. */
  readonly b: T[][];
  /** `ab[i]` is `a` with the column `i` of `b`. */
  readonly ab: T[][][];
}

/** The outputs of a model for one row of each matrix of a Saltelli design. It is a `SaltelliRow` of `@mark1russell7/rigor-statistics`. */
export interface SaltelliOutputs {
  /** The output of the row of `a`. */
  readonly a: number;
  /** The output of the row of `b`. */
  readonly b: number;
  /** The output of the row of `ab[i]` for each dimension `i`. */
  readonly ab: number[];
}

/** This function tells if a dimension has a list of levels. */
export function hasLevels(dim: SpaceDimension): dim is LevelsDimension {
  return "levels" in dim;
}

const BELOW_ONE = 1 - Number.EPSILON / 2;

/** This function keeps a value below 1. A sum of a stratum and a draw can round up to 1. */
function belowOne(x: number): number {
  return x < 1 ? x : BELOW_ONE;
}

/**
 * This function examines a dimension of a family. A range that is not finite and a range that starts above its end are each a
 * `RangeError`. An integer dimension without integer ends, a bad scale and a list with no level are too.
 */
export function checkDimension(family: string, dim: SpaceDimension): void {
  const where = `${family}.${dim.name}`;
  if (hasLevels(dim)) {
    if (dim.levels.length === 0) throw new RangeError(`${where}: the list of the levels is empty.`);
    return;
  }
  if (!Number.isFinite(dim.min) || !Number.isFinite(dim.max)) throw new RangeError(`${where}: the range ${dim.min} to ${dim.max} is not a finite range.`);
  if (dim.min > dim.max) throw new RangeError(`${where}: the range ${dim.min} to ${dim.max} starts above its end.`);
  if (dim.integer === true && (!Number.isSafeInteger(dim.min) || !Number.isSafeInteger(dim.max))) {
    throw new RangeError(`${where}: an integer dimension needs integer ends, not ${dim.min} and ${dim.max}.`);
  }
  if (dim.distribution !== undefined && dim.scale !== undefined) throw new RangeError(`${where}: a dimension with a distribution has no scale.`);
  if (dim.scale !== undefined && dim.scale !== "linear" && dim.scale !== "log") throw new RangeError(`${where}: the scale is "linear" or "log", not ${String(dim.scale)}.`);
  if (dim.scale === "log" && !(dim.min > 0)) throw new RangeError(`${where}: a log scale needs a minimum above 0, not ${dim.min}.`);
}

/** This function examines a dimension and gives the map from a uniform number in [0, 1) to a value of the dimension. */
function valueMap(family: string, dim: SpaceDimension, r: Random): (u: number) => unknown {
  if (!hasLevels(dim)) return dimensionMap(family, dim, r);
  checkDimension(family, dim);
  const { levels } = dim;
  // For a long list, the product of a number near 1 can round up to the length.
  return (u) => levels[Math.min(levels.length - 1, Math.floor(u * levels.length))];
}

/** This function is `valueMap` for a dimension of numbers. A larger number in [0, 1) gives the same value or a larger one. */
export function dimensionMap(family: string, dim: Dimension, r: Random): (u: number) => number {
  const where = `${family}.${dim.name}`;
  checkDimension(family, dim);
  // An integer dimension takes the floor of a value from [min, max + 1).
  const end = dim.integer === true ? dim.max + 1 : dim.max;
  const top = dim.integer === true ? nextDown(end) : end;
  const whole = (x: number): number => (dim.integer === true ? Math.min(dim.max, Math.floor(x)) : x);
  const clamp = (x: number): number => Math.min(top, Math.max(dim.min, x));
  if (dim.distribution !== undefined) {
    const d = distributionOf(dim.distribution, r);
    const low = d.cdf(nextDown(dim.min));
    const high = d.cdf(top);
    if (!(high > low)) {
      const tail = tailMap(d, dim.min, top);
      if (tail === undefined) throw new RangeError(`${where}: the distribution has no probability from ${dim.min} to ${dim.max}.`);
      return (u) => whole(clamp(tail(u)));
    }
    // A discrete quantile at `low` can be a value below `min`. The smallest value above `low` is then the first value in the range.
    const first = d.quantile(nextUp(low));
    return (u) => {
      const x = d.quantile(low + u * (high - low));
      return whole(clamp(x < dim.min ? first : x));
    };
  }
  if (dim.scale === "log") {
    // The form `min * exp(u * span)` gives `min` exactly at 0.
    const span = Math.log(end / dim.min);
    if (Number.isFinite(span)) return (u) => whole(clamp(dim.min * Math.exp(u * span)));
    // The quotient of the ends is above the largest double, so the logs of the two ends give the span.
    const start = Math.log(dim.min);
    const wide = Math.log(end) - start;
    return (u) => (u === 0 ? dim.min : whole(clamp(Math.exp(start + u * wide))));
  }
  const width = end - dim.min;
  if (!Number.isFinite(width)) throw new RangeError(`${where}: the width of the range ${dim.min} to ${dim.max} is above the largest number.`);
  return (u) => whole(clamp(dim.min + u * width));
}

/**
 * This function gives the map of a dimension far in the upper tail of a law. There, `cdf` rounds to 1 at both ends of the range. The
 * probabilities above the values keep their digits there. With no probability in the range, it gives `undefined`.
 */
function tailMap(d: TailDistribution, min: number, top: number): ((u: number) => number) | undefined {
  const above = d.survival(nextDown(min));
  const rest = d.survival(top);
  if (!(above > rest)) return undefined;
  // As in `dimensionMap`, a discrete law can give a value below `min` at the first probability.
  const first = d.survivalQuantile(nextDown(above));
  return (u) => {
    const x = d.survivalQuantile(above - u * (above - rest));
    return x < min ? first : x;
  };
}

/**
 * This function gives the names of the dimensions of a family. A family with no dimension is a `RangeError`. A name that
 * is empty or not unique is also a `RangeError`.
 */
export function familyNames(family: InputFamily<SpaceDimension>): string[] {
  if (family.dimensions.length === 0) throw new RangeError(`${family.name}: a family needs one dimension or more.`);
  const names = family.dimensions.map((d) => d.name);
  const twice = names.find((n, i) => n === "" || names.indexOf(n) !== i);
  if (twice !== undefined) throw new RangeError(`${family.name}: the dimension name "${twice}" is empty or not unique.`);
  return names;
}

/**
 * This function gives the map from a point of the unit cube to a point of the family. Coordinate `i` gives the value of
 * dimension `i`. The parameters of each distribution come from `r.fork("dimension:" + name)` one time. Thus the
 * same seed gives the same map, and a new dimension does not change the others. A dimension of levels divides [0, 1) into equal
 * parts, one for each level in the order of the list.
 */
export function familyMap<D extends SpaceDimension = Dimension>(family: InputFamily<D>, r: Random): (unit: readonly number[]) => PointOf<D> {
  const names = familyNames(family);
  const maps = family.dimensions.map((d) => valueMap(family.name, d, r.fork(`dimension:${d.name}`)));
  return (unit) => {
    if (unit.length !== maps.length) throw new RangeError(`${family.name}: a point needs ${maps.length} coordinates, not ${unit.length}.`);
    const point: Record<string, unknown> = {};
    maps.forEach((map, i) => {
      const u = unit[i]!;
      if (!(u >= 0 && u < 1)) throw new RangeError(`${family.name}: coordinate ${i} is ${u}, and it must be from 0 to below 1.`);
      const name = names[i]!;
      // A plain write to this one name changes the prototype of the point, and the value is lost.
      if (name === "__proto__") Object.defineProperty(point, name, { value: map(u), enumerable: true, configurable: true, writable: true });
      else point[name] = map(u);
    });
    return point as PointOf<D>;
  };
}

/** This function gives the points of the family at the points of a unit design. */
export function familyPoints<D extends SpaceDimension = Dimension>(family: InputFamily<D>, unit: readonly (readonly number[])[], r: Random): PointOf<D>[] {
  const map = familyMap(family, r);
  return unit.map((point) => map(point));
}

/**
 * This function gives the levels of each dimension of a family, for `coveringRows`, `matrixRows` and `tupleCoverage`. A dimension
 * of levels keeps its list. A dimension of numbers gets one value from the middle of each of `strata` equal parts of its probability,
 * and equal values are one level. Thus one family gives the space of a covering array and the space of a design.
 * The parameters of a distribution come from `r`, as in `familyMap`.
 */
export function familyLevels<D extends SpaceDimension = Dimension>(family: InputFamily<D>, strata: number, r: Random): Record<string, ValueOf<D>[]> {
  checkWhole("familyLevels", "strata", strata, 1);
  const names = familyNames(family);
  return Object.fromEntries(
    family.dimensions.map((dim, i) => {
      const map = valueMap(family.name, dim, r.fork(`dimension:${dim.name}`));
      const values = hasLevels(dim) ? dim.levels : Array.from({ length: strata }, (_, k) => map((k + 0.5) / strata));
      return [names[i]!, [...new Set(values)] as ValueOf<D>[]];
    }),
  );
}

/** This function gives `n` independent uniform points of the unit cube in `d` dimensions. The draws go row by row. */
export function randomDesign(n: number, d: number, r: Random): number[][] {
  checkWhole("randomDesign", "n", n, 1);
  checkWhole("randomDesign", "d", d, 1);
  return Array.from({ length: n }, () => Array.from({ length: d }, () => r.next()));
}

/**
 * This function gives a Latin hypercube of `n` points in `d` dimensions. Each column has exactly one point in each of
 * the `n` strata `[k/n, (k+1)/n)`. For each column, the draws are one shuffle of the strata, then one draw in each point.
 */
export function latinHypercube(n: number, d: number, r: Random): number[][] {
  checkWhole("latinHypercube", "n", n, 1);
  checkWhole("latinHypercube", "d", d, 1);
  const rows = Array.from({ length: n }, () => new Array<number>(d));
  const strata = Array.from({ length: n }, (_, k) => k);
  for (let j = 0; j < d; j++) {
    const order = r.shuffle(strata);
    for (let i = 0; i < n; i++) rows[i]![j] = belowOne((order[i]! + r.next()) / n);
  }
  return rows;
}

/**
 * This function gives a stratified grid: `strata` strata on each axis, so `strata^d` cells, and one uniform point in
 * each cell. The cells go in the order of their index in base `strata`, with the first dimension as the last digit.
 */
export function stratifiedDesign(strata: number, d: number, r: Random, limit = 1_000_000): number[][] {
  checkWhole("stratifiedDesign", "strata", strata, 1);
  checkWhole("stratifiedDesign", "d", d, 1);
  const n = strata ** d;
  if (n > limit) throw new RangeError(`stratifiedDesign: ${strata}^${d} = ${n} cells is above the limit ${limit}.`);
  return Array.from({ length: n }, (_, cell) => {
    let rest = cell;
    return Array.from({ length: d }, () => {
      const k = rest % strata;
      rest = Math.floor(rest / strata);
      return belowOne((k + r.next()) / strata);
    });
  });
}

/**
 * This function gives the matrix `AB_i` of a Saltelli design: the matrix `a` with the column `i` of `b`. The rows can hold values of
 * each type, thus it also serves a design over the points of a family. `saltelliDesign` and `sobolIndices` of
 * `@mark1russell7/rigor-statistics` use it. A caller with many columns can make one matrix at a time.
 */
export function mixColumn<T>(a: readonly (readonly T[])[], b: readonly (readonly T[])[], i: number): T[][] {
  if (a.length !== b.length) throw new RangeError(`mixColumn: a has ${a.length} rows, and b has ${b.length}.`);
  return a.map((row, k) => {
    const other = b[k]!;
    if (!(i in row) || !(i in other)) throw new RangeError(`mixColumn: row ${k} has no column ${i}.`);
    const mixed = [...row];
    mixed[i] = other[i]!;
    return mixed;
  });
}

/**
 * This function gives the output of a model for each row of a Saltelli design. Its result is the input of `saltelliIndices` of
 * `@mark1russell7/rigor-statistics`, which gives the Sobol indices of each dimension. The model gets each row of `a`, then each row
 * of `b`, then the rows of each matrix `ab[i]`.
 */
export function saltelliOutputs<T>(design: SaltelliDesign<T>, model: (row: readonly T[]) => number): SaltelliOutputs[] {
  const a = design.a.map((row) => model(row));
  const b = design.b.map((row) => model(row));
  const ab = design.ab.map((matrix) => matrix.map((row) => model(row)));
  return a.map((output, k) => ({ a: output, b: b[k]!, ab: ab.map((outputs) => outputs[k]!) }));
}

/**
 * This function gives the Saltelli design for the Sobol indices of a model with `d` inputs: `a`, `b` and the `d`
 * matrices `ab`. The design has `n * (d + 2)` points for the model. `a` comes from `r.fork("A")`, and `b` comes
 * from `r.fork("B")`. With `base` `"latin"`, each is a Latin hypercube.
 */
export function saltelliDesign(n: number, d: number, r: Random, base: "random" | "latin" = "random"): SaltelliDesign {
  if (base !== "random" && base !== "latin") throw new RangeError(`saltelliDesign: base is "random" or "latin", not ${String(base)}.`);
  const make = base === "latin" ? latinHypercube : randomDesign;
  const a = make(n, d, r.fork("A"));
  const b = make(n, d, r.fork("B"));
  const ab = Array.from({ length: d }, (_, i) => mixColumn(a, b, i));
  return { a, b, ab };
}

/**
 * This function gives a design of one dimension at a time: one block of `n` points for each dimension, in the order of the
 * dimensions. In the block of a dimension, the dimension takes the values of a Latin column of `n` strata. Each other
 * dimension keeps its value in `base`. The column of a dimension comes from `r.fork("column:" + name)`, and the map comes
 * from `familyMap(family, r)`. Thus a new dimension does not change the blocks of the others. A base value can be out of
 * the range of its dimension, for example 0 for a log dimension. A base with no finite value for a dimension is a `RangeError`.
 * A fraction for an integer dimension, a base value that is not a level, and a base value with no dimension are also a `RangeError`.
 */
export function oneAtATimePoints<D extends SpaceDimension = Dimension>(family: InputFamily<D>, n: number, base: PointOf<D>, r: Random): PointOf<D>[] {
  checkWhole("oneAtATimePoints", "n", n, 1);
  const map = familyMap(family, r);
  const names = familyNames(family);
  const extra = Object.keys(base).find((name) => !names.includes(name));
  if (extra !== undefined) throw new RangeError(`${family.name}: the base gives "${extra}", and the family has no dimension with this name.`);
  for (const dim of family.dimensions) {
    const value: unknown = base[dim.name];
    if (hasLevels(dim) ? !dim.levels.includes(value) : !Number.isFinite(value) || ((dim as Dimension).integer === true && !Number.isInteger(value))) {
      throw new RangeError(`${family.name}.${dim.name}: the base value ${String(value)} is not a value of the dimension.`);
    }
  }
  return names.flatMap((name, i) =>
    latinHypercube(n, 1, r.fork(`column:${name}`)).map(([u]) => {
      const unit = names.map(() => 0);
      unit[i] = u!;
      const moved = map(unit)[name]!;
      return Object.fromEntries(names.map((each) => [each, each === name ? moved : base[each]!])) as PointOf<D>;
    }),
  );
}
