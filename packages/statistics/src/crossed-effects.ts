/**
 * The fit of values with two crossed groups, for example the noise of a run with its gate and its CPU model. Each value has a
 * row and a column. A few values in each cell are not sufficient for a mean of the cell alone. This fit pools the cells in part:
 * a cell reads its own values, the other values of its row and of its column, and the mean of all values.
 */
import { betaShares } from "@mark1russell7/rigor-generators";
import { factor, factorSolve } from "./ridge.ts";

/** One value with its two groups. */
export interface CrossedValue {
  readonly row: string;
  readonly column: string;
  readonly value: number;
}

/** The options of `crossedEffects`. */
export interface CrossedEffectsOptions {
  /** The count of the steps of each of the three ratios in the grid. The default is 7, thus 343 points. */
  readonly steps?: number;
}

/** The options of a prediction. */
export interface CrossedPredictOptions {
  /** The share of the law between `low` and `high`. The default is 0.95. */
  readonly level?: number;
  /** With `"next"`, the prediction is for the next value of the cell. With `"mean"`, it is for the mean of the cell. The default is `"next"`. */
  readonly of?: "next" | "mean";
}

/** The prediction for one cell. */
export interface CrossedPrediction {
  /** The mean of the law. */
  readonly estimate: number;
  /** The end of the law with `(1 - level) / 2` of the law below it. */
  readonly low: number;
  /** The end of the law with `(1 - level) / 2` of the law above it. */
  readonly high: number;
  /** The count of the values of the cell. */
  readonly values: number;
  /** The count of the values of the row, in each column. It is 0 for a new row. */
  readonly rowValues: number;
  /** The count of the values of the column, in each row. It is 0 for a new column. */
  readonly columnValues: number;
}

/** The fit of `crossedEffects`. */
export interface CrossedEffects {
  /** The count of the values. */
  readonly count: number;
  /** The standard deviations of the four effects: the mean over the law of the fit. */
  readonly sd: {
    /** The effect of a row, in each of its columns. */
    readonly row: number;
    /** The effect of a column, in each of its rows. */
    readonly column: number;
    /** The effect of one cell apart from its row and its column. */
    readonly cell: number;
    /** The difference of one value from the mean of its cell. */
    readonly value: number;
  };
  /** This function gives the prediction for a cell. A new row or a new column has no effect of its own, so its interval is wider. */
  readonly predict: (row: string, column: string, options?: CrossedPredictOptions) => CrossedPrediction;
}

/** One cell of the values. */
interface Cell {
  readonly row: string;
  readonly column: string;
  readonly n: number;
  readonly mean: number;
}

/** One point of the grid of the ratios, with the facts that a prediction reads. */
interface GridPoint {
  readonly weight: number;
  /** The squares of the ratios of the row, column and cell effects to the difference of one value. */
  readonly ratios: readonly [number, number, number];
  readonly lower: Float64Array;
  /** The mean of all values, and the variance of one value. */
  readonly centre: number;
  readonly variance: number;
  /** The inverse covariance times a list of ones, and its sum. */
  readonly ones: Float64Array;
  readonly onesSum: number;
  /** The inverse covariance times the differences of the cells from the centre. */
  readonly solved: Float64Array;
}

/** A point below this share of the largest weight does not change a prediction in its first digits. */
const LEAST_WEIGHT = 1e-6;

const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] as number) * (b[i] as number);
  return sum;
};

/** This function gives the share of the Student t law below `t`. */
function tBelow(t: number, df: number): number {
  const square = t * t;
  const above = betaShares(square / (square + df), df / (square + df), 0.5, df / 2).above / 2;
  return t < 0 ? above : 1 - above;
}

/** This function gives the covariance of two cells for the ratios of a grid point. */
const shared = (ratios: readonly [number, number, number], a: Pick<Cell, "row" | "column">, b: Pick<Cell, "row" | "column">): number => {
  const row = a.row === b.row;
  const column = a.column === b.column;
  return (row ? ratios[0] : 0) + (column ? ratios[1] : 0) + (row && column ? ratios[2] : 0);
};

/** This function gives the cells of the values, and the sum of the squares in the cells. */
function cellsOf(values: readonly CrossedValue[]): { cells: Cell[]; within: number } {
  const groups = new Map<string, CrossedValue[]>();
  for (const value of values) {
    if (typeof value.row !== "string" || typeof value.column !== "string") throw new RangeError("crossedEffects: the row and the column of a value are strings.");
    if (!Number.isFinite(value.value)) throw new RangeError(`crossedEffects: a value is a finite number, not ${value.value}.`);
    const key = JSON.stringify([value.row, value.column]);
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [value]);
    else list.push(value);
  }
  let within = 0;
  const cells = [...groups.values()].map((list): Cell => {
    const mean = list.reduce((sum, v) => sum + v.value, 0) / list.length;
    for (const v of list) within += (v.value - mean) ** 2;
    return { row: list[0]!.row, column: list[0]!.column, n: list.length, mean };
  });
  return { cells, within };
}

/** This function fits one point of the grid. The weight is the logarithm of the likelihood of the ratios, with the mean and the variance integrated out. */
function gridPoint(cells: readonly Cell[], within: number, count: number, ratios: readonly [number, number, number]): GridPoint | undefined {
  const k = cells.length;
  const lower = new Float64Array(k * k);
  for (let i = 0; i < k; i++) {
    for (let j = 0; j <= i; j++) lower[i * k + j] = shared(ratios, cells[i]!, cells[j]!) + (i === j ? 1 / cells[i]!.n : 0);
  }
  if (!factor(lower, k)) return undefined;
  let logDeterminant = 0;
  for (let i = 0; i < k; i++) logDeterminant += 2 * Math.log(lower[i * k + i] as number);
  const ones = factorSolve(lower, new Float64Array(k).fill(1), k);
  const onesSum = ones.reduce((sum, v) => sum + v, 0);
  const means = cells.map((cell) => cell.mean);
  const centre = dot(ones, means) / onesSum;
  const differences = means.map((mean) => mean - centre);
  const solved = factorSolve(lower, differences, k);
  const squares = within + dot(differences, solved);
  const weight = -0.5 * logDeterminant - 0.5 * Math.log(onesSum) - 0.5 * (count - 1) * Math.log(squares);
  return { weight, ratios, lower, centre, variance: squares / (count - 1), ones, onesSum, solved };
}

/**
 * This function fits values with crossed rows and columns by partial pooling.
 *
 * - The model of a value is `mean + row effect + column effect + cell effect + difference`. Each effect has a normal law with its own standard deviation.
 * - The three ratios of the standard deviations of the effects to that of the difference have a grid. A ratio is `u / (1 - u)`, with `u` at equal steps
 *   between 0 and 1. Each step has the same weight before the values.
 * - The mean and the variance of the difference leave the fit by their exact integrals. Thus a prediction is a sum of Student t laws, one for each grid point.
 *   Its interval holds what the fit does not know about the ratios, also with few rows and columns.
 * - A row or a column with no value starts from the mean of all values, with the full spread of the effect.
 *
 * The cost is one Cholesky factor of the cells for each grid point. The function uses no random numbers.
 *
 * @param values - The values, 3 or more, that are not all equal
 * @param options - The size of the grid
 * @throws RangeError when a value is not finite, when there are fewer than 3 values, or when all values are equal
 */
export function crossedEffects(values: readonly CrossedValue[], options: CrossedEffectsOptions = {}): CrossedEffects {
  const steps = options.steps ?? 7;
  if (!(Number.isSafeInteger(steps) && steps >= 1)) throw new RangeError(`crossedEffects: the steps are a whole number of 1 or more, not ${steps}.`);
  if (values.length < 3) throw new RangeError(`crossedEffects: the fit needs 3 values or more, not ${values.length}.`);
  const { cells, within } = cellsOf(values);
  if (values.every((v) => v.value === values[0]!.value)) throw new RangeError("crossedEffects: all values are equal, so they give no spread.");
  const count = values.length;
  const axis = Array.from({ length: steps }, (_, i) => {
    const u = (i + 0.5) / steps;
    return (u / (1 - u)) ** 2;
  });
  const points: GridPoint[] = [];
  for (const row of axis) for (const column of axis) for (const cell of axis) points.push(...[gridPoint(cells, within, count, [row, column, cell])].filter((p) => p !== undefined));
  const top = Math.max(...points.map((p) => p.weight));
  const kept = points.map((p) => ({ ...p, weight: Math.exp(p.weight - top) })).filter((p) => p.weight >= LEAST_WEIGHT);
  const total = kept.reduce((sum, p) => sum + p.weight, 0);
  const grid = kept.map((p) => ({ ...p, weight: p.weight / total }));
  const df = count - 1;
  const mean = (of: (p: GridPoint) => number): number => grid.reduce((sum, p) => sum + p.weight * of(p), 0);

  const predict = (row: string, column: string, predictOptions: CrossedPredictOptions = {}): CrossedPrediction => {
    const level = predictOptions.level ?? 0.95;
    if (!(level > 0 && level < 1)) throw new RangeError(`crossedEffects: the level is above 0 and below 1, not ${level}.`);
    const more = predictOptions.of === "mean" ? 0 : 1;
    const laws = grid.map((p) => {
      const with_ = Float64Array.from(cells, (cell) => shared(p.ratios, cell, { row, column }));
      const solved = factorSolve(p.lower, with_, cells.length);
      const rest = 1 - dot(p.ones, with_);
      const factorOf = p.ratios[0] + p.ratios[1] + p.ratios[2] - dot(with_, solved) + (rest * rest) / p.onesSum + more;
      return { weight: p.weight, centre: p.centre + dot(with_, p.solved), scale: Math.sqrt(Math.max(factorOf, 0) * p.variance) };
    });
    const below = (x: number): number => laws.reduce((sum, law) => sum + law.weight * tBelow((x - law.centre) / law.scale, df), 0);
    const estimate = laws.reduce((sum, law) => sum + law.weight * law.centre, 0);
    const width = Math.max(...laws.map((law) => law.scale));
    const end = (share: number): number => {
      let low = estimate - width;
      let high = estimate + width;
      while (below(low) > share) low -= high - low;
      while (below(high) < share) high += high - low;
      while (high - low > 1e-9 * width) {
        const middle = (low + high) / 2;
        if (middle === low || middle === high) break;
        if (below(middle) < share) low = middle;
        else high = middle;
      }
      return (low + high) / 2;
    };
    const sum = (of: (cell: Cell) => boolean): number => cells.filter(of).reduce((n, cell) => n + cell.n, 0);
    return {
      estimate,
      low: end((1 - level) / 2),
      high: end((1 + level) / 2),
      values: sum((cell) => cell.row === row && cell.column === column),
      rowValues: sum((cell) => cell.row === row),
      columnValues: sum((cell) => cell.column === column),
    };
  };
  const sdOf = (at: 0 | 1 | 2): number => mean((p) => Math.sqrt((p.ratios[at] as number) * p.variance));
  return { count, sd: { row: sdOf(0), column: sdOf(1), cell: sdOf(2), value: mean((p) => Math.sqrt(p.variance)) }, predict };
}
