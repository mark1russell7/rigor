import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type FailureCaseLike, type FailureModuleLike, TEST_FAILURES_ENV, TIMEOUT_FAILURE, failureCollector, failureReporter, ranEach, readFailureReport } from "./test-failures.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const SOURCE = fileURLToPath(new URL("./test-failures.ts", import.meta.url));
let folder = "";
beforeEach(() => {
  // The folder is inside the package, so a config in it finds the vitest of the package.
  folder = mkdtempSync(join(PACKAGE, "node_modules", ".test-failures-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const testCase = (fullName: string, moduleId: string, state: string, message?: string, diagnostic = { startTime: 1000, duration: 50 }): FailureCaseLike => ({
  fullName,
  module: { moduleId },
  result: () => ({ state, errors: message === undefined ? [] : [{ message }] }),
  diagnostic: () => diagnostic,
});
const testModule = (moduleId: string, state: string): FailureModuleLike => ({ moduleId, state: () => state });

describe("failureCollector", () => {
  it("gives the window of each failed test, and leaves out a failure that only follows from another", () => {
    let now = 0;
    const collector = failureCollector(() => now);
    const event = (type: string, name: string, nesting: number, file: string, failureType?: string): void =>
      collector.add({ type, data: { name, nesting, file, details: { duration_ms: 30, ...(failureType === undefined ? {} : { error: { failureType } }) } } });
    event("test:start", "suite", 0, "a");
    now = 500;
    event("test:fail", "slow", 1, "a", TIMEOUT_FAILURE);
    event("test:fail", "next", 1, "a", "cancelledByParent");
    event("test:fail", "suite", 0, "a", "subtestsFailed");
    event("test:pass", "good", 0, "b");
    event("test:pass", "good too", 0, "a");
    now = 900;
    event("test:fail", "alone", 0, "c");
    collector.add({ type: "test:diagnostic" });
    expect(collector.report()).toEqual({
      failures: [
        { file: "a", top: "suite", name: "slow", kind: TIMEOUT_FAILURE, end: 500, ms: 30 },
        { file: "c", top: "alone", name: "alone", kind: "unknown", end: 900, ms: 30 },
      ],
      passed: ["good", "good too"],
      files: ["b"],
    });
  });
});

describe("ranEach", () => {
  it("needs a pass of each named test, and a run that passed no test is not green", () => {
    expect(ranEach(["a"], ["a", "b"])).toBe(true);
    expect(ranEach(["a", "c"], ["a", "b"])).toBe(false);
    expect(ranEach(["suite"], ["suite > one"])).toBe(true);
    expect(ranEach(["suite"], ["suite two"])).toBe(false);
    expect(ranEach([], [])).toBe(false);
    expect(ranEach(["a"], undefined)).toBe(false);
  });
});

describe("failureReporter", () => {
  it("writes the failures, the passed tests and the files, and takes the variable out of the environment", () => {
    const path = join(folder, "report");
    const env: NodeJS.ProcessEnv = { [TEST_FAILURES_ENV]: path };
    const reporter = failureReporter(env, { pid: 7 });
    expect(env).toEqual({});
    reporter.onInit();
    expect(readFileSync(`${path}.vitest-7`, "utf8")).toBe("{}\n");
    reporter.onTestCaseResult(testCase("s > a", "/a", "passed"));
    reporter.onTestCaseResult(testCase("s > b", "/a", "skipped"));
    reporter.onTestCaseResult(testCase("s > c", "/a", "failed", "Test timed out in 100ms.\nmore"));
    reporter.onTestCaseResult(testCase("s > d", "/a", "failed", "Hook timed out in 100ms."));
    reporter.onTestCaseResult(testCase("s > e", "/a", "failed", 'the text "Test timed out in 100ms" is not equal'));
    reporter.onTestRunEnd([testModule("/a", "failed"), testModule("/b", "failed"), testModule("/c", "passed"), testModule("/d", "skipped")], [new Error("late")], "failed");
    const read = readFailureReport(path, 1);
    expect(read?.failures.map((f) => [f.file, f.name, f.kind])).toEqual([
      ["/a", "s > c", TIMEOUT_FAILURE],
      ["/a", "s > d", TIMEOUT_FAILURE],
      ["/a", "s > e", "testCodeFailure"],
      ["/b", "/b", "moduleFailure"],
      ["", "an error outside each test", "unhandledError"],
    ]);
    expect(read?.failures[0]).toMatchObject({ end: 1050, ms: 50, top: "s > c" });
    expect(read).toMatchObject({ passed: ["s > a"], files: ["/c", "/d"] });
  });

  it("writes nothing with no variable", () => {
    const reporter = failureReporter({}, { name: "mine", variable: "OTHER" });
    expect(reporter.name).toBe("mine");
    reporter.onInit();
    reporter.onTestRunEnd([], [], "passed");
    expect(readFailureReport(join(folder, "report"), 0)).toEqual({ failures: [], passed: [] });
  });

  it("does not settle an interrupted run", () => {
    const path = join(folder, "report");
    const reporter = failureReporter({ OTHER: path }, { variable: "OTHER", pid: 1 });
    reporter.onInit();
    reporter.onTestCaseResult(testCase("a", "/a", "passed"));
    reporter.onTestRunEnd([testModule("/a", "passed")], [], "interrupted");
    expect(readFailureReport(path, 1)).toBeUndefined();
    expect(existsSync(`${path}.vitest-1`)).toBe(false);
  });
});

describe("readFailureReport", () => {
  it("joins the files of each process, and settles nothing with a wrong count or a bad file", () => {
    const path = join(folder, "report");
    const write = (pid: number, text: string): void => writeFileSync(`${path}.vitest-${pid}`, text);
    const one = (name: string): string => JSON.stringify({ failures: [], passed: [name], files: [`/${name}`] });
    const both = (): void => {
      write(1, one("a"));
      write(2, one("b"));
    };
    both();
    expect(readFailureReport(path, 2)).toEqual({ failures: [], passed: ["a", "b"], files: ["/a", "/b"] });
    both();
    expect(readFailureReport(path, 3)).toBeUndefined();
    both();
    write(2, "{");
    expect(readFailureReport(path, 2)).toBeUndefined();
    expect(readFailureReport(path)).toBeUndefined();
    expect(readFailureReport(join(folder, "no", "report"), 1)).toBeUndefined();
  });
});

/** This function runs a test program in the folder, with the variable of the report. */
function run(args: readonly string[], path: string): { readonly status: number | null; readonly output: string } {
  const { NODE_OPTIONS: _options, NODE_TEST_CONTEXT: _context, VITEST: _vitest, ...env } = process.env;
  const child = spawnSync(process.execPath, args, { cwd: folder, encoding: "utf8", timeout: 50_000, env: { ...env, [TEST_FAILURES_ENV]: path } });
  return { status: child.status, output: `${child.stdout}${child.stderr}` };
}

describe("a real run", () => {
  it("gives the window of a slow test of node --test, and writes nothing to the output", { timeout: 60_000 }, () => {
    writeFileSync(join(folder, "a.test.mjs"), 'import { it } from "node:test";\nit("good", () => {});\nit("slow", { timeout: 60 }, () => new Promise((r) => setTimeout(r, 5000)));\n');
    const path = join(folder, "report");
    const before = Date.now();
    const { status, output } = run(["--test", `--test-reporter=${SOURCE}`, "--test-reporter-destination=stdout", "a.test.mjs"], path);
    expect(output).toBe("");
    expect(status).toBe(1);
    const read = readFailureReport(path);
    expect(read?.passed).toEqual(["good"]);
    expect(read?.failures).toHaveLength(1);
    const slow = read?.failures[0];
    expect(slow).toMatchObject({ name: "slow", top: "slow", kind: TIMEOUT_FAILURE });
    expect(slow?.ms).toBeGreaterThan(50);
    expect((slow?.end ?? 0) - (slow?.ms ?? 0)).toBeGreaterThan(before - 50);
  });

  it("gives the time-out of vitest, and an empty passed list for a name filter that matches no test", { timeout: 60_000 }, () => {
    writeFileSync(join(folder, "a.test.mjs"), 'import { it } from "vitest";\nit("good", () => {});\nit("slow", { timeout: 60 }, () => new Promise((r) => setTimeout(r, 5000)));\n');
    writeFileSync(join(folder, "vitest.config.ts"), `import { failureReporter } from ${JSON.stringify(SOURCE)};\nexport default { test: { include: ["*.test.mjs"], maxWorkers: 1, reporters: ["dot", failureReporter()] } };\n`);
    const vitest = join(PACKAGE, "node_modules", "vitest", "vitest.mjs");
    const path = join(folder, "report");
    const red = run([vitest, "run", "--root", folder], path);
    expect(red.status, red.output).toBe(1);
    const read = readFailureReport(path, 1);
    expect(read?.passed).toEqual(["good"]);
    expect(read?.failures.map((f) => [f.name, f.kind])).toEqual([["slow", TIMEOUT_FAILURE]]);
    const none = run([vitest, "run", "--root", folder, "-t", "no such test"], path);
    expect(none.status, none.output).toBe(0);
    const again = readFailureReport(path, 1);
    expect(again?.passed).toEqual([]);
    expect(ranEach(["slow"], again?.passed)).toBe(false);
  });
});
