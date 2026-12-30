// The suite and the commands of the bench of the test workers (scripts/bench-workers.ts).
// A generated suite is the same work for each test runner: it uses only the globals `test` and `expect`, and it has no import.
// So the law of Vitest and the law of Jest come from the same files.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { benchOptions } from "../packages/bench/src/bench-options.ts";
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

/** The options of one child of the bench (scripts/bench-workers-child.ts). */
export interface WorkerChild {
  readonly suite: string;
  readonly vitest: string | undefined;
  readonly jest: string | undefined;
  readonly runner: TestRunner;
  readonly pool: string;
  readonly isolate: string;
  readonly generated: boolean;
  /** The count of the workers, or `base`. It comes from rigor-bench, so `childWords` does not give it. */
  readonly case: string;
}

/** This function reads the words of the command of one child. A word that is not an option throws an error, so it agrees with `childWords`. */
export function childOptions(argv: readonly string[]): WorkerChild {
  const read = benchOptions(argv, {
    command: "node scripts/bench-workers-child.ts",
    options: {
      suite: { type: "text", required: true, placeholder: "folder", text: "The folder of the suite." },
      vitest: { type: "text", placeholder: "file", emptyIsDefault: true, text: "The program of Vitest." },
      jest: { type: "text", placeholder: "file", emptyIsDefault: true, text: "The program of Jest." },
      runner: { type: "text", choices: ["vitest", "jest"], required: true, text: "The test runner." },
      pool: { type: "text", required: true, text: "The pool of Vitest." },
      isolate: { type: "text", choices: ["true", "false"], required: true, text: "The isolation of each test file." },
      generated: { type: "flag", text: "The suite is a generated one, so its files use the globals of the runner." },
      case: { type: "text", required: true, text: "The count of the workers, or base for the default of Vitest." },
    },
  });
  if (read.tag === "err") throw read.error;
  return read.value.values;
}

/** This function gives the words of the command of each child, without its case. `childOptions` reads them. */
export function childWords(child: Omit<WorkerChild, "case">): string[] {
  const { suite, vitest = "", jest = "", runner, pool, isolate, generated } = child;
  return ["--suite", suite, "--vitest", vitest, "--jest", jest, "--runner", runner, "--pool", pool, "--isolate", isolate, ...(generated ? ["--generated"] : [])];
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
