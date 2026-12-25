/**
 * The plan of the CI jobs of a test suite. A plan splits the tests over jobs from the time of each test, so that the
 * jobs end at almost the same time. A test is a unit that a runner starts alone, usually a test file.
 *
 * - The plan is a function of its inputs only. Each job of a CI run makes the plan alone and reads its own part, so the
 *   jobs need no shared state. The order of the input tests changes nothing.
 * - The plan places the test with the most work first. The work of a test is its time. A test that runs alone holds each
 *   worker of its job, so its work is its time multiplied by the workers.
 * - Each test is in one job. A test that splits its cases is in each job, and each job runs its share of the cases.
 * - With a time limit and no count, the plan takes the fewest jobs that it finds for the limit.
 * - With no times, each test counts the same, and the plan splits the tests by their count.
 *
 * `reachedTests` selects the tests that a change reaches. `vitestSeconds` and `playwrightSeconds` read the time of each
 * test file from the JSON report of a run.
 */
import { relative } from "node:path";
import { isRecord } from "@mark1russell7/optional/read";
import { median } from "@mark1russell7/rigor-statistics";
import { escapeRegExp } from "@mark1russell7/text";
import { otelApiOf } from "./otel-api.ts";
import type { TestInputs } from "./test-inputs.ts";

/** One test of a suite, with the facts that the plan needs */
export interface PlannedTest {
  /** The name of the test, usually the path of its file from the root of the repository. Each name occurs one time. */
  readonly id: string;
  /**
   * The measured time in seconds. A test that splits its cases can have one time for each job. With no time, the test
   * gets `unknownSeconds` of the options.
   */
  readonly seconds?: number | readonly number[];
  /** With `true`, the test is in each job, and each job runs its share of the cases (`caseShare`). */
  readonly splitCases?: boolean;
  /** With `true`, no other test runs beside this test in its job. Then it holds each worker of the job. */
  readonly alone?: boolean;
}

/** The options of a plan. Give `jobs`, `limitSeconds` or the two. */
export interface TestPlanOptions {
  /** The count of the jobs. With no count, the plan looks for the fewest jobs that hold `limitSeconds`. */
  readonly jobs?: number;
  /** The longest time of a job in seconds, with its setup. */
  readonly limitSeconds?: number;
  /** The most jobs of a plan with no `jobs`. The default is 256, the most jobs of one matrix of GitHub Actions. */
  readonly maxJobs?: number;
  /** The count of the tests that run at the same time in one job. The default is 1. */
  readonly workers?: number;
  /** The time of a job before its first test in seconds, for example the install. The default is 0. */
  readonly setupSeconds?: number;
  /** The time of a test with no measured time. The default is the median of the known times, and 1 when no time is known. */
  readonly unknownSeconds?: number;
}

/** One job of a plan */
export interface TestJob {
  /** The number of the job, from 1. */
  readonly index: number;
  /** The names of the tests, from the slowest to the quickest. The planned time counts on this order. */
  readonly tests: readonly string[];
  /** The planned time of the job in seconds, with its setup. */
  readonly seconds: number;
}

/**
 * The verdict of the time limit of a plan.
 *
 * - `held`: no job is over the limit.
 * - `impossible`: no split of these tests holds the limit. The search was complete.
 * - `open`: the plan found no split that holds the limit, but the search was not complete.
 */
export type LimitVerdict = "held" | "impossible" | "open";

/** The time limit of a plan and its verdict */
export interface PlanLimit {
  /** The limit in seconds. */
  readonly seconds: number;
  readonly verdict: LimitVerdict;
  /**
   * The tests that are over the limit alone, sorted. No split helps them: make such a test quicker, or split its cases.
   * The plan then uses the time of the longest of these tests as the limit of the other jobs.
   */
  readonly tooLong: readonly string[];
}

/** A plan of the jobs of a suite */
export interface TestPlan {
  readonly format: "test-plan/1";
  readonly jobs: readonly TestJob[];
  /** The time limit. A plan with no `limitSeconds` has no such field. */
  readonly limit?: PlanLimit;
  /** The tests with no measured time, sorted. */
  readonly unknown: readonly string[];
  /** The time of the slowest job as a multiple of the mean job. The value 1 is a perfect split. */
  readonly slowestShare: number;
}

/** The most jobs of one matrix of GitHub Actions */
const MATRIX_LIMIT = 256;
/** The work limit of one search. The unit is one look at one job or one test, so the limit does not depend on the computer. */
const SEARCH_WORK = 400_000;
/** The most tests of a search. The search calls itself one time for each test, so more tests can fill the stack. */
const SEARCH_TESTS = 2_000;

/** A test with its time in one job. The times of the plan are whole milliseconds, so that a sum has no rounding error. */
interface Cost {
  readonly id: string;
  readonly ms: number;
  readonly alone: boolean;
}

/** The tests of each job */
type Split = readonly (readonly Cost[])[];

/** One job while the plan fills it: its tests, and the time that they take from the workers */
interface OpenJob {
  readonly costs: Cost[];
  work: number;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
// The name decides between two tests with the same time, so the order of the input changes nothing.
const slowestFirst = (a: Cost, b: Cost): number => b.ms - a.ms || byText(a.id, b.id);
const toMs = (seconds: number): number => Math.round(seconds * 1000);

/** The model of a plan: the tests that go to one job, the tests that split their cases, and the workers of a job */
interface Model {
  /** The tests that go to one job, from the most work to the least work (`mostWorkFirst`). */
  readonly whole: readonly Cost[];
  /** This function gives the share of each test with split cases in each job. */
  readonly shares: (count: number) => Split;
  readonly workers: number;
}

/** This function gives the time that a test takes from the workers of its job. A test that runs alone holds each worker. */
const workOf = (cost: Cost, workers: number): number => (cost.alone ? workers * cost.ms : cost.ms);

/**
 * This function gives the order in which a plan places the tests. The order counts the work of a test, as the load of a
 * job does. The tests that share the workers stay the slowest first, and the search of `pack` needs that.
 */
const mostWorkFirst =
  (workers: number) =>
  (a: Cost, b: Cost): number =>
    workOf(b, workers) - workOf(a, workers) || slowestFirst(a, b);

/** This function gives the time of one job: the tests that run alone, and the others on the workers, the slowest first. */
function jobMs(costs: readonly Cost[], workers: number): number {
  const lanes = Array.from({ length: workers }, () => 0);
  let alone = 0;
  for (const cost of [...costs].sort(slowestFirst)) {
    if (cost.alone) alone += cost.ms;
    else lanes[lanes.indexOf(Math.min(...lanes))]! += cost.ms;
  }
  return alone + Math.max(...lanes);
}

const openJobs = (shares: Split, workers: number): OpenJob[] => shares.map((share) => ({ costs: [...share], work: sum(share.map((cost) => workOf(cost, workers))) }));

/** This function gives each test to the job with the least work, the test with the most work first. */
function balance({ whole, workers }: Model, shares: Split): Split {
  const jobs = openJobs(shares, workers);
  for (const cost of whole) {
    const least = jobs.reduce((best, job) => (job.work < best.work ? job : best));
    least.costs.push(cost);
    least.work += workOf(cost, workers);
  }
  return jobs.map((job) => job.costs);
}

/**
 * This function looks for a split with no job over `limit`. It gives a test to the fullest job that has the room, and it
 * goes back when a test has no room. Two jobs with equal times in them are the same choice, so it takes one of them.
 */
function pack({ whole, workers }: Model, shares: Split, limit: number): Split | "impossible" | "open" {
  const jobs = openJobs(shares, workers);
  if (jobs.some((job) => jobMs(job.costs, workers) > limit)) return "impossible";
  if (whole.length > SEARCH_TESTS) return "open";
  const room = limit * workers;
  const works = whole.map((cost) => workOf(cost, workers));
  /** The work of the tests from each place on, and the least work of one of them */
  const left = works.map((_, at) => sum(works.slice(at)));
  const least = works.map((_, at) => Math.min(...works.slice(at)));
  // With one worker, the work of a job tells all about it. With more workers, the time depends on each test.
  const keyOf = (job: OpenJob): string => (workers === 1 ? String(job.work) : job.costs.map((cost) => `${cost.ms}${cost.alone ? "a" : ""}`).join("+"));
  const failed = new Set<string>();
  let budget = SEARCH_WORK;

  /** This function places each test from the place `at` on. It gives `undefined` when the work limit stops it. */
  const place = (at: number): boolean | undefined => {
    const cost = whole[at];
    if (cost === undefined) return true;
    budget -= jobs.length + (workers === 1 ? 0 : at);
    if (budget < 0) return undefined;
    // A job with less room than the smallest test that is left gets no more tests
    const free = sum(jobs.map((job) => (room - job.work >= least[at]! ? room - job.work : 0)));
    if (free < left[at]!) return false;
    const keys = jobs.map(keyOf);
    const state = `${at}:${[...keys].sort(byText).join(",")}`;
    if (failed.has(state)) return false;
    const work = works[at]!;
    const order = [...jobs.keys()].filter((index) => keys.indexOf(keys[index]!) === index && jobs[index]!.work + work <= room);
    order.sort((a, b) => jobs[b]!.work - jobs[a]!.work || a - b);
    for (const index of order) {
      const job = jobs[index]!;
      job.costs.push(cost);
      job.work += work;
      const done = workers > 1 && jobMs(job.costs, workers) > limit ? false : place(at + 1);
      if (done !== false) return done;
      job.costs.pop();
      job.work -= work;
    }
    failed.add(state);
    return false;
  };

  const done = place(0);
  if (done === true) return jobs.map((job) => job.costs);
  // A test that goes between the shares of a job on more workers can make the job shorter, so the search is not complete
  const complete = workers === 1 || shares.every((share) => share.length === 0);
  return done === false && complete ? "impossible" : "open";
}

/** This function throws a `RangeError` for a number that is not a whole number from 1. */
function checkCount(name: string, value: number | undefined): void {
  if (value !== undefined && !(Number.isInteger(value) && value >= 1)) throw new RangeError(`planTests: ${name} must be a whole number from 1, not ${String(value)}.`);
}

/** This function throws a `RangeError` for a number that is not a time. */
function checkSeconds(name: string, value: number | undefined): void {
  if (value !== undefined && !(Number.isFinite(value) && value >= 0)) throw new RangeError(`planTests: ${name} must be a number of seconds from 0, not ${String(value)}.`);
}

/** This function checks the inputs of a plan. */
function checkInputs(tests: readonly PlannedTest[], options: TestPlanOptions): void {
  if (options.jobs === undefined && options.limitSeconds === undefined) throw new RangeError("planTests: give jobs, limitSeconds or the two.");
  checkCount("jobs", options.jobs);
  checkCount("maxJobs", options.maxJobs);
  checkCount("workers", options.workers);
  checkSeconds("limitSeconds", options.limitSeconds);
  checkSeconds("setupSeconds", options.setupSeconds);
  checkSeconds("unknownSeconds", options.unknownSeconds);
  const names = new Set<string>();
  for (const { id, seconds } of tests) {
    if (names.has(id)) throw new RangeError(`planTests: the test ${JSON.stringify(id)} is in the list two times.`);
    names.add(id);
    for (const time of typeof seconds === "object" ? seconds : [seconds]) checkSeconds(`the time of ${JSON.stringify(id)}`, time);
  }
}

/** This function gives the total time of a test in seconds, or `undefined` for a test with no measured time. */
function totalOf(seconds: PlannedTest["seconds"]): number | undefined {
  if (seconds === undefined || typeof seconds === "number") return seconds;
  return seconds.length === 0 ? undefined : sum(seconds);
}

/** This function makes the model of a plan from the tests. */
function modelOf(tests: readonly PlannedTest[], options: TestPlanOptions): Model {
  const known = tests.map((test) => totalOf(test.seconds)).filter((time) => time !== undefined);
  const usual = options.unknownSeconds ?? (known.length > 0 ? median(known) : 1);
  const workers = options.workers ?? 1;
  const costOf = (test: PlannedTest, ms: number): Cost => ({ id: test.id, ms, alone: test.alone === true });
  const split = tests.filter((test) => test.splitCases === true);
  return {
    whole: tests
      .filter((test) => test.splitCases !== true)
      .map((test) => costOf(test, toMs(totalOf(test.seconds) ?? usual)))
      .sort(mostWorkFirst(workers)),
    workers,
    shares: (count) =>
      Array.from({ length: count }, (_, job) =>
        split
          .map((test) => {
            // The times of a run with a different count of jobs tell nothing about one job, so each job gets the same share
            if (typeof test.seconds === "object" && test.seconds.length === count) return costOf(test, toMs(test.seconds[job]!));
            return costOf(test, Math.ceil(toMs(totalOf(test.seconds) ?? usual) / count));
          })
          .sort(slowestFirst),
      ),
  };
}

/** This function gives the split of a model with `limit`, a time in milliseconds with no setup. */
function splitWithin(model: Model, options: TestPlanOptions, limit: number): { readonly split: Split; readonly verdict: LimitVerdict } {
  const work = sum(model.whole.map((cost) => workOf(cost, model.workers)));
  const most = options.jobs ?? options.maxJobs ?? MATRIX_LIMIT;
  // Fewer jobs than this count do not have the time for the tests
  const fewest = options.jobs ?? Math.min(most, Math.max(1, limit > 0 ? Math.ceil(work / (limit * model.workers)) : 1));
  let verdict: LimitVerdict = "impossible";
  for (let count = fewest; count <= most; count += 1) {
    const shares = model.shares(count);
    const even = balance(model, shares);
    if (even.every((costs) => jobMs(costs, model.workers) <= limit)) return { split: even, verdict: "held" };
    const packed = pack(model, shares, limit);
    if (typeof packed === "object") return { split: packed, verdict: "held" };
    if (packed === "open") verdict = "open";
  }
  return { split: balance(model, model.shares(most)), verdict };
}

/**
 * This function plans the jobs of a suite.
 *
 * With `jobs`, it splits the tests over that count of jobs. With only `limitSeconds`, it looks for the fewest jobs with no
 * job over the limit. The field `limit` of the plan tells if the limit is held, and it names each test that is too long alone.
 *
 * The same tests and options give the same plan on each computer. The times are exact to one millisecond.
 *
 * @throws RangeError when a name occurs two times, or when a number is not valid
 */
export function planTests(tests: readonly PlannedTest[], options: TestPlanOptions): TestPlan {
  return observed(tests.length, () => {
    checkInputs(tests, options);
    const model = modelOf(tests, options);
    const setup = toMs(options.setupSeconds ?? 0);
    let split: Split;
    let limit: PlanLimit | undefined;
    if (options.limitSeconds === undefined) {
      split = balance(model, model.shares(options.jobs!));
    } else {
      const room = toMs(options.limitSeconds) - setup;
      const tooLong = model.whole.filter((cost) => cost.ms > room);
      // A test that is too long alone sets the time of the run, so the other jobs can take that time too
      const found = splitWithin(model, options, Math.max(room, ...tooLong.map((cost) => cost.ms)));
      split = found.split;
      limit = { seconds: options.limitSeconds, verdict: tooLong.length > 0 ? "impossible" : found.verdict, tooLong: tooLong.map((cost) => cost.id).sort(byText) };
    }
    const jobs = split.map((costs, at): TestJob => ({
      index: at + 1,
      tests: [...costs].sort(slowestFirst).map((cost) => cost.id),
      seconds: (setup + jobMs(costs, model.workers)) / 1000,
    }));
    const unknown = tests.filter((test) => totalOf(test.seconds) === undefined).map((test) => test.id);
    return {
      format: "test-plan/1",
      jobs,
      ...(limit === undefined ? {} : { limit }),
      unknown: unknown.sort(byText),
      slowestShare: slowestShare(jobs.map((job) => job.seconds)),
    };
  });
}

/** This function gives the time of the slowest job as a multiple of the mean job. Jobs with no time give 1. */
export function slowestShare(seconds: readonly number[]): number {
  const total = sum(seconds);
  return total > 0 ? (Math.max(...seconds) * seconds.length) / total : 1;
}

/** This function makes the plan in a span. It records the planned time of each job, and a limit that does not hold gives a log record. */
function observed(count: number, plan: () => TestPlan): TestPlan {
  const api = otelApiOf();
  if (api === null) return plan();
  const scope = "@mark1russell7/rigor-testkit/test-plan";
  return api.trace.getTracer(scope).startActiveSpan("rigor.test_plan", { attributes: { "rigor.test_plan.tests": count } }, (span) => {
    try {
      const result = plan();
      const verdict = result.limit?.verdict ?? "none";
      span.setAttributes({
        "rigor.test_plan.jobs": result.jobs.length,
        "rigor.test_plan.unknown": result.unknown.length,
        "rigor.test_plan.slowest_share": result.slowestShare,
        "rigor.test_plan.limit": verdict,
      });
      const duration = api.metrics.getMeter(scope).createHistogram("rigor.test_plan.job.duration", { description: "The planned time of each job", unit: "s" });
      for (const job of result.jobs) duration.record(job.seconds, { "rigor.test_plan.limit": verdict });
      if (verdict === "impossible" || verdict === "open") {
        api.logs?.getLogger(scope).emit({
          severityNumber: 13,
          severityText: "WARN",
          body: "The test plan does not hold its time limit",
          attributes: { "rigor.test_plan.limit": verdict, "rigor.test_plan.too_long": [...(result.limit?.tooLong ?? [])] },
        });
      }
      return result;
    } catch (error) {
      span.recordException(error instanceof Error ? error : String(error));
      span.setStatus({ code: api.SpanStatusCode.ERROR });
      span.setAttribute("error.type", error instanceof Error ? error.name : "unknown");
      throw error;
    } finally {
      span.end();
    }
  });
}

/** One job of a count of jobs */
export interface Shard {
  /** The number of the job, from 1. */
  readonly index: number;
  readonly count: number;
}

/**
 * This function reads the text `<index>/<count>`, for example `2/8`. It is the form of the option `--shard` of vitest and Playwright.
 *
 * @throws RangeError when the text does not have that form, or when the index is not from 1 to the count
 */
export function parseShard(text: string): Shard {
  const [, index, count] = /^(\d+)\/(\d+)$/.exec(text.trim()) ?? [];
  const shard = { index: Number(index), count: Number(count) };
  if (!(shard.index >= 1 && shard.index <= shard.count)) {
    throw new RangeError(`A shard has the form <index>/<count> with an index from 1 to the count, not ${JSON.stringify(text)}.`);
  }
  return shard;
}

/** This function gives the cases that one job runs of a test with split cases. Each case goes to one job. With no shard, it gives each case. */
export function caseShare<T>(cases: readonly T[], shard: Shard | undefined): T[] {
  return cases.filter((_, at) => shard === undefined || at % shard.count === shard.index - 1);
}

/** This function reads the shard of a run from a variable of the environment. With no text, it gives undefined, and each case runs. A bad text throws. */
export function shardFromEnv(variable: string, env: NodeJS.ProcessEnv = process.env): Shard | undefined {
  const text = env[variable]?.trim();
  if (text === undefined || text === "") return undefined;
  try {
    return parseShard(text);
  } catch (cause) {
    throw new RangeError(`${variable}: ${(cause as Error).message}`, { cause });
  }
}

/** The options of `markedCaseShare` */
export interface MarkedCaseOptions {
  /** The text at the start of a line that marks a test file with split cases, for example `// @split-cases`. */
  readonly mark: string;
  /** The shard of this run. With no shard, each case runs. */
  readonly shard: Shard | undefined;
}

/**
 * This function gives the cases of one shard for a marked test file. `text` is the text of the file.
 *
 * The runner reads the same mark, and puts the file in each shard (`splitCases` of a planned test). With no mark, only one shard has
 * the file, and the cases of the other shards do not run. So this function throws for a file with no mark.
 */
export function markedCaseShare<T>(file: string, text: string, cases: readonly T[], options: MarkedCaseOptions): T[] {
  const { mark, shard } = options;
  if (!text.split("\n").some((line) => line === mark || line.startsWith(`${mark} `))) throw new Error(`${file} splits its cases, so it must have a line that starts with ${JSON.stringify(mark)}.`);
  return caseShare(cases, shard);
}

/** The files that a test reads, for the selection of tests */
export interface TestReach {
  /** The path of the test file from the root of the repository. */
  readonly id: string;
  /** Each file that changes the result of the test, from the root: its imports and its reads. With no list, each change reaches the test. */
  readonly files?: readonly string[];
  /** The folders that the test lists, from the root. The root is an empty text. A change of an entry of a folder reaches the test. */
  readonly folders?: readonly string[];
}

/** A test that a change reaches */
export interface ReachedTest {
  readonly id: string;
  /** The first changed file that reaches the test. A test with no known files has no such field. */
  readonly because?: string;
}

/** The tests that a change reaches */
export interface ReachedTests {
  /** The tests to run, sorted by name. */
  readonly run: readonly ReachedTest[];
  /** The names of the tests that the change does not reach, sorted. */
  readonly skipped: readonly string[];
}

/**
 * This function selects the tests that a change reaches. A test with no known files always runs, so a missing fact does not skip a test.
 *
 * `everything` is true for a file that reaches each test, for example a lockfile or the config of the runner.
 */
export function reachedTests(tests: readonly TestReach[], changed: readonly string[], everything: (path: string) => boolean = () => false): ReachedTests {
  const paths = [...new Set(changed)].sort(byText);
  const all = paths.find(everything);
  const run: ReachedTest[] = [];
  const skipped: string[] = [];
  for (const test of [...tests].sort((a, b) => byText(a.id, b.id))) {
    const files = new Set(test.files);
    const folders = new Set(test.folders);
    const because = all ?? paths.find((path) => path === test.id || files.has(path) || folders.has(path.slice(0, Math.max(0, path.lastIndexOf("/")))));
    if (because !== undefined) run.push({ id: test.id, because });
    else if (test.files === undefined) run.push({ id: test.id });
    else skipped.push(test.id);
  }
  return { run, skipped };
}

/**
 * This function joins the records of the entry `/test-inputs` with the import graph, and gives the reach of each test. The
 * records do not have the imports of a test, so `importsOf` gives them. A test with no record gets no `files`, so it always runs.
 */
export function reachOf(tests: readonly string[], records: readonly TestInputs[], importsOf: (test: string) => readonly string[]): TestReach[] {
  return tests.map((id) => {
    const own = records.filter((record) => record.test === id);
    if (own.length === 0) return { id };
    const files = new Set([...importsOf(id), ...own.flatMap((record) => record.files)]);
    return { id, files: [...files].sort(byText), folders: [...new Set(own.flatMap((record) => record.folders))].sort(byText) };
  });
}

/** The time in seconds of each test file of one job, by its path from the root with the separator `/` */
export type FileSeconds = ReadonlyMap<string, number>;

const fromRoot = (root: string, path: string): string => relative(root, path).replaceAll("\\", "/");
const recordsOf = (value: unknown): readonly Record<string, unknown>[] => (Array.isArray(value) ? value.filter((item) => isRecord(item)) : []);

/**
 * This function reads the time of each test file from a report of the reporter `json` of vitest. `root` is the root of the repository.
 *
 * @throws TypeError when the value is not such a report
 */
export function vitestSeconds(report: unknown, root: string): FileSeconds {
  if (!isRecord(report) || !Array.isArray(report["testResults"])) throw new TypeError("The value is not a JSON report of vitest: it has no list testResults.");
  const seconds = new Map<string, number>();
  for (const { name, startTime, endTime } of recordsOf(report["testResults"])) {
    if (typeof name !== "string" || typeof startTime !== "number" || typeof endTime !== "number") {
      throw new TypeError("A file of the JSON report of vitest has no name, startTime or endTime.");
    }
    const path = fromRoot(root, name);
    // A file of two projects has two results
    seconds.set(path, (seconds.get(path) ?? 0) + Math.max(0, endTime - startTime) / 1000);
  }
  return seconds;
}

/**
 * This function reads the time of each test file from a report of the reporter `json` of Playwright. The time has each retry
 * and each project of the file. `root` is the root of the repository.
 *
 * @throws TypeError when the value is not such a report
 */
export function playwrightSeconds(report: unknown, root: string): FileSeconds {
  const config = isRecord(report) ? report["config"] : undefined;
  const rootDir = isRecord(config) ? config["rootDir"] : undefined;
  if (!isRecord(report) || !Array.isArray(report["suites"]) || typeof rootDir !== "string") {
    throw new TypeError("The value is not a JSON report of Playwright: it has no list suites or no config.rootDir.");
  }
  const seconds = new Map<string, number>();
  const base = fromRoot(root, rootDir);
  const secondsOf = (suite: Record<string, unknown>): number => {
    const results = recordsOf(suite["specs"])
      .flatMap((spec) => recordsOf(spec["tests"]))
      .flatMap((test) => recordsOf(test["results"]));
    return sum(results.map((result) => (typeof result["duration"] === "number" ? result["duration"] / 1000 : 0))) + sum(recordsOf(suite["suites"]).map(secondsOf));
  };
  for (const suite of recordsOf(report["suites"])) {
    if (typeof suite["file"] !== "string") throw new TypeError("A suite of the JSON report of Playwright has no file.");
    const path = base === "" ? suite["file"] : `${base}/${suite["file"]}`;
    seconds.set(path, (seconds.get(path) ?? 0) + secondsOf(suite));
  }
  return seconds;
}

/**
 * This function joins the times of the jobs of one run. A file of one job gets its time. A file of two jobs or more is a
 * test with split cases, and it gets one time for each job. A job with no such file gives 0.
 */
export function joinSeconds(jobs: readonly FileSeconds[]): Record<string, number | number[]> {
  const paths = [...new Set(jobs.flatMap((job) => [...job.keys()]))].sort(byText);
  return Object.fromEntries(
    paths.map((path) => {
      const times = jobs.map((job) => job.get(path));
      const known = times.filter((time) => time !== undefined);
      return [path, known.length === 1 ? known[0]! : times.map((time) => time ?? 0)];
    }),
  );
}

/**
 * This function gives the arguments of `playwright test` that select the test files of one job. Playwright reads each
 * argument as a regular expression on the absolute path, so each argument matches the full path of one file.
 *
 * With no argument, Playwright runs each test. Thus an empty list throws, and the caller does not start that job.
 *
 * @throws RangeError when the list is empty, or when two paths are the same with no regard to upper case
 */
export function playwrightArgs(files: readonly string[], root: string): string[] {
  if (files.length === 0) throw new RangeError("playwrightArgs: the list of the files is empty, and Playwright then runs each test. Do not start this job.");
  if (new Set(files.map((file) => file.toLowerCase())).size < files.length) {
    throw new RangeError("playwrightArgs: two paths are the same with no regard to upper case, and Playwright does not tell them apart.");
  }
  const base = root.replaceAll("\\", "/").replace(/\/+$/, "");
  return files.map((file) => `^${escapeRegExp(`${base}/${file}`)}$`);
}
