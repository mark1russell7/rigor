/**
 * The A/A noise of two places that run the same bench, for example one quiet computer and the shared runners of a CI service.
 * The answer tells if a gate gets a narrower band in the new place.
 *
 * - A job is the unit. Two rounds of one job share the computer and its load, so they do not count as two samples of a place.
 * - The noise of a job is the median of the A/A spreads of its cases. It uses only the cases that each job of the two places has.
 *   Thus a set of quiet cases in one place does not change the answer.
 * - The verdict needs the interval of the ratio, not only the ratio. Too few jobs, or an interval that holds 1, gives `no read`.
 */
import { type Interval, bootstrapMedianRatio, median } from "@mark1russell7/rigor-statistics";
import type { JobAaStats } from "./run-limit.ts";

/** The options of `placeNoise`. */
export interface PlaceNoiseOptions {
  /** The fewest jobs of each place that give an answer. The default is 5. */
  readonly minimum?: number;
  /** The level of the interval. The default is 0.95. */
  readonly level?: number;
  /** The seed of the bootstrap. The default is a fixed text, so the same jobs always give the same answer. */
  readonly seed?: number | string;
}

/**
 * The answer. `narrower`: the noise of the candidate place is less than the noise of the base place. `wider`: it is more.
 * `no read`: the jobs do not tell.
 */
export type PlaceNoiseOutcome = "narrower" | "wider" | "no read";

/** The noise of one job, on a log scale. */
export interface JobNoise {
  readonly job: string;
  readonly noise: number;
}

/** The comparison of the noise of two places. */
export interface PlaceNoise {
  readonly outcome: PlaceNoiseOutcome;
  /** The reason of a `no read`, or `null`. */
  readonly reason: "too few jobs" | "no noise in the base" | "the interval holds 1" | null;
  /** The median noise of the candidate over the median noise of the base, with its interval. It is `null` when there is no such ratio. */
  readonly ratio: Interval | null;
  /** The cases that each job of the two places has. Only these cases count. */
  readonly cases: readonly string[];
  readonly candidate: readonly JobNoise[];
  readonly base: readonly JobNoise[];
}

/** This function gives the cases that each job has, in the order of the first job. */
function commonCases(jobs: readonly JobAaStats[]): string[] {
  const names = jobs.map((job) => new Set(job.cases.map((one) => one.case)));
  return [...(names[0] ?? [])].filter((name) => names.every((set) => set.has(name)));
}

function checkJobs(jobs: readonly JobAaStats[]): void {
  const seen = new Set<string>();
  for (const { job, cases } of jobs) {
    if (seen.has(job)) throw new RangeError(`placeNoise: the job ${job} is two times in the input.`);
    seen.add(job);
    for (const one of cases) {
      if (!(Number.isFinite(one.spread) && one.spread >= 0)) throw new RangeError(`placeNoise: the spread of the case ${one.case} in the job ${job} is not a finite number of 0 or more.`);
    }
  }
}

/**
 * This function compares the A/A noise of a candidate place with the noise of a base place. The input is the A/A statistics of
 * each job (`aaStats`). The jobs of the two places measure the same code, and each job has its own id.
 *
 * @throws RangeError when a job is two times in the input, or when a spread is not a finite number of 0 or more. It also throws when
 * the jobs have no common case, or when an option is out of its range.
 */
export function placeNoise(candidate: readonly JobAaStats[], base: readonly JobAaStats[], options: PlaceNoiseOptions = {}): PlaceNoise {
  const minimum = options.minimum ?? 5;
  if (!(Number.isSafeInteger(minimum) && minimum >= 2)) throw new RangeError(`placeNoise: the minimum is a whole number of 2 or more, not ${minimum}.`);
  const all = [...candidate, ...base];
  checkJobs(all);
  const cases = commonCases(all);
  if (all.length > 0 && cases.length === 0) throw new RangeError("placeNoise: no case is in each job of the two places.");
  const counted = new Set(cases);
  const noiseOf = ({ job, cases: stats }: JobAaStats): JobNoise => ({ job, noise: median(stats.filter((one) => counted.has(one.case)).map((one) => one.spread)) });
  const facts = { cases, candidate: candidate.map(noiseOf), base: base.map(noiseOf) };
  if (Math.min(candidate.length, base.length) < minimum) return { outcome: "no read", reason: "too few jobs", ratio: null, ...facts };
  const values = (jobs: readonly JobNoise[]): number[] => jobs.map((one) => one.noise);
  // A base with a job of no noise can give a sample with the median 0, and then the ratio of that sample is not a number.
  if (Math.min(...values(facts.base)) === 0) return { outcome: "no read", reason: "no noise in the base", ratio: null, ...facts };
  const ratio = bootstrapMedianRatio(values(facts.candidate), values(facts.base), {
    seed: options.seed ?? "rigor-bench place noise",
    ...(options.level === undefined ? {} : { level: options.level }),
  });
  if (ratio.high < 1) return { outcome: "narrower", reason: null, ratio, ...facts };
  if (ratio.low > 1) return { outcome: "wider", reason: null, ratio, ...facts };
  return { outcome: "no read", reason: "the interval holds 1", ratio, ...facts };
}
