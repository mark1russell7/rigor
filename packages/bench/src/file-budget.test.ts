import { join } from "node:path";
import { random, seedOf, seedsFrom } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import {
  FILE_LOAD_FILES,
  FILE_LOAD_MAX,
  fileBudgetLine,
  fileBudgetOf,
  type FileBudgetOptions,
  FileBudgetReporter,
  type FileBudgets,
  fileBudgetsOf,
  fileReadings,
  fileRunLoad,
  type FileTime,
  fileTimeOf,
  fileVerdicts,
  loadVerdicts,
  overBudgetFile,
  readFileBudgets,
  staleFileBudgets,
  type TestModuleLike,
  type UsualFileSeconds,
  usualFileSeconds,
} from "./file-budget.ts";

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
function report(modules: readonly TestModuleLike[], fail: boolean, options: Partial<FileBudgetOptions> = {}): { lines: string[]; code: typeof process.exitCode } {
  const lines: string[] = [];
  const before = process.exitCode;
  process.exitCode = undefined;
  try {
    new FileBudgetReporter({ root: ROOT, budgets: BUDGETS, fail, log: (line) => lines.push(line), ...options }).onTestRunEnd(modules);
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
    expect(printed.lines).toEqual([...held.lines.slice(0, 3), "file-budget: OVER, and this run does not fail for it: file-budget  100%  100001 ms of 100000 ms, load 10 ms, tests 2  src/slow.test.ts"]);
    // Only the line of a run that fails names the cause of a red run
    expect([held, printed].map(({ lines }) => lines.map(overBudgetFile).filter((file) => file !== undefined))).toEqual([["src/slow.test.ts"], []]);
  });

  it("reads the file from a line with the prefix and the colors of a log", () => {
    const line = report([moduleOf("src/slow.test.ts", 120_000)], true).lines.find((each) => overBudgetFile(each) !== undefined)!;
    for (const log of [`packages/web test: ${line}`, `2027-01-01T05:00:00Z \u001B[31m${line}\u001B[39m`, `${line}  `]) expect(overBudgetFile(log)).toBe("src/slow.test.ts");
    expect(overBudgetFile(`a text about file-budget: OVER: ${line.slice(-20)}`)).toBeUndefined();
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
    const { lines } = report([moduleOf("src/a.test.ts", 70_000), moduleOf("src/b.test.ts", 80_000)], false, { top: 1 });
    expect(lines.filter((line) => line.startsWith("file-budget: OVER"))).toHaveLength(2);
    expect(lines).toHaveLength(4);
  });
});

/** This function gives `count` other files with a usual time of 10 s, in a run with the load `load`. */
function beside(count: number, load: number): { modules: TestModuleLike[]; usual: UsualFileSeconds } {
  const files = Array.from({ length: count }, (_, index) => `src/other-${String(index)}.test.ts`);
  return { modules: files.map((file) => moduleOf(file, 10_000 * load)), usual: Object.fromEntries(files.map((file) => [file, 10])) };
}

describe("the load of a run", () => {
  const { modules, usual } = beside(FILE_LOAD_FILES, 1.4);
  const timesOf = (files: readonly TestModuleLike[]): FileTime[] => files.map((file) => fileTimeOf(file, ROOT)).filter((time) => time !== undefined);

  it("passes a file that is over its budget only by the load, and fails a file with more work", () => {
    const loaded = report([moduleOf("src/slow.test.ts", 139_000), ...modules], true, { usual: () => usual, nearShare: 0.75 });
    expect(loaded.code).toBeUndefined();
    expect(loaded.lines.at(-1)).toBe("file-budget: NEAR: file-budget  139%  139000 ms of 100000 ms, load 10 ms, tests 2  src/slow.test.ts (load 1.40, so it counts as 99286 ms)");
    const more = report([moduleOf("src/slow.test.ts", 141_000), ...modules], true, { usual: () => usual });
    expect(more.code).toBe(1);
    // The line with a load names the file too
    expect(more.lines.map(overBudgetFile).filter((file) => file !== undefined)).toEqual(["src/slow.test.ts"]);
    // With no usual times, the gate holds the budget itself
    expect(report([moduleOf("src/slow.test.ts", 139_000), ...modules], true).code).toBe(1);
  });

  it("needs enough other files, and has a limit", () => {
    const few = beside(FILE_LOAD_FILES - 1, 1.4);
    expect(report([moduleOf("src/slow.test.ts", 101_000), ...few.modules], true, { usual: () => few.usual }).code).toBe(1);
    const all = beside(FILE_LOAD_FILES, 9);
    expect(report([moduleOf("src/slow.test.ts", FILE_LOAD_MAX * 100_000 + 1000), ...all.modules], true, { usual: () => all.usual }).code).toBe(1);
  });

  it("makes no budget smaller in a fast run", () => {
    const quick = beside(FILE_LOAD_FILES, 0.5);
    expect(fileRunLoad("src/slow.test.ts", timesOf(quick.modules), quick.usual)).toBe(1);
    expect(report([moduleOf("src/slow.test.ts", 99_000), ...quick.modules], true, { usual: () => quick.usual }).code).toBeUndefined();
  });

  it.each([
    ["the file itself", moduleOf("src/slow.test.ts", 900_000), 10],
    ["a failed file", moduleOf("src/red.test.ts", 90_000, "failed"), 10],
    ["a file whose usual time is mostly noise", moduleOf("src/tiny.test.ts", 9000), 1],
  ])("does not count %s", (_, extra, seconds) => {
    const few = beside(FILE_LOAD_FILES - 1, 1.4);
    const known = { ...few.usual, [fileTimeOf(extra, ROOT)!.file]: seconds };
    expect(fileRunLoad("src/slow.test.ts", timesOf([extra, ...few.modules]), known)).toBe(1);
    // One more file that counts gives the load
    expect(fileRunLoad("src/slow.test.ts", timesOf([extra, ...modules]), { ...known, ...usual })).toBeCloseTo(1.4);
  });

  it("does not read a usual time from the prototype of an object", () => {
    expect(fileRunLoad("src/slow.test.ts", timesOf(modules), Object.create(usual) as UsualFileSeconds)).toBe(1);
    expect(fileRunLoad("src/slow.test.ts", timesOf(modules), usual)).toBeCloseTo(1.4);
  });

  it("gives the verdicts also when the reader of the usual times throws", () => {
    const usualError = (): never => {
      throw new Error("no record");
    };
    const { lines, code } = report([moduleOf("src/slow.test.ts", 139_000), ...modules], true, { usual: usualError });
    expect(code).toBe(1);
    expect(lines[0]).toBe("file-budget: the usual times have an error, so each time counts in full: Error: no record");
    expect(lines.map(overBudgetFile).filter((file) => file !== undefined)).toEqual(["src/slow.test.ts"]);
  });

  it("does not count a usual time that is not a positive number", () => {
    const runs = [10, Number.NaN, 12, 0, 14].map((seconds) => ({ "src/a.test.ts": seconds }));
    expect(usualFileSeconds(runs)).toEqual({ "src/a.test.ts": 12 });
    expect(usualFileSeconds(runs.slice(0, 4))).toEqual({});
  });

  it("never fails a file that the budget with no load passes, and never judges by more than the largest load", () => {
    for (const seed of seedsFrom(process.env["SEED"], [seedOf("file load"), 7, 113])) {
      const rand = random(seed);
      for (let draw = 0; draw < 200; draw++) {
        const others = beside(rand.int(0, 2 * FILE_LOAD_FILES), rand.int(1, 40) / 10);
        const times = timesOf([moduleOf("src/slow.test.ts", rand.int(1, 400_000)), ...others.modules]);
        const plain = new Map(fileVerdicts(times, BUDGETS).map((verdict) => [verdict.file, verdict.over]));
        for (const { file, load, ms, budgetMs, over } of loadVerdicts(times, BUDGETS, others.usual)) {
          expect(load, `seed ${String(seed)}`).toBeGreaterThanOrEqual(1);
          expect(load, `seed ${String(seed)}`).toBeLessThanOrEqual(FILE_LOAD_MAX);
          if (over) expect(plain.get(file), `seed ${String(seed)}`).toBe(true);
          if (ms > FILE_LOAD_MAX * budgetMs) expect(over, `seed ${String(seed)}`).toBe(true);
        }
      }
    }
  });
});

describe("usualFileSeconds", () => {
  it("gives the median of the runs of a file, and nothing for a file with fewer than 3 runs", () => {
    expect(usualFileSeconds([{ "src/a.test.ts": 30, "src/b.test.ts": 5 }, { "src/a.test.ts": 10, "src/b.test.ts": 5 }, { "src/a.test.ts": 12 }])).toEqual({ "src/a.test.ts": 12 });
    expect(usualFileSeconds([])).toEqual({});
  });
});

describe("the files near their budget", () => {
  it("have a line of their own with `nearShare`, and the run passes", () => {
    const files = [moduleOf("src/slow.test.ts", 75_001), moduleOf("src/fast.test.ts", 45_000), moduleOf("src/red.test.ts", 59_000, "failed")];
    const near = report(files, true, { nearShare: 0.75 });
    expect(near.code).toBeUndefined();
    expect(near.lines.filter((line) => line.includes("NEAR"))).toEqual(["file-budget: NEAR: file-budget   75%  75001 ms of 100000 ms, load 10 ms, tests 2  src/slow.test.ts"]);
    expect(report(files, true).lines.join("\n")).not.toContain("NEAR");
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
