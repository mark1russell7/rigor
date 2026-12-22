/**
 * The chart data of a paired bench (`paired-chart/1`). A page or a report draws this document, and it does no statistics.
 * The outcome, the interval and the `same` zone come from `timeVerdict` with the same options, so the chart agrees with the gate.
 *
 * Each value of an axis is a ratio `b / a`, and the axis is a log scale with 1 at its centre. A ratio of 2 and a ratio of 0.5 are equally far from 1.
 */
import { median } from "@mark1russell7/rigor-statistics";
import { type CaseInterval, caseIntervals } from "./limit.ts";
import type { Arm, PairedTime } from "./paired.ts";
import { type BandKind, type TimeOutcome, type VerdictOptions, type VerdictRule, timeVerdict, verdictMargin } from "./verdict.ts";

/** The schema of the chart data of a paired bench. */
export const PAIRED_CHART_SCHEMA = "paired-chart/1";

/** The two ends of a range of ratios. */
export interface RatioRange {
  readonly low: number;
  readonly high: number;
}

/** One small mark of a row: the ratio `b / a` of one round, and the arm that ran first. */
export interface PairedChartPoint {
  readonly round: number;
  readonly first: Arm;
  readonly ratio: number;
}

/** One row of the chart: one case with its ratio, its interval and its rounds. */
export interface PairedChartRow extends RatioRange {
  readonly case: string;
  /** The ratio of the case, as `caseRatios` gives it. */
  readonly ratio: number;
  /** The coverage of the interval from `low` to `high`. With few rounds, it is below the level, and the interval is the full range. */
  readonly coverage: number;
  /** The median time of the baseline arm, in milliseconds. */
  readonly a: number;
  /** The median time of the candidate arm, in milliseconds. */
  readonly b: number;
  /** The rounds in the order of their numbers. */
  readonly points: readonly PairedChartPoint[];
}

/** The verdict of the chart: the outcome with its reason, and the interval that the rule compares. */
export interface PairedChartVerdict {
  readonly outcome: TimeOutcome;
  readonly reason: string;
  readonly rule: VerdictRule;
  /** The interval of the verdict with its middle value. A candidate with no cases has no interval. */
  readonly interval?: RatioRange & { readonly ratio: number };
}

/** The chart data of one paired bench. It is plain JSON: each number is finite, and an absent fact has no field. */
export interface PairedChart {
  readonly schema: typeof PAIRED_CHART_SCHEMA;
  /** The level of the interval of each row. */
  readonly level: number;
  /** The rows of the candidate pair, in the order of `caseRatios`. */
  readonly candidate: readonly PairedChartRow[];
  /** The rows of the A/A pair. */
  readonly aa: readonly PairedChartRow[];
  readonly verdict: PairedChartVerdict;
  /** The zone where the rule gives `same`. The rule `band` has no zone when the A/A arm has too few cases. */
  readonly same?: RatioRange;
  /** The A/A band of the verdict, with the median ratio of its cases. It is absent when the A/A arm has too few cases. */
  readonly band?: RatioRange & { readonly kind: BandKind; readonly median: number };
  /** The largest ratio that a claim permits, from the option `limit`. */
  readonly limit?: number;
  /** The smallest range that holds each value of the chart. It is symmetric on a log scale, so 1 is at its centre. */
  readonly domain: RatioRange;
}

/** The options of the chart data: the options of the time verdict, the level of the rows and a limit line. */
export interface PairedChartOptions extends VerdictOptions {
  /** The level of the interval of each row. The default is 0.95. */
  readonly caseLevel?: number;
  /** The largest ratio that a claim permits, for example the limit of `limitVerdict`. The chart shows it as a line. */
  readonly limit?: number;
}

/** This function gives the row of one case. The records are the rounds of that case. */
function rowOf(entry: CaseInterval, records: readonly PairedTime[]): PairedChartRow {
  return {
    case: entry.case,
    ratio: entry.ratio,
    low: entry.low,
    high: entry.high,
    coverage: entry.coverage,
    a: median(records.map((r) => r.a)),
    b: median(records.map((r) => r.b)),
    points: records.map((r) => ({ round: r.round, first: r.first, ratio: r.b / r.a })).toSorted((x, y) => x.round - y.round),
  };
}

/** This function gives the rows of one pair, in the order of `caseRatios`. */
function rowsOf(records: readonly PairedTime[], level: number): PairedChartRow[] {
  const byCase = Map.groupBy(records, (r) => r.case);
  return caseIntervals(records, level).map((entry) => rowOf(entry, byCase.get(entry.case)!));
}

/** This function gives the smallest range with 1 at its centre on a log scale that holds each value. */
function domainOf(values: readonly number[]): RatioRange {
  const half = values.reduce((most, value) => Math.max(most, Math.abs(Math.log(value))), 0);
  return { low: Math.exp(-half), high: Math.exp(half) };
}

/**
 * This function gives the chart data of a paired bench from its records. It calls `timeVerdict` with the same options, so
 * the options of the gate give the outcome of the gate. It refuses the records that `caseRatios` refuses, and a limit of 0 or less.
 *
 * @param candidate - The records of the candidate pair.
 * @param aa - The records of the A/A pair of the same run.
 * @param options - The options of the verdict, the level of the rows and the limit line.
 */
export function pairedChart(candidate: readonly PairedTime[], aa: readonly PairedTime[], options: PairedChartOptions = {}): PairedChart {
  const { caseLevel: level = 0.95, limit, ...rules } = options;
  if (limit !== undefined && !(limit > 0 && Number.isFinite(limit))) throw new RangeError(`pairedChart: the limit is a finite number above 0, not ${limit}.`);
  const { outcome, reason, rule, interval, band } = timeVerdict(candidate, aa, rules);
  const rows = { candidate: rowsOf(candidate, level), aa: rowsOf(aa, level) };
  const margin = verdictMargin(rules);
  const same = rule === "band" ? band && { low: band.low, high: band.high } : { low: Math.exp(-margin), high: Math.exp(margin) };
  const ranges = [...rows.candidate, ...rows.aa, ...[interval, band, same].filter((range) => range !== undefined)];
  const points = [...rows.candidate, ...rows.aa].flatMap((row) => row.points.map((point) => point.ratio));
  return {
    schema: PAIRED_CHART_SCHEMA,
    level,
    ...rows,
    verdict: { outcome, reason, rule, ...(interval === undefined ? {} : { interval: { ratio: interval.estimate, low: interval.low, high: interval.high } }) },
    ...(same === undefined ? {} : { same }),
    ...(band === undefined ? {} : { band: { kind: band.kind, median: band.median, low: band.low, high: band.high } }),
    ...(limit === undefined ? {} : { limit }),
    domain: domainOf([...ranges.flatMap((range) => [range.low, range.high]), ...points, ...(limit === undefined ? [] : [limit])]),
  };
}
