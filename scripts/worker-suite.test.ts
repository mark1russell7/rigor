import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import { childOptions, childWords, fileSteps, hasDefaultPool, runnerArgv, vitestDefault, writeSuite } from "./worker-suite.ts";

test("the default of Vitest is processes, isolated files and one worker less than the CPUs", () => {
  assert.deepEqual(vitestDefault(4), { runner: "vitest", pool: "forks", isolate: "true", workers: 3 });
  assert.equal(vitestDefault(1).workers, 1);
  assert.equal(hasDefaultPool(vitestDefault(8)), true);
  assert.equal(hasDefaultPool({ ...vitestDefault(8), pool: "threads" }), false);
  assert.equal(hasDefaultPool({ ...vitestDefault(8), runner: "jest" }), false);
});

test("no file of the generated suite is as large as the share of one of 8 workers", () => {
  const steps = fileSteps(24);
  assert.deepEqual(steps, fileSteps(24));
  assert.ok(new Set(steps).size > 12);
  assert.ok(Math.max(...steps) < steps.reduce((a, b) => a + b, 0) / 8);
});

test("a child reads each word that the bench gives it", () => {
  const child = { suite: "suite", vitest: "vitest.mjs", jest: "jest.js", runner: "jest", pool: "forks", isolate: "true", generated: true } as const;
  const read = (given: Parameters<typeof childWords>[0]): object => childOptions([...childWords(given), "--case", "2"]);
  assert.deepEqual(read(child), { ...child, case: "2" });
  // A run of Vitest has no program of Jest.
  assert.deepEqual(read({ ...child, runner: "vitest", jest: "", generated: false }), { ...child, runner: "vitest", jest: undefined, generated: false, case: "2" });
});

test("the two runners get the same count of workers and the same report file", () => {
  const vitest = runnerArgv(vitestDefault(4), "vitest.mjs", "report.json", true);
  assert.deepEqual(vitest, ["vitest.mjs", "run", "--reporter=json", "--outputFile=report.json", "--pool=forks", "--isolate=true", "--maxWorkers=3", "--globals"]);
  assert.ok(!runnerArgv(vitestDefault(4), "vitest.mjs", "report.json", false).includes("--globals"));
  const jest = runnerArgv({ ...vitestDefault(4), runner: "jest" }, "jest.js", "report.json", true);
  assert.deepEqual(jest, ["jest.js", "--config=jest.config.json", "--json", "--outputFile=report.json", "--ci", "--maxWorkers=3"]);
  assert.throws(() => runnerArgv({ ...vitestDefault(4), runner: "jest", pool: "threads" }, "jest.js", "report.json", true), /Jest starts processes/);
});

test("Vitest passes the generated suite with no import and no install", () => {
  const folder = mkdtempSync(join(tmpdir(), "worker-suite-"));
  try {
    writeSuite(folder, 2);
    assert.equal(readdirSync(folder).filter((name) => name.endsWith(".test.js")).length, 2);
    const out = join(folder, "report.json");
    const module = resolve("packages/statistics/node_modules/vitest/vitest.mjs");
    const run = spawnSync(process.execPath, runnerArgv({ ...vitestDefault(4), workers: 1 }, module, out, true), { cwd: folder, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal((JSON.parse(readFileSync(out, "utf8")) as { numPassedTests: number }).numPassedTests, 2);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a file of the generated suite looks up no global in its loop, so a vm context runs the same work", () => {
  const folder = mkdtempSync(join(tmpdir(), "worker-suite-"));
  try {
    writeSuite(folder, 1);
    // Jest and the vm pools of Vitest run a test file in a vm context. A lookup of a global there costs about 80 times a local name.
    const text = readFileSync(join(folder, "work-0.test.js"), "utf8").replace(/i < \d+;/, "i < 1000;");
    let lookups = 0;
    const math = { get imul() { lookups++; return Math.imul; } };
    const expect = (): { toBe: () => void } => ({ toBe: () => undefined });
    runInContext(text, createContext({ Math: math, Number, expect, test: (_: string, work: () => void) => work() }));
    assert.equal(lookups, 1);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
