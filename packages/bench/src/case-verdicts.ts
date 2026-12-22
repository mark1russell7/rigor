/**
 * The verdict of each case of a bench, from the rounds of that case. `timeVerdict` gives one verdict over all cases. A change
 * can make one case slower and another case faster, and then each case needs its own verdict.
 */
import { meanInterval, median, medianInterval } from "@mark1russell7/rigor-statistics";
import { type CaseBias, type CaseBiasOptions, caseBias } from "./bias.ts";
import type { JobRecords } from "./merge.ts";
import { type PairedTime, checkPairedTime } from "./paired.ts";
import type { TimeOutcome } from "./verdict.ts";

/** The options of the verdict of each case. */
export interface CaseVerdictOptions {
  /** The half width on a log scale of the ratios that are `same`. The default is 0.05. */
  readonly margin?: number;
  /** The level of the interval of each case. The default is 0.95. */
  readonly level?: number;
}

/** The verdict of one case. The ratio is the candidate over the A/A pair, so a value below 1 is faster. */
export interface CaseTimeVerdict {
  readonly case: string;
  readonly outcome: TimeOutcome;
  /** The reason of the outcome, in one sentence. */
  readonly reason: string;
  /** The count of the paired values: rounds for `pairedCaseVerdicts`, and jobs for `jobCaseVerdicts`. */
  readonly pairs: number;
  /** The ratio of the case, or undefined when the case has no paired round. */
  readonly ratio: number | undefined;
  /** The ends of the interval of the ratio, or undefined when there are too few pairs for the level. */
  readonly low: number | undefined;
  readonly high: number | undefined;
}

/** The verdict of one case over the jobs, with the bias test of its A/A pair. */
export interface JobCaseVerdict extends CaseTimeVerdict {
  /** The bias test of the case, or undefined when no job has A/A records of the case. */
  readonly bias: CaseBias | undefined;
}

/** The verdicts of the cases over the jobs. */
export interface JobCaseVerdicts {
  readonly cases: readonly JobCaseVerdict[];
  /** The names of the biased cases. The verdict keeps these cases, and each reason names the bias. */
  readonly biased: readonly string[];
}

/**
 * This function gives a verdict for each case from its rounds. In a round, the candidate pair and the A/A pair share the
 * process of the base. Thus the function pairs them by round: a value is `log(b / a)` of the candidate minus `log(b / a)` of the A/A pair.
 * The noise of the shared base goes out of each value, and a bias of the arm slots goes out too.
 *
 * - The interval is `medianInterval` over the rounds of the case. It uses no random numbers. The level 0.95 needs 6 rounds or more.
 * - The outcome is `same` when the interval is in the margin. Else it is `faster` below 1 and `slower` above 1.
 * - Each other case is `cannot decide`, and so is a case with too few paired rounds.
 *
 * The level is for one case. For a family of cases, give a level of `1 - 0.05 / cases`.
 */
export function pairedCaseVerdicts(candidate: readonly PairedTime[], aa: readonly PairedTime[], options: CaseVerdictOptions = {}): CaseTimeVerdict[] {
  const { margin, level } = checked("pairedCaseVerdicts", options);
  const values = pairedLogs("pairedCaseVerdicts", candidate, aa);
  return [...values].map(([name, logs]) => {
    if (logs.length === 0) return none(name, 0, undefined, "has no round with a candidate record and an A/A record");
    const interval = medianInterval(logs, level);
    const centre = median(logs);
    if (interval.coverage < level) return none(name, logs.length, centre, `has ${logs.length} paired rounds, too few for the level ${level}`);
    return verdictOf(name, logs.length, centre, interval.low, interval.high, margin);
  });
}

/**
 * This function gives a verdict for each case over many jobs, with the variance between the jobs in the interval.
 * The rounds of one job share one computer, so more rounds do not make a difference between jobs smaller. Each job gives one
 * value: the median of its paired rounds. The interval is the t interval of the mean of these values.
 *
 * - The function needs 2 jobs or more. One job shows no variance between jobs, so its cases are `cannot decide`.
 * - `caseBias` tests the A/A pair of each case. The verdict keeps a biased case, and its reason names the bias.
 */
export function jobCaseVerdicts(jobs: readonly JobRecords[], options: CaseVerdictOptions & { readonly bias?: CaseBiasOptions } = {}): JobCaseVerdicts {
  const { margin, level } = checked("jobCaseVerdicts", options);
  const biases = new Map(caseBias(jobs, options.bias).map((b) => [b.case, b]));
  const values = new Map<string, number[]>();
  for (const job of jobs) {
    for (const [name, logs] of pairedLogs("jobCaseVerdicts", job.candidate, job.aa)) {
      const list = values.get(name) ?? [];
      if (logs.length > 0) list.push(median(logs));
      values.set(name, list);
    }
  }
  const cases = [...values].map(([name, medians]): JobCaseVerdict => {
    const bias = biases.get(name);
    let verdict: CaseTimeVerdict;
    if (medians.length < 2) verdict = none(name, medians.length, medians[0], `has too few jobs with paired rounds: ${medians.length}. The variance between jobs needs 2 or more`);
    else {
      const interval = meanInterval(medians, level);
      verdict = verdictOf(name, medians.length, interval.mean, interval.low, interval.high, margin);
    }
    return bias?.outcome === "biased" ? { ...verdict, bias, reason: `${verdict.reason} ${bias.reason}` } : { ...verdict, bias };
  });
  return { cases, biased: cases.filter((c) => c.bias?.outcome === "biased").map((c) => c.case) };
}

/** This function examines the options and gives them with the defaults. */
function checked(caller: string, options: CaseVerdictOptions): { margin: number; level: number } {
  const margin = options.margin ?? 0.05;
  const level = options.level ?? 0.95;
  if (!(margin >= 0 && Number.isFinite(margin))) throw new RangeError(`${caller}: the margin is a finite number of 0 or more, not ${margin}.`);
  if (!(level > 0 && level < 1)) throw new RangeError(`${caller}: the level is above 0 and below 1, not ${level}.`);
  return { margin, level };
}

/** This function gives the paired values of each candidate case, in the order of the cases. A round of only one pair gives no value. */
function pairedLogs(caller: string, candidate: readonly PairedTime[], aa: readonly PairedTime[]): Map<string, number[]> {
  const base = new Map<string, Map<number, number>>();
  const add = (into: Map<string, Map<number, number>>, record: PairedTime): void => {
    checkPairedTime(record);
    const rounds = into.get(record.case) ?? new Map<number, number>();
    if (rounds.has(record.round)) throw new RangeError(`${caller}: the round ${record.round} of ${JSON.stringify(record.case)} comes twice.`);
    rounds.set(record.round, Math.log(record.b / record.a));
    into.set(record.case, rounds);
  };
  for (const record of aa) add(base, record);
  const left = new Map<string, Map<number, number>>();
  for (const record of candidate) add(left, record);
  return new Map([...left].map(([name, rounds]) => {
    const other = base.get(name);
    return [name, [...rounds].flatMap(([round, value]) => (other?.has(round) === true ? [value - other.get(round)!] : []))];
  }));
}

/** This function gives the verdict of an interval on a log scale. The margin comes first, as in `timeVerdict`. */
function verdictOf(name: string, pairs: number, centre: number, low: number, high: number, margin: number): CaseTimeVerdict {
  const ends = { low: Math.exp(low), high: Math.exp(high) };
  const span = `The interval of the case ${JSON.stringify(name)} is [${round(ends.low)}, ${round(ends.high)}].`;
  const [outcome, why]: [TimeOutcome, string] =
    low >= -margin && high <= margin
      ? ["same", `The interval is in the margin of ${margin}.`]
      : high < 0
        ? ["faster", "The interval is below 1."]
        : low > 0
          ? ["slower", "The interval is above 1."]
          : ["cannot decide", `The interval holds 1 and crosses the margin of ${margin}.`];
  return { case: name, outcome, reason: `${span} ${why}`, pairs, ratio: Math.exp(centre), ...ends };
}

/** This function gives the verdict of a case with no interval. */
function none(name: string, pairs: number, centre: number | undefined, why: string): CaseTimeVerdict {
  return { case: name, outcome: "cannot decide", reason: `The case ${JSON.stringify(name)} ${why}.`, pairs, ratio: centre === undefined ? undefined : Math.exp(centre), low: undefined, high: undefined };
}

function round(x: number): number {
  return Math.round(x * 10_000) / 10_000;
}
