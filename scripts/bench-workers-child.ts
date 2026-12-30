// One child of the bench of the test workers. It starts the test runner one time on one suite with a count of workers, and
// prints one JSON line for rigor-bench: the wall time, the count of the tests as the hash, and the memory peak of the process tree.
//
//   node scripts/bench-workers-child.ts --suite packages/statistics --vitest <vitest.mjs> --runner vitest --pool forks --isolate true --case 4
//
// The case `base` starts the default of Vitest on the same suite. A run of Jest gives --jest <jest.js> too.
// The runner scripts/bench-workers.ts starts it in a fresh process for each arm and round. A failed test is an error of the child.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { statusMemory } from "../packages/bench/src/fresh.ts";
import { type WorkerArm, childOptions, runnerArgv, vitestDefault } from "./worker-suite.ts";

const values = childOptions(process.argv.slice(2));
const suite = resolve(values.suite);
const temp = mkdtempSync(join(tmpdir(), "bench-workers-"));
const out = join(temp, "report.json");
const base = values.case === "base";
const arm: WorkerArm = base
  ? vitestDefault(availableParallelism())
  : { runner: values.runner, pool: values.pool, isolate: values.isolate, workers: Number(values.case) };
const program = base || arm.runner === "vitest" ? values.vitest : values.jest;
if (program === undefined) throw new Error(`Give the program of the runner ${arm.runner}.`);
const module = resolve(program);

/** The private memory of the process `root` and of each process under it, in bytes. It is null on a system with no `/proc`. */
function treeMemory(root: number): number | null {
  const parents = new Map<number, number>();
  const memory = new Map<number, number>();
  try {
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      try {
        const text = readFileSync(`/proc/${name}/status`, "utf8");
        const read = statusMemory(text);
        parents.set(Number(name), Number(/^PPid:\s+(\d+)/m.exec(text)?.[1] ?? 0));
        memory.set(Number(name), read?.anon ?? 0);
      } catch {
        // The process ended between the two reads.
      }
    }
  } catch {
    return null;
  }
  const under = (pid: number): boolean => pid === root || (parents.has(pid) && parents.get(pid)! > 1 && under(parents.get(pid)!));
  return [...memory].reduce((sum, [pid, bytes]) => sum + (under(pid) ? bytes : 0), 0);
}

const start = performance.now();
const child = spawn(
  process.execPath,
  runnerArgv(arm, module, out, values.generated),
  { cwd: suite, stdio: ["ignore", "ignore", "inherit"] },
);
let peak: number | null = null;
const watch = setInterval(() => {
  const now = child.pid === undefined ? null : treeMemory(child.pid);
  if (now !== null) peak = Math.max(peak ?? 0, now);
}, 250);
const code = await new Promise<number | null>((done, fail) => child.once("error", fail).once("exit", done));
const ms = performance.now() - start;
clearInterval(watch);
if (code !== 0) throw new Error(`${arm.runner} ended with the code ${code}.`);

interface Report {
  readonly numTotalTests: number;
  readonly testResults: readonly { readonly startTime: number; readonly endTime: number }[];
}
const report = JSON.parse(readFileSync(out, "utf8")) as Report;
rmSync(temp, { recursive: true, force: true });
const files = report.testResults.map((r) => r.endTime - r.startTime);
console.log(JSON.stringify({ ms, hash: `${files.length} files, ${report.numTotalTests} tests`, files: files.length, workMs: files.reduce((a, b) => a + b, 0), longestMs: Math.max(...files), ...(peak === null ? {} : { peakTree: peak }) }));
