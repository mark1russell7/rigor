import assert from "node:assert/strict";
import { test } from "node:test";
import { random } from "../packages/generators/src/random.ts";
import { type WorkerRun, fitWorkers } from "./worker-law.ts";

const GB = 1024 ** 3;

/** Five runs of each count of workers from a law, with a noise of 1 %. */
function runs(cpus: number, law: (active: number, workers: number) => number, counts = [1, 2, 3, 4, 8]): WorkerRun[] {
  const r = random("worker-law");
  return counts.flatMap((workers) =>
    Array.from({ length: 5 }, () => ({ workers, ms: law(Math.min(workers, cpus), workers) * (1 + (r.int(0, 2000) - 1000) / 100_000), peakBytes: 0.2 * GB + workers * 0.3 * GB })),
  );
}

test("the fit gives the serial part and the shared part of the law that made the runs", () => {
  const fit = fitWorkers(runs(4, (active) => 2_000 + 20_000 / active), 4);
  assert.notEqual(fit.law, "flat");
  assert.ok(Math.abs(fit.terms["shared"]!.value - 20_000) < 1_500, `shared ${fit.terms["shared"]!.value}`);
  assert.ok(fit.errors["amdahl"]! < fit.errors["flat"]!);
  assert.ok(Math.abs(fit.speedup["4"]!.value - 22 / 7) < 0.1);
});

test("a cost of each worker makes the contention law win", () => {
  const fit = fitWorkers(runs(4, (active, w) => 2_000 + 20_000 / active + 1_500 * w), 4);
  assert.equal(fit.law, "contention");
  assert.ok(Math.abs(fit.terms["perWorker"]!.value - 1_500) < 300, `perWorker ${fit.terms["perWorker"]!.value}`);
});

test("a computer with one CPU gives no Amdahl law", () => {
  const fit = fitWorkers(runs(1, () => 9_000), 1);
  assert.equal(fit.law, "flat");
  assert.ok(Math.abs(fit.speedup["8"]!.value - 1) < 0.05);
});

test("the memory of a run is a base and a part for each worker", () => {
  const fit = fitWorkers(runs(4, (active) => 10_000 / active), 4);
  assert.ok(Math.abs(fit.memory!.perWorker / GB - 0.3) < 1e-6);
  assert.ok(Math.abs(fit.memory!.base / GB - 0.2) < 1e-6);
  const none = runs(4, (active) => 10_000 / active).map((r) => ({ ...r, peakBytes: null }));
  assert.equal(fitWorkers(none, 4).memory, null);
});
