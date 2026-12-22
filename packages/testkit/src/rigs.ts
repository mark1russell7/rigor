/**
 * The map of the rigs of a test program, as data, and its gap query. A rig map has a space of named dimensions, the traits of
 * their values, and the rigs. Each rig holds some cells of the space. The query gives the state of each combination of `t`
 * values: held by a gate, held with no gate, only planned, or a gap. The core names no topic: the dimensions, the values
 * and the traits are input data. The entry imports `rigor-generators` (a dependency, 0.2.10 or later), the glob
 * matcher of `@mark1russell7/files` and no module of Node.js.
 *
 * The gate probe `gateProblems` tells if a change of the code of a gated rig starts its gate.
 */

import * as generators from "@mark1russell7/rigor-generators";
import { breaksRule, productRows, tupleCoverage, type Forbid } from "@mark1russell7/rigor-generators";

/** The format of a rig map. */
export const RIG_MAP_FORMAT = "rigor-rigs/1";

/**
 * The state of a rig.
 *
 * - `built`: the rig does checks in its cells.
 * - `planned`: the rig does not run its cells yet. Write a rig that runs only a part of its cells as two rigs.
 */
export type RigState = "built" | "planned";

/** A set of cells: for each dimension of the space, a list of values. The cells are the full product of the lists. */
export type CellSet = Readonly<Record<string, readonly string[]>>;

/** A rig: one tool or suite that runs checks in some cells of the space. */
export interface Rig {
  readonly id: string;
  readonly title?: string;
  /** The repository of the rig, for example `mark1russell7/rigor`. */
  readonly repo?: string;
  /** The path of the rig in its repository. */
  readonly path?: string;
  /** The places where the rig runs, for example `local` or `ci:cells.yml`. */
  readonly runs?: readonly string[];
  readonly state: RigState;
  /** It is `true` when a gate holds the result of the rig: a break of a cell fails a check. */
  readonly gated: boolean;
  /** The cells of the rig. Each set names each dimension of the space. */
  readonly cells: readonly CellSet[];
  readonly note?: string;
}

/** The traits of a value: the traits that it gives to a cell, and the traits that it needs from the cell. */
export interface ValueTraits {
  readonly gives?: readonly string[];
  readonly needs?: readonly string[];
}

/** A rig map: the space, the traits of its values, the other rules of the space, and the rigs. */
export interface RigMap {
  readonly format: typeof RIG_MAP_FORMAT;
  /** The dimensions of the space, each with its values. The names and the values contain no `&` and no `=`. */
  readonly dimensions: Readonly<Record<string, readonly string[]>>;
  /**
   * For each dimension, the traits of some of its values. A cell can exist only when its values give each trait that its
   * values need. For example, a fault that needs `kernel` cannot exist in an environment that does not give `kernel`.
   */
  readonly traits?: Readonly<Record<string, Readonly<Record<string, ValueTraits>>>>;
  /** More cells that cannot exist, as the rules of `rigor-generators`. */
  readonly forbid?: readonly Forbid[];
  readonly rigs: readonly Rig[];
  /** The files of rig records in other repositories. `joinRigs` adds their rigs to the map. */
  readonly sources?: readonly RigSource[];
}

/** The format of a file of rig records. */
export const RIG_RECORDS_FORMAT = "rigor-rig-records/1";

/**
 * The rig records of one repository: a file in that repository, next to the code of its rigs. A rig of the file can leave
 * out `repo`: the join sets it to the repository of the source.
 */
export interface RigRecords {
  readonly format: typeof RIG_RECORDS_FORMAT;
  readonly rigs: readonly Rig[];
}

/** A file of rig records: a repository, for example `mark1russell7/systems`, and the path of the file in it. */
export interface RigSource {
  readonly repo: string;
  readonly path: string;
}

/** The read of one source: the text of its file, or the error of the read. */
export interface SourceRead {
  readonly source: RigSource;
  readonly text?: string;
  readonly error?: string;
}

/** A joined map: the map with the rigs of each source, and the problems of the join. */
export interface JoinedRigs {
  readonly map: RigMap;
  readonly problems: readonly string[];
}

/**
 * The state of a combination of values.
 *
 * - `gated`: a built rig with a gate holds the combination.
 * - `ungated`: a built rig holds the combination, but no built rig with a gate holds it.
 * - `planned`: only planned rigs hold the combination.
 * - `gap`: no rig holds the combination.
 */
export type CellState = "gated" | "ungated" | "planned" | "gap";

/** The order of the states, from the best to the worst. */
export const CELL_STATES: readonly CellState[] = ["gated", "ungated", "planned", "gap"];

/** One combination of `t` values that a cell can hold, with its state and the rigs that hold it. */
export interface CellCover {
  /** The key of the combination, as `<dimension>=<value>&<dimension>=<value>`, in the order of the dimensions. */
  readonly key: string;
  readonly values: Readonly<Record<string, string>>;
  readonly state: CellState;
  /** The ids of the rigs that hold the combination, in the order of the rigs. */
  readonly rigs: readonly string[];
}

/** The options of `rigCoverage`. */
export interface RigCoverageOptions {
  /** The strength `t`: the count of dimensions of each combination. The default is 2. */
  readonly strength?: number;
}

/** The result of the gap query. */
export interface RigCoverage {
  readonly strength: number;
  /** The count of the combinations that a cell can hold. */
  readonly tuples: number;
  /** The count of the combinations that no cell can hold. */
  readonly infeasible: number;
  /** The count of the combinations in each state. */
  readonly counts: Readonly<Record<CellState, number>>;
  /** Each combination that a cell can hold, in the order of `tupleCoverage` of `rigor-generators`. */
  readonly cells: readonly CellCover[];
  /** The combinations with the state `gap`. */
  readonly gaps: readonly CellCover[];
  /** The keys of the combinations that only one built rig with a gate holds. A change of that rig can lose them. */
  readonly single: readonly string[];
  /** The problems of the map, from `rigProblems`. A map with problems gives no trusted coverage. */
  readonly problems: readonly string[];
}

/**
 * This function changes the traits of a space into rules. A value that needs a trait cannot be in a cell with no value that
 * gives the trait. The rules are exact: a row breaks a rule only when no value of the row gives a trait that a value needs.
 */
export function traitRules(dimensions: RigMap["dimensions"], traits: NonNullable<RigMap["traits"]>): Forbid[] {
  const gives = (name: string, value: string, trait: string): boolean => traits[name]?.[value]?.gives?.includes(trait) ?? false;
  const rules: Forbid[] = [];
  const seen = new Set<string>();
  for (const [name, values] of Object.entries(traits)) {
    for (const [value, own] of Object.entries(values)) {
      for (const trait of own.needs ?? []) {
        if (gives(name, value, trait)) continue;
        const rule: Record<string, string[]> = { [name]: [value] };
        let always = false;
        for (const [other, levels] of Object.entries(dimensions)) {
          if (other === name) continue;
          const givers = levels.filter((level) => gives(other, level, trait));
          if (givers.length === 0) continue;
          if (givers.length === levels.length) {
            always = true;
            break;
          }
          rule[other] = levels.filter((level) => !gives(other, level, trait));
        }
        if (always) continue;
        const key = JSON.stringify(Object.entries(rule).sort(([a], [b]) => (a < b ? -1 : 1)));
        if (seen.has(key)) continue;
        seen.add(key);
        rules.push(rule);
      }
    }
  }
  return rules;
}

/** This function gives each rule of a map: the rules of its traits, then its other rules. */
export function mapRules(map: RigMap): Forbid[] {
  return [...(map.traits === undefined ? [] : traitRules(map.dimensions, map.traits)), ...(map.forbid ?? [])];
}

/**
 * This function gives the problems of a rig map, as sentences. It finds a wrong format, a name or a value with `&` or `=`,
 * and a dimension with no value. It finds two rigs with one id, and a trait or a cell of an unknown dimension or value.
 * It finds a cell set that does not name each dimension, and a cell that breaks a rule. A good map gives an empty list.
 */
export function rigProblems(map: RigMap): string[] {
  const problems: string[] = [];
  if (map.format !== RIG_MAP_FORMAT) problems.push(`The format is "${String(map.format)}", not "${RIG_MAP_FORMAT}".`);
  const names = Object.keys(map.dimensions);
  for (const name of names) {
    const values = map.dimensions[name]!;
    if (/[&=]/.test(name)) problems.push(`The dimension "${name}" has "&" or "=" in its name.`);
    if (values.length === 0) problems.push(`The dimension "${name}" has no value.`);
    for (const value of values) if (/[&=]/.test(value)) problems.push(`The value "${value}" of "${name}" has "&" or "=".`);
    if (new Set(values).size !== values.length) problems.push(`The dimension "${name}" has a value two times.`);
  }
  const known = (name: string, value: string): boolean => map.dimensions[name]?.includes(value) ?? false;
  for (const [name, values] of Object.entries(map.traits ?? {})) {
    if (!(name in map.dimensions)) problems.push(`The traits name the dimension "${name}", which the space does not have.`);
    else for (const value of Object.keys(values)) if (!known(name, value)) problems.push(`The traits name the value "${value}" of "${name}", which the space does not have.`);
  }
  let rules: Forbid[] = [];
  try {
    rules = mapRules(map);
    // The check of the rules against the space: an unknown dimension or value is a RangeError.
    if (names.length > 0 && problems.length === 0) tupleCoverage([], map.dimensions, 1, { forbid: rules });
  } catch (error) {
    problems.push(`The rules are wrong: ${error instanceof Error ? error.message : String(error)}`);
  }
  const ids = new Set<string>();
  for (const rig of map.rigs) {
    if (ids.has(rig.id)) problems.push(`Two rigs have the id "${rig.id}".`);
    ids.add(rig.id);
    for (const [i, cells] of rig.cells.entries()) {
      const where = `Cell set ${i} of the rig "${rig.id}"`;
      const missing = names.filter((name) => !(name in cells));
      if (missing.length > 0) problems.push(`${where} does not name ${missing.map((name) => `"${name}"`).join(", ")}.`);
      let good = missing.length === 0;
      for (const [name, values] of Object.entries(cells)) {
        if (!(name in map.dimensions)) {
          problems.push(`${where} names the dimension "${name}", which the space does not have.`);
          good = false;
          continue;
        }
        if (values.length === 0) {
          problems.push(`${where} has no value of "${name}".`);
          good = false;
        }
        for (const value of values) {
          if (!known(name, value)) {
            problems.push(`${where} names the value "${value}" of "${name}", which the space does not have.`);
            good = false;
          }
        }
      }
      if (!good || rules.length === 0) continue;
      const broken = productRows(cells).filter((row) => breaksRule(row, rules));
      if (broken.length > 0) problems.push(`${where} has ${broken.length} cells that cannot exist, for example ${keyOfRow(names, broken[0]!)}.`);
    }
  }
  return problems;
}

/** This function gives the key of a full row, as `<dimension>=<value>&...`, in the order of the dimensions. */
function keyOfRow(names: readonly string[], row: Readonly<Record<string, unknown>>): string {
  return names.map((name) => `${name}=${String(row[name])}`).join("&");
}

/** This function gives each set of `t` indices from 0 to `k - 1`, each set in increasing order, the sets in lexical order. */
function combinations(k: number, t: number): number[][] {
  const out: number[][] = [];
  const walk = (from: number, pick: number[]): void => {
    if (pick.length === t) {
      out.push(pick);
      return;
    }
    for (let i = from; i <= k - (t - pick.length); i++) walk(i + 1, [...pick, i]);
  };
  walk(0, []);
  return out;
}

/** This function tells if a problem of the map stops each query: a problem of its format, space, traits or rules. */
function spoilsSpace(problems: readonly string[]): boolean {
  return problems.some((problem) => !problem.startsWith("Cell set") && !problem.startsWith("Two rigs"));
}

/** This function gives each full cell of a rig that can exist. It skips a bad cell set and each cell that breaks a rule. */
function* cellsOf(map: RigMap, rig: Rig, rules: readonly Forbid[]): Generator<Record<string, string>> {
  const names = Object.keys(map.dimensions);
  for (const cells of rig.cells) {
    if (!names.every((name) => (cells[name] ?? []).length > 0 && cells[name]!.every((value) => map.dimensions[name]!.includes(value)))) continue;
    for (const row of productRows(Object.fromEntries(names.map((name) => [name, cells[name]!])))) {
      if (rules.length > 0 && breaksRule(row, rules)) continue;
      yield row;
    }
  }
}

/**
 * This function gives the gap query of a rig map: the state of each combination of `t` values that a cell can hold.
 * A cell of a rig that breaks a rule holds nothing, and `problems` tells it. The combinations come from `tupleCoverage`
 * of `rigor-generators` with the rules of the map. This function throws an `Error` when that package is older than 0.2.10.
 */
export function rigCoverage(map: RigMap, options: RigCoverageOptions = {}): RigCoverage {
  const asked = options.strength ?? 2;
  if (!Number.isSafeInteger(asked) || asked < 1) throw new RangeError(`rigCoverage: the strength is a whole number of 1 or more, not ${String(asked)}.`);
  const problems = rigProblems(map);
  const names = Object.keys(map.dimensions);
  const strength = Math.min(asked, names.length);
  const empty: RigCoverage = { strength, tuples: 0, infeasible: 0, counts: { gated: 0, ungated: 0, planned: 0, gap: 0 }, cells: [], gaps: [], single: [], problems };
  // A map whose format, space, traits or rules are wrong gives no combination. Its problems tell why. A problem of a rig
  // removes only the bad cells of that rig.
  if (spoilsSpace(problems)) return empty;
  const rules = mapRules(map);
  const space = tupleCoverage([], map.dimensions, asked, { forbid: rules });
  if (space.infeasible === undefined) throw new Error("rigCoverage: the rules need @mark1russell7/rigor-generators 0.2.10 or later.");

  const combos = combinations(names.length, strength);
  const holders = new Map<string, { gated: string[]; built: string[]; planned: string[]; all: string[] }>();
  for (const rig of map.rigs) {
    const keys = new Set<string>();
    for (const row of cellsOf(map, rig, rules)) {
      for (const combo of combos) keys.add(combo.map((d) => `${names[d]}=${row[names[d]!]}`).join("&"));
    }
    for (const key of keys) {
      let entry = holders.get(key);
      if (entry === undefined) {
        entry = { gated: [], built: [], planned: [], all: [] };
        holders.set(key, entry);
      }
      entry.all.push(rig.id);
      if (rig.state === "built") entry.built.push(rig.id);
      else entry.planned.push(rig.id);
      if (rig.state === "built" && rig.gated) entry.gated.push(rig.id);
    }
  }

  const counts: Record<CellState, number> = { gated: 0, ungated: 0, planned: 0, gap: 0 };
  const cells: CellCover[] = [];
  const single: string[] = [];
  for (const key of space.missing) {
    const entry = holders.get(key);
    const state: CellState = entry === undefined ? "gap" : entry.gated.length > 0 ? "gated" : entry.built.length > 0 ? "ungated" : "planned";
    counts[state]++;
    if (entry?.gated.length === 1) single.push(key);
    const values = Object.fromEntries(key === "" ? [] : key.split("&").map((part) => part.split("=") as [string, string]));
    cells.push({ key, values, state, rigs: entry?.all ?? [] });
  }
  return { strength, tuples: space.tuples, infeasible: space.infeasible, counts, cells, gaps: cells.filter((cell) => cell.state === "gap"), single, problems };
}

/** One square of a matrix of two dimensions: a state, or `infeasible` when no cell can hold the pair. */
export interface MatrixSquare {
  readonly row: string;
  readonly column: string;
  readonly state: CellState | "infeasible";
  readonly rigs: readonly string[];
  /**
   * The traits that make the pair infeasible: a value of the pair needs the trait, and no value that can go with it gives
   * it. The list is empty for each other state. It is also empty when a `forbid` rule or a conflict of two traits stops the pair.
   */
  readonly missing: readonly string[];
}

/** This function gives the traits that a pair of values needs and does not get. A value of another dimension can also give a trait. */
function missingTraits(map: RigMap, pair: Readonly<Record<string, string>>): string[] {
  const gives = (name: string, value: string, trait: string): boolean => map.traits?.[name]?.[value]?.gives?.includes(trait) ?? false;
  const needs = new Set(Object.entries(pair).flatMap(([name, value]) => map.traits?.[name]?.[value]?.needs ?? []));
  return [...needs].filter((trait) => !Object.entries(map.dimensions).some(([name, values]) => (name in pair ? gives(name, pair[name]!, trait) : values.some((value) => gives(name, value, trait)))));
}

/**
 * This function gives the matrix of two dimensions of a rig map. Each square is the state of a value of `rows` and a value
 * of `columns`, in the order of their values. A pair that no cell can hold has the state `infeasible`, and `missing` names
 * the traits that it does not get.
 */
export function rigMatrix(map: RigMap, rows: string, columns: string): MatrixSquare[][] {
  if (!(rows in map.dimensions) || !(columns in map.dimensions) || rows === columns) {
    throw new RangeError(`rigMatrix: "${rows}" and "${columns}" must be two different dimensions of the map.`);
  }
  const names = Object.keys(map.dimensions);
  const pair = names.filter((name) => name === rows || name === columns);
  const cells = new Map(rigCoverage(map, { strength: 2 }).cells.map((cell) => [cell.key, cell]));
  return map.dimensions[rows]!.map((row) =>
    map.dimensions[columns]!.map((column) => {
      const values: Record<string, string> = { [rows]: row, [columns]: column };
      const cell = cells.get(pair.map((name) => `${name}=${values[name]}`).join("&"));
      return { row, column, state: cell?.state ?? "infeasible", rigs: cell?.rigs ?? [], missing: cell === undefined ? missingTraits(map, values) : [] };
    }),
  );
}

/**
 * This function compares the words of one dimension in two maps. It gives a problem for each value of `dimension` in `map`
 * that `other` does not have, in the order of `map`. An `other` with no such dimension has none of the values. A second
 * map with its own dimensions uses this check to keep the words of the main map, for example the words of `env`.
 */
export function sharedWordProblems(map: RigMap, other: RigMap, dimension: string): string[] {
  const words = other.dimensions[dimension] ?? [];
  return (map.dimensions[dimension] ?? []).filter((word) => !words.includes(word)).map((word) => `The value "${word}" of "${dimension}" is not a value of "${dimension}" in the other map.`);
}

/**
 * The rigs that a run plan can use.
 *
 * - `gated`: only the built rigs with a gate.
 * - `built`: each built rig.
 * - `all`: each rig, also the planned rigs. Such a plan tells which cells a planned rig must run first.
 */
export type PlanFrom = "gated" | "built" | "all";

/** The options of `rigPlan`. */
export interface RigPlanOptions {
  /** The strength `t`: the plan holds each combination of `t` values that its rigs hold. The default is 2. */
  readonly strength?: number;
  /** The rigs that the plan can use. The default is `built`. */
  readonly from?: PlanFrom;
  /**
   * The cost of one run of a cell on a rig, for example its minutes in CI. Each cost is a finite number above 0. The default
   * cost of each run is 1. Thus the default plan has few runs.
   */
  readonly cost?: (cell: Readonly<Record<string, string>>, rig: Rig) => number;
}

/** One run of a plan: one full cell of the space, on one rig. */
export interface PlanRun {
  /** The key of the cell, as `<dimension>=<value>&...`, with each dimension in the order of the map. */
  readonly key: string;
  readonly cell: Readonly<Record<string, string>>;
  /** The id of the rig that runs the cell. */
  readonly rig: string;
}

/** A run plan: few runs that hold each combination that the rigs of the plan hold. */
export interface RigPlan {
  readonly strength: number;
  readonly from: PlanFrom;
  /** The runs, in the order of the pick: each run holds the most combinations that the runs before it do not hold. */
  readonly runs: readonly PlanRun[];
  /** The count of the cells that the rigs of the plan can run. A plan that runs each of them has this count of runs. */
  readonly cells: number;
  /** The count of the combinations of `t` values that the rigs of the plan hold. The runs hold each of them. */
  readonly tuples: number;
  /** The problems of the map, from `rigProblems`. A map with a problem of its space gives no run. */
  readonly problems: readonly string[];
}

/**
 * This function gives a run plan of a rig map. The plan has few runs of full cells. The runs hold each combination of `t`
 * values that the rigs hold. The `rigCoverage` gaps stay gaps: a plan cannot hold a combination that no rig holds. Each cell
 * runs on the first rig that holds it. A built rig with a gate comes first, then a built rig, then a planned rig. Rigs of
 * one kind come in the order of the map. The pick is `coveringSubset` of `rigor-generators`. It uses the rules of the map
 * and the costs of `options.cost`. The same map gives the same plan. A plan has no cell that breaks a rule. This function throws a `RangeError` for a bad strength or cost.
 * It throws an `Error` when `rigor-generators` is older than 0.2.10.
 */
export function rigPlan(map: RigMap, options: RigPlanOptions = {}): RigPlan {
  const asked = options.strength ?? 2;
  if (!Number.isSafeInteger(asked) || asked < 1) throw new RangeError(`rigPlan: the strength is a whole number of 1 or more, not ${String(asked)}.`);
  const from = options.from ?? "built";
  const names = Object.keys(map.dimensions);
  const strength = Math.min(asked, names.length);
  const problems = rigProblems(map);
  const empty: RigPlan = { strength, from, runs: [], cells: 0, tuples: 0, problems };
  if (spoilsSpace(problems)) return empty;
  const rules = mapRules(map);
  const rank = (rig: Rig): number => (rig.state === "built" ? (rig.gated ? 0 : 1) : 2);
  const usable = (rig: Rig): boolean => (from === "all" ? true : from === "built" ? rig.state === "built" : rig.state === "built" && rig.gated);
  const rigs = map.rigs.filter(usable).sort((a, b) => rank(a) - rank(b));
  const owner = new Map<string, { cell: Record<string, string>; rig: Rig }>();
  for (const rig of rigs) {
    for (const cell of cellsOf(map, rig, rules)) {
      const key = keyOfRow(names, cell);
      if (!owner.has(key)) owner.set(key, { cell, rig });
    }
  }
  const candidates = [...owner.entries()];
  const cost = options.cost === undefined ? undefined : candidates.map(([, { cell, rig }]) => options.cost!(cell, rig));
  if (cost !== undefined) {
    for (const [i, value] of cost.entries()) {
      if (!(Number.isFinite(value) && value > 0)) throw new RangeError(`rigPlan: the cost of the cell ${candidates[i]![0]} is ${String(value)}, not a finite number above 0.`);
    }
  }
  const rows = candidates.map(([, { cell }]) => cell);
  // The peer range of rigor-generators also permits versions with no coveringSubset. A named import of it stops the load of
  // this entry with such a version, thus the check is here.
  const coveringSubset = (generators as Partial<typeof generators>).coveringSubset;
  if (coveringSubset === undefined) throw new Error("rigPlan: the plan needs @mark1russell7/rigor-generators 0.2.10 or later.");
  const picked = coveringSubset(rows, map.dimensions, strength, cost === undefined ? {} : { cost });
  const tuples = names.length === 0 ? 0 : tupleCoverage(rows, map.dimensions, strength).covered;
  const runs = picked.map((i) => ({ key: candidates[i]![0], cell: candidates[i]![1].cell, rig: candidates[i]![1].rig.id }));
  return { strength, from, runs, cells: candidates.length, tuples, problems };
}

/**
 * This function reads each source of a map with `read`, one source at a time, in the order of the map. A read that throws
 * gives a `SourceRead` with the error. Give the result to `joinRigs`.
 */
export async function readRigSources(map: RigMap, read: (source: RigSource) => Promise<string>): Promise<SourceRead[]> {
  const out: SourceRead[] = [];
  for (const source of map.sources ?? []) {
    try {
      out.push({ source, text: await read(source) });
    } catch (error) {
      out.push({ source, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return out;
}

const RIG_STATES: readonly string[] = ["built", "planned"];

/** This function gives the problem of a rig record that has a wrong shape, or `undefined` for a good shape. */
function shapeProblem(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "is not an object";
  const rig = value as Record<string, unknown>;
  if (typeof rig["id"] !== "string" || rig["id"] === "") return "has no id";
  if (!RIG_STATES.includes(rig["state"] as string)) return `has the state "${String(rig["state"])}", not built or planned`;
  if (typeof rig["gated"] !== "boolean") return "has no gated value";
  if (!Array.isArray(rig["cells"])) return "has no list of cells";
  return undefined;
}

/**
 * This function joins the rigs of the sources of a map to the rigs of the map. Each repository is the one home of its
 * rigs. Thus the map cannot have a rig of a repository that is a source. Each source of the map must have one read. A source
 * that gives no good records is a problem, and the joined map does not have its rigs. A rig of a source with a different
 * `repo` is a problem. Give the joined map to `rigProblems`, `rigCoverage` and `rigPlan`. They find the other problems.
 */
export function joinRigs(map: RigMap, reads: readonly SourceRead[]): JoinedRigs {
  const problems: string[] = [];
  const sources = map.sources ?? [];
  const name = (source: RigSource): string => `${source.repo}/${source.path}`;
  const homes = new Set(sources.map((source) => source.repo));
  for (const rig of map.rigs) {
    if (rig.repo !== undefined && homes.has(rig.repo)) problems.push(`The map has the rig "${rig.id}" of ${rig.repo}, which is a source. Move the rig to the file of the source.`);
  }
  const rigs: Rig[] = [...map.rigs.filter((rig) => rig.repo === undefined || !homes.has(rig.repo))];
  const seen = new Set<string>();
  for (const read of reads) {
    const where = name(read.source);
    if (!sources.some((source) => name(source) === where)) {
      problems.push(`The read of ${where} is not a source of the map.`);
      continue;
    }
    if (seen.has(where)) {
      problems.push(`The source ${where} has two reads.`);
      continue;
    }
    seen.add(where);
    if (read.text === undefined) {
      problems.push(`The source ${where} gave no records: ${read.error ?? "no text"}.`);
      continue;
    }
    let value: unknown;
    try {
      value = JSON.parse(read.text);
    } catch (error) {
      problems.push(`The source ${where} is not JSON: ${error instanceof Error ? error.message : String(error)}.`);
      continue;
    }
    const records = value as Partial<RigRecords> | null;
    if (records === null || typeof records !== "object" || records.format !== RIG_RECORDS_FORMAT || !Array.isArray(records.rigs)) {
      problems.push(`The source ${where} is not a file of the format "${RIG_RECORDS_FORMAT}" with a list of rigs.`);
      continue;
    }
    for (const [i, record] of (records.rigs as unknown[]).entries()) {
      const bad = shapeProblem(record);
      if (bad !== undefined) {
        problems.push(`Rig ${i} of the source ${where} ${bad}.`);
        continue;
      }
      const rig = record as Rig;
      if (rig.repo !== undefined && rig.repo !== read.source.repo) {
        problems.push(`The rig "${rig.id}" of the source ${where} names the repository ${rig.repo}.`);
        continue;
      }
      rigs.push({ ...rig, repo: read.source.repo });
    }
  }
  for (const source of sources) if (!seen.has(name(source))) problems.push(`The source ${name(source)} has no read.`);
  return { map: { ...map, rigs }, problems };
}

/** The format of a coverage baseline. */
export const RIG_BASELINE_FORMAT = "rigor-rig-baseline/1";

/**
 * A coverage baseline: the state of each combination of a rig map at one time. A gate keeps it in the repository and
 * compares each new coverage with it. A person updates it to accept a change.
 */
export interface RigBaseline {
  readonly format: typeof RIG_BASELINE_FORMAT;
  readonly strength: number;
  /** The state of each combination that a cell can hold, by its key, in the order of the keys. */
  readonly cells: Readonly<Record<string, CellState>>;
}

/** One combination whose state changed from a baseline. `undefined` means that the combination is not in that side. */
export interface CellChange {
  readonly key: string;
  readonly from: CellState | undefined;
  readonly to: CellState | undefined;
}

/** The result of the comparison of a coverage with a baseline. */
export interface CoverageChange {
  /** The combinations of the two sides whose state is worse than in the baseline. */
  readonly worse: readonly CellChange[];
  /** The combinations of the two sides whose state is better than in the baseline. */
  readonly better: readonly CellChange[];
  /** The new combinations, from a new value or a new dimension. A new combination with the state `gap` is a new gap. */
  readonly added: readonly CellChange[];
  /** The combinations of the baseline that the space or its rules do not have: lost cells. */
  readonly removed: readonly CellChange[];
  /** The problems that stop a comparison: a bad baseline, a strength that is not the same, or the problems of the map. */
  readonly problems: readonly string[];
  /**
   * True when the coverage holds the baseline: no problem, no worse or removed combination and no new gap. A coverage
   * that is better holds the baseline. Update the baseline to keep the gain.
   */
  readonly holds: boolean;
}

/** This function makes the baseline of a coverage. The keys are in code point order, so a file of it changes little. */
export function rigBaseline(coverage: RigCoverage): RigBaseline {
  const cells = Object.fromEntries([...coverage.cells].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map((cell) => [cell.key, cell.state]));
  return { format: RIG_BASELINE_FORMAT, strength: coverage.strength, cells };
}

/** This function gives each problem of a baseline from a record. An empty list means that the baseline is valid. */
export function checkRigBaseline(baseline: unknown): string[] {
  if (typeof baseline !== "object" || baseline === null || Array.isArray(baseline)) return ["The baseline is an object."];
  const record = baseline as Record<string, unknown>;
  const out: string[] = [];
  if (record["format"] !== RIG_BASELINE_FORMAT) out.push(`The format of the baseline is ${RIG_BASELINE_FORMAT}, not ${String(record["format"])}.`);
  const strength = record["strength"];
  if (!(Number.isSafeInteger(strength) && (strength as number) >= 1)) out.push(`The strength of the baseline is a whole number of 1 or more, not ${String(strength)}.`);
  const cells = record["cells"];
  if (typeof cells !== "object" || cells === null || Array.isArray(cells)) out.push("The cells of the baseline are an object.");
  else {
    for (const [key, state] of Object.entries(cells)) {
      if (!(CELL_STATES as readonly unknown[]).includes(state)) out.push(`The state of the cell ${key} is one of ${CELL_STATES.join(", ")}, not ${String(state)}.`);
    }
  }
  return out;
}

/**
 * This function compares a coverage with a baseline. The rank of a state is its place in `CELL_STATES`: `gated` is the
 * best and `gap` is the worst. A gate fails when `holds` is false. The lists are in the order of the keys.
 */
export function compareCoverage(baseline: RigBaseline, coverage: RigCoverage): CoverageChange {
  const problems = [...checkRigBaseline(baseline), ...coverage.problems];
  if (problems.length === 0 && baseline.strength !== coverage.strength) {
    problems.push(`The strength of the baseline is ${String(baseline.strength)}, and the strength of the coverage is ${String(coverage.strength)}.`);
  }
  if (problems.length > 0) return { worse: [], better: [], added: [], removed: [], problems, holds: false };
  const rank = (state: CellState): number => CELL_STATES.indexOf(state);
  const now = rigBaseline(coverage).cells;
  const before = baseline.cells;
  const worse: CellChange[] = [];
  const better: CellChange[] = [];
  const added: CellChange[] = [];
  const removed: CellChange[] = [];
  for (const key of [...new Set([...Object.keys(before), ...Object.keys(now)])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const from = before[key];
    const to = now[key];
    if (from === undefined && to !== undefined) added.push({ key, from, to });
    else if (from !== undefined && to === undefined) removed.push({ key, from, to });
    else if (from !== undefined && to !== undefined && rank(to) > rank(from)) worse.push({ key, from, to });
    else if (from !== undefined && to !== undefined && rank(to) < rank(from)) better.push({ key, from, to });
  }
  const holds = worse.length === 0 && removed.length === 0 && !added.some((change) => change.to === "gap");
  return { worse, better, added, removed, problems, holds };
}

/** The result of `checkRigSource`: the check of the file of one source before its change lands. */
export interface RigSourceCheck {
  readonly source: RigSource;
  /** The problems of the local file: its format, its records, its cells, and the problems that stop the check. */
  readonly problems: readonly string[];
  /** The change of the coverage from the read of the source to the local file. It is absent when the check has problems. */
  readonly change?: CoverageChange;
  /** True when the local file has no problem and its change holds the coverage: no worse or lost combination and no new gap. */
  readonly holds: boolean;
}

/**
 * This function checks the local file of one source of a map, as the repository of the source changes it. The `reads` are
 * the reads of the sources as they are, for example from their main branches. The function joins the map twice: with the
 * reads, and with `local` in place of the read of its source. It gives the problems of the local file only, thus a problem
 * of another source does not fail the check. Then it compares the two coverages: the change of the local file must not
 * make a combination worse, lose a combination or add a gap. A source with no read, or a read that failed, is a new file.
 */
export function checkRigSource(map: RigMap, reads: readonly SourceRead[], local: SourceRead, options: RigCoverageOptions = {}): RigSourceCheck {
  const source = local.source;
  const where = `${source.repo}/${source.path}`;
  const fail = (problems: string[]): RigSourceCheck => ({ source, problems, holds: false });
  if (!(map.sources ?? []).some((known) => known.repo === source.repo && known.path === source.path)) {
    return fail([`The file ${where} is not a source of the map. Add it to the field "sources" of the map.`]);
  }
  const space = rigProblems({ ...map, rigs: [] });
  if (space.length > 0) return fail([`The map has problems, thus the check cannot run: ${space.join(" ")}`]);
  const others = reads.filter((read) => `${read.source.repo}/${read.source.path}` !== where);
  const before = joinRigs(map, reads);
  const after = joinRigs(map, [...others, local]);
  const own = new Set(after.map.rigs.filter((rig) => rig.repo === source.repo).map((rig) => rig.id));
  const mine = (problem: string): boolean =>
    [...own].some((id) => problem === `Two rigs have the id "${id}".` || (problem.startsWith("Cell set ") && problem.includes(` of the rig "${id}" `)));
  const problems = [...after.problems.filter((problem) => problem.includes(where)), ...rigProblems(after.map).filter(mine)];
  if (problems.length > 0) return fail(problems);
  // A problem of another source stays in the two sides, so the comparison leaves the problems of the map out
  const was = rigBaseline(rigCoverage(before.map, options));
  const change = compareCoverage(was, { ...rigCoverage(after.map, options), problems: [] });
  return { source, problems: [], change, holds: change.holds };
}

export {
  GATE_EVENTS,
  gateFiles,
  gateProblems,
  passesPathFilter,
  rigPaths,
  workflowsStartedBy,
  type GateFilters,
  type GateJob,
  type GateOptions,
  type GateRig,
  type GateStep,
  type GateWorkflow,
} from "./rigs-gate.ts";
