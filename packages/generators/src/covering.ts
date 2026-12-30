/**
 * Covering arrays: few rows that still hold each combination of `t` values of `t` different dimensions.
 * With the strength 2, each pair of values of 2 dimensions is in one row or more (a pairwise array).
 */
import { checkWhole, isWhole } from "./checks.ts";
import type { Random } from "./random.ts";

/** The default count of candidate rows for each row that `coveringArray` keeps. */
export const COVERING_CANDIDATES = 50;

/**
 * The largest count of combinations of values that one array covers. A larger array is an error, because its tables do not fit in the memory.
 * This limit is not a limit of the time. `coveringArray` reads each combination of its candidate rows, for each row that it keeps.
 * Thus the time grows with the count of rows, the candidates and the count of combinations of one row.
 */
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
  /** No row of the array breaks one of these rules. The array covers only the combinations that a permitted row can hold. */
  readonly forbid?: readonly LevelRule[];
}

/**
 * A rule of a constrained space, by name: for each dimension that the rule names, the values that take part. A row breaks
 * the rule when the value of each named dimension is one of the values of the rule. Thus `{ env: ["process"], fault: ["loss"] }`
 * forbids each row with the environment `process` and the fault `loss`. A value names the level of the space that is the same
 * value. When no level is the same value, it names the one level with the same text. Two objects are the same only by identity.
 */
export type Forbid = Readonly<Record<string, readonly unknown[]>>;

/** The options of `coveringRows`, `matrixRows` and `tupleCoverage` over named dimensions: the rules of a constrained space. */
export interface ForbidOptions {
  /** The rules of the space. No row breaks one of them, and the combinations that no permitted row holds do not count. */
  readonly forbid?: readonly Forbid[];
}

/** The options of `tupleCoverage`: the strength, and the rules of a constrained space. */
export interface TupleOptions extends ForbidOptions {
  /** The strength `t`: the count of dimensions of a combination. The default is 2. */
  readonly strength?: number;
}

/** The options of `coveringRows`: the options of a covering array, and the rules by name. */
export interface RowsOptions extends CoveringOptions, ForbidOptions {}

/** The coverage of a set of rows over some dimensions. */
export interface Coverage {
  /** The count of the combinations of `t` values of `t` different dimensions that a permitted row can hold. */
  readonly tuples: number;
  /** The count of the combinations that one permitted row or more holds. */
  readonly covered: number;
  /** `covered` divided by `tuples`. Dimensions with no combination give 1. */
  readonly share: number;
  /**
   * The combinations that no row holds, as `<dimension>=<value>&<dimension>=<value>`, in the order of the dimensions. Each
   * combination has its own key. When two levels of a dimension have the same text, the text of each gets `#` and its index.
   * A name with `=` or `&`, and a value with `&`, are in the quotes of JSON.
   */
  readonly missing: readonly string[];
  /** The count of the combinations that no permitted row can hold. They are not in `tuples`. Only a call with rules gives it. */
  readonly infeasible?: number;
  /** The count of the given rows that break a rule. They cover nothing. Only a call with rules gives it. */
  readonly forbidden?: number;
}

/** The checks of a constrained space by index. A row has the level index of each dimension, or -1 for no level yet. */
interface Rules {
  /** This function tells if the levels that a row has break a rule. A level of -1 breaks no rule. */
  readonly breaks: (row: readonly number[]) => boolean;
  /** This function tells if a permitted full row exists with each level that `row` has. */
  readonly feasible: (row: readonly number[]) => boolean;
  /** True when there is no rule. Then each row is permitted. */
  readonly none: boolean;
}

/** This function gives the text of the dimension `d` in an error. */
type NameOf = (d: number) => string;

const byIndex: NameOf = (d) => `dimension ${d}`;

/** This function gives the texts of named dimensions in an error. */
const byName =
  (names: readonly string[]): NameOf =>
  (d) =>
    `the dimension "${names[d]}"`;

/** This function checks the rules by index against the levels, and gives the checks of the space. */
function compileRules(levels: readonly number[], rules: readonly LevelRule[], who: string, nameOf: NameOf): Rules {
  const compiled = rules.map((rule, i) => {
    if (rule.length > levels.length) throw new RangeError(`${who}: rule ${i} names dimension ${rule.length - 1}, but there are ${levels.length} dimensions.`);
    const named: { d: number; take: Uint8Array }[] = [];
    for (const [d, list] of rule.entries()) {
      if (list === undefined) continue;
      if (list.length === 0) throw new RangeError(`${who}: rule ${i} names ${nameOf(d)} with no level, thus it forbids nothing.`);
      const take = new Uint8Array(levels[d]!);
      for (const v of list) {
        if (!isWhole(v, 0) || v >= levels[d]!) throw new RangeError(`${who}: rule ${i} names level ${String(v)} of ${nameOf(d)}, which has ${levels[d]} levels.`);
        take[v] = 1;
      }
      named.push({ d, take });
    }
    if (named.length === 0) throw new RangeError(`${who}: rule ${i} names no dimension, thus it forbids each row.`);
    return named;
  });
  const breaks = (row: readonly number[]): boolean => compiled.some((rule) => rule.every(({ d, take }) => row[d]! >= 0 && take[row[d]!] === 1));
  // The rules only forbid. Thus a level in fewer rules is never a worse choice, and the search tries only the levels that no
  // other level beats: no other level has a true subset of its rules. Of the levels in the same rules, it tries the first.
  // A dimension that no rule names has no choices, and the search does not visit it.
  const choices = new Map<number, readonly number[]>();
  for (const d of new Set(compiled.flatMap((rule) => rule.map((part) => part.d)))) {
    const first = new Map<bigint, number>();
    for (let v = 0; v < levels[d]!; v++) {
      let mask = 0n;
      for (const [i, rule] of compiled.entries()) if (rule.some((part) => part.d === d && part.take[v] === 1)) mask |= 1n << BigInt(i);
      if (!first.has(mask)) first.set(mask, v);
    }
    const masks = [...first.keys()];
    choices.set(d, masks.filter((mask) => !masks.some((other) => other !== mask && (other & mask) === other)).map((mask) => first.get(mask)!));
  }
  const feasible = (row: readonly number[]): boolean => {
    const out = [...row];
    const walk = (): boolean => {
      // A rule is live when each level that the row has in its dimensions is in the rule. The rule with the fewest free dimensions
      // comes first, because it has the fewest ways out. With no live rule, each level of the free dimensions is permitted.
      let tight: number[] | undefined;
      for (const rule of compiled) {
        if (!rule.every(({ d, take }) => out[d]! < 0 || take[out[d]!] === 1)) continue;
        const free = rule.flatMap(({ d }) => (out[d]! < 0 ? [d] : []));
        if (free.length === 0) return false;
        if (tight === undefined || free.length < tight.length) tight = free;
      }
      if (tight === undefined) return true;
      const d = tight[0]!;
      for (const v of choices.get(d)!) {
        out[d] = v;
        if (walk()) return true;
      }
      out[d] = -1;
      return false;
    };
    return walk();
  };
  return { breaks, feasible, none: compiled.length === 0 };
}

/** This function gives the text of a value. An object with no text, for example one with a null prototype, gives its tag. */
function levelText(value: unknown): string {
  try {
    return String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

const isObject = (value: unknown): boolean => (typeof value === "object" && value !== null) || typeof value === "function";

/** The levels of one named dimension. Two items of the list that are the same value are one level, with the index of the first. */
interface NamedLevels {
  /** The level of each item of the list: its own index, or the index of the first item with the same value. */
  readonly level: readonly number[];
  /** This function gives the level of a value, or -1 for no level. The value of two levels with the same text is a `RangeError`. */
  readonly find: (value: unknown) => number;
}

/** This function makes the search of the levels of the dimension `name`. */
function namedLevels(name: string, values: readonly unknown[], who: string): NamedLevels {
  const exact = new Map<unknown, number>();
  const texts = new Map<string, number[]>();
  const level = values.map((value, v) => {
    const same = exact.get(value);
    if (same !== undefined) return same;
    exact.set(value, v);
    const text = levelText(value);
    const list = texts.get(text);
    if (list === undefined) texts.set(text, [v]);
    else list.push(v);
    return v;
  });
  const find = (value: unknown): number => {
    const same = exact.get(value);
    if (same !== undefined) return same;
    const list = (texts.get(levelText(value)) ?? []).filter((v) => !(isObject(value) && isObject(values[v])));
    if (list.length > 1) throw new RangeError(`${who}: the value "${levelText(value)}" of "${name}" has the text of ${list.length} levels. Give the level itself.`);
    return list[0] ?? -1;
  };
  return { level, find };
}

/** A space of named dimensions: the names in their order, and the levels of each dimension. */
interface Space {
  readonly names: readonly string[];
  readonly sizes: readonly number[];
  readonly dimensions: readonly NamedLevels[];
}

/** This function makes the space of named dimensions. */
function spaceOf(dimensions: Readonly<Record<string, readonly unknown[]>>, who: string): Space {
  const names = Object.keys(dimensions);
  return { names, sizes: names.map((name) => dimensions[name]!.length), dimensions: names.map((name) => namedLevels(name, dimensions[name]!, who)) };
}

/** This function tells if a row has a field. A name of `Object.prototype`, for example `toString`, is a field only when the row itself has it. */
function hasField(row: Readonly<Record<string, unknown>>, name: string): boolean {
  return Object.hasOwn(row, name) || (name in row && !(name in Object.prototype));
}

/** This function gives the level of each dimension of a row by name. A dimension that the row does not name, or an unknown value, gives -1. */
function levelsOfRow(space: Space, row: Readonly<Record<string, unknown>>): number[] {
  return space.names.map((name, d) => (hasField(row, name) ? space.dimensions[d]!.find(row[name]) : -1));
}

/** This function changes the rules by name into rules by index. A dimension or a value that the space does not have is a `RangeError`. */
function levelRules(space: Space, forbid: readonly Forbid[], who: string): LevelRule[] {
  return forbid.map((rule, i) => {
    const out: (number[] | undefined)[] = space.names.map(() => undefined);
    for (const [name, values] of Object.entries(rule)) {
      const d = space.names.indexOf(name);
      if (d < 0) throw new RangeError(`${who}: rule ${i} names the dimension "${name}", which the space does not have.`);
      const { level, find } = space.dimensions[d]!;
      out[d] = values.flatMap((value) => {
        const named = find(value);
        if (named < 0) throw new RangeError(`${who}: rule ${i} names the value "${levelText(value)}" of "${name}", which is not one of its levels.`);
        // The rule names each item of the list that is this level.
        return level.flatMap((own, v) => (own === named ? [v] : []));
      });
    }
    return out;
  });
}

/** This function gives the text of each level of a dimension for a key. Two levels have two texts. */
function levelLabels(values: readonly unknown[], { level }: NamedLevels): string[] {
  const labels = values.map((value) => {
    const text = levelText(value);
    return text.includes("&") ? JSON.stringify(text) : text;
  });
  // A text of two levels gets the index of each. The new text can be the text of another level, thus the loop looks again.
  for (;;) {
    const owner = new Map<string, number>();
    const twice = new Set<string>();
    for (const [v, label] of labels.entries()) {
      const own = owner.get(label);
      if (own === undefined) owner.set(label, level[v]!);
      else if (own !== level[v]) twice.add(label);
    }
    if (twice.size === 0) return labels;
    for (const [v, label] of labels.entries()) if (twice.has(label)) labels[v] = `${label}#${level[v]}`;
  }
}

/**
 * This function calls `visit` with each set of `t` indices from 0 to `k - 1`, each set in increasing order, the sets in lexical
 * order. Each call gets the same array with other numbers, so a list of the sets is not in the memory.
 */
function eachCombination(k: number, t: number, visit: (pick: readonly number[]) => void): void {
  const pick: number[] = [];
  const walk = (from: number): void => {
    if (pick.length === t) {
      visit(pick);
      return;
    }
    for (let i = from; i <= k - (t - pick.length); i++) {
      pick.push(i);
      walk(i + 1);
      pick.pop();
    }
  };
  walk(0);
}

/**
 * This function gives each set of `t` indices from 0 to `k - 1`, each set in increasing order, the sets in lexical order. With `t` 0, it
 * gives one empty set. With `t` above `k`, it gives no set. The list of a large space does not fit in the memory, so count the sets first.
 */
export function combinations(k: number, t: number): number[][] {
  checkWhole("combinations", "k", k, 0);
  checkWhole("combinations", "t", t, 0);
  const out: number[][] = [];
  eachCombination(k, t, (pick) => out.push([...pick]));
  return out;
}

/**
 * This function counts the combinations of `t` levels of `t` different dimensions, with no list of the sets of dimensions. The
 * count is the elementary symmetric sum of the counts of levels. With one level for each dimension, it is the count of the sets.
 */
function countTuples(sizes: readonly number[], t: number): number {
  // sums[j] is the count for the strength j over the dimensions so far. A dimension with no level adds nothing.
  const sums = [1, ...Array<number>(t).fill(0)];
  for (const size of sizes) {
    if (size === 0) continue;
    for (let j = t; j > 0; j--) sums[j]! += sums[j - 1]! * size;
  }
  return sums[t]!;
}

/** This function checks the strength and the candidates, and it gives the strength for `k` dimensions. With fewer dimensions than the given strength, this is `k`. */
function strengthOf(k: number, options: CoveringOptions, who: string): number {
  const strength = options.strength ?? 2;
  checkWhole(who, "the strength", strength, 1);
  checkWhole(who, "candidates", options.candidates ?? COVERING_CANDIDATES, 1);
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
 * With the rules of `options.forbid`, no row breaks a rule, and the array covers only the combinations that a permitted row can
 * hold. A candidate that comes to a dimension with no permitted level stops. When no candidate gains, the next row is a permitted
 * row with the first open combination. Without rules, the rows and the draws are the same as before the rules existed.
 * The check of each combination searches the dimensions that the rules name, so a space with many tight rules takes more time.
 * A dimension that no rule names adds nothing to this search.
 *
 * This function throws a `RangeError` for a dimension with no level, for bad options and for a bad rule.
 * It also throws a `RangeError` for rules that permit no row, and for more than `COVERING_LIMIT` combinations.
 */
export function coveringArray(levels: readonly number[], r: Random, options: ArrayOptions = {}): number[][] {
  return arrayOf(levels, r, options, "coveringArray", byIndex);
}

/** This function is `coveringArray`, with the name of the caller and the names of the dimensions for its errors. */
function arrayOf(levels: readonly number[], r: Random, options: ArrayOptions, who: string, nameOf: NameOf): number[][] {
  for (const [i, size] of levels.entries()) {
    if (!isWhole(size, 1)) throw new RangeError(`${who}: ${nameOf(i)} has ${String(size)} levels, not a whole number of 1 or more.`);
  }
  const t = strengthOf(levels.length, options, who);
  const candidates = options.candidates ?? COVERING_CANDIDATES;
  const k = levels.length;
  const rules = compileRules(levels, options.forbid ?? [], who, nameOf);
  if (!rules.none && !rules.feasible(new Array<number>(k).fill(-1))) throw new RangeError(`${who}: the rules permit no row.`);
  if (k === 0) return [[]];

  // The count comes before the list of the sets of dimensions, because this list alone can be larger than the memory.
  const total = countTuples(levels, t);
  if (total > COVERING_LIMIT) throw new RangeError(`${who}: ${total} combinations of values, more than ${COVERING_LIMIT}.`);
  const combos = combinations(k, t);
  // The number of a set of dimensions in `combos` is the sum of one number for each of its places: `place[i][d]` for dimension `d` at place `i`.
  const place = placesOf(k, t);
  const sizes = combos.map((combo) => combo.reduce((product, d) => product * levels[d]!, 1));
  // open[c][index] is 1 while the combination `index` of the values of the dimensions `combos[c]` has no row.
  const open = sizes.map((size) => new Uint8Array(size).fill(1));
  // openBy[d][v] is the count of the open combinations that hold level `v` of dimension `d`.
  const openOf = new Array<number>(k).fill(0);
  for (const [c, combo] of combos.entries()) for (const d of combo) openOf[d]! += sizes[c]! / levels[d]!;
  const openBy = levels.map((size, d) => new Array<number>(size).fill(openOf[d]!));
  let left = total;
  const indexOf = (combo: readonly number[], row: readonly number[]): number => {
    let index = 0;
    for (const d of combo) index = index * levels[d]! + row[d]!;
    return index;
  };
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
        if (rules.feasible(row)) continue;
        open[c]![index] = 0;
        left--;
        for (const d of combo) openBy[d]![row[d]!]!--;
      }
    }
  }
  // The gain of each level of dimension `f`: the count of the open combinations that the level closes with the levels of the row on the
  // dimensions `done`. It counts each set of `t - 1` dimensions of `done` with `f`. `done` is in increasing order.
  const gainsOf = (f: number, row: readonly number[], done: readonly number[]): number[] => {
    const gains = new Array<number>(levels[f]!).fill(0);
    let before = 0;
    while (before < done.length && done[before]! < f) before++;
    // One call of `walk` adds one dimension to the set, in increasing order. The step is 0 until `f` is in the set. From there, the
    // combination with level `v` of `f` has the index `index + v * step`.
    const walk = (from: number, count: number, index: number, step: number, set: number): void => {
      if (count === t) {
        const flags = open[set]!;
        for (let v = 0; v < gains.length; v++) gains[v]! += flags[index + v * step]!;
        return;
      }
      const at = place[count]!;
      if (step === 0) walk(before, count + 1, index * gains.length, 1, set + at[f]!);
      const end = step === 0 ? before : done.length;
      if (step === 0 && count === t - 1) return;
      for (let i = from; i < end; i++) {
        const d = done[i]!;
        walk(i + 1, count + 1, index * levels[d]! + row[d]!, step * levels[d]!, set + at[d]!);
      }
    };
    walk(0, 0, 0, 0, 0);
    return gains;
  };
  // The level of dimension `f` with the most gain. The function draws among the ties with `choose`.
  // A level that breaks a rule with the levels of the row is not a choice. With no permitted level, the function gives the gain -1.
  const bestLevel = (f: number, row: number[], done: readonly number[], choose: (ties: number[]) => number): [level: number, gain: number] => {
    let top = -1;
    let tops: number[] = [];
    for (const [v, gain] of gainsOf(f, row, done).entries()) {
      if (gain < top) continue;
      row[f] = v;
      if (!rules.none && rules.breaks(row)) continue;
      if (gain > top) {
        top = gain;
        tops = [];
      }
      tops.push(v);
    }
    row[f] = -1;
    return tops.length === 0 ? [-1, -1] : [choose(tops), top];
  };
  // The level of dimension `f` with the most gain, the lowest first among ties, that leaves a permitted full row with the levels of the row.
  const allowedLevel = (f: number, row: number[], done: readonly number[]): number => {
    const gains = [...gainsOf(f, row, done).entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    for (const [v] of gains) {
      row[f] = v;
      if (rules.feasible(row)) return v;
    }
    throw new Error(`${who}: an open combination has no permitted row. This is a bug.`);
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
      let gain = t === 1 ? open[first]![level]! : 0;
      for (const f of r.shuffle([...Array(k).keys()].filter((d) => d !== first))) {
        const [chosen, top] = bestLevel(f, row, done, (ties) => r.pick(ties));
        if (chosen < 0) {
          // No level of `f` is permitted with the levels of this candidate, so the candidate stops.
          gain = -1;
          break;
        }
        row[f] = chosen;
        gain += top;
        insertSorted(done, f);
      }
      if (gain > bestGain) {
        best = row;
        bestGain = gain;
      }
    }
    if (bestGain <= 0) {
      // With a strength of 3 or more, or with rules, the greedy rows can miss each open combination. The row then starts from
      // the first open combination, and each other dimension takes its lowest level with the most gain. With rules, the level
      // must also leave a permitted full row. The combination is open only when a permitted row holds it, thus a level exists.
      // This row closes one combination or more.
      const c = open.findIndex((flags) => flags.includes(1));
      best = rowOf(combos[c]!, open[c]!.indexOf(1));
      const done = [...combos[c]!];
      for (let f = 0; f < k; f++) {
        if (done.includes(f)) continue;
        if (rules.none) best[f] = bestLevel(f, best, done, (ties) => ties[0]!)[0];
        else best[f] = allowedLevel(f, best, done);
        insertSorted(done, f);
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

/** This function puts a number into a list of numbers in increasing order. */
function insertSorted(list: number[], value: number): void {
  let at = list.length;
  for (; at > 0 && list[at - 1]! > value; at--) list[at] = list[at - 1]!;
  list[at] = value;
}

/**
 * This function gives the table that numbers the sets of `combinations(k, t)`: the number of the set `d0 < d1 < ...` in the lexical
 * order is `place[0][d0] + place[1][d1] + ...`. The dimension `d` at place `i` passes the sets that start their place `i` before `d`.
 */
function placesOf(k: number, t: number): number[][] {
  // choose[n][m] is the count of the sets of `m` of `n` items.
  const choose: number[][] = [];
  for (let n = 0; n <= k; n++) choose.push(Array.from({ length: t + 1 }, (_, m) => (m === 0 ? 1 : n === 0 ? 0 : choose[n - 1]![m - 1]! + choose[n - 1]![m]!)));
  // The number is the count of all sets, less 1, less the count of the sets after it. The last count is one term for each place.
  return Array.from({ length: t }, (_, i) => Array.from({ length: k }, (__, d) => (i === 0 ? choose[k]![t]! - 1 : 0) - choose[k - 1 - d]![t - i]!));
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
  const who = "coveringRows";
  return arrayOf(
    names.map((name) => levels[name]!.length),
    r,
    forbid === undefined ? covering : { ...covering, forbid: levelRules(spaceOf(levels, who), forbid, who) },
    who,
    byName(names),
  ).map((row) => Object.fromEntries(names.map((name, i) => [name, levels[name]![row[i]!]])) as { [K in keyof D]: D[K][number] });
}

/**
 * This function tells if a row over named dimensions breaks one of the rules. A row breaks a rule only when it has a value
 * for each dimension of the rule. Each of these values must also be one of the values of the rule.
 *
 * With `dimensions`, the values of the row and of the rules name levels of this space, as in `coveringRows`. A value of the row
 * that is not a level breaks no rule, and a bad rule is a `RangeError`. Without `dimensions`, two values with the same text are
 * equal, thus `1` and `"1"` are equal. Only two objects are equal by identity. Give the dimensions when two levels have the same text.
 */
export function breaksRule(row: Readonly<Record<string, unknown>>, forbid: readonly Forbid[], dimensions?: Readonly<Record<string, readonly unknown[]>>): boolean {
  if (dimensions !== undefined) return ruleCheck(spaceOf(dimensions, "breaksRule"), forbid, "breaksRule")(row);
  const equal = (a: unknown, b: unknown): boolean => a === b || (!(isObject(a) && isObject(b)) && levelText(a) === levelText(b));
  return forbid.some((rule) => {
    const entries = Object.entries(rule);
    return entries.length > 0 && entries.every(([name, values]) => hasField(row, name) && values.some((value) => equal(value, row[name])));
  });
}

/** This function gives the check of rows by name against the rules of a space. */
function ruleCheck(space: Space, forbid: readonly Forbid[], who: string): (row: Readonly<Record<string, unknown>>) => boolean {
  const rules = compileRules(space.sizes, levelRules(space, forbid, who), who, byName(space.names));
  return (row) => rules.breaks(levelsOfRow(space, row));
}

/** This function gives the count of the combinations of the values of named dimensions: the product of their counts of levels. */
function productCount(dimensions: Readonly<Record<string, readonly unknown[]>>): number {
  const lists = Object.values(dimensions);
  // An empty dimension comes first, because the product of the others can be Infinity, and Infinity times 0 is NaN.
  return lists.some((levels) => levels.length === 0) ? 0 : lists.reduce((count, levels) => count * levels.length, 1);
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
  if (total === 0) return [];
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
 *
 * A dimension with no level gives no rows, as in `productRows`. This is different from `coveringRows`, where it is a `RangeError`. A bad
 * option is a `RangeError` for each count of combinations.
 */
export function matrixRows<D extends Readonly<Record<string, readonly unknown[]>>>(dimensions: D, r: Random, options: MatrixOptions = {}): { [K in keyof D]: D[K][number] }[] {
  const limit = options.limit ?? MATRIX_FULL_LIMIT;
  checkWhole("matrixRows", "the limit", limit, 1);
  strengthOf(0, options, "matrixRows");
  const { limit: _limit, ...rows } = options;
  if (productCount(dimensions) > limit) return coveringRows(dimensions, r, rows);
  const forbid = options.forbid ?? [];
  if (forbid.length === 0) return productRows(dimensions);
  const breaks = ruleCheck(spaceOf(dimensions, "matrixRows"), forbid, "matrixRows");
  const permitted = productRows(dimensions).filter((row) => !breaks(row));
  if (permitted.length === 0) throw new RangeError("matrixRows: the rules permit no row.");
  return permitted;
}

/** This function gives the options of a call that has the strength in its options, or as a number before its options. */
function withStrength<O extends TupleOptions>(third: O | number | undefined, fourth: Omit<O, "strength"> | undefined): O {
  if (typeof third === "object") return third;
  return { ...fourth, ...(third === undefined ? {} : { strength: third }) } as O;
}

/**
 * This function gives the coverage of some rows over named dimensions, with the strength `t` of `options.strength` (the default is 2). A row holds a
 * combination when it has each of its levels. A value of a row is the level that is the same value. When no level is the same value,
 * it is the one level with the same text, so `"2"` is the level `2`. A text of two levels is a `RangeError`. An object is a level only
 * by identity. A row with no field for a dimension covers no combination with this dimension, and other fields have no effect.
 * With fewer dimensions than `t`, the combinations are those of all the dimensions. Thus no dimensions give one empty
 * combination, with the key `""`.
 *
 * With `options.forbid`, a row that breaks a rule covers nothing, and a combination that no permitted row can hold is not in
 * `tuples` or `missing`. `infeasible` and `forbidden` give their counts. The check of each combination searches the dimensions of the rules.
 */
export function tupleCoverage(rows: readonly Readonly<Record<string, unknown>>[], dimensions: Readonly<Record<string, readonly unknown[]>>, options?: TupleOptions): Coverage;
/** @deprecated Give the strength as `options.strength`. */
export function tupleCoverage(rows: readonly Readonly<Record<string, unknown>>[], dimensions: Readonly<Record<string, readonly unknown[]>>, strength: number | undefined, options?: ForbidOptions): Coverage;
export function tupleCoverage(rows: readonly Readonly<Record<string, unknown>>[], dimensions: Readonly<Record<string, readonly unknown[]>>, third?: TupleOptions | number, fourth?: ForbidOptions): Coverage {
  const options = withStrength(third, fourth);
  const who = "tupleCoverage";
  const space = spaceOf(dimensions, who);
  const { names, sizes } = space;
  const t = strengthOf(names.length, options, who);
  // The count comes before the list of the sets of dimensions, because this list alone can be larger than the memory.
  // A value that a list has two times is one level, and it counts one time.
  const own = space.dimensions.map(({ level }) => level.flatMap((first, v) => (first === v ? [v] : [])));
  const all = countTuples(own.map((list) => list.length), t);
  if (all > COVERING_LIMIT) throw new RangeError(`tupleCoverage: ${all} combinations of values, more than ${COVERING_LIMIT}.`);
  const rules = compileRules(sizes, levelRules(space, options.forbid ?? [], who), who, byName(names));
  // A set with an empty dimension has no combination, thus the list has only the sets of the other dimensions.
  const filled = names.flatMap((_, d) => (sizes[d]! > 0 ? [d] : []));
  const combos = combinations(filled.length, t).map((combo) => combo.map((i) => filled[i]!));
  // seen[c][index] is 1 when a row holds the combination `index` of the levels of the dimensions `combos[c]`.
  const seen = combos.map((combo) => new Uint8Array(combo.reduce((product, d) => product * sizes[d]!, 1)));
  const indexOf = (combo: readonly number[], row: readonly number[]): number => combo.reduce((index, d) => index * sizes[d]! + row[d]!, 0);
  let forbidden = 0;
  for (const named of rows) {
    const row = levelsOfRow(space, named);
    if (rules.breaks(row)) {
      forbidden++;
      continue;
    }
    for (const [c, combo] of combos.entries()) if (combo.every((d) => row[d]! >= 0)) seen[c]![indexOf(combo, row)] = 1;
  }
  const labels = names.map((name, d) => levelLabels(dimensions[name]!, space.dimensions[d]!));
  const keys = names.map((name) => (/[&=]/.test(name) ? JSON.stringify(name) : name));
  const missing: string[] = [];
  let infeasible = 0;
  const row = new Array<number>(names.length).fill(-1);
  for (const [c, combo] of combos.entries()) {
    const walk = (i: number): void => {
      if (i === combo.length) {
        if (seen[c]![indexOf(combo, row)] === 1) return;
        if (rules.none || rules.feasible(row)) missing.push(combo.map((d) => `${keys[d]}=${labels[d]![row[d]!]}`).join("&"));
        else infeasible++;
        return;
      }
      const d = combo[i]!;
      for (const v of own[d]!) {
        row[d] = v;
        walk(i + 1);
      }
      row[d] = -1;
    };
    walk(0);
  }
  const tuples = all - infeasible;
  const covered = tuples - missing.length;
  const share = tuples === 0 ? 1 : covered / tuples;
  return options.forbid === undefined ? { tuples, covered, share, missing } : { tuples, covered, share, missing, infeasible, forbidden };
}

/** The options of `coveringSubset`: the strength, the rules of the space, and the cost of each candidate row. */
export interface SubsetOptions extends TupleOptions {
  /**
   * The cost of each candidate, by its index, for example the minutes of its run. Each cost is a finite number above 0.
   * The default cost of each candidate is 1. Thus the default pick has few rows.
   */
  readonly cost?: readonly number[];
}

/**
 * This function picks few rows from some candidate rows, so that the picked rows hold each combination of `t` values that the
 * candidates hold. `options.strength` gives `t`, and the default is 2. Each candidate has one value of each dimension. The function gives the
 * indices of the picked candidates, in the order of the pick. It uses no draws, so the same input gives the same pick.
 *
 * The pick is greedy. Each step takes the candidate with the most open combinations for each unit of its cost. Of equal
 * candidates, it takes the first. The greedy pick of a set cover has at most `H(n)` times the cost of the best pick. Here `n`
 * is the count of the combinations of one candidate, and `H(n)` is `1 + 1/2 + ... + 1/n`.
 * Use it when only some rows of a space can run. For example, only some cells of a space have a rig.
 *
 * With `options.forbid`, the pick does not take a candidate that breaks a rule. A value is a level of its dimension as in `tupleCoverage`.
 * This function throws a `RangeError` for a candidate with no value of a dimension or with an unknown value, and for a bad cost.
 * It also throws a `RangeError` for a bad rule, and when the candidates hold more than `COVERING_LIMIT` combinations.
 */
export function coveringSubset(candidates: readonly Readonly<Record<string, unknown>>[], dimensions: Readonly<Record<string, readonly unknown[]>>, options?: SubsetOptions): number[];
/** @deprecated Give the strength as `options.strength`. */
export function coveringSubset(candidates: readonly Readonly<Record<string, unknown>>[], dimensions: Readonly<Record<string, readonly unknown[]>>, strength: number | undefined, options?: Omit<SubsetOptions, "strength">): number[];
export function coveringSubset(candidates: readonly Readonly<Record<string, unknown>>[], dimensions: Readonly<Record<string, readonly unknown[]>>, third?: SubsetOptions | number, fourth?: Omit<SubsetOptions, "strength">): number[] {
  const options = withStrength<SubsetOptions>(third, fourth);
  const who = "coveringSubset";
  const space = spaceOf(dimensions, who);
  const { names, sizes } = space;
  const t = strengthOf(names.length, options, who);
  const rules = compileRules(sizes, levelRules(space, options.forbid ?? [], who), who, byName(names));
  const cost = options.cost ?? [];
  if (options.cost !== undefined && cost.length !== candidates.length) {
    throw new RangeError(`coveringSubset: ${cost.length} costs for ${candidates.length} candidates. Give one cost for each candidate.`);
  }
  // The candidates that break no rule, each with its index and the level of each dimension.
  const permitted: { i: number; row: readonly number[] }[] = [];
  for (const [i, candidate] of candidates.entries()) {
    const own = cost[i] ?? 1;
    if (!(Number.isFinite(own) && own > 0)) throw new RangeError(`coveringSubset: the cost of candidate ${i} is ${String(own)}, not a finite number above 0.`);
    const row = levelsOfRow(space, candidate);
    for (const [d, name] of names.entries()) {
      if (!hasField(candidate, name)) throw new RangeError(`coveringSubset: candidate ${i} has no value of "${name}".`);
      if (row[d]! < 0) throw new RangeError(`coveringSubset: candidate ${i} has the value "${levelText(candidate[name])}" of "${name}", which the space does not have.`);
    }
    if (!rules.breaks(row)) permitted.push({ i, row });
  }
  const n = permitted.length;
  if (n === 0) return [];
  const sets = countTuples(new Array<number>(names.length).fill(1), t);
  if (n * sets > COVERING_LIMIT) throw new RangeError(`coveringSubset: the candidates hold more than ${COVERING_LIMIT} combinations.`);
  // held[c * n + j] is the number of the combination that the permitted candidate `j` holds in the set `c` of dimensions. Two
  // candidates with the same levels in the set have the same number.
  const held = new Uint32Array(n * sets);
  let count = 0;
  let at = 0;
  const numbers = new Map<number, number>();
  eachCombination(names.length, t, (combo) => {
    const start = at;
    // Each dimension splits the groups of the dimensions before it. A group is below `n`, thus the key is exact for each size.
    let groups = 1;
    for (const d of combo) {
      if (groups === n) break;
      numbers.clear();
      for (let j = 0; j < n; j++) {
        const key = held[start + j]! * sizes[d]! + permitted[j]!.row[d]!;
        let group = numbers.get(key);
        if (group === undefined) numbers.set(key, (group = numbers.size));
        held[start + j] = group;
      }
      groups = numbers.size;
    }
    for (let j = 0; j < n; j++) held[at++]! += count;
    count += groups;
  });
  const open = new Uint8Array(count).fill(1);
  let left = count;
  const picked: number[] = [];
  // The last known score of each candidate. A pick only closes combinations, so a score never goes up. Thus a candidate whose last score
  // does not pass the best score of this step needs no new count.
  const lastScore = new Float64Array(n).fill(Number.POSITIVE_INFINITY);
  while (left > 0) {
    let best = -1;
    let bestScore = 0;
    for (let j = 0; j < n; j++) {
      if (!(lastScore[j]! > bestScore)) continue;
      let gain = 0;
      for (let k = j; k < held.length; k += n) gain += open[held[k]!]!;
      const score = gain / (cost[permitted[j]!.i] ?? 1);
      lastScore[j] = score;
      if (score > bestScore) {
        best = j;
        bestScore = score;
      }
    }
    for (let k = best; k < held.length; k += n) {
      left -= open[held[k]!]!;
      open[held[k]!] = 0;
    }
    lastScore[best] = 0;
    picked.push(permitted[best]!.i);
  }
  return picked;
}
