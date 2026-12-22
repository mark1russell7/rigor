/**
 * The staleness read of a full run. A full run of a bench is expensive, and a new version of an engine makes its age a question.
 * This read runs a small fixed sample of the cases again, and compares the hash of each result with the hash of the full run.
 *
 * The sample is a grid: one case for each row with each column, for example each packer with each router. So a change of one row reaches each column.
 * The grid is fixed and its cases share rows and columns. So it is not a random draw, and the read gives no rate for the cases outside the grid.
 *
 * Each case runs two times on the same engine. Two different hashes of one engine are a fault of the measurement, and the read is then "no read".
 */
import { random } from "@mark1russell7/rigor-generators";
import type { CaseResults } from "./results.ts";

/** The axes of a sample, the inputs, and the seed that selects the input of each case. */
export interface SampleGrid {
  readonly rows: readonly string[];
  readonly columns: readonly string[];
  /** The inputs of each family. The draw takes a family first, so a family with many inputs does not fill the sample. */
  readonly families: Readonly<Record<string, readonly string[]>>;
  readonly seed: string;
}

/** One case of a sample: a row, a column and an input. */
export interface SampleCase {
  /** The name of the case: the row, the column and the input, as a JSON list. So each case has its own name. */
  readonly case: string;
  readonly row: string;
  readonly column: string;
  readonly family: string;
  readonly input: string;
}

/** The hashes of one case of the sample. The hashes come from one function, and that function leaves out the times. */
export interface StalenessRead {
  readonly case: string;
  /** The hash of the full run. A case without a record in the full run has none. */
  readonly base?: string;
  /** The hashes of the two runs on the new engine. */
  readonly runs?: readonly [string, string];
  /** The value `true` tells that the case passes the time limit of the sample. The verdict counts the case and does not compare it. */
  readonly over?: boolean;
}

/** The names of the rows and the columns that the engines have. */
export interface StalenessAxes {
  readonly rows: readonly string[];
  readonly columns: readonly string[];
}

/** The verdict of a staleness read. */
export interface StalenessVerdict {
  /**
   * - `same`: each compared case has the hash of the full run.
   * - `changed`: one or more compared cases have another hash.
   * - `no read`: the sample cannot answer, and `lines` gives the reason.
   */
  readonly outcome: "same" | "changed" | "no read";
  /** The count of the cases with two equal hashes on the new engine and a hash of the full run. */
  readonly compared: number;
  /** The cases with another hash than the full run. `base` is the hash of the full run, and `head` is the hash of the new engine. */
  readonly moved: readonly CaseResults[];
  /** The count of the moved cases of each row and of each column, from the largest count. A change of one row shows as one row with many columns. */
  readonly movedRows: Readonly<Record<string, number>>;
  readonly movedColumns: Readonly<Record<string, number>>;
  /** The cases with two different hashes on the same engine. One such case makes the outcome `no read`. */
  readonly unstable: readonly string[];
  /** The cases with no result. One such case makes the outcome `no read`. */
  readonly missing: readonly string[];
  /** The cases that lost their record of the full run. The row and the column of such a case have other records there. One such case makes the outcome `no read`. */
  readonly lost: readonly string[];
  /** The cases of a row or a column that the full run does not have. The verdict does not compare them. */
  readonly fresh: readonly string[];
  /** The cases over the time limit. The verdict does not compare them. */
  readonly over: readonly string[];
  /** The rows and the columns that the engines have, and that the sample does not have. */
  readonly uncovered: StalenessAxes;
  /** The text of the verdict. The last line is `STALENESS_LIMIT`. */
  readonly lines: readonly string[];
}

/** The limit of each staleness read. A page that shows the verdict also shows this line. */
export const STALENESS_LIMIT = "A sample that matches does not prove that the cases outside the sample match.";

/** This function throws a `RangeError` for a list with no name or with one name two times. */
function checkNames(names: readonly string[], what: string): void {
  if (names.length === 0) throw new RangeError(`stalenessSample: the sample has no ${what}.`);
  if (new Set(names).size !== names.length) throw new RangeError(`stalenessSample: the sample has a ${what} two times.`);
}

/**
 * This function gives the sample of a grid: one case for each row with each column, in the order of the rows.
 *
 * The draw of a case reads only the seed, the names of its row and column, and the inputs. So a new row or a new column adds cases and changes no other case.
 * A change of the inputs can change each case, so keep the sample of a full run with the corpus of that run.
 */
export function stalenessSample(grid: SampleGrid): SampleCase[] {
  checkNames(grid.rows, "row");
  checkNames(grid.columns, "column");
  const families = Object.keys(grid.families).sort();
  checkNames(families, "family");
  for (const family of families) checkNames(grid.families[family] ?? [], `input of the family ${family}`);
  return grid.rows.flatMap((row) =>
    grid.columns.map((column) => {
      const draw = random(JSON.stringify([grid.seed, row, column]));
      const family = families[draw.int(0, families.length - 1)] as string;
      const inputs = [...(grid.families[family] as readonly string[])].sort();
      const input = inputs[draw.int(0, inputs.length - 1)] as string;
      return { case: JSON.stringify([row, column, input]), row, column, family, input };
    }),
  );
}

/** This function counts the names of a list, from the largest count. */
function counts(names: readonly string[]): Record<string, number> {
  const out = new Map<string, number>();
  for (const name of names) out.set(name, (out.get(name) ?? 0) + 1);
  return Object.fromEntries([...out].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
}

const list = (names: readonly string[]): string => names.join(", ");

/**
 * This function gives the verdict of a staleness read.
 *
 * - A case with two different hashes on the new engine makes the outcome `no read`. The hash or the engine is then not deterministic.
 * - A case with no result, or a lost record of the full run, makes the outcome `no read`. A sample with no compared case does too.
 * - A row or a column with no record in the full run is new. Its cases are in `fresh`, and the outcome does not speak for them.
 * - A name of `axes` that the sample does not have is in `uncovered`.
 *
 * @throws RangeError for a read of a case that the sample does not have, and for two reads of one case.
 */
export function stalenessVerdict(sample: readonly SampleCase[], reads: readonly StalenessRead[], axes?: StalenessAxes): StalenessVerdict {
  const byCase = new Map(reads.map((read) => [read.case, read]));
  if (byCase.size !== reads.length) throw new RangeError("stalenessVerdict: a case has two reads.");
  const known = new Set(sample.map((item) => item.case));
  for (const name of byCase.keys()) if (!known.has(name)) throw new RangeError(`stalenessVerdict: the sample does not have the case ${name}.`);

  // An over-limit case with a record in the full run still shows that the full run has its row and its column.
  const recorded = sample.filter((item) => byCase.get(item.case)?.base !== undefined);
  const rows = new Set(recorded.map((item) => item.row));
  const columns = new Set(recorded.map((item) => item.column));

  const moved: CaseResults[] = [];
  const movedCases: SampleCase[] = [];
  const unstable: string[] = [];
  const missing: string[] = [];
  const lost: string[] = [];
  const fresh: string[] = [];
  const over: string[] = [];
  let compared = 0;
  for (const item of sample) {
    const read = byCase.get(item.case);
    if (read?.over === true) {
      over.push(item.case);
      continue;
    }
    if (read?.runs === undefined) {
      missing.push(item.case);
      continue;
    }
    const [head, again] = read.runs;
    if (head !== again) {
      unstable.push(item.case);
      continue;
    }
    if (read.base === undefined) {
      (rows.has(item.row) && columns.has(item.column) ? lost : fresh).push(item.case);
      continue;
    }
    compared += 1;
    if (read.base === head) continue;
    moved.push({ case: item.case, base: read.base, head });
    movedCases.push(item);
  }

  const inSample = { rows: new Set(sample.map((item) => item.row)), columns: new Set(sample.map((item) => item.column)) };
  const uncovered = { rows: (axes?.rows ?? []).filter((name) => !inSample.rows.has(name)), columns: (axes?.columns ?? []).filter((name) => !inSample.columns.has(name)) };
  const movedRows = counts(movedCases.map((item) => item.row));
  const movedColumns = counts(movedCases.map((item) => item.column));

  const faults: string[] = [];
  if (unstable.length > 0) faults.push(`No read: ${String(unstable.length)} cases give two different hashes on the same engine: ${list(unstable)}.`);
  if (missing.length > 0) faults.push(`No read: ${String(missing.length)} cases have no result: ${list(missing)}.`);
  if (lost.length > 0) faults.push(`No read: ${String(lost.length)} cases have no record in the full run, and the full run has their row and their column: ${list(lost)}.`);
  if (faults.length === 0 && compared === 0) faults.push("No read: no case of the sample has a hash to compare.");
  const outcome = faults.length > 0 ? "no read" : moved.length > 0 ? "changed" : "same";

  const share = (of: Readonly<Record<string, number>>): string => list(Object.entries(of).map(([name, count]) => `${name} (${String(count)})`));
  const lines = [...faults];
  if (outcome === "same") lines.push(`Same: all ${String(compared)} compared cases have the hash of the full run.`);
  if (moved.length > 0) {
    lines.push(`Changed: ${String(moved.length)} of ${String(compared)} compared cases have another hash than the full run.`);
    lines.push(`The moved cases by row: ${share(movedRows)}. By column: ${share(movedColumns)}.`);
    lines.push(...moved.map((item) => `The case ${item.case} moved from ${item.base} to ${item.head}.`));
  }
  if (over.length > 0) lines.push(`Left out: ${String(over.length)} cases are over the time limit.`);
  if (fresh.length > 0) lines.push(`Not compared: ${String(fresh.length)} cases have a row or a column that the full run does not have.`);
  if (uncovered.rows.length > 0) lines.push(`The sample does not cover the rows ${list(uncovered.rows)}.`);
  if (uncovered.columns.length > 0) lines.push(`The sample does not cover the columns ${list(uncovered.columns)}.`);
  lines.push(STALENESS_LIMIT);
  return { outcome, compared, moved, movedRows, movedColumns, unstable, missing, lost, fresh, over, uncovered, lines };
}
