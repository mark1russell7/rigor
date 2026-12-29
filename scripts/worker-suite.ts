// The suite and the commands of the bench of the test workers (scripts/bench-workers.ts).
// A generated suite is the same work for each test runner: it uses only the globals `test` and `expect`, and it has no import.
// So the law of Vitest and the law of Jest come from the same files.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { random } from "../packages/generators/src/random.ts";

/** The test runners that the bench can start. */
export type TestRunner = "vitest" | "jest";

/** One arm of the bench: the runner, its pool, the isolation of its files and the count of its workers. */
export interface WorkerArm {
  readonly runner: TestRunner;
  readonly pool: string;
  readonly isolate: string;
  readonly workers: number;
}

/** The default of Vitest in a single run: processes, isolated files and one worker less than the CPUs. */
export const vitestDefault = (cpus: number): WorkerArm => ({ runner: "vitest", pool: "forks", isolate: "true", workers: Math.max(1, cpus - 1) });

/** This function tells if an arm has the pool and the isolation of the default of Vitest. */
export const hasDefaultPool = (arm: Pick<WorkerArm, "runner" | "pool" | "isolate">): boolean => arm.runner === "vitest" && arm.pool === "forks" && arm.isolate === "true";

/** The steps of the work of each test file. The sizes are not equal, as in a real suite, and the largest file is far below a worker's share. */
export function fileSteps(files: number, seed = "worker-suite"): number[] {
  const r = random(seed);
  return Array.from({ length: files }, () => r.int(40, 200) * 10_000_000);
}

/** This function writes a suite of `files` test files into `folder`. The work is a count of steps, not a time, so each computer does the same. */
export function writeSuite(folder: string, files: number): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), `${JSON.stringify({ name: "worker-suite", private: true })}\n`);
  writeFileSync(join(folder, "jest.config.json"), `${JSON.stringify({ testEnvironment: "node", transform: {} })}\n`);
  fileSteps(files).forEach((steps, i) => {
    const text = [
      `test("work ${i}", () => {`,
      // A local name: Jest and the vm pools of Vitest run the file in a vm context, where each lookup of a global is slow.
      "  const imul = Math.imul;",
      "  let x = 1;",
      `  for (let i = 0; i < ${steps}; i++) x = imul(x ^ i, 16777619) >>> 0;`,
      "  expect(Number.isInteger(x)).toBe(true);",
      "}, 120000);",
      "",
    ].join("\n");
    writeFileSync(join(folder, `work-${i}.test.js`), text);
  });
}

/** This function gives the words of the Node.js command of one arm. `module` is the program of the runner, and `out` is its JSON report. */
export function runnerArgv(arm: WorkerArm, module: string, out: string, generated: boolean): string[] {
  if (arm.runner === "jest") {
    if (arm.pool !== "forks" || arm.isolate !== "true") throw new RangeError("Jest starts processes with isolated files: give the pool forks and the isolation true.");
    return [module, "--config=jest.config.json", "--json", `--outputFile=${out}`, "--ci", `--maxWorkers=${arm.workers}`];
  }
  return [module, "run", "--reporter=json", `--outputFile=${out}`, `--pool=${arm.pool}`, `--isolate=${arm.isolate}`, `--maxWorkers=${arm.workers}`, ...(generated ? ["--globals"] : [])];
}
