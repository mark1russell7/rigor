/**
 * The estimators of the Sobol indices from the outputs of a Saltelli design (Saltelli and others, 2010).
 * The design has two independent matrices A and B of N rows. It also has one matrix `AB_i` for each factor `i`.
 * `AB_i` is A with the column `i` of B.
 *
 * `sobolIndices` makes the design and evaluates a fitted model on it. `saltelliIndices` takes the outputs of a design that the caller ran,
 * for example the measured score of each config.
 */

/** The outputs of one row of a Saltelli design. */
export interface SaltelliRow {
  /** The output of the row of A. */
  readonly a: number;
  /** The output of the row of B. */
  readonly b: number;
  /** The output of the row of `AB_i` for each factor `i`. Each row has the same factors in the same order. */
  readonly ab: readonly number[];
}

/** The two Sobol indices of one factor of a Saltelli design. */
export interface SaltelliIndex {
  /** The first-order index: the estimator of Saltelli (2010). */
  readonly first: number;
  /** The total index: the estimator of Jansen (1999). */
  readonly total: number;
}

/** The outputs of the matrices, as the model gives them. The estimators subtract the mean where they use it. */
export interface Outputs {
  readonly a: Float64Array;
  readonly b: Float64Array;
  /** The outputs of `AB_i` for each dimension `i`. */
  readonly ab: readonly Float64Array[];
}

/**
 * This function gives the variance and the indices from the rows `rows`. A variance of 0 gives each index as 0.
 * The value `constant` is true when each output is equal to the first output.
 */
export function estimate(outputs: Outputs, rows: readonly number[] | null, n: number, constant: boolean): { mean: number; variance: number; first: number[]; total: number[] } {
  const d = outputs.ab.length;
  const at = (j: number): number => (rows === null ? j : (rows[j] as number));
  let sum = 0;
  for (let j = 0; j < n; j++) sum += (outputs.a[at(j)] as number) + (outputs.b[at(j)] as number);
  const mean = sum / (2 * n);
  let square = 0;
  for (let j = 0; j < n; j++) {
    const ea = (outputs.a[at(j)] as number) - mean;
    const eb = (outputs.b[at(j)] as number) - mean;
    square += ea * ea + eb * eb;
  }
  const variance = constant ? 0 : square / (2 * n);
  const first: number[] = [];
  const total: number[] = [];
  for (let i = 0; i < d; i++) {
    const abi = outputs.ab[i] as Float64Array;
    let s = 0;
    let t = 0;
    for (let j = 0; j < n; j++) {
      const fa = outputs.a[at(j)] as number;
      const fb = outputs.b[at(j)] as number;
      const fab = abi[at(j)] as number;
      s += (fb - mean) * (fab - fa);
      t += (fa - fab) * (fa - fab);
    }
    first.push(variance > 0 ? s / n / variance : 0);
    total.push(variance > 0 ? t / (2 * n) / variance : 0);
  }
  return { mean, variance, first, total };
}

/**
 * This function gives the first-order and the total Sobol index of each factor from the outputs of a Saltelli design.
 * It uses the same estimators as `sobolIndices`, but it needs no model: the caller gives the outputs.
 *
 * - The first-order index is `mean((f(B) - m) * (f(AB_i) - f(A))) / V` (Saltelli, 2010).
 * - The total index is `mean((f(A) - f(AB_i)) ** 2) / 2 / V` (Jansen, 1999).
 * - `m` and V are the mean and the variance of the outputs of A and B together.
 *
 * Equal outputs of A and B have the variance 0. Then each index is 0, not NaN. An estimate can be a little below 0 or above 1,
 * and the function does not clip it. For an interval, give the rows to `bootstrap` with one index as the statistic.
 *
 * @param rows - The outputs of each row, all finite. There is one row or more, and each row has the same number of factors.
 * @returns The indices in the order of the factors
 */
export function saltelliIndices(rows: readonly SaltelliRow[]): SaltelliIndex[] {
  const start = rows[0];
  if (start === undefined) throw new RangeError("saltelliIndices: there are no rows.");
  const factors = start.ab.length;
  rows.forEach((row, j) => {
    if (row.ab.length !== factors) throw new RangeError(`saltelliIndices: row ${j} has ${row.ab.length} factors, and row 0 has ${factors}.`);
    for (const value of [row.a, row.b, ...row.ab]) {
      if (!Number.isFinite(value)) throw new RangeError(`saltelliIndices: each output is a finite number, not ${value} in row ${j}.`);
    }
  });
  const outputs: Outputs = {
    a: Float64Array.from(rows, (row) => row.a),
    b: Float64Array.from(rows, (row) => row.b),
    ab: Array.from({ length: factors }, (_, i) => Float64Array.from(rows, (row) => row.ab[i] as number)),
  };
  const constant = rows.every((row) => row.a === start.a && row.b === start.a);
  const { first, total } = estimate(outputs, null, rows.length, constant);
  return first.map((value, i) => ({ first: value, total: total[i] as number }));
}
