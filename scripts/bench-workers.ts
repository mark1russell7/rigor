// The bench of the test workers in one job: how does the time of a test run fall with the count of its workers, and how much
// memory does each worker need? Each run is a fresh process, the order of the arms turns each round, and one count has an A/A pair.
// The script writes the raw records and the best law as JSON. The workflow bench-workers.yml starts it: timed runs go to CI only.
//
//   node scripts/bench-workers.ts --suite packages/statistics --pool forks --isolate true --rounds 5 --out bench-workers.json
//   node scripts/bench-workers.ts --suite generated:24 --runner jest --jest <folder>/node_modules/jest/bin/jest.js
//
// A suite `generated:<n>` has n files of the same work for each runner (scripts/worker-suite.ts). Jest needs it, because no package here
// uses Jest. An arm that is not the default of Vitest also runs that default in the same job (the field `base`). Thus the two times come from one
// computer, and their ratio has no difference between two runners in it.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { benchEnv, freshArms } from "../packages/bench/src/fresh.ts";
import { bootstrapMedianRatio } from "../packages/statistics/src/bootstrap.ts";
import { median } from "../packages/statistics/src/describe.ts";
import { type WorkerRun, fitWorkers } from "./worker-law.ts";
import { hasDefaultPool, vitestDefault, writeSuite } from "./worker-suite.ts";

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1]! : fallback;
};
const suite = arg("--suite", "packages/statistics");
const runner = arg("--runner", "vitest");
const jest = arg("--jest", "");
const pool = arg("--pool", "forks");
const isolate = arg("--isolate", "true");
const rounds = Number(arg("--rounds", "5"));
const out = arg("--out", "bench-workers.json");
if (!Number.isInteger(rounds) || rounds < 2) throw new Error(`--rounds is an integer of 2 or more, not ${rounds}.`);
if (runner !== "vitest" && runner !== "jest") throw new Error(`--runner is vitest or jest, not ${runner}.`);
if (runner === "jest" && jest === "") throw new Error("Give --jest with the program of Jest.");
const files = /^generated:([1-9]\d*)$/.exec(suite)?.[1];
if (runner === "jest" && files === undefined) throw new Error("Jest starts a generated suite only: give --suite generated:<n>.");
const cpus = availableParallelism();
const base = hasDefaultPool({ runner, pool, isolate }) ? null : vitestDefault(cpus);
const folder = files === undefined ? suite : mkdtempSync(join(tmpdir(), "worker-suite-"));
if (files !== undefined) writeSuite(folder, Number(files));
const vitest = join(files === undefined ? suite : "packages/statistics", "node_modules/vitest/vitest.mjs");
// 1, 2 and 4 workers and the CPUs of the runner. The counts 3 and 8 let the fit hold out a count and see too many workers.
const counts = [...new Set([1, 2, 3, 4, 8, cpus])].sort((a, b) => a - b);

const run = await freshArms({
  arms: [...counts.map((n) => ({ id: `w${n}`, case: String(n) })), { id: "w2-aa", case: "2" }, ...(base === null ? [] : [{ id: "base", case: "base" }])],
  aa: ["w2", "w2-aa"],
  command: [process.execPath, "scripts/bench-workers-child.ts", "--suite", folder, "--vitest", vitest, "--jest", jest, "--runner", runner, "--pool", pool, "--isolate", isolate, ...(files === undefined ? [] : ["--generated"])],
  rounds,
  warmUp: 1,
  timeoutMs: 15 * 60_000,
  onProcess: (p) => console.error(`${p.arm} ${(p.ms / 1000).toFixed(1)} s`),
});

if (files !== undefined) rmSync(folder, { recursive: true, force: true });

const times = (arm: string): number[] => run.processes.filter((p) => p.arm === arm).map((p) => p.ms);
const runs = run.processes.filter((p) => p.arm !== "base").map((p): WorkerRun => ({ workers: p.arm === "w2-aa" ? 2 : Number(p.arm.slice(1)), ms: p.ms, peakBytes: (p.fields?.extra?.["peakTree"] as number | undefined) ?? null }));
const fit = fitWorkers(runs, cpus);
const noise = bootstrapMedianRatio(times("w2-aa"), times("w2"), { seed: 2 });
const gb = (bytes: number): string => (bytes / 1024 ** 3).toFixed(2);

console.log(
  [
    `computer: ${JSON.stringify(benchEnv())}`,
    `runner ${runner}, suite ${suite}, pool ${pool}, isolate ${isolate}, ${cpus} CPUs, rounds ${run.rounds}, balanced ${run.balanced}`,
    ...counts.map((n) => `${n} workers: speedup ${fit.speedup[n]!.value.toFixed(2)} (${fit.speedup[n]!.low.toFixed(2)} to ${fit.speedup[n]!.high.toFixed(2)})`),
    `A/A of 2 workers: ${noise.estimate.toFixed(3)} (${noise.low.toFixed(3)} to ${noise.high.toFixed(3)})`,
    ...(base === null ? [] : [`default of Vitest, ${base.workers} workers: median ${(median(times("base")) / 1000).toFixed(2)} s`]),
    `law ${fit.law}: ${Object.entries(fit.terms).map(([id, t]) => `${id} ${(t.value / 1000).toFixed(2)} s (${(t.low / 1000).toFixed(2)} to ${(t.high / 1000).toFixed(2)})`).join(", ")}`,
    fit.memory === null ? "memory: no read" : `memory: ${gb(fit.memory.base)} GB and ${gb(fit.memory.perWorker)} GB for each worker`,
  ].join("\n"),
);
writeFileSync(out, `${JSON.stringify({ env: benchEnv(), runner, suite, pool, isolate, cpus, rounds: run.rounds, runs, ...(base === null ? {} : { base: { workers: base.workers, runs: times("base") } }), noise, fit, processes: run.processes }, null, 2)}\n`);
