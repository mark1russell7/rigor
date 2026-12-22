// The pure part of the replay of the test selection (scripts/selection-replay.ts): the sort of the changed files of a merged
// pull request, the misses of each tool, and the summary with its interval. It reads no file and starts no process.

import { wilson } from "../packages/statistics/src/tests.ts";

/** The kind of a changed file. Only a source goes back to its old text in the replay. */
export type ChangeKind = "test" | "source" | "other";

const TEST = /(?:\.(?:test|spec)\.[cm]?[jt]sx?$)|(?:^|\/)(?:test|tests|__tests__|fixtures?)\//;
const CODE = /\.[cm]?[jt]sx?$/;

/** This function gives the kind of a changed file. A test and its fixtures keep the text of the pull request. */
export function changeKind(file: string): ChangeKind {
  if (TEST.test(file) || /\.(?:config|fixture)\.[cm]?[jt]s$/.test(file)) return CODE.test(file) || TEST.test(file) ? "test" : "other";
  return CODE.test(file) && file.includes("src/") ? "source" : "other";
}

/** One test file of a full run: its path from the root, its result and its time. */
export interface FileRun {
  readonly file: string;
  readonly failed: boolean;
  readonly ms: number;
}

/** What one tool did for one pull request. */
export interface ToolRow {
  /** The count of the test files that the tool selected. */
  readonly selected: number;
  /** The time of the selected test files, in milliseconds. */
  readonly selectedMs: number;
  /** The test files that the old source breaks and the tool did not select. */
  readonly missed: readonly string[];
  /** The value is `true` when the tool selected each test file. */
  readonly all: boolean;
}

/** The replay of one pull request. */
export interface ReplayRow {
  readonly commit: string;
  readonly title: string;
  readonly sources: number;
  readonly tests: number;
  readonly testMs: number;
  /** The test files that pass with the new source and fail with the old source. They are the truth of the replay. */
  readonly broken: readonly string[];
  readonly tools: Readonly<Record<string, ToolRow>>;
}

/** This function gives the truth: the files that pass with the new source and fail with the old source. */
export function brokenFiles(head: readonly FileRun[], old: readonly FileRun[]): string[] {
  const passed = new Set(head.filter((f) => !f.failed).map((f) => f.file));
  return old.filter((f) => f.failed && passed.has(f.file)).map((f) => f.file).sort();
}

/** This function gives the row of one tool. `null` for the selection tells that the tool runs each test. */
export function toolRow(selection: readonly string[] | null, head: readonly FileRun[], broken: readonly string[]): ToolRow {
  const chosen = selection === null ? null : new Set(selection);
  const runs = head.filter((f) => chosen === null || chosen.has(f.file));
  return {
    selected: runs.length,
    selectedMs: runs.reduce((sum, f) => sum + f.ms, 0),
    missed: broken.filter((file) => chosen !== null && !chosen.has(file)),
    all: runs.length === head.length,
  };
}

/** The summary of one tool over the rows. */
export interface ToolSummary {
  readonly tool: string;
  readonly broken: number;
  readonly missed: number;
  /** The share of the broken test files that the tool missed, with its Wilson interval. It is null with no broken file. */
  readonly missRate: { readonly estimate: number; readonly low: number; readonly high: number } | null;
  /** The count of the pull requests with one missed file or more. */
  readonly pullsWithMiss: number;
  /** The share of the test time that the tool does not run. */
  readonly savedShare: number;
  /** The count of the pull requests where the tool selected each test. */
  readonly all: number;
}

/** This function gives the summary of each tool, in the order of the first row. */
export function summarize(rows: readonly ReplayRow[]): ToolSummary[] {
  const broken = rows.reduce((sum, r) => sum + r.broken.length, 0);
  const time = rows.reduce((sum, r) => sum + r.testMs, 0);
  return Object.keys(rows[0]?.tools ?? {}).map((tool) => {
    const cells = rows.map((r) => r.tools[tool]!);
    const missed = cells.reduce((sum, c) => sum + c.missed.length, 0);
    const interval = broken === 0 ? null : wilson(missed, broken);
    return {
      tool,
      broken,
      missed,
      missRate: interval === null ? null : { estimate: missed / broken, low: interval.low, high: interval.high },
      pullsWithMiss: cells.filter((c) => c.missed.length > 0).length,
      savedShare: time === 0 ? 0 : 1 - cells.reduce((sum, c) => sum + c.selectedMs, 0) / time,
      all: cells.filter((c) => c.all).length,
    };
  });
}
