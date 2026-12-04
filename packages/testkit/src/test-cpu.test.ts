import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { TestCase, Vitest } from "vitest/node";
import { cpuReport, cpuVerdicts, DEFAULT_CPU_FACTOR, TEST_CPU_META_KEY, TestCpuReporter, type TestCpuRecord, type TestCpuVerdict } from "./test-cpu.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

const record = (test: string, cpuMs: number, timeoutMs: number): TestCpuRecord => ({ file: "src/a.test.ts", test, cpuMs, wallMs: cpuMs + 1, timeoutMs });

/** This function runs `body` with `process.exitCode` cleared, and gives the code that `body` set. Then it puts back the old code. */
async function exitCodeOf(body: () => Promise<void> | void): Promise<typeof process.exitCode> {
  const before = process.exitCode;
  process.exitCode = undefined;
  try {
    await body();
    return process.exitCode;
  } finally {
    process.exitCode = before;
  }
}

describe("the verdicts on the CPU time of each test", () => {
  it("gives the need, the share of the timeout and the verdict of each test, in the order of the records", () => {
    const verdicts = cpuVerdicts([record("over", 1000, 5000), record("under", 100, 5000), record("at", 500, 5500)], 11);
    expect(verdicts.map((v) => [v.test, v.needMs, v.share, v.over, v.factor])).toEqual([
      ["over", 11_000, 2.2, true, 11],
      ["under", 1100, 0.22, false, 11],
      ["at", 5500, 1, false, 11],
    ]);
    expect(verdicts[0]).toMatchObject(record("over", 1000, 5000));
  });

  it("gives a test with no timeout a share of 0, and never puts it over", () => {
    const verdicts = cpuVerdicts([record("zero", 1e6, 0), record("infinite", 1e6, Number.POSITIVE_INFINITY)], DEFAULT_CPU_FACTOR);
    expect(verdicts.map((v) => [v.share, v.over])).toEqual([
      [0, false],
      [0, false],
    ]);
  });

  it("refuses a factor that is not a finite number above 0", () => {
    for (const factor of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => cpuVerdicts([], factor)).toThrow(RangeError);
    expect(() => new TestCpuReporter({ factor: 0 })).toThrow(RangeError);
  });

  it("reports the largest shares first, then each test over its timeout", () => {
    const verdicts = cpuVerdicts([record("small", 10, 5000), record("big", 1000, 5000), record("none", 50, 0), record("middle", 300, 5000)], 11);
    const lines = cpuReport(verdicts, { top: 2 });
    expect(lines).toEqual([
      "test-cpu: CPU records: 4. The need of a test is its CPU time times 11.",
      "test-cpu: the largest shares of the timeout:",
      "test-cpu  220%  CPU 1000 ms, need 11000 ms of 5000 ms, wall 1001 ms  src/a.test.ts > big",
      "test-cpu   66%  CPU 300 ms, need 3300 ms of 5000 ms, wall 301 ms  src/a.test.ts > middle",
      "test-cpu: tests over the timeout: 1",
      "test-cpu  220%  CPU 1000 ms, need 11000 ms of 5000 ms, wall 1001 ms  src/a.test.ts > big",
    ]);
    expect(cpuReport(verdicts).filter((line) => line.endsWith("> none"))).toEqual(["test-cpu    0%  CPU 50 ms, need 550 ms of no timeout, wall 51 ms  src/a.test.ts > none"]);
  });

  it("tells how to get CPU records when it has none", () => {
    expect(cpuReport([])).toEqual(["test-cpu: no test has a CPU record. List `@mark1russell7/rigor-testkit/test-cpu/setup` in setupFiles."]);
  });
});

describe("the reporter", () => {
  const fakeCase = (name: string, meta: object, timeout: number | undefined): TestCase =>
    ({
      meta: () => meta,
      fullName: name,
      module: { moduleId: join(root, "src", "a.test.ts") },
      options: { timeout },
      diagnostic: () => ({ duration: 20 }),
    }) as unknown as TestCase;

  async function report(fail: boolean): Promise<{ code: typeof process.exitCode; lines: string[] }> {
    const lines: string[] = [];
    const reporter = new TestCpuReporter({ fail });
    reporter.onInit({ config: { root, testTimeout: 3000 }, logger: { log: (line: string) => lines.push(line) } } as unknown as Vitest);
    const code = await exitCodeOf(() => {
      reporter.onTestRunStart();
      reporter.onTestCaseResult(fakeCase("over", { [TEST_CPU_META_KEY]: { cpuMs: 1000 } }, 5000));
      reporter.onTestCaseResult(fakeCase("default timeout", { [TEST_CPU_META_KEY]: { cpuMs: 300 } }, undefined));
      reporter.onTestCaseResult(fakeCase("no record", {}, 5000));
      reporter.onTestRunEnd();
    });
    return { code, lines };
  }

  it("only reports by default, and gives a test with no timeout of its own the testTimeout of the config", async () => {
    const { code, lines } = await report(false);
    expect(code).toBeUndefined();
    expect(lines[0]).toBe("test-cpu: CPU records: 2. The need of a test is its CPU time times 11.");
    expect(lines).toContain("test-cpu  110%  CPU 300 ms, need 3300 ms of 3000 ms, wall 20 ms  src/a.test.ts > default timeout");
    expect(lines).toContain("test-cpu: tests over the timeout: 2");
  });

  it("sets the exit code to 1 with the option fail when a test is over its timeout", async () => {
    const { code, lines } = await report(true);
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe("test-cpu: the run fails. Tests over the timeout on a slow computer: 2.");
  });
});

describe("a real run of vitest", () => {
  it("records little CPU time for a test that waits on a timer, and most of it for a test that uses the CPU", async () => {
    const { createVitest } = await import("vitest/node");
    const folder = mkdtempSync(join(tmpdir(), "rigor-test-cpu-"));
    const out = join(folder, "cpu.jsonl");
    const output: string[] = [];
    const stream = new Writable({
      write(chunk: unknown, _encoding, done) {
        output.push(String(chunk));
        done();
      },
    });
    let setupFiles: readonly string[] = [];
    try {
      const code = await exitCodeOf(async () => {
        const vitest = await createVitest(
          "test",
          {
            root,
            config: false,
            include: ["src/test-cpu.fixture.ts"],
            // The package path of the setup file. Vitest resolves it, here to the source of this package.
            setupFiles: ["@mark1russell7/rigor-testkit/test-cpu/setup"],
            reporters: [new TestCpuReporter({ fail: true, out })],
            pool: "threads",
            maxWorkers: 1,
            testTimeout: 4000,
            watch: false,
            cache: false,
          },
          {},
          { stdout: stream, stderr: stream },
        );
        try {
          setupFiles = vitest.config.setupFiles;
          await vitest.start();
        } finally {
          await vitest.close();
        }
      });
      expect(setupFiles.map((file) => file.replaceAll("\\", "/"))).toEqual([`${root.replaceAll("\\", "/")}src/test-cpu-setup.ts`]);
      const verdicts = readFileSync(out, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as TestCpuVerdict);
      // The concurrent test of the fixture gets no CPU record.
      expect(verdicts.map((v) => v.test).sort()).toEqual(["uses the CPU", "waits on a timer"]);
      const cpu = verdicts.find((v) => v.test === "uses the CPU");
      const timer = verdicts.find((v) => v.test === "waits on a timer");
      expect(cpu).toMatchObject({ file: "src/test-cpu.fixture.ts", timeoutMs: 1000, over: true });
      expect(timer).toMatchObject({ timeoutMs: 4000, over: false });
      if (cpu === undefined || timer === undefined) return;
      expect(cpu.cpuMs).toBeGreaterThanOrEqual(100);
      expect(timer.wallMs).toBeGreaterThanOrEqual(100);
      expect(timer.cpuMs).toBeLessThan(cpu.cpuMs / 3);
      expect(timer.cpuMs).toBeLessThan(timer.wallMs / 2);
      // The fixture passes, so only the reporter sets the exit code.
      expect(code).toBe(1);
      expect(output.join("")).toContain("test-cpu: the run fails. Tests over the timeout on a slow computer: 1.");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
