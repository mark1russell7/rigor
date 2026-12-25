/**
 * The entry `@mark1russell7/rigor-bench/test-failures`: the failed tests of a run with the time window of each, for Node only.
 *
 * A runner of suites can pause a job on a shared computer. A test that a pause cuts can pass its time limit with no fault of its own.
 * The runner knows the pauses, and this report gives the window of each failed test. So the runner can tell a cut test from a real
 * failure, and start the cut tests again alone.
 *
 * The entry has a reporter for `node --test` and one for vitest. Each writes one JSON file at the end of the run, to the path of an
 * environment variable. With no variable, it writes nothing. It does not write to the output of the run.
 *
 * - `node --test --test-reporter=@mark1russell7/rigor-bench/test-failures --test-reporter-destination=stdout <files>`
 * - `failureReporter(process.env)` in `test.reporters` of a vitest config
 *
 * A run with a name filter exits with 0 when the filter matches no test. So a second run is green only when each named test is in its
 * passed list (`ranEach`). The exit code alone tells nothing.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isRecord } from "@mark1russell7/optional/read";

/** The variable that gives the path of the report. The options of each reporter can name a different variable. */
export const TEST_FAILURES_ENV = "RIGOR_TEST_FAILURES";

/** The kind of a failure when a test or a hook passed its time limit. It is the word of `node:test`. */
export const TIMEOUT_FAILURE = "testTimeoutFailure";

/** One failed test. */
export interface TestFailure {
  /** The path of the test file, as the test program gives it. */
  readonly file: string;
  /** The name of the top-level test. A run of that name runs the failed test again. */
  readonly top: string;
  readonly name: string;
  /** The failure type of `node:test`, for example `testTimeoutFailure` or `testCodeFailure`. */
  readonly kind: string;
  /** The end of the test, in ms since 1970. The window of the test is from `end - ms` to `end`. */
  readonly end: number;
  /** The time of the test in ms. */
  readonly ms: number;
}

/** The report of one run. */
export interface FailureReport {
  readonly failures: readonly TestFailure[];
  /** The names of the tests that passed. For `node --test`, only the top-level tests. */
  readonly passed: readonly string[];
  /** The test files with no failed test, as the test program gives their paths. */
  readonly files?: readonly string[];
}

/** The time of this process in ms since 1970. It does not jump with a change of the clock of the computer. */
function epochNow(): number {
  return performance.timeOrigin + performance.now();
}

/** The part of an event of `node:test` that the collector reads. */
export interface FailureEvent {
  readonly type: string;
  readonly data?: {
    readonly name?: string;
    readonly nesting?: number;
    readonly file?: string;
    readonly details?: { readonly duration_ms?: number; readonly error?: { readonly failureType?: string } };
  };
}

/** The collector of the failed tests of a run of `node --test`. */
export interface FailureCollector {
  /** This method reads one event at its time, because the time of the call is the end of the test. */
  add(event: FailureEvent): void;
  /** This method gives the report of the events of all calls of `add`. */
  report(): FailureReport;
}

/** The failure types that only follow from another failure: a parent of a failed test, and a test that its parent stopped. */
const DERIVED: ReadonlySet<string> = new Set(["subtestsFailed", "cancelledByParent"]);

/** This function gives a collector. `now` gives the time in ms since 1970. */
export function failureCollector(now: () => number = epochNow): FailureCollector {
  const top = new Map<string, string>();
  const failures: TestFailure[] = [];
  const passed: string[] = [];
  const green = new Set<string>();
  const red = new Set<string>();
  return {
    add(event) {
      const { name = "", file = "", nesting, details } = event.data ?? {};
      if (event.type === "test:start" && nesting === 0) top.set(file, name);
      if (event.type === "test:pass" && nesting === 0) {
        passed.push(name);
        if (file !== "") green.add(file);
      }
      if (event.type !== "test:fail") return;
      red.add(file);
      const kind = details?.error?.failureType ?? "unknown";
      if (DERIVED.has(kind)) return;
      failures.push({ file, top: nesting === 0 ? name : (top.get(file) ?? name), name, kind, end: now(), ms: details?.duration_ms ?? 0 });
    },
    report: () => ({ failures: [...failures], passed: [...passed], files: [...green].filter((file) => !red.has(file)).sort() }),
  };
}

function writeReport(path: string, report: FailureReport): void {
  writeFileSync(path, `${JSON.stringify(report)}\n`);
}

/** This function gives the reporter of `node --test` that writes its report to the path of `variable`. A reporter file gives it as its default export. */
export function nodeFailureReporter(variable: string = TEST_FAILURES_ENV, env: NodeJS.ProcessEnv = process.env): (source: AsyncIterable<FailureEvent>) => AsyncGenerator<string> {
  return async function* testFailures(source) {
    const collector = failureCollector();
    for await (const event of source) collector.add(event);
    const path = env[variable];
    if (path) writeReport(path, collector.report());
    yield "";
  };
}

/** The reporter of `node --test` with the variable `RIGOR_TEST_FAILURES`. */
const reporter: (source: AsyncIterable<FailureEvent>) => AsyncGenerator<string> = nodeFailureReporter();
export default reporter;

/** The text between the path of the variable and the process id, in the name of the file of one vitest process. */
export const VITEST_REPORT_PART = ".vitest-";

/** The text of an error of vitest when a test or a hook passed its time limit. */
const VITEST_TIMEOUT = /^(?:Test|Hook) timed out in \d+ms/;

/** The part of a test case of vitest that the reporter reads. The type is structural, so this package does not need vitest. */
export interface FailureCaseLike {
  readonly fullName: string;
  readonly module: { readonly moduleId: string };
  result(): { readonly state: string; readonly errors?: readonly { readonly message?: string | undefined }[] | undefined };
  diagnostic(): { readonly startTime: number; readonly duration: number } | undefined;
}

/** The part of a test module of vitest that the reporter reads. */
export interface FailureModuleLike {
  readonly moduleId: string;
  state(): string;
}

/** The vitest reporter of the failures. */
export interface VitestFailureReporter {
  /** The name of the reporter, so a test can find it in the config of a package. */
  readonly name: string;
  onInit(): void;
  onTestCaseResult(testCase: FailureCaseLike): void;
  onTestRunEnd(modules: readonly FailureModuleLike[], errors: readonly unknown[], reason: string): void;
}

/** The options of `failureReporter`. */
export interface FailureReporterOptions {
  /** The variable that gives the path. The default is `RIGOR_TEST_FAILURES`. */
  readonly variable?: string;
  /** The name of the reporter. The default is `rigor:test-failures`. */
  readonly name?: string;
  /** The process id in the name of the file. The default is the id of this process. */
  readonly pid?: number;
}

/**
 * This function gives the vitest reporter of the failures. Each vitest process writes the file `<path>.vitest-<pid>`, because a
 * recursive run of a workspace starts one vitest for each package. At the start, the file has no list. `readFailureReport` reads such
 * a file as a run that did not end.
 *
 * A time-out of a test or of a hook gets the kind `testTimeoutFailure`. A failed module with no failed test, for example an import
 * error, and an error outside each test are failures too.
 *
 * The reporter takes the variable out of `env`. Thus a test program that a test starts does not write a file of its own.
 */
export function failureReporter(env: NodeJS.ProcessEnv = process.env, options: FailureReporterOptions = {}): VitestFailureReporter {
  const { variable = TEST_FAILURES_ENV, name = "rigor:test-failures", pid = process.pid } = options;
  const base = env[variable];
  delete env[variable];
  const path = base ? `${base}${VITEST_REPORT_PART}${pid}` : undefined;
  const failures: TestFailure[] = [];
  const passed: string[] = [];
  return {
    name,
    onInit() {
      if (path !== undefined) writeFileSync(path, "{}\n");
    },
    onTestCaseResult(testCase) {
      const result = testCase.result();
      if (result.state === "passed") passed.push(testCase.fullName);
      if (result.state !== "failed") return;
      const timedOut = (result.errors ?? []).some((error) => VITEST_TIMEOUT.test(error.message ?? ""));
      const diagnostic = testCase.diagnostic();
      const ms = diagnostic?.duration ?? 0;
      const end = diagnostic === undefined ? epochNow() : diagnostic.startTime + ms;
      failures.push({ file: testCase.module.moduleId, top: testCase.fullName, name: testCase.fullName, kind: timedOut ? TIMEOUT_FAILURE : "testCodeFailure", end, ms });
    },
    onTestRunEnd(modules, errors, reason) {
      // An interrupted run keeps the file with no list, so its reader does not settle the run.
      if (path === undefined || reason === "interrupted") return;
      const failed = new Set(failures.map((failure) => failure.file));
      const end = epochNow();
      const more = [
        ...modules.filter((m) => m.state() === "failed" && !failed.has(m.moduleId)).map((m): TestFailure => ({ file: m.moduleId, top: "", name: m.moduleId, kind: "moduleFailure", end, ms: 0 })),
        ...errors.map((): TestFailure => ({ file: "", top: "", name: "an error outside each test", kind: "unhandledError", end, ms: 0 })),
      ];
      const files = modules.filter((m) => m.state() === "passed" || m.state() === "skipped").map((m) => m.moduleId);
      writeReport(path, { failures: [...failures, ...more], passed, files });
    },
  };
}

/**
 * This function tells if a second run or a run with a name filter ran each named test, and each passed. A run that passed no test is not green.
 * A name passes when it is in the passed list, or when a passed test is inside it. For example, a suite with a failed hook has only the name of the suite.
 */
export function ranEach(named: readonly string[], passed: readonly string[] | undefined): boolean {
  if (passed === undefined || passed.length === 0) return false;
  const names = new Set(passed);
  return named.every((name) => names.has(name) || passed.some((p) => p.startsWith(`${name} > `)));
}

function readOne(path: string): FailureReport | undefined {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
  if (!isRecord(data) || !Array.isArray(data["failures"]) || !Array.isArray(data["passed"])) return undefined;
  return data as unknown as FailureReport;
}

/**
 * This function reads the report of a run at the path of the variable, and removes its files.
 *
 * - With no `processes`, it reads the one file of `node --test`.
 * - With `processes`, it joins the files of that count of vitest processes.
 *
 * It gives undefined when the count of the files is not `processes`, and when one run did not end. Then the report settles nothing.
 */
export function readFailureReport(path: string, processes?: number): FailureReport | undefined {
  const folder = dirname(path);
  const start = `${basename(path)}${VITEST_REPORT_PART}`;
  const parts = (existsSync(folder) ? readdirSync(folder) : []).filter((name) => name.startsWith(start) && /^\d+$/.test(name.slice(start.length))).sort();
  const files = processes === undefined ? [path] : parts.map((name) => join(folder, name));
  const reports = files.map(readOne);
  for (const file of [path, ...parts.map((name) => join(folder, name))]) rmSync(file, { force: true });
  if (processes !== undefined && files.length !== processes) return undefined;
  const ended = reports.filter((report) => report !== undefined);
  if (ended.length !== files.length) return undefined;
  const read = ended.some((report) => report.files !== undefined) ? { files: ended.flatMap((report) => report.files ?? []) } : {};
  return { failures: ended.flatMap((report) => report.failures), passed: ended.flatMap((report) => report.passed), ...read };
}
