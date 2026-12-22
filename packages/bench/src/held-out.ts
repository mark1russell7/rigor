/**
 * The check of a limit rule on jobs that the rule did not see. A limit that its own jobs give passes each of them, so it
 * tells nothing about the next job. This check holds out each group in turn, for example each CPU model. The other jobs
 * give the limits, and the held-out jobs meet them. Each job is a good run, so each fail is a false fail.
 *
 * Choose the rule with the fewest false fails first, and then the rule that catches the smallest change. The smallest change
 * alone always prefers the tightest rule.
 */
import { median } from "@mark1russell7/rigor-statistics";
import { byGroup } from "./mixed-limit.ts";
import type { JobReads } from "./noise-cap.ts";
import { usedRatios } from "./process-limits.ts";
import type { ProcessLimits } from "./process-verdict.ts";

/** The options of `heldOutCheck`. */
export interface HeldOutOptions {
  /** The count of valid processes that decides a case: the option `k` of `processVerdict`. */
  readonly k: number;
  /**
   * The held-out part. With the default `group`, all the jobs of a group go out, so the check reads a group that the rule did not see.
   * With `job`, one job goes out at a time, so the check reads the next job of a known group.
   */
  readonly hold?: "group" | "job";
  /** The noise cap of the reads. The default is no cap. */
  readonly noiseCap?: number;
}

/** The held-out jobs of one group. */
export interface HeldOutRow {
  readonly group: string;
  /** The count of held-out jobs with limits. */
  readonly jobs: number;
  /** The jobs that fail a check of `processVerdict` on their limits. */
  readonly falseFails: readonly string[];
  /** The jobs with no limits, because the rule gave none. */
  readonly none: readonly string[];
  /**
   * The smallest change that fails half of the held-out jobs, as a share: 0.05 is 5% slower. A value below 0 says that half of the jobs
   * fail with no change. It is undefined when no job has limits.
   */
  readonly caught: number | undefined;
}

/** The result of `heldOutCheck`. */
export interface HeldOutCheck {
  readonly rows: readonly HeldOutRow[];
  readonly jobs: number;
  readonly falseFails: number;
  /** The count of jobs with no limits. */
  readonly none: number;
  /** The median and the largest `caught` of the rows, or undefined when no row has one. */
  readonly caught: { readonly median: number; readonly worst: number } | undefined;
}

/**
 * This function gives the factor on all the ratios of a job that takes the job to the edge of its limits. A job with a factor
 * below 1 fails with no change.
 */
function edgeOf(ratios: readonly number[], limits: ProcessLimits): number {
  const byMedian = limits.limit / median(ratios);
  if (limits.maxSlow === undefined || limits.maxSlow >= ratios.length) return byMedian;
  const down = [...ratios].sort((a, b) => b - a);
  return Math.min(byMedian, (limits.slow ?? limits.limit) / down[limits.maxSlow]!);
}

/**
 * This function checks a limit rule on held-out jobs of one case. The rule takes the other jobs and the name of the held-out group, and it
 * gives the limits of `processVerdict`, or undefined for no limits.
 *
 * @param jobs - The reads of one case in each job
 * @param groupOf - The group of a job, for example its CPU model
 */
export function heldOutCheck(
  jobs: readonly JobReads[],
  groupOf: (job: JobReads) => string,
  rule: (rest: readonly JobReads[], group: string) => ProcessLimits | undefined,
  options: HeldOutOptions,
): HeldOutCheck {
  const { k, noiseCap } = options;
  const hold = options.hold ?? "group";
  if (!(Number.isSafeInteger(k) && k >= 1)) throw new RangeError(`heldOutCheck: k is a whole number of 1 or more, not ${k}.`);
  if (hold !== "group" && hold !== "job") throw new RangeError(`heldOutCheck: the held-out part is "group" or "job", not ${String(hold)}.`);
  const used = new Map(usedRatios(jobs, k, noiseCap).map((ratios, i) => [jobs[i]!, ratios]));
  const parts = byGroup(jobs, groupOf);
  if (hold === "group" && parts.size < 2) throw new RangeError(`heldOutCheck: the check of a held-out group needs 2 groups or more, not ${parts.size}.`);
  const rows = [...parts].map(([group, own]): HeldOutRow => {
    const limitsOf = (rest: readonly JobReads[]): ProcessLimits | undefined => {
      const limits = rule(rest, group);
      if (limits?.modes !== undefined) throw new RangeError("heldOutCheck: the check reads limits with one mode.");
      return limits;
    };
    const shared = hold === "group" ? limitsOf(jobs.filter((job) => !own.includes(job))) : undefined;
    const edges = own.flatMap((job) => {
      const limits = hold === "group" ? shared : limitsOf(jobs.filter((other) => other !== job));
      return limits === undefined ? [] : [{ job: job.job, edge: edgeOf(used.get(job)!, limits) }];
    });
    const read = new Set(edges.map((e) => e.job));
    return {
      group,
      jobs: edges.length,
      falseFails: edges.filter((e) => e.edge < 1).map((e) => e.job),
      none: own.filter((job) => !read.has(job.job)).map((job) => job.job),
      caught: edges.length === 0 ? undefined : median(edges.map((e) => e.edge)) - 1,
    };
  });
  const caught = rows.flatMap((row) => row.caught ?? []);
  const sum = (count: (row: HeldOutRow) => number): number => rows.reduce((total, row) => total + count(row), 0);
  return {
    rows,
    jobs: sum((row) => row.jobs),
    falseFails: sum((row) => row.falseFails.length),
    none: sum((row) => row.none.length),
    caught: caught.length === 0 ? undefined : { median: median(caught), worst: Math.max(...caught) },
  };
}

/** This function gives one line of a held-out group: the false fails and the smallest change that the limits catch. */
export function heldOutRowText(row: HeldOutRow): string {
  const none = row.none.length === 0 ? "" : `, ${row.none.length} with no limits`;
  const caught = row.caught === undefined ? "" : `. The smallest change caught is ${(100 * row.caught).toFixed(1)}%`;
  return `${row.group}: ${row.falseFails.length} false fails of ${row.jobs} held-out jobs${none}${caught}.`;
}
