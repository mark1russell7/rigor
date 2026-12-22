/**
 * The two bias tests of the A/A arm. An A/A pair runs the same code in its two arms, so its true ratio is 1. A ratio that
 * stays off 1 is a fault of the harness, for example an effect of the order or of the arm slots.
 * - `aaBias` tests the pooled A/A cases of many runs. It finds a small shift that one run cannot show.
 * - `caseBias` tests each case over many jobs. It finds one case that is off 1 while the other cases are quiet.
 */
import { binomialTest, median, medianInterval, sd } from "@mark1russell7/rigor-statistics";
import type { JobRecords } from "./merge.ts";
import { type PairedTime, caseRatios } from "./paired.ts";

/** The fewest pooled A/A cases of a bias verdict. At a noise of 0.1 in 5 rounds, the median of 400 cases has an sd near 0.005. */
export const BIAS_POOL_CASES = 400;

/** The options of the bias test of the pooled A/A cases. */
export interface AaBiasOptions {
  /** The A/A records of earlier runs. Give each run its own case names, for example with the run id as a prefix. */
  readonly records: readonly PairedTime[];
  /** The share of the verdict margin that a bias must pass. The default is 0.5. */
  readonly biasShare?: number;
  /** The level of the interval of the pooled A/A median. The default is 0.95. */
  readonly level?: number;
  /** The fewest pooled cases of a bias verdict. The default is `BIAS_POOL_CASES`. */
  readonly minimum?: number;
}

/** The three outcomes of the bias test. A pool below the minimum has `no bias verdict`. */
export type AaBiasOutcome = "biased" | "not biased" | "no bias verdict";

/** The bias test of the pooled A/A cases, with the facts that it uses. */
export interface AaBias {
  readonly outcome: AaBiasOutcome;
  /** The reason of the outcome, in one sentence. */
  readonly reason: string;
  /** The count of the pooled A/A cases. */
  readonly cases: number;
  readonly minimum: number;
  /** The size of a bias that matters, on a log scale: `biasShare` times the margin. */
  readonly limit: number;
  /** The median of `log(ratio)` over the pooled cases, or undefined for a pool with no cases. */
  readonly shift: number | undefined;
  /** The ends of the order-statistic interval of the shift, or undefined for a pool with no cases. */
  readonly low: number | undefined;
  readonly high: number | undefined;
}

/**
 * This function tests the pooled A/A median for a bias. The interval is `medianInterval`, so it uses no random numbers and
 * no law of the values.
 * - The outcome is `biased` when the interval does not hold 0 and an end of it is past the limit `biasShare * margin`.
 * - Each other pool of `minimum` cases or more is `not biased`. A small shift with its whole interval in the limit is too small to matter.
 * - A pool with fewer cases has `no bias verdict`. Such a pool cannot show a shift of the size of the limit.
 *
 * With no true shift, the interval leaves out 0 at most at its miss rate. Thus the test refuses an honest pool at most at that rate,
 * also at the margin 0.
 *
 * @param margin - The margin of the verdict on a log scale, as `verdictMargin` gives it.
 */
export function aaBias(margin: number, options: AaBiasOptions): AaBias {
  const share = options.biasShare ?? 0.5;
  const minimum = options.minimum ?? BIAS_POOL_CASES;
  if (!(margin >= 0 && Number.isFinite(margin))) throw new RangeError(`aaBias: the margin is a finite number of 0 or more, not ${margin}.`);
  if (!(share >= 0 && Number.isFinite(share))) throw new RangeError(`aaBias: the bias share is a finite number of 0 or more, not ${share}.`);
  if (!Number.isSafeInteger(minimum) || minimum < 1) throw new RangeError(`aaBias: the minimum is a whole number of 1 or more, not ${minimum}.`);
  const logs = caseRatios(options.records).map((c) => Math.log(c.ratio));
  const limit = share * margin;
  const base = { cases: logs.length, minimum, limit };
  if (logs.length === 0) return { ...base, outcome: "no bias verdict", reason: `The pool has no A/A cases, and a bias verdict needs ${minimum} or more.`, shift: undefined, low: undefined, high: undefined };
  const { low, high } = medianInterval(logs, options.level);
  const facts = { ...base, shift: median(logs), low, high };
  if (logs.length < minimum) return { ...facts, outcome: "no bias verdict", reason: `The pool has ${logs.length} A/A cases, and a bias verdict needs ${minimum} or more.` };
  const span = `The interval of the pooled A/A shift is [${round(low)}, ${round(high)}], and the limit is ${round(limit)}.`;
  const past = Math.max(Math.abs(low), Math.abs(high)) > limit;
  if ((low > 0 || high < 0) && past) return { ...facts, outcome: "biased", reason: `${span} The interval does not hold 0, and an end is past the limit.` };
  return { ...facts, outcome: "not biased", reason: `${span} ${past ? "The interval holds 0." : "The interval is in the limit."}` };
}

/** The options of the bias test of each case. */
export interface CaseBiasOptions {
  /** The level of the interval of a case in one job. The default is 0.95, and it needs 6 A/A rounds or more in the job. */
  readonly level?: number;
  /** The shift on a log scale that does not matter. A job counts as off when the whole interval is out of it. The default is 0. */
  readonly band?: number;
  /** The share of the jobs that makes a case biased. A case is biased above it. The default is 0.5: most jobs. */
  readonly share?: number;
  /** The fewest jobs that read a case. The default is 3. A case with fewer jobs has no bias verdict. */
  readonly minimum?: number;
}

/** The bias test of one case over the jobs. */
export interface CaseBias {
  readonly case: string;
  readonly outcome: AaBiasOutcome;
  /** The reason of the outcome, in one sentence. */
  readonly reason: string;
  /** The count of jobs with enough A/A rounds of the case. */
  readonly jobs: number;
  /** The jobs whose interval is wholly above the band. */
  readonly above: readonly string[];
  /** The jobs whose interval is wholly below the band. */
  readonly below: readonly string[];
  /** The median over the jobs of the A/A shift of the case, on a log scale. It is undefined when no job reads the case. */
  readonly shift: number | undefined;
  /** The sd over the jobs of the A/A shift, on a log scale. A large value shows a bias that changes from job to job. */
  readonly between: number | undefined;
  /** The chance of this count of off jobs, or of a larger count, when the case has no bias. */
  readonly p: number;
}

/**
 * This function tests each case for a bias over the A/A records of the jobs. A job is off when the interval of its A/A median
 * is wholly out of the band. A case that is off in most jobs is `biased`.
 *
 * The two sides count together, because a case with a bias that changes sign from job to job also gives false decisions between jobs.
 * The function removes no case. A caller names each biased case in its record.
 */
export function caseBias(jobs: readonly Pick<JobRecords, "job" | "aa">[], options: CaseBiasOptions = {}): CaseBias[] {
  const level = options.level ?? 0.95;
  const band = options.band ?? 0;
  const share = options.share ?? 0.5;
  const minimum = options.minimum ?? 3;
  if (!(band >= 0 && Number.isFinite(band))) throw new RangeError(`caseBias: the band is a finite number of 0 or more, not ${band}.`);
  if (!(share > 0 && share < 1)) throw new RangeError(`caseBias: the share is above 0 and below 1, not ${share}.`);
  if (!Number.isSafeInteger(minimum) || minimum < 2) throw new RangeError(`caseBias: the minimum is a whole number of 2 or more, not ${minimum}.`);
  const reads = new Map<string, { job: string; shift: number; low: number; high: number }[]>();
  for (const { job, aa } of jobs) {
    for (const [name, logs] of logRatios(aa)) {
      const list = reads.get(name) ?? [];
      reads.set(name, list);
      if (list.some((r) => r.job === job)) throw new RangeError(`caseBias: two jobs have the label ${JSON.stringify(job)}.`);
      const interval = medianInterval(logs, level);
      // Below the level, the interval is only the range of the rounds, so the job gives no read.
      if (interval.coverage >= level) list.push({ job, shift: median(logs), low: interval.low, high: interval.high });
    }
  }
  return [...reads].sort(([x], [y]) => (x < y ? -1 : 1)).map(([name, list]): CaseBias => {
    const above = list.filter((r) => r.low > band).map((r) => r.job);
    const below = list.filter((r) => r.high < -band).map((r) => r.job);
    const off = above.length + below.length;
    const shifts = list.map((r) => r.shift);
    const facts = {
      case: name,
      jobs: list.length,
      above,
      below,
      shift: shifts.length === 0 ? undefined : median(shifts),
      between: shifts.length < 2 ? undefined : sd(shifts),
      p: binomialTest(off, list.length, 1 - level, "greater"),
    };
    if (list.length < minimum) return { ...facts, outcome: "no bias verdict", reason: `${list.length} jobs read the case ${JSON.stringify(name)}, and a bias verdict needs ${minimum} or more.` };
    const outcome = off > share * list.length ? "biased" : "not biased";
    return { ...facts, outcome, reason: `The A/A pair of the case ${JSON.stringify(name)} is off 1 in ${off} of ${list.length} jobs: ${above.length} above and ${below.length} below.` };
  });
}

/** This function gives the values `log(b / a)` of the rounds of each case. */
function logRatios(records: readonly PairedTime[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const r of records) {
    const list = out.get(r.case) ?? [];
    list.push(Math.log(r.b / r.a));
    out.set(r.case, list);
  }
  return out;
}

function round(x: number): number {
  return Math.round(x * 10_000) / 10_000;
}
