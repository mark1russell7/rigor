/**
 * The rows that a probe writes for each measured run, and the kind of each row.
 *
 * A gate that can fail has runs with a known loss in them. Such a row must not be in the values of a limit. So each row names its kind,
 * and the reader refuses a row with an unknown kind or format. A row from before the kind has no such field. For it, the caller gives a
 * rule, and the read tells how many kinds came from that rule. A refused row is not a gate row.
 */
import { median } from "@mark1russell7/rigor-statistics";
import type { GateRowKind } from "./gate-record.ts";

/** The fields of a row that tell its kind. */
export interface KindedRow {
  /** The format of the row. A row with no format is an old row. */
  readonly format?: number | undefined;
  /** The word of the kind. */
  readonly kind?: string | undefined;
}

/** The rule of the rows of one probe. */
export interface RowKindRule<Row extends KindedRow> {
  /** The format that this reader knows. */
  readonly format: number;
  /** The kind of each word that the probe writes, for example `{ gate: "gate", flip: "catch" }`. The default is the word itself. */
  readonly words?: Readonly<Record<string, GateRowKind>>;
  /** The rule for an old row with neither a format nor a kind. With no rule, the read refuses such a row. */
  readonly old?: (row: Row) => GateRowKind;
}

/** The source of the kind of a row. It is `record` when the row names its kind. It is `rule` when the rule of the old rows gave it. */
export type RowKindSource = "record" | "rule";

/** The kind of one row, with its source. A refused row has no kind and has its problem. */
export type RowKindRead = { readonly kind: GateRowKind; readonly source: RowKindSource } | { readonly kind: undefined; readonly problem: string };

const WORDS: Readonly<Record<string, GateRowKind>> = { gate: "gate", catch: "catch" };

/** This function gives the kind of one row by the rule of its probe. */
export function rowKind<Row extends KindedRow>(row: Row, rule: RowKindRule<Row>): RowKindRead {
  if (row.format === undefined && row.kind === undefined) {
    if (rule.old === undefined) return { kind: undefined, problem: "the row has no format and no kind" };
    return { kind: rule.old(row), source: "rule" };
  }
  if (row.format !== rule.format) return { kind: undefined, problem: `the format ${JSON.stringify(row.format ?? null)} is not ${rule.format}` };
  const words = rule.words ?? WORDS;
  const kind = row.kind !== undefined && Object.hasOwn(words, row.kind) ? words[row.kind] : undefined;
  if (kind === undefined) return { kind: undefined, problem: `the kind ${JSON.stringify(row.kind ?? null)} is not ${Object.keys(words).join(" or ")}` };
  return { kind, source: "record" };
}

/** The count of the rows of one kind with one source of the kind. */
export interface RowTally {
  readonly kind: GateRowKind | "refused";
  readonly source: RowKindSource;
  readonly count: number;
}

/** The rows of a read, divided by their kind. */
export interface MeasuredRows<Row> {
  readonly gate: readonly Row[];
  readonly catches: readonly Row[];
  /** The count of the refused rows. */
  readonly refused: number;
  /** The counts by kind and by the source of the kind, in a fixed order, with no entry of 0. */
  readonly tally: readonly RowTally[];
  /** One line for each distinct problem, with the count of its rows. */
  readonly problems: readonly string[];
}

const TALLY_ORDER: readonly (readonly [RowTally["kind"], RowKindSource])[] = [
  ["gate", "record"],
  ["catch", "record"],
  ["gate", "rule"],
  ["catch", "rule"],
  ["refused", "record"],
];

/** This function divides the rows of a probe by their kind. Take the values of a limit only from `gate`, and give them to `runLimit`. */
export function measuredRows<Row extends KindedRow>(rows: Iterable<Row>, rule: RowKindRule<Row>): MeasuredRows<Row> {
  const gate: Row[] = [];
  const catches: Row[] = [];
  const problems = new Map<string, number>();
  const counts = new Map<string, number>();
  let refused = 0;
  const count = (map: Map<string, number>, key: string): void => void map.set(key, (map.get(key) ?? 0) + 1);
  for (const row of rows) {
    const read = rowKind(row, rule);
    if (read.kind === undefined) {
      refused += 1;
      count(problems, read.problem);
      count(counts, "refused record");
      continue;
    }
    count(counts, `${read.kind} ${read.source}`);
    (read.kind === "gate" ? gate : catches).push(row);
  }
  return {
    gate,
    catches,
    refused,
    tally: TALLY_ORDER.map(([kind, source]) => ({ kind, source, count: counts.get(`${kind} ${source}`) ?? 0 })).filter((t) => t.count > 0),
    problems: [...problems].map(([problem, n]) => `${n} ${n === 1 ? "row" : "rows"} refused: ${problem}`),
  };
}

/** The median, the lowest and the highest value of a ratio over the runs. */
export interface RatioSpan {
  readonly runs: number;
  readonly median: number;
  readonly min: number;
  readonly max: number;
}

/**
 * The read of a ratio against the ratio of two equal arms.
 * - `effect`: the median of the ratio is above each A/A ratio.
 * - `measure`: the median is not above each A/A ratio, so the measure itself can give it.
 * - `no read`: fewer than the minimum count of A/A ratios, or no ratio.
 */
export type RatioReading = "effect" | "measure" | "no read";

/** The ratios of some runs, next to the A/A ratios of the same probe. */
export interface RatioRead {
  readonly ratio: RatioSpan | null;
  readonly aa: RatioSpan | null;
  readonly reading: RatioReading;
}

function rangeOf(name: string, values: readonly number[]): RatioSpan | null {
  if (values.length === 0) return null;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!(Number.isFinite(value) && value > 0)) throw new RangeError(`ratioRead: each ${name} is a finite number above 0, not ${value}.`);
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { runs: values.length, median: median(values), min, max };
}

/**
 * This function tells if a ratio comes from the change or from the measure. An A/A ratio of two equal arms is not exactly 1, and its
 * distance from 1 is the error of the measure. The default of `minimum` is 5 A/A ratios.
 */
export function ratioRead(ratios: readonly number[], aaRatios: readonly number[], minimum = 5): RatioRead {
  if (!(Number.isSafeInteger(minimum) && minimum >= 1)) throw new RangeError(`ratioRead: the minimum is a whole number of 1 or more, not ${minimum}.`);
  const ratio = rangeOf("ratio", ratios);
  const aa = rangeOf("A/A ratio", aaRatios);
  const reading = ratio === null || aa === null || aa.runs < minimum ? "no read" : ratio.median > aa.max ? "effect" : "measure";
  return { ratio, aa, reading };
}
