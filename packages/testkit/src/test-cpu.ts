import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import type { afterEach, beforeEach } from "vitest";
import type { Reporter, TestCase, Vitest } from "vitest/node";

/**
 * The CPU time of each test against its timeout on a slow computer. A setup file records the CPU time of the thread of
 * each test in the meta data of the test. A reporter multiplies the CPU time by a slow-computer factor and compares the
 * product with the timeout of the test.
 *
 * CPU time is the main measure. Thus a test that waits on a timer does not count its wait. The option `wallShare` of
 * the reporter adds a second measure: the part of its timeout that the wall time of each test uses. A test that waits
 * on a child process needs that measure, because the CPU time of its thread is small.
 *
 * The entry imports only types of vitest, so a config file can import the reporter. The entry `/test-cpu/setup`
 * imports vitest.
 */

/** This key holds the CPU record of a test in the meta data of the test (`task.meta` of vitest). */
export const TEST_CPU_META_KEY = "rigorTestCpu";

/**
 * The default slow-computer factor. It comes from one measurement: a test took 1 s in CI and 11 s on a slow
 * contributor computer.
 */
export const DEFAULT_CPU_FACTOR = 11;

/** The CPU record of one test in its meta data. */
export interface TestCpuMeta {
  /** The CPU time of the thread of the test, user and system, in milliseconds. */
  readonly cpuMs: number;
}

declare module "vitest" {
  interface TaskMeta {
    /** The CPU record of the test, from `recordTestCpu`. */
    [TEST_CPU_META_KEY]?: TestCpuMeta;
  }
}

/** The hooks of vitest that `recordTestCpu` uses. Give the `beforeEach` and the `afterEach` of `vitest`. */
export interface TestCpuHooks {
  readonly beforeEach: typeof beforeEach;
  readonly afterEach: typeof afterEach;
}

type CpuUsage = ReturnType<typeof process.threadCpuUsage>;

/**
 * This function records the CPU time of each test of a test file. A setup file of vitest uses it. In `beforeEach`, it
 * reads `process.threadCpuUsage()`. In `afterEach`, it writes the difference into the meta data of the test, under
 * `TEST_CPU_META_KEY`.
 *
 * The function does not record a concurrent test. Concurrent tests overlap on one thread, so the CPU time of one test
 * also holds the CPU time of the others. In a browser, and on Node.js before 23.9, the function records nothing.
 */
export function recordTestCpu(hooks: TestCpuHooks): void {
  if (typeof process === "undefined" || typeof process.threadCpuUsage !== "function") return;
  const starts = new WeakMap<object, CpuUsage>();
  hooks.beforeEach(({ task }) => {
    if (task.concurrent !== true) starts.set(task, process.threadCpuUsage());
  });
  hooks.afterEach(({ task }) => {
    const start = starts.get(task);
    if (start === undefined) return;
    starts.delete(task);
    const used = process.threadCpuUsage(start);
    task.meta[TEST_CPU_META_KEY] = { cpuMs: (used.user + used.system) / 1000 };
  });
}

/** The record of one test for `cpuVerdicts`. */
export interface TestCpuRecord {
  /** The path of the test file, from the root of the project. */
  readonly file: string;
  /** The full name of the test, with the names of its suites. */
  readonly test: string;
  /** The CPU time of the test, in milliseconds. */
  readonly cpuMs: number;
  /** The wall time of the test, in milliseconds. */
  readonly wallMs: number;
  /** The timeout of the test, in milliseconds. A value of 0 or less, or an infinite value, is no timeout. */
  readonly timeoutMs: number;
}

const limited = (timeoutMs: number): boolean => Number.isFinite(timeoutMs) && timeoutMs > 0;

function checkFactor(factor: number): void {
  if (!Number.isFinite(factor) || factor <= 0) throw new RangeError(`The factor ${String(factor)} is not a finite number above 0.`);
}

/** The verdict on one test: its record, and its need on the slow computer. */
export interface TestCpuVerdict extends TestCpuRecord {
  /** The slow-computer factor of the verdict. */
  readonly factor: number;
  /** The CPU time that the test needs on the slow computer: `cpuMs` times `factor`, in milliseconds. */
  readonly needMs: number;
  /** The part of the timeout that `needMs` uses: `needMs / timeoutMs`. The share of a test with no timeout is 0. */
  readonly share: number;
  /** True when `needMs` is more than the timeout. */
  readonly over: boolean;
}

/**
 * This function gives the verdict on each test, in the order of the records. The need of a test is its CPU time
 * times `factor`. The test is over when its need is more than its timeout.
 *
 * @throws RangeError when `factor` is not a finite number above 0
 */
export function cpuVerdicts(records: readonly TestCpuRecord[], factor: number): TestCpuVerdict[] {
  checkFactor(factor);
  return records.map((record) => {
    const needMs = record.cpuMs * factor;
    const share = limited(record.timeoutMs) ? needMs / record.timeoutMs : 0;
    return { ...record, factor, needMs, share, over: limited(record.timeoutMs) && needMs > record.timeoutMs };
  });
}

/** The options of `cpuReport`. */
export interface CpuReportOptions {
  /** The count of tests in the list of the largest shares. The default is 5. */
  readonly top?: number;
}

const ms = (value: number): string => `${String(Math.round(value))} ms`;

function verdictLine(verdict: TestCpuVerdict): string {
  const share = `${String(Math.round(verdict.share * 100))}%`.padStart(5);
  const timeout = limited(verdict.timeoutMs) ? ms(verdict.timeoutMs) : "no timeout";
  return `test-cpu ${share}  CPU ${ms(verdict.cpuMs)}, need ${ms(verdict.needMs)} of ${timeout}, wall ${ms(verdict.wallMs)}  ${verdict.file} > ${verdict.test}`;
}

/**
 * This function gives the lines of a report. The report has a line of counts and the tests with the largest share of
 * their timeout. Then it has each test over its timeout. Each line starts with `test-cpu`.
 */
export function cpuReport(verdicts: readonly TestCpuVerdict[], options: CpuReportOptions = {}): string[] {
  if (verdicts.length === 0) return ["test-cpu: no test has a CPU record. List `@mark1russell7/rigor-testkit/test-cpu/setup` in setupFiles."];
  const sorted = [...verdicts].sort((a, b) => b.share - a.share || b.needMs - a.needMs || a.file.localeCompare(b.file) || a.test.localeCompare(b.test));
  const over = sorted.filter((verdict) => verdict.over);
  const factors = [...new Set(verdicts.map((verdict) => verdict.factor))].join(", ");
  return [
    `test-cpu: CPU records: ${String(verdicts.length)}. The need of a test is its CPU time times ${factors}.`,
    "test-cpu: the largest shares of the timeout:",
    ...sorted.slice(0, options.top ?? 5).map(verdictLine),
    `test-cpu: tests over the timeout: ${String(over.length)}`,
    ...over.map(verdictLine),
  ];
}

/** The record of one test for `wallVerdicts`. */
export interface TestWallRecord {
  /** The path of the test file, from the root of the project. */
  readonly file: string;
  /** The full name of the test, with the names of its suites. */
  readonly test: string;
  /**
   * The wall time of the test, in milliseconds. Vitest also counts the `beforeEach` and `afterEach` hooks of the test,
   * and each retry and each repeat.
   */
  readonly wallMs: number;
  /** The timeout of the test, in milliseconds. A value of 0 or less, or an infinite value, is no timeout. */
  readonly timeoutMs: number;
}

/** The verdict on the wall time of one test. */
export interface TestWallVerdict extends TestWallRecord {
  /** The largest part of the timeout that the wall time of the test can use. */
  readonly limitShare: number;
  /** The part of the timeout that the wall time uses: `wallMs / timeoutMs`. The share of a test with no timeout is 0. */
  readonly share: number;
  /** True when `share` is more than `limitShare`. */
  readonly over: boolean;
}

function checkShare(limitShare: number): void {
  if (!Number.isFinite(limitShare) || limitShare <= 0) throw new RangeError(`The share ${String(limitShare)} is not a finite number above 0.`);
}

/**
 * This function gives the verdict on the wall time of each test, in the order of the records. A test is over when its
 * wall time uses more than `limitShare` of its timeout. With a `limitShare` of 0.5, a test is over before a computer two
 * times slower makes it fail.
 *
 * @throws RangeError when `limitShare` is not a finite number above 0
 */
export function wallVerdicts(records: readonly TestWallRecord[], limitShare: number): TestWallVerdict[] {
  checkShare(limitShare);
  return records.map((record) => {
    const share = limited(record.timeoutMs) ? record.wallMs / record.timeoutMs : 0;
    return { ...record, limitShare, share, over: share > limitShare };
  });
}

const percent = (share: number): string => `${String(Math.round(share * 100))}%`;

function wallLine(verdict: TestWallVerdict): string {
  const timeout = limited(verdict.timeoutMs) ? ms(verdict.timeoutMs) : "no timeout";
  return `test-wall ${percent(verdict.share).padStart(5)}  wall ${ms(verdict.wallMs)} of ${timeout}  ${verdict.file} > ${verdict.test}`;
}

/**
 * This function gives the lines of a report on the wall times. The report has a line of counts and the tests with the
 * largest share of their timeout. Then it has each test over its limit share. Each line starts with `test-wall`.
 */
export function wallReport(verdicts: readonly TestWallVerdict[], options: CpuReportOptions = {}): string[] {
  if (verdicts.length === 0) return ["test-wall: no test that passed has a wall time."];
  const sorted = [...verdicts].sort((a, b) => b.share - a.share || b.wallMs - a.wallMs || a.file.localeCompare(b.file) || a.test.localeCompare(b.test));
  const over = sorted.filter((verdict) => verdict.over);
  const limits = [...new Set(verdicts.map((verdict) => percent(verdict.limitShare)))].join(", ");
  return [
    `test-wall: tests: ${String(verdicts.length)}. A test is over when its wall time uses more than ${limits} of its timeout.`,
    "test-wall: the largest shares of the timeout:",
    ...sorted.slice(0, options.top ?? 5).map(wallLine),
    `test-wall: tests over ${limits} of the timeout: ${String(over.length)}`,
    ...over.map(wallLine),
  ];
}

function writeJsonl(root: string, out: string, rows: readonly object[]): void {
  const path = resolve(root, out);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
}

/** The options of `TestCpuReporter`. */
export interface TestCpuReporterOptions {
  /**
   * The slow-computer factor. The default is 11, from one measurement: a test took 1 s in CI and 11 s on a slow
   * contributor computer.
   */
  readonly factor?: number;
  /**
   * True to make the run fail when a test is over its timeout, or over its limit share with `wallShare`. The default is
   * false: the reporter only reports.
   */
  readonly fail?: boolean;
  /** The path of a JSONL file, from the root of the project. The reporter writes one verdict on each line. */
  readonly out?: string;
  /** The count of tests in the list of the largest shares. The default is 5. */
  readonly top?: number;
  /**
   * The largest part of its timeout that the wall time of a test can use, for example 0.5. With this option, the
   * reporter also gives the verdict on the wall time of each test that passed. A test needs no CPU record for it. The
   * default is no wall verdicts.
   */
  readonly wallShare?: number;
  /** The path of a JSONL file for the wall verdicts, from the root of the project. It needs `wallShare`. */
  readonly wallOut?: string;
}

/**
 * This reporter of vitest compares the CPU time of each test, times a slow-computer factor, with the timeout of the
 * test. It reads the CPU records of `recordTestCpu`. At the end of the run, it prints the report of `cpuReport`.
 *
 * With the option `wallShare`, the reporter also prints the report of `wallReport` on each test that passed. Then it
 * prints the CPU report only when a test has a CPU record.
 *
 * With the option `fail`, a test over its timeout sets `process.exitCode` to 1. With `wallShare`, a test over its limit
 * share also sets it. Vitest also sets it for a failed run. The command `vitest run` and the method `vitest.start()`
 * end with that code.
 */
export class TestCpuReporter implements Reporter {
  readonly #factor: number;
  readonly #fail: boolean;
  readonly #out: string | undefined;
  readonly #top: number | undefined;
  readonly #wallShare: number | undefined;
  readonly #wallOut: string | undefined;
  #root = process.cwd();
  #testTimeout = 5000;
  #log: (line: string) => void = (line) => {
    process.stdout.write(`${line}\n`);
  };
  #records: TestCpuRecord[] = [];
  #walls: TestWallRecord[] = [];

  /**
   * @throws RangeError when the factor or `wallShare` is not a finite number above 0, or when `wallOut` has no
   * `wallShare`
   */
  constructor(options: TestCpuReporterOptions = {}) {
    this.#factor = options.factor ?? DEFAULT_CPU_FACTOR;
    checkFactor(this.#factor);
    this.#fail = options.fail ?? false;
    this.#out = options.out;
    this.#top = options.top;
    this.#wallShare = options.wallShare;
    if (this.#wallShare !== undefined) checkShare(this.#wallShare);
    this.#wallOut = options.wallOut;
    if (this.#wallOut !== undefined && this.#wallShare === undefined) throw new RangeError("The option wallOut needs the option wallShare.");
  }

  /** This method reads the root and the `testTimeout` of the config. A test with no timeout of its own gets `testTimeout`. */
  onInit(vitest: Vitest): void {
    this.#root = vitest.config.root;
    this.#testTimeout = vitest.config.testTimeout;
    this.#log = (line) => {
      vitest.logger.log(line);
    };
  }

  /** This method clears the records of the last run. */
  onTestRunStart(): void {
    this.#records = [];
    this.#walls = [];
  }

  /**
   * This method keeps the record of a test with a CPU record in its meta data. With `wallShare`, it also keeps the wall
   * record of each test that passed.
   */
  onTestCaseResult(testCase: TestCase): void {
    const meta = testCase.meta()[TEST_CPU_META_KEY];
    const wallMs = testCase.diagnostic()?.duration;
    const wall = this.#wallShare !== undefined && wallMs !== undefined && testCase.result().state === "passed";
    if (meta === undefined && !wall) return;
    const file = relative(this.#root, testCase.module.moduleId).replaceAll("\\", "/");
    const timeoutMs = testCase.options.timeout ?? this.#testTimeout;
    if (meta !== undefined) this.#records.push({ file, test: testCase.fullName, cpuMs: meta.cpuMs, wallMs: wallMs ?? 0, timeoutMs });
    if (wall) this.#walls.push({ file, test: testCase.fullName, wallMs, timeoutMs });
  }

  /** This method prints the reports, writes the JSONL files, and sets the exit code with the option `fail`. */
  onTestRunEnd(): void {
    const top = this.#top === undefined ? {} : { top: this.#top };
    const verdicts = cpuVerdicts(this.#records, this.#factor);
    if (verdicts.length > 0 || this.#wallShare === undefined) for (const line of cpuReport(verdicts, top)) this.#log(line);
    if (this.#out !== undefined) writeJsonl(this.#root, this.#out, verdicts);
    const walls = this.#wallShare === undefined ? [] : wallVerdicts(this.#walls, this.#wallShare);
    if (this.#wallShare !== undefined) for (const line of wallReport(walls, top)) this.#log(line);
    if (this.#wallOut !== undefined) writeJsonl(this.#root, this.#wallOut, walls);
    const over = verdicts.filter((verdict) => verdict.over).length;
    if (this.#fail && over > 0) {
      process.exitCode = 1;
      this.#log(`test-cpu: the run fails. Tests over the timeout on a slow computer: ${String(over)}.`);
    }
    const wallOver = walls.filter((verdict) => verdict.over).length;
    if (this.#fail && wallOver > 0 && this.#wallShare !== undefined) {
      process.exitCode = 1;
      this.#log(`test-wall: the run fails. Tests over ${percent(this.#wallShare)} of the timeout: ${String(wallOver)}.`);
    }
  }
}
