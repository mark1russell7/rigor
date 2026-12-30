/**
 * The check of a bench report with no speed claim. Many benches had a copy of this step. It takes the time verdict of each
 * pair and of each family, and gives the reads for `gateLine` and `gateRecord`. This file has one function for all of them.
 * It also examines the rows, so a report with a hole gives the path of each fault.
 */
import { isRecord } from "@mark1russell7/optional/read";
import type { GateRecordCase } from "./gate-record.ts";
import type { TimeOutcome } from "./verdict.ts";

/** The outcome of one time verdict, with its ratio. */
export interface ReportVerdict {
  readonly outcome: TimeOutcome;
  /** The median ratio of the two arms. Without it, the value of the read is the estimate of the interval. */
  readonly medianRatio?: number | undefined;
  /** The interval of the ratio, as `timeVerdict` gives it. */
  readonly interval?: { readonly estimate: number; readonly low: number; readonly high: number } | undefined;
}

/** The time verdict of one family of a row. */
export interface ReportFamily extends ReportVerdict {
  readonly family: string;
}

/** One row of a bench report: a pair, a stage or a group, with its time verdict. */
export interface ReportRow extends ReportVerdict {
  /** The name of the row. It is the case of the read. */
  readonly name: string;
  /** The verdict of each family. The case of its read is the name of the row and the family. */
  readonly families?: readonly ReportFamily[] | undefined;
}

/** The options of `reportReads`. */
export interface ReportReadsOptions {
  /** The place of the rows in the report, for the paths of the faults. The default is `rows`. */
  readonly path?: string;
}

/** One fault of a bench report. */
export interface ReportFault {
  /** The path of the wrong value, for example `pairs[2].families[0].medianRatio`. */
  readonly path: string;
  /** What is wrong with the value. */
  readonly text: string;
}

/** The faults of a bench report. The message has the path and the text of each fault. */
export class ReportFaultsError extends RangeError {
  /** Each fault, in the order of the rows. */
  readonly faults: readonly ReportFault[];

  constructor(faults: readonly ReportFault[]) {
    super(`reportReads: the report is not correct.\n${faults.map((fault) => `${fault.path} ${fault.text}.`).join("\n")}`);
    this.name = "ReportFaultsError";
    this.faults = faults;
  }
}

const OUTCOMES: Readonly<Record<TimeOutcome, true>> = { faster: true, slower: true, same: true, "cannot decide": true };

const isRatio = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

const show = (value: unknown): string => (typeof value === "object" && value !== null ? "an object" : typeof value === "string" ? JSON.stringify(value) : String(value));

/**
 * This function examines the rows of a bench report, and gives one read for each row and for each family of a row. The reads
 * go to `gateLine` and to `gateRecord`.
 * - The report has no speed claim, so only `cannot decide` is a no-read. Each other time outcome gives `within`, not a block.
 * - The value of a read is the median ratio, or the estimate of the interval. The interval gives the two ends.
 * - A verdict with no ratio and no interval is a fault. Only `cannot decide` can have neither of them.
 * - A report with no rows is a fault, because it decides nothing.
 *
 * @param rows - The rows of the report. They can come from a JSON file, so the function examines each field.
 * @param options - The place of the rows in the report.
 * @throws ReportFaultsError with the path of each fault
 */
export function reportReads(rows: readonly ReportRow[], options: ReportReadsOptions = {}): GateRecordCase[] {
  const root = options.path ?? "rows";
  const faults: ReportFault[] = [];
  const fault = (path: string, text: string): undefined => void faults.push({ path, text });
  const reads: GateRecordCase[] = [];
  /** The path of the row that gave each read. */
  const places = new Map<string, string>();

  const nameAt = (value: unknown, path: string): string | undefined => (typeof value === "string" && value !== "" ? value : fault(path, `is not a name: ${show(value)}`));
  const ratioAt = (value: unknown, path: string): number | undefined => (isRatio(value) ? value : fault(path, `is not a finite number above 0: ${show(value)}`));
  const read = (name: string | undefined, facts: Readonly<Record<string, unknown>>, path: string, namePath: string): void => {
    const { outcome, medianRatio, interval } = facts;
    if (typeof outcome !== "string" || !Object.hasOwn(OUTCOMES, outcome)) fault(`${path}.outcome`, `is not an outcome of a time verdict: ${show(outcome)}`);
    let value = medianRatio === undefined ? undefined : ratioAt(medianRatio, `${path}.medianRatio`);
    let ends: { readonly low: number; readonly high: number } | undefined;
    if (isRecord(interval)) {
      const estimate = ratioAt(interval["estimate"], `${path}.interval.estimate`);
      const low = ratioAt(interval["low"], `${path}.interval.low`);
      const high = ratioAt(interval["high"], `${path}.interval.high`);
      if (low !== undefined && high !== undefined) {
        if (low > high) fault(`${path}.interval`, `has its low end ${low} above its high end ${high}`);
        ends = { low, high };
      }
      value ??= estimate;
    } else if (interval !== undefined) {
      fault(`${path}.interval`, `is not an interval: ${show(interval)}`);
    }
    if (medianRatio === undefined && interval === undefined && outcome !== "cannot decide") fault(`${path}.medianRatio`, "is not there, and there is no interval. Only the outcome cannot decide can have no ratio");
    if (name === undefined) return;
    const first = places.get(name);
    if (first === undefined) places.set(name, namePath);
    else fault(namePath, `gives the read ${JSON.stringify(name)} a second time, after ${first}`);
    reads.push({ case: name, outcome: outcome === "cannot decide" ? outcome : "within", ...(value === undefined ? {} : { value }), ...ends, ...(value === undefined ? {} : { unit: "ratio" }) });
  };

  if (rows.length === 0) fault(root, "has no row, so the report decides nothing");
  for (const [i, row] of (rows as readonly unknown[]).entries()) {
    const path = `${root}[${i}]`;
    if (!isRecord(row)) {
      fault(path, `is not a row: ${show(row)}`);
      continue;
    }
    const name = nameAt(row["name"], `${path}.name`);
    read(name, row, path, `${path}.name`);
    const families = row["families"] === undefined ? [] : row["families"];
    if (!Array.isArray(families)) {
      fault(`${path}.families`, `is not a list: ${show(families)}`);
      continue;
    }
    for (const [j, family] of (families as readonly unknown[]).entries()) {
      const at = `${path}.families[${j}]`;
      if (!isRecord(family)) {
        fault(at, `is not a family: ${show(family)}`);
        continue;
      }
      const label = nameAt(family["family"], `${at}.family`);
      read(name === undefined || label === undefined ? undefined : `${name} ${label}`, family, at, `${at}.family`);
    }
  }
  if (faults.length > 0) throw new ReportFaultsError(faults);
  return reads;
}
