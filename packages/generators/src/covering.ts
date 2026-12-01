/**
 * Covering arrays: few rows that still hold each combination of `t` values of `t` different dimensions.
 * With the strength 2, each pair of values of 2 dimensions is in one row or more (a pairwise array).
 */
import type { Random } from "./random.ts";

/** The default count of candidate rows for each row that `coveringArray` keeps. */
export const COVERING_CANDIDATES = 50;

/** The largest count of combinations of values that one array covers. A larger array is an error, not a long run. */
export const COVERING_LIMIT = 10_000_000;

/** The options of `coveringArray` and `coveringRows`. */
export interface CoveringOptions {
  /** The strength `t`: each `t` values of `t` different dimensions are in one row or more. The default is 2. */
  readonly strength?: number;
  /** The count of candidate rows for each row that the array keeps. The default is `COVERING_CANDIDATES`. */
  readonly candidates?: number;
}

/**
 * A rule of a constrained space, by index. Item `d` is the list of the level indices of dimension `d` that the rule names.
 * Item `d` is `undefined` when the rule does not name dimension `d`. A row breaks the rule when each named dimension has one of its levels.
 */
export type LevelRule = readonly (readonly number[] | undefined)[];

/** The options of `coveringArray`: the options of a covering array, and the rules of a constrained space. */
export interface ArrayOptions extends CoveringOptions {
  /** No row of the array breaks one of these rules. The array covers only the combinations that an permitted row can hold. */
  readonly forbid?: readonly LevelRule[];
}

/**
 * A rule of a constrained space, by name: for each dimension that the rule names, the values that take part. A row breaks
 * the rule when the value of each named dimension is one of the values of the rule. Thus `{ env: ["process"], fault: ["loss"] }`
 * forbids each row with the environment `process` and the fault `loss`. The values compare as text with `String`.
 */
export type Forbid = Readonly<Record<string, readonly unknown[]>>;

/** The options of `coveringRows`, `matrixRows` and `tupleCoverage` over named dimensions: the rules of a constrained space. */
export interface ForbidOptions {
  /** The rules of the space. No row breaks one of them, and the combinations that no permitted row holds do not count. */
  readonly forbid?: readonly Forbid[];
}

/** The options of `coveringRows`: the options of a covering array, and the rules by name. */
export interface RowsOptions extends CoveringOptions, ForbidOptions {}

/** The coverage of a set of rows over some dimensions. */
export interface Coverage {
  /** The count of the combinations of `t` values of `t` different dimensions that an permitted row can hold. */
  readonly tuples: number;
  /** The count of the combinations that one permitted row or more holds. */
  readonly covered: number;
  /** `covered` divided by `tuples`. Dimensions with no combination give 1. */
  readonly share: number;
  /** The combinations that no row holds, as `<dimension>=<value>&<dimension>=<value>`, in the order of the dimensions. */
  readonly missing: readonly string[];
  /** The count of the combinations that no permitted row can hold. They are not in `tuples`. Only a call with rules gives it. */
  readonly infeasible?: number;
  /** The count of the given rows that break a rule. They cover nothing. Only a call with rules gives it. */
  readonly forbidden?: number;
}

const isWhole = (value: unknown, least: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= least;

/** The checks of a constrained space by index. A row has the level index of each dimension, or -1 for no level yet. */
interface Rules {
  /** This function tells if the levels that a row has break a rule. A level of -1 breaks no rule. */
  readonly breaks: (row: readonly number[]) => boolean;
  /** This function gives an permitted full row with each level that `row` has, or `undefined` when there is none. */
  readonly extend: (row: readonly number[]) => number[] | undefined;
  /** True when there is no rule. Then each row is permitted. */
  readonly none: boolean;
}

/** This function checks the rules by index against the levels, and gives the checks of the space. */
function compileRules(levels: readonly number[], rules: readonly LevelRule[], who: string): Rules {
  const compiled = rules.map((rule, i) => {
    if (rule.length > levels.length) throw new RangeError(`${who}: rule ${i} names dimension ${rule.length - 1}, but there are ${levels.length} dimensions.`);
    const named: { d: number; take: Uint8Array }[] = [];
    for (const [d, list] of rule.entries()) {
      if (list === undefined) continue;
      if (list.length === 0) throw new RangeError(`${who}: rule ${i} names dimension ${d} with no level, thus it forbids nothing.`);
      const take = new Uint8Array(levels[d]!);
      for (const v of list) {
        if (!isWhole(v, 0) || v >= levels[d]!) throw new RangeError(`${who}: rule ${i} names level ${String(v)} of dimension ${d}, which has ${levels[d]} levels.`);
        take[v] = 1;
      }
      named.push({ d, take });
    }
    if (named.length === 0) throw new RangeError(`${who}: rule ${i} names no dimension, thus it forbids each row.`);
    return named;
  });
  const breaks = (row: readonly number[]): boolean => compiled.some((rule) => rule.every(({ d, take }) => row[d]! >= 0 && take[row[d]!] === 1));
  const extend = (row: readonly number[]): number[] | undefined => {
    const out = [...row];
    if (breaks(out)) return undefined;
    const free = out.flatMap((v, d) => (v < 0 ? [d] : []));
    const walk = (i: number): boolean => {
      if (i === free.length) return true;
      const d = free[i]!;
      for (let v = 0; v < levels[d]!; v++) {
        out[d] = v;
        if (!breaks(out) && walk(i + 1)) return true;
      }
      out[d] = -1;
      return false;
    };
    return walk(0) ? out : undefined;
  };
  return { breaks, extend, none: compiled.length === 0 };
}

/** This function changes the rules by name into rules by index. A dimension or a value that the space does not have is a `RangeError`. */
function levelRules(dimensions: Readonly<Record<string, readonly unknown[]>>, forbid: readonly Forbid[], who: string): LevelRule[] {
  const names = Object.keys(dimensions);
  return forbid.map((rule, i) => {
    const out: (number[] | undefined)[] = names.map(() => undefined);
    for (const [name, values] of Object.entries(rule)) {
      const d = names.indexOf(name);
      if (d < 0) throw new RangeError(`${who}: rule ${i} names the dimension "${name}", which the space does not have.`);
      const text = dimensions[name]!.map(String);
      out[d] = values.map((value) => {
        const v = text.indexOf(String(value));
        if (v < 0) throw new RangeError(`${who}: rule ${i} names the value "${String(value)}" of "${name}", which is not one of its levels.`);
        return v;
      });
    }
    return out;
  });
}

/** This function gives each set of `t` indices from 0 to `k - 1`, each set in increasing order, the sets in lexical order. */
function combinations(k: number, t: number): number[][] {
  const out: number[][] = [];
  const pick: number[] = [];
  const walk = (from: number): void => {
    if (pick.length === t) {
      out.push([...pick]);
      return;
    }
    for (let i = from; i <= k - (t - pick.length); i++) {
      pick.push(i);
      walk(i + 1);
      pick.pop();
    }
  };
  walk(0);
  return out;
}

/** This function checks the options and gives the strength for `k` dimensions: the given strength, or `k` when there are fewer dimensions. */
function strengthOf(k: number, options: CoveringOptions): number {
  const strength = options.strength ?? 2;
  if (!isWhole(strength, 1)) throw new RangeError(`covering: the strength is a whole number of 1 or more, not ${String(strength)}.`);
  return Math.min(strength, k);
}

/**
 * This function gives a covering array of strength `t` over dimensions with `levels[i]` levels each. Each row has the index
 * of one level of each dimension. With fewer dimensions than `t`, the array covers each combination of all the dimensions.
 * Thus no dimensions give one empty row, as the product of no sets has one item.
 *
 * The algorithm is a greedy AETG. Each row starts at a level with the most open combinations. The array makes `candidates`
 * rows, and it keeps the row that covers the most new combinations. Each candidate takes the dimensions in a random order.
 * Each dimension takes the level that covers the most new combinations with the dimensions before it.
 * The random draws come from `r`, thus the same levels, options and seed give the same rows.
 *
 * With the rules of `options.forbid`, no row breaks a rule, and the array covers only the combinations that an permitted row can
 * hold. A candidate that comes to a dimension with no permitted level stops. When no candidate gains, the next row is an permitted
 * row with the first open combination. Without rules, the rows and the draws are the same as before the rules existed.
 * The check of each combination searches the permitted rows, so a space with many tight rules takes more time.
 *
 * This function throws a `RangeError` for a dimension with no level, for bad options and for a bad rule.
 * It also throws a `RangeError` for rules that permit no row, and for more than `COVERING_LIMIT` combinations.
 */
export function coveringArray(levels: readonly number[], r: Random, options: ArrayOptions = {}): number[][] {
  for (const [i, size] of levels.entries()) {
    if (!isWhole(size, 1)) throw new RangeError(`coveringArray: dimension ${i} has ${String(size)} levels, not a whole number of 1 or more.`);
  }
  const t = strengthOf(levels.length, options);
  const candidates = options.candidates ?? COVERING_CANDIDATES;
  if (!isWhole(candidates, 1)) throw new RangeError(`coveringArray: candidates is a whole number of 1 or more, not ${String(candidates)}.`);
  const k = levels.length;
  const rules = compileRules(levels, options.forbid ?? [], "coveringArray");
  if (!rules.none && rules.extend(new Array<number>(k).fill(-1)) === undefined) throw new RangeError("coveringArray: the rules permit no row.");
  if (k === 0) return [[]];

  const combos = combinations(k, t);
  const comboOf = new Map(combos.map((combo, index) => [combo.join(","), index]));
  const sizes = combos.map((combo) => combo.reduce((product, d) => product * levels[d]!, 1));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  if (total > COVERING_LIMIT) throw new RangeError(`coveringArray: ${total} combinations of values, more than ${COVERING_LIMIT}.`);
  // open[c][index] is 1 while the combination `index` of the values of the dimensions `combos[c]` has no row.
  const open = sizes.map((size) => new Uint8Array(size).fill(1));
  // openBy[d][v] is the count of the open combinations that hold level `v` of dimension `d`.
  const openBy = levels.map((size, d) => new Array<number>(size).fill(combos.reduce((sum, combo, c) => sum + (combo.includes(d) ? sizes[c]! / levels[d]! : 0), 0)));
  let left = total;
  const indexOf = (combo: readonly number[], row: readonly number[]): number => combo.reduce((index, d) => index * levels[d]! + row[d]!, 0);
  // The row of the levels of the combination `index` of the dimensions `combo`, with -1 at each other dimension.
  const rowOf = (combo: readonly number[], index: number): number[] => {
    const row = new Array<number>(k).fill(-1);
    for (const d of [...combo].reverse()) {
      row[d] = index % levels[d]!;
      index = Math.floor(index / levels[d]!);
    }
    return row;
  };
  if (!rules.none) {
    // A combination that no permitted row holds is closed from the start, so the array does not look for it.
    for (const [c, combo] of combos.entries()) {
      for (let index = 0; index < sizes[c]!; index++) {
        const row = rowOf(combo, index);
        if (rules.extend(row) !== undefined) continue;
        open[c]![index] = 0;
        left--;
        for (const d of combo) openBy[d]![row[d]!]!--;
      }
    }
  }
  // The level of dimension `f` that closes the most open combinations with the levels of the row on the dimensions `done`.
  // The gain of a level counts each set of `t - 1` dimensions of `done` with `f`. The function draws among the ties with `choose`.
  // A level that breaks a rule with the levels of the row is not a choice. With no permitted level, the function gives the gain -1.
  const bestLevel = (f: number, row: number[], done: readonly number[], choose: (ties: number[]) => number): [level: number, gain: number] => {
    const sets = combinations(done.length, t - 1).map((rest) => {
      const combo = [...rest.map((i) => done[i]!), f].sort((a, b) => a - b);
      return { flags: open[comboOf.get(combo.join(","))!]!, combo };
    });
    let top = -1;
    let tops: number[] = [];
    for (let v = 0; v < levels[f]!; v++) {
      row[f] = v;
      if (!rules.none && rules.breaks(row)) continue;
      let n = 0;
      for (const { flags, combo } of sets) n += flags[indexOf(combo, row)]!;
      if (n > top) {
        top = n;
        tops = [];
      }
      if (n === top) tops.push(v);
    }
    row[f] = -1;
    return tops.length === 0 ? [-1, -1] : [choose(tops), top];
  };
  // The level of dimension `f` with the most gain, the lowest first among ties, that leaves an permitted full row with the levels of the row.
  const allowedLevel = (f: number, row: number[], done: readonly number[]): number => {
    const sets = combinations(done.length, t - 1).map((rest) => [...rest.map((i) => done[i]!), f].sort((a, b) => a - b));
    const gains: [level: number, gain: number][] = [];
    for (let v = 0; v < levels[f]!; v++) {
      row[f] = v;
      gains.push([v, sets.reduce((n, combo) => n + open[comboOf.get(combo.join(","))!]![indexOf(combo, row)]!, 0)]);
    }
    gains.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    for (const [v] of gains) {
      row[f] = v;
      if (rules.extend(row) !== undefined) return v;
    }
    throw new Error("coveringArray: an open combination has no permitted row. This is a bug.");
  };

  const rows: number[][] = [];
  while (left > 0) {
    let most = -1;
    let starts: [number, number][] = [];
    for (let d = 0; d < k; d++) {
      for (let v = 0; v < levels[d]!; v++) {
        if (openBy[d]![v]! > most) {
          most = openBy[d]![v]!;
          starts = [];
        }
        if (openBy[d]![v] === most) starts.push([d, v]);
      }
    }
    let best: number[] = [];
    let bestGain = -1;
    for (let c = 0; c < candidates; c++) {
      const [first, level] = r.pick(starts);
      const row = new Array<number>(k).fill(-1);
      row[first] = level;
      const done = [first];
      let gain = t === 1 ? open[comboOf.get(String(first))!]![level]! : 0;
      for (const f of r.shuffle([...Array(k).keys()].filter((d) => d !== first))) {
        const [chosen, top] = bestLevel(f, row, done, (ties) => r.pick(ties));
        if (chosen < 0) {
          // No level of `f` is permitted with the levels of this candidate, so the candidate stops.
          gain = -1;
          break;
        }
        row[f] = chosen;
        gain += top;
        done.push(f);
      }
      if (gain > bestGain) {
        best = row;
        bestGain = gain;
      }
    }
    if (bestGain <= 0) {
      // With a strength of 3 or more, or with rules, the greedy rows can miss each open combination. The row then starts from
      // the first open combination, and each other dimension takes its lowest level with the most gain. With rules, the level
      // must also leave an permitted full row. The combination is open only when an permitted row holds it, thus a level exists.
      // This row closes one combination or more.
      const c = open.findIndex((flags) => flags.includes(1));
      best = rowOf(combos[c]!, open[c]!.indexOf(1));
      const done = [...combos[c]!];
      for (let f = 0; f < k; f++) {
        if (done.includes(f)) continue;
        if (rules.none) best[f] = bestLevel(f, best, done, (ties) => ties[0]!)[0];
        else best[f] = allowedLevel(f, best, done);
        done.push(f);
      }
    }
    for (const [c, combo] of combos.entries()) {
      const at = indexOf(combo, best);
      if (open[c]![at] === 1) {
        open[c]![at] = 0;
        left--;
        for (const d of combo) openBy[d]![best[d]!]!--;
      }
    }
    rows.push(best);
  }
  return rows;
}

/**
 * This function gives a covering array over named dimensions: each row has one value of each dimension. The values of a
 * dimension are its levels, in their order. The options and the draws are those of `coveringArray`. The value of each name
 * in a row has the type of the levels of its dimension. Thus dimensions of different types can be in one call.
 * With `options.forbid`, no row breaks a rule, as in `coveringArray`.
 */
export function coveringRows<D extends Readonly<Record<string, readonly unknown[]>>>(dimensions: D, r: Random, options: RowsOptions = {}): { [K in keyof D]: D[K][number] }[] {
  const names = Object.keys(dimensions);
  const levels: Readonly<Record<string, readonly unknown[]>> = dimensions;
  const { forbid, ...covering } = options;
  return coveringArray(
    names.map((name) => levels[name]!.length),
    r,
    forbid === undefined ? covering : { ...covering, forbid: levelRules(levels, forbid, "coveringRows") },
  ).map((row) => Object.fromEntries(names.map((name, i) => [name, levels[name]![row[i]!]])) as { [K in keyof D]: D[K][number] });
}

/**
 * This function tells if a row over named dimensions breaks one of the rules. A row breaks a rule only when it has a value
 * for each dimension of the rule. Each of these values must also be one of the values of the rule. The values compare as text with `String`.
 */
export function breaksRule(row: Readonly<Record<string, unknown>>, forbid: readonly Forbid[]): boolean {
  return forbid.some((rule) => {
    const entries = Object.entries(rule);
    return entries.length > 0 && entries.every(([name, values]) => name in row && values.some((value) => String(value) === String(row[name])));
  });
}

/** This function gives the count of the combinations of the values of named dimensions: the product of their counts of levels. */
function productCount(dimensions: Readonly<Record<string, readonly unknown[]>>): number {
  return Object.values(dimensions).reduce((count, levels) => count * levels.length, 1);
}

/**
 * This function gives each combination of the values of named dimensions: the full product. The last dimension changes
 * first, and the values of a dimension keep their order. No dimensions give one empty row, and a dimension with no level
 * gives no rows. More than `COVERING_LIMIT` combinations is a `RangeError`, not a long run.
 */
export function productRows<D extends Readonly<Record<string, readonly unknown[]>>>(dimensions: D): { [K in keyof D]: D[K][number] }[] {
  const levels: Readonly<Record<string, readonly unknown[]>> = dimensions;
  const total = productCount(levels);
  if (total > COVERING_LIMIT) throw new RangeError(`productRows: ${total} combinations of values, more than ${COVERING_LIMIT}.`);
  let rows: Record<string, unknown>[] = [{}];
  for (const name of Object.keys(levels)) {
    rows = rows.flatMap((row) => levels[name]!.map((value) => ({ ...row, [name]: value })));
  }
  return rows as { [K in keyof D]: D[K][number] }[];
}

/** The default largest count of combinations for which `matrixRows` gives the full product. */
export const MATRIX_FULL_LIMIT = 256;

/** The options of `matrixRows`: the options of a covering array, and the limit of the full product. */
export interface MatrixOptions extends RowsOptions {
  /** Up to this count of combinations, the matrix is the full product. The default is `MATRIX_FULL_LIMIT`. */
  readonly limit?: number;
}

/**
 * This function gives the rows of a test matrix over named dimensions. Up to `limit` combinations, it gives the full
 * product of `productRows`. Above it, it gives the covering array of `coveringRows` with the same options. Thus a small
 * matrix tests each combination, and a large matrix stays small. Only a covering array uses the draws of `r`.
 * With `options.forbid`, the full product keeps only the permitted rows, and the limit counts the full product before the rules.
 */
export function matrixRows<D extends Readonly<Record<string, readonly unknown[]>>>(dimensions: D, r: Random, options: MatrixOptions = {}): { [K in keyof D]: D[K][number] }[] {
  const limit = options.limit ?? MATRIX_FULL_LIMIT;
  if (!isWhole(limit, 1)) throw new RangeError(`matrixRows: the limit is a whole number of 1 or more, not ${String(limit)}.`);
  const { limit: _limit, ...rows } = options;
  if (productCount(dimensions) > limit) return coveringRows(dimensions, r, rows);
  const forbid = options.forbid ?? [];
  if (forbid.length === 0) return productRows(dimensions);
  levelRules(dimensions, forbid, "matrixRows");
  const permitted = productRows(dimensions).filter((row) => !breaksRule(row, forbid));
  if (permitted.length === 0) throw new RangeError("matrixRows: the rules permit no row.");
  return permitted;
}

/**
 * This function gives the coverage of some rows over named dimensions, with the strength `t` (the default is 2). A row holds a
 * combination when it has each of its values. The function compares the values as text with `String`, and it ignores the
 * fields of a row that are not dimensions. With fewer dimensions than `t`, the combinations are those of all the dimensions.
 * Thus no dimensions give one empty combination, with the key `""`.
 *
 * With `options.forbid`, a row that breaks a rule covers nothing, and a combination that no permitted row can hold is not in
 * `tuples` or `missing`. `infeasible` and `forbidden` give their counts. The check of each combination searches the permitted rows.
 */
export function tupleCoverage(rows: readonly Readonly<Record<string, unknown>>[], dimensions: Readonly<Record<string, readonly unknown[]>>, strength = 2, options: ForbidOptions = {}): Coverage {
  const names = Object.keys(dimensions);
  const t = strengthOf(names.length, { strength });
  const combos = combinations(names.length, t);
  const keyOf = (combo: readonly number[], values: readonly unknown[]): string => combo.map((d, i) => `${names[d]}=${String(values[i])}`).join("&");
  let all = 0;
  for (const combo of combos) all += combo.reduce((product, d) => product * dimensions[names[d]!]!.length, 1);
  if (all > COVERING_LIMIT) throw new RangeError(`tupleCoverage: ${all} combinations of values, more than ${COVERING_LIMIT}.`);
  const forbid = options.forbid ?? [];
  const rules = compileRules(
    names.map((name) => dimensions[name]!.length),
    levelRules(dimensions, forbid, "tupleCoverage"),
    "tupleCoverage",
  );
  const seen = new Set<string>();
  let forbidden = 0;
  for (const row of rows) {
    if (!rules.none && breaksRule(row, forbid)) {
      forbidden++;
      continue;
    }
    for (const combo of combos) seen.add(keyOf(combo, combo.map((d) => row[names[d]!])));
  }
  const missing: string[] = [];
  let infeasible = 0;
  for (const combo of combos) {
    const walk = (i: number, chosen: number[]): void => {
      if (i === combo.length) {
        const values = chosen.map((v, j) => dimensions[names[combo[j]!]!]![v]);
        const key = keyOf(combo, values);
        if (seen.has(key)) return;
        if (!rules.none) {
          const row = new Array<number>(names.length).fill(-1);
          for (const [j, d] of combo.entries()) row[d] = chosen[j]!;
          if (rules.extend(row) === undefined) {
            infeasible++;
            return;
          }
        }
        missing.push(key);
        return;
      }
      for (let v = 0; v < dimensions[names[combo[i]!]!]!.length; v++) walk(i + 1, [...chosen, v]);
    };
    walk(0, []);
  }
  const tuples = all - infeasible;
  const covered = tuples - missing.length;
  const share = tuples === 0 ? 1 : covered / tuples;
  return options.forbid === undefined ? { tuples, covered, share, missing } : { tuples, covered, share, missing, infeasible, forbidden };
}

/** The options of `coveringSubset`: the rules of the space, and the cost of each candidate row. */
export interface SubsetOptions extends ForbidOptions {
  /**
   * The cost of each candidate, by its index, for example the minutes of its run. Each cost is a finite number above 0.
   * The default cost of each candidate is 1. Thus the default pick has few rows.
   */
  readonly cost?: readonly number[];
}

/**
 * This function picks few rows from some candidate rows, so that the picked rows hold each combination of `t` values that the
 * candidates hold. The strength `t` has the default 2. Each candidate has one value of each dimension. The function gives the
 * indices of the picked candidates, in the order of the pick. It uses no draws, so the same input gives the same pick.
 *
 * The pick is greedy. Each step takes the candidate with the most open combinations for each unit of its cost. Of equal
 * candidates, it takes the first. The greedy pick of a set cover has at most `H(n)` times the cost of the best pick. Here `n`
 * is the count of the combinations of one candidate, and `H(n)` is `1 + 1/2 + ... + 1/n`.
 * Use it when a covering array of the full space is not possible: for example, when only some cells of a space have a rig.
 *
 * With `options.forbid`, a candidate that breaks a rule is never picked. The values compare as text with `String`.
 * This function throws a `RangeError` for a candidate with no value of a dimension or with an unknown value, and for a bad cost.
 * It also throws a `RangeError` for a bad rule, and when the candidates hold more than `COVERING_LIMIT` combinations.
 */
export function coveringSubset(candidates: readonly Readonly<Record<string, unknown>>[], dimensions: Readonly<Record<string, readonly unknown[]>>, strength = 2, options: SubsetOptions = {}): number[] {
  const names = Object.keys(dimensions);
  const t = strengthOf(names.length, { strength });
  const combos = combinations(names.length, t);
  const forbid = options.forbid ?? [];
  levelRules(dimensions, forbid, "coveringSubset");
  const cost = options.cost ?? [];
  if (options.cost !== undefined && cost.length !== candidates.length) {
    throw new RangeError(`coveringSubset: ${cost.length} costs for ${candidates.length} candidates. Give one cost for each candidate.`);
  }
  const known = names.map((name) => new Set(dimensions[name]!.map(String)));
  const holds: (readonly string[] | undefined)[] = [];
  let total = 0;
  for (const [i, row] of candidates.entries()) {
    const own = cost[i] ?? 1;
    if (!(Number.isFinite(own) && own > 0)) throw new RangeError(`coveringSubset: the cost of candidate ${i} is ${String(own)}, not a finite number above 0.`);
    for (const [d, name] of names.entries()) {
      if (!(name in row)) throw new RangeError(`coveringSubset: candidate ${i} has no value of "${name}".`);
      if (!known[d]!.has(String(row[name]))) throw new RangeError(`coveringSubset: candidate ${i} has the value "${String(row[name])}" of "${name}", which the space does not have.`);
    }
    if (forbid.length > 0 && breaksRule(row, forbid)) {
      holds.push(undefined);
      continue;
    }
    holds.push(combos.map((combo) => combo.map((d) => `${names[d]}=${String(row[names[d]!])}`).join("&")));
    total += combos.length;
    if (total > COVERING_LIMIT) throw new RangeError(`coveringSubset: the candidates hold more than ${COVERING_LIMIT} combinations.`);
  }
  const open = new Set<string>();
  for (const keys of holds) for (const key of keys ?? []) open.add(key);
  const picked: number[] = [];
  while (open.size > 0) {
    let best = -1;
    let bestScore = 0;
    for (const [i, keys] of holds.entries()) {
      if (keys === undefined) continue;
      let gain = 0;
      for (const key of keys) if (open.has(key)) gain++;
      const score = gain / (cost[i] ?? 1);
      if (gain > 0 && score > bestScore) {
        best = i;
        bestScore = score;
      }
    }
    picked.push(best);
    for (const key of holds[best]!) open.delete(key);
    holds[best] = undefined;
  }
  return picked;
}
