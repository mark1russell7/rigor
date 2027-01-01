/**
 * The entry `@mark1russell7/rigor-bench/file-budget`: a time budget for each test file of a package, for Node only.
 *
 * A slow test file adds minutes to each CI run, and no test fails. The reporter of this entry compares the time of each test file
 * with its budget in seconds. With `fail`, a file over its budget fails the run.
 *
 * - The time of a file is the time of its tests and hooks. Vitest prints it after the count of the tests, so the log of
 *   an old run gives the readings of a budget.
 * - A file with no entry has the budget `defaultSeconds`. Thus a new slow file fails in the run that adds it.
 * - A budget is the worst reading of some CI runs plus the spread of the readings (`fileBudgetOf`).
 * - The gate judges only a file whose tests passed. A failed file fails the run itself, and its time holds the time limits of its tests.
 * - With the usual times of the files, the gate judges the work of a file and not the load of the computer (`loadVerdicts`).
 *   A change that makes each file slower looks like load at first. The report names the load, so a person can see it.
 */
import { isAbsolute, relative } from "node:path";
import { isRecord } from "@mark1russell7/optional/read";
import { median } from "@mark1russell7/rigor-statistics";

/** The least count of CI runs of a budget that is not provisional. */
export const FILE_BUDGET_RUNS = 5;

/** The largest load that `fileRunLoad` gives. A budget thus holds a change that makes each file of a run much slower. */
export const FILE_LOAD_MAX = 1.6;

/** The least count of other files that tell the load of a run. With fewer files, the load is 1. */
export const FILE_LOAD_FILES = 8;

/** The least usual time in seconds of a file that tells the load. The time of a faster file is mostly noise. */
export const FILE_LOAD_SECONDS = 2;

/** The least count of runs that give the usual time of a file. */
export const USUAL_FILE_RUNS = 3;

/** The time budget of one test file. */
export interface FileBudget {
  /** The largest time of the tests and hooks of the file, in seconds. */
  readonly seconds: number;
  /** The source of the number: the count of the runs, and the smallest and the largest reading. */
  readonly basis: string;
  /** True when the budget comes from fewer than `FILE_BUDGET_RUNS` runs. */
  readonly provisional?: boolean;
}

/** The time budgets of the test files of a package, for example the JSON file `test-budgets.json`. */
export interface FileBudgets {
  /** The budget of a file with no entry, in seconds. */
  readonly defaultSeconds: number;
  /** The entries. Each key is the path of a test file relative to the package, with forward slashes. */
  readonly files: Readonly<Record<string, FileBudget>>;
}

/** The time of one test file in a run. */
export interface FileTime {
  /** The path of the file relative to the package, with forward slashes. */
  readonly file: string;
  /** The time of the tests and hooks of the file in milliseconds. */
  readonly ms: number;
  /** The time of the import, the environment and the setup of the file in milliseconds. The budget does not hold it. */
  readonly loadMs: number;
  /** The count of the tests of the file. */
  readonly tests: number;
  /** False when a test of the file failed, or the file did not load. */
  readonly passed: boolean;
}

/** The time of one test file against its budget. */
export interface FileVerdict extends FileTime {
  /** The budget of the file in milliseconds. */
  readonly budgetMs: number;
  /** True when the budget is an entry, and false for the default budget. */
  readonly own: boolean;
  /** True when a passed file took more time than its budget. */
  readonly over: boolean;
}

/** The verdict of a file, with the load of the run beside the file. */
export interface LoadVerdict extends FileVerdict {
  /** The load of the run beside the file, from 1 to `FILE_LOAD_MAX`. It is 1 for a file in its budget. */
  readonly load: number;
}

/** The usual seconds of the test files of a package. Each key is the path of a file relative to the package. */
export type UsualFileSeconds = Readonly<Record<string, number>>;

const isPositive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/**
 * This function reads the text of a budgets file.
 *
 * @throws TypeError with the name of the bad field when the text is not a set of budgets
 */
export function readFileBudgets(text: string): FileBudgets {
  const data: unknown = JSON.parse(text);
  if (!isRecord(data) || !isPositive(data["defaultSeconds"])) throw new TypeError("the file budgets: defaultSeconds is not a positive number");
  if (!isRecord(data["files"])) throw new TypeError("the file budgets: files is not an object");
  const files = Object.entries(data["files"]).map(([file, entry]): [string, FileBudget] => {
    if (!isRecord(entry) || !isPositive(entry["seconds"])) throw new TypeError(`the file budgets: the budget of ${file} is not a positive number of seconds`);
    const { seconds, basis, provisional } = entry;
    if (typeof basis !== "string" || basis === "") throw new TypeError(`the file budgets: the budget of ${file} has no basis`);
    if (provisional !== undefined && typeof provisional !== "boolean") throw new TypeError(`the file budgets: provisional of ${file} is not true or false`);
    return [file, { seconds: seconds as number, basis, ...(provisional === undefined ? {} : { provisional }) }];
  });
  return { defaultSeconds: data["defaultSeconds"], files: Object.fromEntries(files) };
}

/** This function gives each entry of the budgets with no test file in `files`. Such an entry is old, because the file moved or went away. */
export function staleFileBudgets(budgets: FileBudgets, files: Iterable<string>): string[] {
  const known = new Set(files);
  return Object.keys(budgets.files).filter((file) => !known.has(file));
}

/** This function gives the verdict of each file. The file with the largest share of its budget is the first. */
export function fileVerdicts(times: readonly FileTime[], budgets: FileBudgets): FileVerdict[] {
  return times
    .map((time) => {
      const entry = Object.hasOwn(budgets.files, time.file) ? budgets.files[time.file] : undefined;
      const budgetMs = (entry?.seconds ?? budgets.defaultSeconds) * 1000;
      return { ...time, budgetMs, own: entry !== undefined, over: time.passed && time.ms > budgetMs };
    })
    .sort((a, b) => b.ms / b.budgetMs - a.ms / a.budgetMs || (a.file < b.file ? -1 : 1));
}

/**
 * This function gives the usual seconds of each file: the median of its runs. Each item of `runs` has the seconds of one run.
 * A reading that is not a positive number does not count. A file with fewer than `USUAL_FILE_RUNS` readings has no usual time.
 */
export function usualFileSeconds(runs: readonly UsualFileSeconds[]): UsualFileSeconds {
  const readings = new Map<string, number[]>();
  for (const [file, seconds] of runs.flatMap((run) => Object.entries(run))) {
    if (!isPositive(seconds)) continue;
    const known = readings.get(file);
    if (known === undefined) readings.set(file, [seconds]);
    else known.push(seconds);
  }
  return Object.fromEntries([...readings].filter(([, seconds]) => seconds.length >= USUAL_FILE_RUNS).map(([file, seconds]) => [file, median(seconds)]));
}

/**
 * This function gives the load of a run beside one file: the median of the time of each other passed file against its usual time.
 * The file itself does not count, so a slow file cannot excuse itself. The result is from 1 to `FILE_LOAD_MAX`.
 */
export function fileRunLoad(file: string, times: readonly FileTime[], usual: UsualFileSeconds): number {
  const shares = times.flatMap((time) => {
    const seconds = time.passed && time.file !== file && Object.hasOwn(usual, time.file) ? usual[time.file]! : 0;
    return seconds >= FILE_LOAD_SECONDS ? [time.ms / 1000 / seconds] : [];
  });
  return shares.length < FILE_LOAD_FILES ? 1 : Math.min(FILE_LOAD_MAX, Math.max(1, median(shares)));
}

/** This function gives the verdicts of `fileVerdicts`, and it takes the load of the run off the time of a file over its budget. With no usual times, each load is 1. */
export function loadVerdicts(times: readonly FileTime[], budgets: FileBudgets, usual: UsualFileSeconds = {}): LoadVerdict[] {
  return fileVerdicts(times, budgets).map((verdict) => {
    const load = verdict.over ? fileRunLoad(verdict.file, times, usual) : 1;
    return { ...verdict, load, over: verdict.over && verdict.ms / load > verdict.budgetMs };
  });
}

/** This function gives the line of one verdict. Its form is fixed, so a script can read it from the log of a run. */
export function fileBudgetLine(verdict: FileVerdict): string {
  const share = `${Math.round((verdict.ms / verdict.budgetMs) * 100)}%`.padStart(5);
  return `file-budget ${share}  ${Math.round(verdict.ms)} ms of ${Math.round(verdict.budgetMs)} ms${verdict.own ? "" : " (default)"}, load ${Math.round(verdict.loadMs)} ms, tests ${verdict.tests}  ${verdict.file}`;
}

/** The colors in the text of a log. */
const ANSI = /\u001B\[[0-9;]*m/g;
/** The start of the line of a file over its budget, in a run that fails for it. */
const OVER = "file-budget: OVER: ";
/** The start of the line in a run that only prints it. It is not the cause of a red run. */
const OVER_PRINTED = "file-budget: OVER, and this run does not fail for it: ";

/** This function gives the line of a verdict with the load of the run, when there is one. */
function loadLine(verdict: LoadVerdict): string {
  const { load, ms } = verdict;
  return `${fileBudgetLine(verdict)}${load === 1 ? "" : ` (load ${load.toFixed(2)}, so it counts as ${Math.round(ms / load)} ms)`}`;
}

/** The line that tells why a run fails. A log can have a prefix before it, for example the name of a package or a time. */
const OVER_LINE = new RegExp(`(?:^|\\s)${OVER}file-budget +\\d+% .* tests \\d+ {2}(.+?)(?: \\(load [\\d.]+, so it counts as \\d+ ms\\))?$`);

/** This function gives the file of a line of the report that tells why the run fails, or undefined for each other line. The line can have colors and the prefix of a `pnpm -r` run. */
export function overBudgetFile(line: string): string | undefined {
  return OVER_LINE.exec(line.replace(ANSI, "").trimEnd())?.[1];
}

/** The part of a test module of vitest that the reporter reads. The type is structural, so this package does not need vitest. */
export interface TestModuleLike {
  /** The path of the test file. */
  readonly moduleId: string;
  /** The tests of the file. */
  readonly children: { allTests(): Iterable<unknown> };
  /** This method gives the state of the file: `passed`, `failed`, `skipped`, `queued` or `pending`. */
  state(): string;
  /** This method gives the times of the file in milliseconds. */
  diagnostic(): {
    readonly environmentSetupDuration: number;
    readonly prepareDuration: number;
    readonly collectDuration: number;
    readonly setupDuration: number;
    readonly duration: number;
  };
}

/** This function gives the time of one test module of vitest, or undefined for a module that ran no test. `root` is the folder of the package. */
export function fileTimeOf(module: TestModuleLike, root: string): FileTime | undefined {
  const state = module.state();
  if (state !== "passed" && state !== "failed") return undefined;
  const { duration, environmentSetupDuration, prepareDuration, collectDuration, setupDuration } = module.diagnostic();
  const path = isAbsolute(module.moduleId) ? relative(root, module.moduleId) : module.moduleId;
  return {
    file: path.replaceAll("\\", "/"),
    ms: duration,
    loadMs: environmentSetupDuration + prepareDuration + collectDuration + setupDuration,
    tests: [...module.children.allTests()].length,
    passed: state === "passed",
  };
}

/** The options of `FileBudgetReporter`. */
export interface FileBudgetOptions {
  /** The folder of the package. Each path of the budgets is relative to it. */
  readonly root: string;
  /** The budgets of the files. */
  readonly budgets: FileBudgets;
  /** True: a file over its budget sets `process.exitCode` to 1. Give true only in CI, because the load of a shared computer changes the times. */
  readonly fail: boolean;
  /** The count of the files with the largest share in the report. The default is 10. */
  readonly top?: number;
  /**
   * The reader of the usual times, for example `usualFileSeconds` of the last runs. The reporter calls it at the end of a run.
   * The default gives none, so the time of a file counts in full. When the reader throws, the report says so, and the time counts in full too.
   */
  readonly usual?: () => UsualFileSeconds;
  /** The share of its budget above which a passed file gets a line, for example 0.75. The default gives no such line. */
  readonly nearShare?: number;
  /** The writer of a line. The default writes to the standard output. */
  readonly log?: (line: string) => void;
}

/** This reporter of vitest prints the files with the largest share of their budget at the end of a run. Then it prints each file over its budget, and with `nearShare` each file near its budget. */
export class FileBudgetReporter {
  readonly #options: FileBudgetOptions;

  constructor(options: FileBudgetOptions) {
    this.#options = options;
  }

  /** Vitest calls this method at the end of a run. */
  onTestRunEnd(modules: readonly TestModuleLike[]): void {
    const { root, budgets, fail, top = 10, usual = () => ({}), nearShare = Infinity, log = (line: string): void => void process.stdout.write(`${line}\n`) } = this.#options;
    const times = modules.map((module) => fileTimeOf(module, root)).filter((time) => time !== undefined);
    if (times.length === 0) return;
    let known: UsualFileSeconds = {};
    try {
      known = usual();
    } catch (error) {
      log(`file-budget: the usual times have an error, so each time counts in full: ${String(error)}`);
    }
    const verdicts = loadVerdicts(times, budgets, known);
    const over = verdicts.filter((verdict) => verdict.over);
    log(`file-budget: files ${verdicts.length}, over the budget ${over.length}. The largest shares of the budget:`);
    for (const verdict of verdicts.slice(0, top)) log(fileBudgetLine(verdict));
    for (const verdict of over) log(`${fail ? OVER : OVER_PRINTED}${loadLine(verdict)}`);
    for (const verdict of verdicts) if (verdict.passed && !verdict.over && verdict.ms > nearShare * verdict.budgetMs) log(`file-budget: NEAR: ${loadLine(verdict)}`);
    if (!fail || over.length === 0) return;
    process.exitCode = 1;
    log(`file-budget: the run fails. Make the file faster, or split it. A new budget needs the readings of ${FILE_BUDGET_RUNS} CI runs.`);
  }
}

/** One time of a test file from the log of a run. */
export interface FileReading {
  /** The path of the file as the log shows it. */
  readonly file: string;
  /** The time of the tests and hooks of the file in milliseconds. */
  readonly ms: number;
}

/** The line of a passed file from the default reporter, with or without a project name: `✓ web src/a.test.ts (118 tests | 2 skipped) 4312ms`. */
const FILE_LINE = /✓\s+(?:\|?[\w-]+\|?\s+)?(\S+\.(?:test|spec)\.[cm]?[jt]sx?) \(\d+ tests?(?: \| \d+ skipped)?\) (\d+)ms$/;

/**
 * This function reads the time of each passed test file from the log of a vitest run. `prefix` keeps only the lines with that text
 * before the file. For example, `packages/web test:` keeps one package of a `pnpm -r` run.
 */
export function fileReadings(log: string, prefix = ""): FileReading[] {
  const readings: FileReading[] = [];
  for (const raw of log.split(/\r?\n/)) {
    const line = raw.replace(ANSI, "").trimEnd();
    const match = FILE_LINE.exec(line);
    if (match?.[1] !== undefined && line.slice(0, match.index).includes(prefix)) readings.push({ file: match[1], ms: Number(match[2]) });
  }
  return readings;
}

/**
 * This function gives the budget of one file from its readings in milliseconds: the worst reading plus the spread of the readings, in whole seconds.
 * `runs` is the count of the CI runs. One run can give more than one reading of a file, when its cases run in more than one shard.
 *
 * @throws RangeError when there is no reading
 */
export function fileBudgetOf(ms: readonly number[], runs: number): FileBudget {
  if (ms.length === 0) throw new RangeError("a file budget needs one reading or more");
  const max = Math.max(...ms);
  const min = Math.min(...ms);
  const basis = `${runs} CI ${runs === 1 ? "run" : "runs"}: ${(min / 1000).toFixed(1)} to ${(max / 1000).toFixed(1)} s`;
  return { seconds: Math.ceil((max + (max - min)) / 1000), basis, ...(runs < FILE_BUDGET_RUNS ? { provisional: true } : {}) };
}

/**
 * This function gives the budgets of a package from its readings. Each item of `runs` has all the readings of one CI run.
 * Only a file whose budget is over `defaultSeconds` gets an entry.
 */
export function fileBudgetsOf(runs: readonly (readonly FileReading[])[], defaultSeconds: number): FileBudgets {
  const byFile = new Map<string, { ms: number[]; runs: Set<number> }>();
  runs.forEach((run, index) => {
    for (const { file, ms } of run) {
      const known = byFile.get(file) ?? { ms: [], runs: new Set<number>() };
      known.ms.push(ms);
      known.runs.add(index);
      byFile.set(file, known);
    }
  });
  const entries = [...byFile]
    .map(([file, known]): [string, FileBudget] => [file, fileBudgetOf(known.ms, known.runs.size)])
    .filter(([, budget]) => budget.seconds > defaultSeconds)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return { defaultSeconds, files: Object.fromEntries(entries) };
}
