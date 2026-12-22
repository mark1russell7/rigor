/**
 * The limits of `processVerdict` from the reads of earlier jobs. A gate keeps the limits as data. A test gives them again
 * from the reads of the jobs, so the limits and their jobs stay the same.
 *
 * - (a) The median of a job is the median of its first k valid reads, as `processVerdict` takes them. The limit is
 *   `runLimit` of the job medians: the worst median plus the spread of the medians. The slow line is the limit.
 * - (b) The slow rate is the upper end of the Wilson interval of the share of the used reads above the limit. The
 *   largest count `maxSlow` is the smallest count with P(Binomial(k, slow rate) > count) under `risk`.
 *
 * Give the reads of one case on one CPU model, because the ratio of a case changes with the model. For the entry of the other
 * models, give the jobs of all the models with the option `group`. `processEntries` gives the entry of each model in one call.
 */
import { type TwoModesOptions, Z95, median } from "@mark1russell7/rigor-statistics";
import { type SlowCount, countLimit } from "./count-limit.ts";
import type { JobReads } from "./noise-cap.ts";
import { type MixedRule, MIXED_RULES, byGroup, largestRange, limitWithSpread, mixedLimit } from "./mixed-limit.ts";
import { type ModesFit, modesFit } from "./process-modes.ts";
import { type ProcessLimits, isValidRead } from "./process-verdict.ts";
import { type RunLimit, runLimit } from "./run-limit.ts";

/** The options of `processLimits`. */
export interface ProcessLimitsOptions {
  /** The count of valid processes that decides a case: the option `k` of `processVerdict`. */
  readonly k: number;
  /** The fewest jobs that give limits. The default is 5. */
  readonly minimum?: number;
  /** The decimals of the limit. The limit goes up to the next value with these decimals. The default is 4. */
  readonly digits?: number;
  /** The z of the Wilson interval of the slow rate. The default is `Z95`, for a 95% interval. */
  readonly z?: number;
  /** The largest chance that a job at the slow rate has more than `maxSlow` slow processes, above 0 and below 1. The default is 0.01. */
  readonly risk?: number;
  /** The noise cap of the case. A read with a noise above it is not valid, as in `processVerdict`. The default is no cap. */
  readonly noiseCap?: number;
  /**
   * The search for two modes of quiet reads. With `true` or the options of `twoModesTest`, a held-out test reads the logs of the
   * used ratios. When it shows two modes, the limits have the field `modes`, and each mode has its own limit. The default is no search.
   */
  readonly modes?: boolean | TwoModesOptions;
  /** The group of a job, for example its CPU model. With it, the jobs give one mixed entry for a job of any group. The default is one group. */
  readonly group?: (job: JobReads) => string;
  /**
   * The spread of a mixed entry (`MixedRule`), only with `group`. The default is `between-and-within`. On the jobs of a real gate it had the
   * fewest false fails for a CPU model that the entry did not see. `heldOutCheck` compares the rules on your jobs.
   */
  readonly mixed?: MixedRule;
}

/** The limits of one case from its jobs, with their derivation, or too few jobs for limits. */
export type ProcessLimitsFit =
  | {
      readonly source: "jobs";
      /** The jobs, in the order of the input. */
      readonly jobs: readonly string[];
      /** The limit, the slow line and `maxSlow`, ready for `processVerdict`. With the option `noiseCap`, also the noise cap. */
      readonly limits: ProcessLimits;
      /** The limit from the job medians, in the order of the jobs. */
      readonly median: RunLimit;
      readonly slow: SlowCount;
      /** The search for two modes, with the option `modes`. */
      readonly modes?: ModesFit;
    }
  | { readonly source: "too few"; readonly jobs: readonly string[] };

/** This function tells if a value is a whole number of at least `low`. */
const whole = (x: number, low: number): boolean => Number.isSafeInteger(x) && x >= low;

/** The options of `processLimits` with their defaults. */
interface Settings {
  readonly k: number;
  readonly minimum: number;
  readonly digits: number;
  readonly z: number;
  readonly risk: number;
  readonly noiseCap: number | undefined;
}

/** This function examines the options and gives them with their defaults. */
function settingsOf(options: ProcessLimitsOptions): Settings {
  const { k, noiseCap } = options;
  const minimum = options.minimum ?? 5;
  const digits = options.digits ?? 4;
  const z = options.z ?? Z95;
  const risk = options.risk ?? 0.01;
  if (!whole(k, 1)) throw new RangeError(`processLimits: k is a whole number of 1 or more, not ${k}.`);
  if (!whole(minimum, 1)) throw new RangeError(`processLimits: the minimum is a whole number of 1 or more, not ${minimum}.`);
  if (!(z > 0 && Number.isFinite(z))) throw new RangeError(`processLimits: z is a finite number above 0, not ${z}.`);
  if (!(risk > 0 && risk < 1)) throw new RangeError(`processLimits: the risk is a number between 0 and 1, not ${risk}.`);
  if (noiseCap !== undefined && !(noiseCap > 0 && Number.isFinite(noiseCap))) throw new RangeError(`processLimits: the noise cap is a finite number above 0, not ${noiseCap}.`);
  return { k, minimum, digits, z, risk, noiseCap };
}

/** This function gives the first k valid ratios of each job. It refuses two jobs with one label, a bad ratio and a job with no valid read. */
export function usedRatios(jobs: readonly JobReads[], k: number, noiseCap: number | undefined): number[][] {
  const labels = new Set<string>();
  return jobs.map((job) => {
    if (labels.has(job.job)) throw new RangeError(`processLimits: two jobs have the label ${JSON.stringify(job.job)}.`);
    labels.add(job.job);
    const bad = job.reads.find((read) => !(Number.isFinite(read.ratio) && read.ratio > 0));
    if (bad !== undefined) throw new RangeError(`processLimits: the ratio of ${JSON.stringify(bad.process)} in the job ${JSON.stringify(job.job)} is not a finite number above 0, but ${bad.ratio}.`);
    const ratios = job.reads.filter((read) => isValidRead(read, noiseCap)).slice(0, k).map((read) => read.ratio);
    if (ratios.length === 0) throw new RangeError(`processLimits: the job ${JSON.stringify(job.job)} has no valid read.`);
    return ratios;
  });
}

/** This function gives the limits with the slow line and `maxSlow` from the limit of the job medians. */
function fitOf(jobs: readonly JobReads[], used: readonly (readonly number[])[], run: RunLimit, settings: Settings, modes?: ModesFit): ProcessLimitsFit {
  const { noiseCap } = settings;
  // With two modes, the slow line is the limit of the upper mode.
  const limit = modes?.found?.upper.limit ?? run.limit;
  const all = used.flat();
  const slow = countLimit(all.filter((ratio) => ratio > limit).length, all.length, settings);
  const limits: ProcessLimits = {
    limit,
    slow: limit,
    maxSlow: slow.maxSlow,
    ...(noiseCap === undefined ? {} : { noiseCap }),
    ...(modes?.found === undefined ? {} : { modes: modes.found.limits }),
  };
  return { source: "jobs", jobs: jobs.map((job) => job.job), limits, median: run, slow, ...(modes === undefined ? {} : { modes }) };
}

/**
 * This function gives the limits of `processVerdict` for one case from the reads of earlier jobs, with their derivation.
 * - With fewer than `minimum` jobs, the result has no limits.
 * - With `group`, the jobs give one mixed entry. Its spread is the rule `mixed`, and not the range of all the jobs.
 * - The function refuses a bad option, two jobs with one label and a job with no valid read.
 * - It also refuses a ratio that is not a finite number above 0.
 */
export function processLimits(jobs: readonly JobReads[], options: ProcessLimitsOptions): ProcessLimitsFit {
  const settings = settingsOf(options);
  const { k, minimum, digits, z, risk, noiseCap } = settings;
  const test = options.modes === true ? {} : options.modes;
  const search = test !== undefined && test !== false;
  const rule = options.mixed ?? "between-and-within";
  if (!MIXED_RULES.includes(rule)) throw new RangeError(`processLimits: the rule of a mixed entry is one of ${MIXED_RULES.join(", ")}, not ${String(rule)}.`);
  if (options.group === undefined && options.mixed !== undefined) throw new RangeError("processLimits: the option mixed needs the option group.");
  if (options.group !== undefined && search) throw new RangeError("processLimits: the search for two modes reads one group, so it does not go with the option group.");
  const used = usedRatios(jobs, k, noiseCap);
  if (jobs.length < minimum) return { source: "too few", jobs: jobs.map((job) => job.job) };
  const medians = used.map((ratios) => median(ratios));
  const run = options.group === undefined ? runLimit(medians, { minimum, digits }) : mixedLimit(medians, jobs.map(options.group), rule, digits);
  return fitOf(jobs, used, run, settings, search ? modesFit(used, { k, minimum, digits, z, risk, test }) : undefined);
}

/** The options of `processEntries`. */
export interface ProcessEntriesOptions extends ProcessLimitsOptions {
  /** The group of a job, for example its CPU model. */
  readonly group: (job: JobReads) => string;
  /**
   * The fewest jobs that give a group its own entry: a whole number from 2 to `minimum`. The default is 3. A group with fewer than `minimum` jobs
   * takes the largest spread within one group, because its own range is too narrow.
   */
  readonly own?: number;
}

/** The entries of one case. */
export interface ProcessEntries {
  /** The fit of each group with `own` jobs or more, by the name of the group. */
  readonly groups: ReadonlyMap<string, ProcessLimitsFit>;
  /** The groups with too few jobs. They use the entry `other`. */
  readonly few: readonly string[];
  /** The mixed entry of all the jobs, for each group with no entry of its own. */
  readonly other: ProcessLimitsFit;
}

/**
 * This function gives the entries of one case: one for each group with enough jobs, and one mixed entry for the other groups.
 * - A group with `minimum` jobs or more has the limits of `processLimits` from its own jobs.
 * - A group with `own` jobs or more has the worst of its own job medians plus the largest range within one group.
 * - Each other group uses the entry `other`, from all the jobs with the rule `mixed`.
 */
export function processEntries(jobs: readonly JobReads[], options: ProcessEntriesOptions): ProcessEntries {
  const settings = settingsOf(options);
  const { k, minimum, digits, noiseCap } = settings;
  const own = options.own ?? Math.min(3, minimum);
  if (!(whole(own, 2) && own <= Math.max(2, minimum))) throw new RangeError(`processEntries: own is a whole number from 2 to the minimum (${minimum}), not ${own}.`);
  const { group, mixed: _mixed, modes: _modes, ...plain } = options;
  const { modes: _search, own: _own, ...shared } = options;
  const other = processLimits(jobs, shared);
  const used = usedRatios(jobs, k, noiseCap);
  const rows = jobs.map((job, i) => ({ job, ratios: used[i]!, median: median(used[i]!) }));
  const parts = byGroup(rows, (row) => group(row.job));
  const spread = largestRange([...parts.values()].map((part) => part.map((row) => row.median)));
  const groups = new Map<string, ProcessLimitsFit>();
  const few: string[] = [];
  for (const [name, part] of parts) {
    const groupJobs = part.map((row) => row.job);
    if (part.length >= minimum) {
      groups.set(name, processLimits(groupJobs, { ...plain, ...(options.modes === undefined ? {} : { modes: options.modes }) }));
    } else if (part.length >= own) {
      const run = limitWithSpread(
        part.map((row) => row.median),
        spread,
        digits,
      );
      groups.set(name, fitOf(groupJobs, part.map((row) => row.ratios), run, settings));
    } else few.push(name);
  }
  return { groups, few, other };
}
