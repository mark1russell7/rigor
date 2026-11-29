/**
 * The fit of a roofline: the value `y` is the smaller of two proportional limits, `y = min(a × x, b × u)`.
 * The fit minimizes the sum of the squared log residuals. The solution is exact and needs no start point.
 *
 * The row is bound by `x` when `a × x < b × u`, thus when `log(u / x) > log(a / b)`. So the two groups of the rows
 * are a split of the rows in the order of `log(u / x)`. For each split, the best `a` and `b` are the geometric means of
 * `y / x` and `y / u` in the two groups. The fit takes the split with the least loss whose `a` and `b` agree with the split.
 */

/** One row of a roofline fit. Each value must be finite and more than 0. */
export interface RooflineRow {
  /** The value that the law gives. */
  readonly y: number;
  /** The variable of the first limit, `a × x`. */
  readonly x: number;
  /** The variable of the second limit, `b × u`. */
  readonly u: number;
}

export interface RooflineFit {
  /** The factor of the first limit. It is `Infinity` when no row is bound by `x`. */
  readonly a: number;
  /** The factor of the second limit. It is `Infinity` when no row is bound by `u`. */
  readonly b: number;
  /** The count of the rows that the first limit binds: `a × x < b × u`. */
  readonly boundByX: number;
  /** The root mean square of the log residuals, `log(y / min(a × x, b × u))`. */
  readonly logRms: number;
  /** The count of the rows. */
  readonly n: number;
}

/**
 * This function fits `y = min(a × x, b × u)` to the rows by least squares on the log scale.
 * The result is exact: the function examines each split of the rows in the order of `log(u / x)`, and each row on the kink.
 *
 * This function throws a RangeError for no rows and for a value that is not finite or not more than 0.
 */
export function fitRoofline(rows: readonly RooflineRow[]): RooflineFit {
  if (rows.length === 0) throw new RangeError("fitRoofline: there are no rows.");
  rows.forEach((row, i) => {
    for (const key of ["y", "x", "u"] as const) {
      const v = row[key];
      if (!Number.isFinite(v) || v <= 0) throw new RangeError(`fitRoofline: ${key} of row ${i} is ${v}. Each value must be finite and more than 0.`);
    }
  });
  const n = rows.length;
  // The rows in the order of z = log(u / x). The rows before the split are bound by u, and the rows from the split are bound by x.
  const sorted = rows.map((row) => ({ z: Math.log(row.u / row.x), ru: Math.log(row.y / row.u), rx: Math.log(row.y / row.x) })).sort((p, q) => p.z - q.z);
  // Prefix sums of the log ratios and of their squares.
  const su = [0], qu = [0], sx = [0], qx = [0];
  for (const p of sorted) {
    su.push(su.at(-1)! + p.ru);
    qu.push(qu.at(-1)! + p.ru * p.ru);
    sx.push(sx.at(-1)! + p.rx);
    qx.push(qx.at(-1)! + p.rx * p.rx);
  }
  let best = { la: 0, lb: 0, loss: Infinity };
  const take = (la: number, lb: number, loss: number) => {
    if (loss < best.loss) best = { la, lb, loss };
  };
  // Family 1: no row is on the kink. The factors are the means of the two groups, and they must agree with the split.
  for (let split = 0; split <= n; split++) {
    const left = split, right = n - split;
    const lb = left > 0 ? su[split]! / left : Infinity;
    const la = right > 0 ? (sx[n]! - sx[split]!) / right : Infinity;
    const low = split > 0 ? sorted[split - 1]!.z : -Infinity;
    const high = split < n ? sorted[split]!.z : Infinity;
    // A split with one group only always agrees: the other factor is Infinity, so the threshold is at the far end.
    if (left > 0 && right > 0 && !(la - lb >= low && la - lb <= high)) continue;
    const lossU = left > 0 ? qu[split]! - (su[split]! * su[split]!) / left : 0;
    const lossX = right > 0 ? qx[n]! - qx[split]! - (sx[n]! - sx[split]!) ** 2 / right : 0;
    take(la, lb, lossU + lossX);
  }
  // Family 2: row j is on the kink, so log(a / b) = z of row j. Then each residual is a value minus log b, and log b is their mean.
  // The rows to row j give log(y / u), and the rows after it give log(y / x) - z.
  for (let j = 0; j < n; j++) {
    const z = sorted[j]!.z, after = n - j - 1;
    const sum = su[j + 1]! + (sx[n]! - sx[j + 1]!) - after * z;
    const squares = qu[j + 1]! + (qx[n]! - qx[j + 1]!) - 2 * z * (sx[n]! - sx[j + 1]!) + after * z * z;
    const lb = sum / n;
    take(lb + z, lb, squares - (sum * sum) / n);
  }
  // One of the two families holds the optimum: at the optimum, a row is on the kink or none is.
  const a = Math.exp(best.la), b = Math.exp(best.lb);
  // The loss again, from the rows: the prefix sums lose digits when the loss is near 0.
  let loss = 0, boundByX = 0;
  for (const row of rows) {
    if (a * row.x < b * row.u) boundByX++;
    loss += Math.log(row.y / Math.min(a * row.x, b * row.u)) ** 2;
  }
  return { a, b, boundByX, logRms: Math.sqrt(loss / n), n };
}

/** This function gives the value of a roofline fit: the smaller of `a × x` and `b × u`. */
export function rooflineAt(fit: Pick<RooflineFit, "a" | "b">, x: number, u: number): number {
  return Math.min(fit.a * x, fit.b * u);
}
