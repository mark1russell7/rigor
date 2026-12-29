import { context } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { seedOf } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { captureTelemetry } from "./otel.ts";
import {
  caseShare,
  markedCaseShare,
  shardFromEnv,
  joinSeconds,
  parseShard,
  type PlannedTest,
  planTests,
  playwrightArgs,
  playwrightSeconds,
  reachedTests,
  reachOf,
  slowestShare,
  type TestPlan,
  vitestSeconds,
} from "./test-plan.ts";

const check = (name: string, numRuns = 200): fc.Parameters<unknown> => ({ seed: seedOf(name), numRuns });

/** The times are whole milliseconds, as the plan counts them. */
const msArb = fc.integer({ min: 1, max: 60_000 });
const testsArb = (max = 24): fc.Arbitrary<PlannedTest[]> =>
  fc
    .array(
      fc.record(
        { seconds: msArb.map((ms) => ms / 1000), splitCases: fc.boolean(), alone: fc.boolean() },
        { requiredKeys: [] },
      ),
      { maxLength: max },
    )
    .map((facts) => facts.map((fact, at) => ({ id: `t${String(at).padStart(3, "0")}`, ...fact })));

/** Each case of each test that the jobs run, as `<test>#<case>`. A test with no split cases runs all of its cases in one job. */
function casesRun(tests: readonly PlannedTest[], plan: TestPlan, casesOf: (id: string) => number): string[] {
  const byId = new Map(tests.map((test) => [test.id, test]));
  return plan.jobs.flatMap((job) =>
    job.tests.flatMap((id) => {
      const cases = Array.from({ length: casesOf(id) }, (_, at) => `${id}#${at}`);
      return byId.get(id)?.splitCases === true ? caseShare(cases, { index: job.index, count: plan.jobs.length }) : cases;
    }),
  );
}

/** The least time of the slowest job over each split of the times on `jobs` jobs with one worker. It tries each split. */
function bestSlowest(times: readonly number[], jobs: number): number {
  let best = Number.POSITIVE_INFINITY;
  const loads = Array.from({ length: jobs }, () => 0);
  const walk = (at: number): void => {
    if (at === times.length) {
      best = Math.min(best, Math.max(...loads));
      return;
    }
    for (let job = 0; job < jobs; job += 1) {
      loads[job]! += times[at]!;
      walk(at + 1);
      loads[job]! -= times[at]!;
    }
  };
  walk(0);
  return best;
}

describe("planTests", () => {
  it("runs each case of each test one time, for each count of jobs", async () => {
    await fc.assert(
      fc.property(testsArb(), fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 4 }), (tests, jobs, workers) => {
        const plan = planTests(tests, { jobs, workers });
        const casesOf = (id: string): number => 1 + (Number(id.slice(1)) % 5);
        const wanted = tests.flatMap((test) => Array.from({ length: casesOf(test.id) }, (_, at) => `${test.id}#${at}`));
        expect(plan.jobs.map((job) => job.index)).toEqual(Array.from({ length: jobs }, (_, at) => at + 1));
        expect(casesRun(tests, plan, casesOf).sort()).toEqual(wanted.sort());
      }),
      check("test-plan-one-time"),
    );
  });

  it("runs each case one time when a limit chooses the count of jobs", async () => {
    await fc.assert(
      fc.property(testsArb(12), msArb, fc.integer({ min: 1, max: 3 }), (tests, limit, workers) => {
        const plan = planTests(tests, { limitSeconds: limit / 1000, workers, maxJobs: 20 });
        const wanted = tests.flatMap((test) => [`${test.id}#0`, `${test.id}#1`, `${test.id}#2`]);
        expect(casesRun(tests, plan, () => 3).sort()).toEqual(wanted.sort());
      }),
      check("test-plan-one-time-limit"),
    );
  });

  it("gives the same plan for each order of the tests", async () => {
    await fc.assert(
      fc.property(
        testsArb().chain((tests) => fc.tuple(fc.constant(tests), fc.shuffledSubarray(tests, { minLength: tests.length }))),
        fc.integer({ min: 1, max: 6 }),
        fc.option(msArb, { nil: undefined }),
        ([tests, shuffled], jobs, limit) => {
          const options = { jobs, workers: 2, ...(limit === undefined ? {} : { limitSeconds: limit / 1000 }) };
          expect(planTests(shuffled, options)).toEqual(planTests(tests, options));
        },
      ),
      check("test-plan-order"),
    );
  });

  it("holds the limit in each job when each test holds it alone and the count is free", async () => {
    await fc.assert(
      fc.property(fc.array(msArb, { maxLength: 40 }), fc.integer({ min: 60_000, max: 200_000 }), fc.integer({ min: 0, max: 20_000 }), (times, limit, setup) => {
        const tests = times.map((ms, at) => ({ id: `t${at}`, seconds: ms / 1000 }));
        const plan = planTests(tests, { limitSeconds: (limit + setup) / 1000, setupSeconds: setup / 1000 });
        expect(plan.limit).toMatchObject({ verdict: "held", tooLong: [] });
        for (const job of plan.jobs) expect(Math.round(job.seconds * 1000)).toBeLessThanOrEqual(limit + setup);
        // The time of each job is the time of its tests, so a job cannot report less than it runs
        const ms = new Map(tests.map((test) => [test.id, Math.round(test.seconds * 1000)]));
        for (const job of plan.jobs) expect(Math.round(job.seconds * 1000)).toBe(setup + job.tests.reduce((total, id) => total + ms.get(id)!, 0));
      }),
      check("test-plan-limit-free-count"),
    );
  });

  it("holds the limit for a fixed count exactly when one split of the tests holds it", async () => {
    await fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 30 }), { minLength: 1, maxLength: 8 }), fc.integer({ min: 1, max: 3 }), fc.integer({ min: -3, max: 3 }), (times, jobs, slack) => {
        const best = bestSlowest(times, jobs);
        const limit = Math.max(0, best + slack);
        const plan = planTests(times.map((ms, at) => ({ id: `t${at}`, seconds: ms / 1000 })), { jobs, limitSeconds: limit / 1000 });
        expect(plan.limit?.verdict).toBe(best <= limit ? "held" : "impossible");
        if (best <= limit) for (const job of plan.jobs) expect(Math.round(job.seconds * 1000)).toBeLessThanOrEqual(limit);
      }),
      check("test-plan-limit-exact", 400),
    );
  });

  it("takes the fewest jobs that hold the limit", async () => {
    await fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 30 }), { minLength: 1, maxLength: 7 }), fc.integer({ min: 30, max: 60 }), (times, limit) => {
        const plan = planTests(times.map((ms, at) => ({ id: `t${at}`, seconds: ms / 1000 })), { limitSeconds: limit / 1000 });
        expect(bestSlowest(times, plan.jobs.length)).toBeLessThanOrEqual(limit);
        if (plan.jobs.length > 1) expect(bestSlowest(times, plan.jobs.length - 1)).toBeGreaterThan(limit);
      }),
      check("test-plan-fewest", 200),
    );
  });

  it("finds the split of three full jobs that the slowest-first split misses", () => {
    // Slowest first gives 7+4+4, 7+5 and 6+6+... : one job is over 13. The jobs 7+6, 7+6 and 5+4+4 are all full.
    const tests = [7, 7, 6, 6, 5, 4, 4].map((seconds, at) => ({ id: `t${at}`, seconds }));
    expect(Math.max(...planTests(tests, { jobs: 3 }).jobs.map((job) => job.seconds))).toBeGreaterThan(13);
    const plan = planTests(tests, { jobs: 3, limitSeconds: 13 });
    expect(plan.limit?.verdict).toBe("held");
    expect(plan.jobs.map((job) => job.seconds)).toEqual([13, 13, 13]);
  });

  it("gives no job more than the mean work and one test, with only a count", async () => {
    await fc.assert(
      fc.property(fc.array(msArb, { minLength: 1, maxLength: 60 }), fc.integer({ min: 1, max: 9 }), (times, jobs) => {
        const plan = planTests(times.map((ms, at) => ({ id: `t${at}`, seconds: ms / 1000 })), { jobs });
        const mean = times.reduce((total, ms) => total + ms, 0) / jobs;
        for (const job of plan.jobs) expect(job.seconds * 1000).toBeLessThanOrEqual(mean + Math.max(...times) + 1e-6);
      }),
      check("test-plan-mean"),
    );
  });

  it("splits the tests by their count when no time is known", () => {
    const plan = planTests(Array.from({ length: 11 }, (_, at) => ({ id: `spec-${at}` })), { jobs: 3 });
    expect(plan.jobs.map((job) => job.tests.length).sort()).toEqual([3, 4, 4]);
    expect(plan.unknown).toHaveLength(11);
  });

  it("gives an unknown test the median of the known times, or the time of the options", () => {
    const tests = [{ id: "a", seconds: 2 }, { id: "b", seconds: 4 }, { id: "c", seconds: 90 }, { id: "new" }];
    expect(planTests(tests, { jobs: 1 })).toMatchObject({ jobs: [{ tests: ["c", "b", "new", "a"], seconds: 100 }], unknown: ["new"] });
    expect(planTests(tests, { jobs: 1, unknownSeconds: 10 }).jobs[0]?.seconds).toBe(106);
  });

  it("names each test that is too long alone, and holds its time in the other jobs", () => {
    const tests = [{ id: "slow", seconds: 50 }, { id: "slower", seconds: 60 }, ...Array.from({ length: 12 }, (_, at) => ({ id: `t${at}`, seconds: 10 }))];
    const plan = planTests(tests, { limitSeconds: 40, setupSeconds: 5 });
    expect(plan.limit).toEqual({ seconds: 40, verdict: "impossible", tooLong: ["slow", "slower"] });
    // 230 s of tests in jobs of 60 s: 4 jobs, not one job for each test
    expect(plan.jobs).toHaveLength(4);
    expect(Math.max(...plan.jobs.map((job) => job.seconds))).toBe(65);
  });

  it("puts a test with split cases in each job, with the time of each job when the count is the same", () => {
    const tests = [{ id: "walk", seconds: [30, 10], splitCases: true }, { id: "a", seconds: 19 }, { id: "b", seconds: 3 }];
    const two = planTests(tests, { jobs: 2 });
    expect(two.jobs).toEqual([
      { index: 1, tests: ["walk"], seconds: 30 },
      { index: 2, tests: ["a", "walk", "b"], seconds: 32 },
    ]);
    expect(planTests(tests, { jobs: 4 }).jobs.every((job) => job.tests.includes("walk"))).toBe(true);
    expect(planTests([tests[0]!], { jobs: 4 }).jobs.map((job) => job.seconds)).toEqual([10, 10, 10, 10]);
  });

  it("counts a test that runs alone one time for each worker", () => {
    // Beside the test of 10 s no worker is free, so the four tests of 10 s go to the other job
    const tests = [{ id: "alone", seconds: 20, alone: true }, ...[1, 2, 3, 4].map((at) => ({ id: `t${at}`, seconds: 10 }))];
    const plan = planTests(tests, { jobs: 2, workers: 2 });
    expect(plan.jobs).toEqual([
      { index: 1, tests: ["alone"], seconds: 20 },
      { index: 2, tests: ["t1", "t2", "t3", "t4"], seconds: 20 },
    ]);
  });

  it("places a test that runs alone by the time that it takes from all workers", () => {
    // The test of 6 s holds two workers, so it takes 12 s of work and goes first. After the tests of 10 s, it makes a job of 16 s.
    const tests = [{ id: "a", seconds: 10 }, { id: "alone", seconds: 6, alone: true }, { id: "b", seconds: 10 }];
    expect(planTests(tests, { jobs: 2, workers: 2 }).jobs).toEqual([
      { index: 1, tests: ["alone"], seconds: 6 },
      { index: 2, tests: ["a", "b"], seconds: 10 },
    ]);
  });

  describe("with tests that run alone", () => {
    /** The small times give many tests with the same work, so the names decide often. */
    const mixedArb = (maxLength: number): fc.Arbitrary<{ id: string; seconds: number; alone: boolean }[]> =>
      fc
        .array(fc.record({ ms: fc.integer({ min: 1, max: 12 }), alone: fc.boolean() }), { minLength: 1, maxLength })
        .map((facts) => facts.map(({ ms, alone }, at) => ({ id: `t${String(at).padStart(3, "0")}`, seconds: ms / 1000, alone })));
    const jobsArb = fc.integer({ min: 1, max: 4 });
    const workersArb = fc.integer({ min: 1, max: 6 });

    it("puts each test in exactly one job", async () => {
      await fc.assert(
        fc.property(mixedArb(30), jobsArb, workersArb, (tests, jobs, workers) => {
          const planned = planTests(tests, { jobs, workers }).jobs.flatMap((job) => job.tests);
          expect([...planned].sort()).toEqual(tests.map((test) => test.id));
        }),
        check("test-plan-alone-one-job"),
      );
    });

    it("gives the same plan for each order of the tests", async () => {
      await fc.assert(
        fc.property(
          mixedArb(30).chain((tests) => fc.tuple(fc.constant(tests), fc.shuffledSubarray(tests, { minLength: tests.length }))),
          jobsArb,
          workersArb,
          ([tests, shuffled], jobs, workers) => {
            expect(planTests(shuffled, { jobs, workers })).toEqual(planTests(tests, { jobs, workers }));
          },
        ),
        check("test-plan-alone-order"),
      );
    });

    it("holds the bound of the longest-first rule in each job", async () => {
      await fc.assert(
        fc.property(mixedArb(8), fc.integer({ min: 1, max: 3 }), workersArb, (tests, jobs, workers) => {
          const works = new Map(tests.map((test) => [test.id, Math.round(test.seconds * 1000) * (test.alone ? workers : 1)]));
          const best = bestSlowest([...works.values()], jobs);
          const longestShared = Math.max(0, ...tests.filter((test) => !test.alone).map((test) => test.seconds * 1000));
          for (const job of planTests(tests, { jobs, workers }).jobs) {
            // Longest first gives no job more than 4/3 - 1/(3 * jobs) of the work of the best split
            const work = job.tests.reduce((total, id) => total + works.get(id)!, 0);
            expect(3 * jobs * work).toBeLessThanOrEqual((4 * jobs - 1) * best);
            // The workers of a job end at different times, and the longest test on one worker bounds that difference
            const bound = ((4 * jobs - 1) * best) / (3 * jobs * workers) + longestShared * (1 - 1 / workers);
            expect(job.seconds * 1000).toBeLessThanOrEqual(bound + 1e-6);
          }
        }),
        check("test-plan-alone-bound", 400),
      );
    });
  });

  it("does not report a held limit that the workers of a job cannot hold", () => {
    // Three tests of 10 s on two workers take 20 s, but their work is only 15 s for each worker
    const tests = [1, 2, 3].map((at) => ({ id: `t${at}`, seconds: 10 }));
    expect(planTests(tests, { jobs: 1, workers: 2, limitSeconds: 15 })).toMatchObject({ jobs: [{ seconds: 20 }], limit: { verdict: "impossible" } });
    expect(planTests(tests, { workers: 2, limitSeconds: 15 })).toMatchObject({ limit: { verdict: "held" }, jobs: { length: 2 } });
  });

  it("plans a large suite in a bounded search", () => {
    const tests = Array.from({ length: 3_000 }, (_, at) => ({ id: `t${at}`, seconds: 1 + ((at * 7919) % 97) / 10 }));
    const plan = planTests(tests, { limitSeconds: 300 });
    expect(plan.limit?.verdict).toBe("held");
    expect(plan.slowestShare).toBeLessThan(1.05);
  });

  it("refuses inputs that give no true plan", () => {
    expect(() => planTests([], {})).toThrow(RangeError);
    expect(() => planTests([{ id: "a" }, { id: "a" }], { jobs: 2 })).toThrow(/"a" is in the list two times/);
    expect(() => planTests([{ id: "a", seconds: Number.NaN }], { jobs: 2 })).toThrow(/the time of "a"/);
    expect(() => planTests([{ id: "a", seconds: [1, -1] }], { jobs: 2 })).toThrow(/the time of "a"/);
    for (const options of [{ jobs: 0 }, { jobs: 1.5 }, { limitSeconds: -1 }, { jobs: 1, workers: 0 }, { limitSeconds: 1, maxJobs: 0 }]) expect(() => planTests([], options)).toThrow(RangeError);
  });

  it("gives one empty job for no test", () => {
    expect(planTests([], { limitSeconds: 10 })).toEqual({ format: "test-plan/1", jobs: [{ index: 1, tests: [], seconds: 0 }], limit: { seconds: 10, verdict: "held", tooLong: [] }, unknown: [], slowestShare: 1 });
  });
});

describe("the shards", () => {
  it("reads the form of the option --shard", () => {
    expect(parseShard("2/8")).toEqual({ index: 2, count: 8 });
    for (const text of ["", "2", "0/8", "9/8", "a/b", "1/0", "-1/2"]) expect(() => parseShard(text)).toThrow(RangeError);
  });

  it("gives each case to one job, and each case to a run with no shard", () => {
    const cases = Array.from({ length: 10 }, (_, at) => at);
    expect([1, 2, 3].map((index) => caseShare(cases, { index, count: 3 }))).toEqual([[0, 3, 6, 9], [1, 4, 7], [2, 5, 8]]);
    expect(caseShare(cases, undefined)).toEqual(cases);
    const text = "// @split-cases the file is slow\nit();\n";
    expect(markedCaseShare("a.test.ts", text, cases, { mark: "// @split-cases", shard: { index: 2, count: 3 } })).toEqual([1, 4, 7]);
    expect(markedCaseShare("a.test.ts", "// @split-cases\n", cases, { mark: "// @split-cases", shard: undefined })).toEqual(cases);
    for (const other of ["it();\n", " // @split-cases x\n", "// @split-cases-not\n"]) {
      expect(() => markedCaseShare("a.test.ts", other, cases, { mark: "// @split-cases", shard: undefined })).toThrow('a.test.ts splits its cases, so it must have a line that starts with "// @split-cases".');
    }
  });

  it("reads the shard of a run from the environment, and throws for a bad text", () => {
    expect(shardFromEnv("SHARD", {})).toBeUndefined();
    expect(shardFromEnv("SHARD", { SHARD: "  " })).toBeUndefined();
    expect(shardFromEnv("SHARD", { SHARD: " 2/3 " })).toEqual({ index: 2, count: 3 });
    for (const bad of ["3/2", "0/2", "1", "a/b"]) expect(() => shardFromEnv("SHARD", { SHARD: bad })).toThrow("SHARD: A shard has the form <index>/<count>");
  });

  it("gives the share of the slowest job", () => {
    expect(slowestShare([10, 20, 30])).toBe(1.5);
    expect(slowestShare([0, 0])).toBe(1);
  });
});

describe("the reach of a change", () => {
  const tests = [
    { id: "a.test.ts", files: ["src/a.ts", "data/x.json"], folders: ["data"] },
    { id: "b.test.ts", files: ["src/b.ts"] },
    { id: "c.test.ts" },
    { id: "top.test.ts", files: [], folders: [""] },
  ];

  it("selects a test by its own file, a file that it reads and a folder that it lists", () => {
    expect(reachedTests(tests, ["src/a.ts"])).toEqual({ run: [{ id: "a.test.ts", because: "src/a.ts" }, { id: "c.test.ts", because: undefined }], skipped: ["b.test.ts", "top.test.ts"] });
    expect(reachedTests(tests, ["data/new.json"]).run.map((test) => test.id)).toEqual(["a.test.ts", "c.test.ts"]);
    expect(reachedTests(tests, ["data/deep/new.json"]).run.map((test) => test.id)).toEqual(["c.test.ts"]);
    expect(reachedTests(tests, ["b.test.ts"]).run.map((test) => test.id)).toEqual(["b.test.ts", "c.test.ts", "top.test.ts"]);
  });

  it("runs each test for a file that reaches everything", () => {
    const { run, skipped } = reachedTests(tests, ["pnpm-lock.yaml", "docs/a.md"], (path) => path === "pnpm-lock.yaml");
    expect(run.map((test) => test.because)).toEqual(Array.from({ length: 4 }, () => "pnpm-lock.yaml"));
    expect(skipped).toEqual([]);
  });

  it("never skips a test that reads a changed file, and puts each test in one list", async () => {
    const file = fc.constantFrom("a", "b", "c", "d", "e");
    const reach = fc.array(fc.option(fc.uniqueArray(file), { nil: undefined }), { maxLength: 10 }).map((rows) => rows.map((files, at) => ({ id: `t${at}`, ...(files === undefined ? {} : { files }) })));
    await fc.assert(
      fc.property(reach, fc.array(file), (rows, changed) => {
        const { run, skipped } = reachedTests(rows, changed);
        expect([...run.map((test) => test.id), ...skipped].sort()).toEqual(rows.map((row) => row.id).sort());
        for (const row of rows) expect(skipped.includes(row.id)).toBe(row.files !== undefined && !row.files.some((path) => changed.includes(path)));
      }),
      check("test-plan-reach"),
    );
  });

  it("joins the records of the processes of a test with its imports", () => {
    const records = [
      { format: "test-inputs/1", test: "a", files: ["x"], folders: ["f"] },
      { format: "test-inputs/1", test: "a", files: ["y", "x"], folders: [] },
    ] as const;
    expect(reachOf(["a", "b"], records, (test) => [`${test}.ts`])).toEqual([{ id: "a", files: ["a.ts", "x", "y"], folders: ["f"] }, { id: "b" }]);
  });
});

describe("the times of a run", () => {
  it("reads the time of each file from a report of vitest, with the sum of two projects", () => {
    const report = { testResults: [{ name: "/r/p/a.test.ts", startTime: 1_000, endTime: 3_500 }, { name: "/r/p/a.test.ts", startTime: 0, endTime: 500 }, { name: "/r/b.test.ts", startTime: 5, endTime: 5 }] };
    expect([...vitestSeconds(report, "/r")]).toEqual([["p/a.test.ts", 3], ["b.test.ts", 0]]);
    expect(() => vitestSeconds({}, "/r")).toThrow(TypeError);
    expect(() => vitestSeconds({ testResults: [{ name: "a" }] }, "/r")).toThrow(TypeError);
  });

  it("reads the time of each file from a report of Playwright, with its retries and its inner suites", () => {
    const spec = (...durations: number[]): unknown => ({ tests: [{ results: durations.map((duration) => ({ duration })) }] });
    const report = { config: { rootDir: "/r/web/e2e" }, suites: [{ file: "a.spec.ts", specs: [spec(1_000, 2_000)], suites: [{ specs: [spec(500)] }] }, { file: "sub/b.spec.ts", specs: [] }] };
    expect([...playwrightSeconds(report, "/r")]).toEqual([["web/e2e/a.spec.ts", 3.5], ["web/e2e/sub/b.spec.ts", 0]]);
    expect(() => playwrightSeconds({ suites: [] }, "/r")).toThrow(TypeError);
  });

  it("joins the times of the jobs of a run into the times of the next plan", () => {
    const times = joinSeconds([new Map([["walk", 3], ["a", 1]]), new Map([["walk", 4]]), new Map([["b", 2]])]);
    expect(times).toEqual({ a: 1, b: 2, walk: [3, 4, 0] });
  });
});

describe("playwrightArgs", () => {
  /** The match of Playwright: `forceRegExp` of its source makes this expression of an argument and tests the absolute path. */
  const selected = (args: readonly string[], paths: readonly string[]): string[] => paths.filter((path) => args.some((arg) => new RegExp(arg, "gi").test(path)));

  it("selects the files of the job and no other file", () => {
    const files = ["e2e/a.spec.ts", "e2e/ba.spec.ts", "x/e2e/a.spec.ts", "e2e/a.spec.tsx", "e2e/a+(1).spec.ts", "e2e/aXspec.ts"];
    const all = files.map((file) => `/r/${file}`);
    for (const file of files) expect(selected(playwrightArgs([file], "/r/"), all)).toEqual([`/r/${file}`]);
    expect(selected(playwrightArgs(files, "/r"), all)).toEqual(all);
  });

  it("refuses a list with no file and two paths that Playwright does not tell apart", () => {
    expect(() => playwrightArgs([], "/r")).toThrow(/Playwright then runs each test/);
    expect(() => playwrightArgs(["a.spec.ts", "A.spec.ts"], "/r")).toThrow(RangeError);
  });
});

describe("the telemetry of a plan", () => {
  // The context manager of the program gives each log record the span of its call
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  });
  afterAll(() => {
    context.disable();
  });

  it("sends a span and the planned time of each job, and a warning for a limit that does not hold", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    try {
      planTests([{ id: "a", seconds: 1 }, { id: "b" }], { jobs: 2 });
      planTests([{ id: "slow", seconds: 9 }], { limitSeconds: 1 });
      expect(() => planTests([{ id: "a" }, { id: "a" }], { jobs: 1 })).toThrow(RangeError);

      const spans = await capture.spans();
      expect(spans.map((span) => span.name)).toEqual(["rigor.test_plan", "rigor.test_plan", "rigor.test_plan"]);
      expect(spans[0]?.attributes).toEqual({ "rigor.test_plan.tests": 2, "rigor.test_plan.jobs": 2, "rigor.test_plan.unknown": 1, "rigor.test_plan.slowest_share": 1, "rigor.test_plan.limit": "none" });
      expect(spans[2]).toMatchObject({ status: { code: 2 }, attributes: { "error.type": "RangeError" } });

      const records = await capture.logRecords();
      expect(records.map((record) => [record.severityText, record.attributes])).toEqual([["WARN", { "rigor.test_plan.limit": "impossible", "rigor.test_plan.too_long": ["slow"] }]]);
      expect(records[0]?.spanContext?.spanId).toBe(spans[1]?.spanContext().spanId);

      const points = await capture.metricPoints();
      expect(points.map((point) => [point.name, point.attributes["rigor.test_plan.limit"]]).sort()).toEqual([["rigor.test_plan.job.duration", "impossible"], ["rigor.test_plan.job.duration", "none"]]);
    } finally {
      unregister();
      await capture.shutdown();
    }
  });
});
