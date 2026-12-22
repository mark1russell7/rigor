// The laws of the time of a test run over the count of its workers, for the bench of the workers (scripts/bench-workers.ts).
// The fits come from rigor-statistics. This file holds only the laws as models, and the memory that a count of workers needs.

import { bootstrapMedianRatio } from "../packages/statistics/src/bootstrap.ts";
import { leastSquares } from "../packages/statistics/src/regression.ts";
import { type SeparableModel, bootstrapSeparable, rankSeparable } from "../packages/statistics/src/separable.ts";

/** One timed run: the count of the workers, the time and the memory peak of the process tree. */
export interface WorkerRun {
  readonly workers: number;
  readonly ms: number;
  readonly peakBytes: number | null;
}

/** The workers that a computer can run at once: not more than its CPUs. */
const active = (workers: number, cpus: number): number => Math.min(workers, cpus);

/**
 * The laws of the time over the workers `w` on a computer with `cpus` CPUs:
 * - `flat`: the time does not change.
 * - `amdahl`: a serial part, and a part that the active workers share.
 * - `contention`: the law `amdahl`, and a cost for each worker, for example its start and its share of the memory bandwidth.
 */
export const workerLaws = (cpus: number): Readonly<Record<string, SeparableModel<number>>> => ({
  flat: { terms: ["time"], shapes: [], design: (_, xs) => xs.map(() => [1]) },
  amdahl: { terms: ["serial", "shared"], shapes: [], design: (_, xs) => xs.map((w) => [1, 1 / active(w, cpus)]) },
  contention: { terms: ["serial", "shared", "perWorker"], shapes: [], design: (_, xs) => xs.map((w) => [1, 1 / active(w, cpus), w]) },
});

/** The law of one arm of the bench, with its intervals. */
export interface WorkerFit {
  readonly law: string;
  /** Each coefficient in milliseconds, with its bootstrap interval. */
  readonly terms: Readonly<Record<string, { readonly value: number; readonly low: number; readonly high: number }>>;
  /** The held-out error of each law in milliseconds. The fit holds out one count of workers each time. */
  readonly errors: Readonly<Record<string, number>>;
  /** The median time of the smallest count of workers over the median time of each count of workers, with its interval. */
  readonly speedup: Readonly<Record<string, { readonly value: number; readonly low: number; readonly high: number }>>;
  /** The memory of the main process, and the memory of each worker, in bytes. It is null with no read of the memory. */
  readonly memory: { readonly base: number; readonly perWorker: number } | null;
}

/** This function fits the laws to the runs, and it gives the law with the smallest held-out error. */
export function fitWorkers(runs: readonly WorkerRun[], cpus: number, seed = 1): WorkerFit {
  const xs = runs.map((r) => r.workers);
  const ms = runs.map((r) => r.ms);
  const laws = workerLaws(cpus);
  const ranked = rankSeparable(laws, xs, ms, { groups: xs });
  const best = ranked.find((r) => r.fit !== null);
  if (best === undefined) throw new RangeError("fitWorkers: no law fits the runs.");
  const model = laws[best.id]!;
  const spread = bootstrapSeparable(model, xs, ms, { seed });
  const terms = Object.fromEntries(model.terms.map((id, i) => [id, { value: best.fit!.coefficients[i]!, low: spread?.intervals[i]?.low ?? Number.NaN, high: spread?.intervals[i]?.high ?? Number.NaN }]));
  const of = (w: number): number[] => runs.filter((r) => r.workers === w).map((r) => r.ms);
  const one = of(Math.min(...xs));
  const speedup = Object.fromEntries(
    [...new Set(xs)].sort((a, b) => a - b).map((w) => {
      const ratio = bootstrapMedianRatio(one, of(w), { seed });
      return [String(w), { value: ratio.estimate, low: ratio.low, high: ratio.high }];
    }),
  );
  const read = runs.filter((r): r is WorkerRun & { peakBytes: number } => r.peakBytes !== null);
  const line = new Set(read.map((r) => r.workers)).size < 2 ? null : leastSquares(read.map((r) => [r.workers]), read.map((r) => r.peakBytes));
  return {
    law: best.id,
    terms,
    errors: Object.fromEntries(ranked.map((r) => [r.id, r.error.rmse])),
    speedup,
    memory: line === null ? null : { base: line.coefficients[0]!, perWorker: line.coefficients[1]! },
  };
}
