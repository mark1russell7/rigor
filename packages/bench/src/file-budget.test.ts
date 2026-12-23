import { join } from "node:path";
import { random, seedOf, seedsFrom } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { fileBudgetLine, fileBudgetOf, FileBudgetReporter, type FileBudgets, fileBudgetsOf, fileReadings, fileTimeOf, fileVerdicts, readFileBudgets, staleFileBudgets, type TestModuleLike } from "./file-budget.ts";

const ROOT = join(import.meta.dirname, "..");
const BUDGETS: FileBudgets = { defaultSeconds: 60, files: { "src/slow.test.ts": { seconds: 100, basis: "5 CI runs: 60.0 to 80.0 s" } } };

/** This function gives a test module as vitest gives it, with the time of its tests in milliseconds. */
function moduleOf(file: string, duration: number, state = "passed"): TestModuleLike {
  return {
    moduleId: join(ROOT, file),
    state: () => state,
    diagnostic: () => ({ environmentSetupDuration: 1, prepareDuration: 2, collectDuration: 3, setupDuration: 4, duration }),
    children: { allTests: () => ["a", "b"] },
  };
}

/** This function runs the reporter on modules. It gives the lines and the exit code, and it puts the exit code of this process back. */
function report(modules: readonly TestModuleLike[], fail: boolean, top?: number): { lines: string[]; code: typeof process.exitCode } {
  const lines: string[] = [];
  const before = process.exitCode;
  process.exitCode = undefined;
  try {
    new FileBudgetReporter({ root: ROOT, budgets: BUDGETS, fail, log: (line) => lines.push(line), ...(top === undefined ? {} : { top }) }).onTestRunEnd(modules);
    return { lines, code: process.exitCode };
  } finally {
    process.exitCode = before;
  }
}

describe("FileBudgetReporter", () => {
  it("fails the run on a file over its budget, and only prints it with no fail", () => {
    const over = [moduleOf("src/fast.test.ts", 5), moduleOf("src/slow.test.ts", 100_001)];
    const held = report(over, true);
    expect(held.code).toBe(1);
    expect(held.lines).toEqual([
      "file-budget: files 2, over the budget 1. The largest shares of the budget:",
      "file-budget  100%  100001 ms of 100000 ms, load 10 ms, tests 2  src/slow.test.ts",
      "file-budget    0%  5 ms of 60000 ms (default), load 10 ms, tests 2  src/fast.test.ts",
      "file-budget: OVER: file-budget  100%  100001 ms of 100000 ms, load 10 ms, tests 2  src/slow.test.ts",
      "file-budget: the run fails. Make the file faster, or split it. A new budget needs the readings of 5 CI runs.",
    ]);
    const printed = report(over, false);
    expect(printed.code).toBeUndefined();
    expect(printed.lines).toEqual(held.lines.slice(0, -1));
  });

  it("passes a file at its budget", () => {
    expect(report([moduleOf("src/slow.test.ts", 100_000)], true).code).toBeUndefined();
  });

  it("holds a file with no entry to the default budget", () => {
    expect(report([moduleOf("src/new.test.ts", 60_001)], true).code).toBe(1);
    expect(report([moduleOf("src/new.test.ts", 60_000)], true).code).toBeUndefined();
  });

  it("does not judge a failed file, and does not show a file that ran no test", () => {
    expect(report([moduleOf("src/slow.test.ts", 500_000, "failed")], true).code).toBeUndefined();
    for (const state of ["skipped", "queued", "pending"]) expect(report([moduleOf("src/slow.test.ts", 500_000, state)], true)).toEqual({ lines: [], code: undefined });
  });

  it("prints each file over its budget, also past the count of `top`", () => {
    const { lines } = report([moduleOf("src/a.test.ts", 70_000), moduleOf("src/b.test.ts", 80_000)], false, 1);
    expect(lines.filter((line) => line.startsWith("file-budget: OVER"))).toHaveLength(2);
    expect(lines).toHaveLength(4);
  });
});

describe("fileTimeOf", () => {
  it("gives the path relative to the package, and keeps the load time out of the time of the tests", () => {
    expect(fileTimeOf(moduleOf("src/a.test.ts", 7), ROOT)).toEqual({ file: "src/a.test.ts", ms: 7, loadMs: 10, tests: 2, passed: true });
    expect(fileTimeOf({ ...moduleOf("x", 7), moduleId: "src\\b.test.ts" }, ROOT)?.file).toBe("src/b.test.ts");
  });
});

describe("fileVerdicts", () => {
  it("does not read an entry from the prototype of an object", () => {
    expect(fileVerdicts([{ file: "constructor", ms: 1, loadMs: 0, tests: 1, passed: true }], BUDGETS)[0]).toMatchObject({ own: false, budgetMs: 60_000 });
  });

  it("orders two files with the same share by name", () => {
    const time = (file: string): Parameters<typeof fileVerdicts>[0][number] => ({ file, ms: 6, loadMs: 0, tests: 1, passed: true });
    expect(fileVerdicts([time("b"), time("a")], BUDGETS).map((verdict) => verdict.file)).toEqual(["a", "b"]);
    expect(fileBudgetLine(fileVerdicts([time("a")], BUDGETS)[0]!)).toBe("file-budget    0%  6 ms of 60000 ms (default), load 0 ms, tests 1  a");
  });
});

describe("readFileBudgets", () => {
  it("reads back the budgets that it wrote", () => {
    const budgets: FileBudgets = { defaultSeconds: 5, files: { a: { seconds: 9, basis: "1 CI run: 9.0 to 9.0 s", provisional: true } } };
    expect(readFileBudgets(JSON.stringify(budgets))).toEqual(budgets);
  });

  it.each([
    ["null", /defaultSeconds/],
    ['{"defaultSeconds":0,"files":{}}', /defaultSeconds/],
    ['{"defaultSeconds":60,"files":[]}', /files is not an object/],
    ['{"defaultSeconds":60,"files":{"a":null}}', /budget of a is not a positive/],
    ['{"defaultSeconds":60,"files":{"a":{"seconds":"9","basis":"x"}}}', /budget of a is not a positive/],
    ['{"defaultSeconds":60,"files":{"a":{"seconds":9}}}', /budget of a has no basis/],
    ['{"defaultSeconds":60,"files":{"a":{"seconds":9,"basis":"x","provisional":1}}}', /provisional of a/],
  ])("refuses %s", (text, message) => {
    expect(() => readFileBudgets(text)).toThrow(message);
  });

  it("finds an entry whose file is not there", () => {
    expect(staleFileBudgets(BUDGETS, ["src/slow.test.ts", "src/other.test.ts"])).toEqual([]);
    expect(staleFileBudgets(BUDGETS, ["src/other.test.ts"])).toEqual(["src/slow.test.ts"]);
  });
});

// Lines of real logs of GitHub Actions, with the names changed: a file with skipped tests, a pool name, a failed file and another package.
const LOG = [
  "2026-01-02T20:59:11.1Z packages/web test:  \u001B[32m✓\u001B[39m \u001B[30m\u001B[43m forks \u001B[49m\u001B[39m src/boot.test.ts \u001B[2m(\u001B[22m\u001B[2m118 tests\u001B[22m\u001B[2m | \u001B[22m\u001B[33m2 skipped\u001B[39m\u001B[2m)\u001B[22m\u001B[33m 57897\u001B[2mms\u001B[22m\u001B[39m",
  "2026-01-02T20:59:12.2Z packages/web test:  ✓ src/one.spec.tsx (1 test) 9ms",
  "2026-01-02T20:59:13.1Z packages/web test:  ❯ src/red.test.ts (6 tests | 1 failed) 90000ms",
  "2026-01-02T20:59:14.1Z packages/core test:  ✓ |unit| src/other.test.ts (6 tests) 70000ms",
  "2026-01-02T20:59:15.1Z packages/web test: stdout | src/boot.test.ts > the boot of each page",
].join("\r\n");

describe("fileReadings", () => {
  it("reads each passed file of a log, also with skipped tests and a project name", () => {
    expect(fileReadings(LOG).map((reading) => reading.file)).toEqual(["src/boot.test.ts", "src/one.spec.tsx", "src/other.test.ts"]);
    expect(fileReadings(LOG, "packages/web test:")).toEqual([{ file: "src/boot.test.ts", ms: 57897 }, { file: "src/one.spec.tsx", ms: 9 }]);
  });
});

describe("fileBudgetOf", () => {
  it("gives the worst reading plus the spread, and marks a budget from fewer than 5 runs", () => {
    expect(fileBudgetOf([40_000, 60_000, 50_000], 5)).toEqual({ seconds: 80, basis: "5 CI runs: 40.0 to 60.0 s" });
    expect(fileBudgetOf([40_000], 1)).toEqual({ seconds: 40, basis: "1 CI run: 40.0 to 40.0 s", provisional: true });
    expect(() => fileBudgetOf([], 0)).toThrow(RangeError);
  });

  it("holds each reading that made the budget, and does not read their order", () => {
    for (const seed of seedsFrom(process.env["SEED"], [seedOf("file budget"), 7, 113])) {
      const rand = random(seed);
      for (let draw = 0; draw < 200; draw++) {
        const ms = Array.from({ length: rand.int(1, 12) }, () => rand.int(1, 400_000));
        const budget = fileBudgetOf(ms, 5);
        expect(Math.max(...ms), `seed ${seed}`).toBeLessThanOrEqual(budget.seconds * 1000);
        expect(fileBudgetOf([...ms].reverse(), 5), `seed ${seed}`).toEqual(budget);
      }
    }
  });
});

describe("fileBudgetsOf", () => {
  it("gives an entry only to a file over the default budget, and counts a run one time for its shards", () => {
    const runs = [
      [{ file: "src/split.test.ts", ms: 50_000 }, { file: "src/split.test.ts", ms: 70_000 }, { file: "src/fast.test.ts", ms: 20 }],
      [{ file: "src/split.test.ts", ms: 60_000 }, { file: "src/even.test.ts", ms: 60_000 }],
    ];
    expect(fileBudgetsOf(runs, 60)).toEqual({ defaultSeconds: 60, files: { "src/split.test.ts": { seconds: 90, basis: "2 CI runs: 50.0 to 70.0 s", provisional: true } } });
  });
});
