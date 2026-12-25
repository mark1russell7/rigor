/**
 * The count of the speeds of each CPU model name.
 *
 * A gate that keeps one reference for each CPU model holds only when each model name has one speed. One name can hide two speeds:
 * the slow jobs of one server CPU took 1.26 to 1.29 times the time of its fast jobs. This module reads the rows of many jobs and
 * gives, for each model name, one speed, two speeds or no read.
 *
 * The rule has a fixed form, stated before the read:
 * - A model needs `minRuns` rows or more, else it gives no read.
 * - The read is on the logs of the values, so a factor counts the same at each scale.
 * - The rule divides the sorted logs at their largest gap, with `minBandRuns` rows or more in each band.
 * - The model has two speeds when two conditions hold. The median of the slow band is `minFactor` times the median of the fast
 *   band or more. The gap between the bands is wider than each band.
 *
 * The width of a band is the log of its highest value over its lowest value. `modeCount` of rigor-statistics is not in the rule,
 * because it counts modes in flat noise. With two speeds, a fact with no value in both bands tells the bands apart.
 *
 * The functions have no I/O. A value is the time of a fixed job: the seconds of a CI job, or the median of a bench arm.
 */
import { median } from "@mark1russell7/rigor-statistics";

/** One row: a time of a fixed job on a computer with this CPU model name. */
export interface SpeedRow {
  readonly model: string;
  /** The time of the job. It is finite and more than 0. A larger value is a slower job. */
  readonly value: number;
  /** The repository of the row, if known. */
  readonly repo?: string | undefined;
  /** The facts of the processor, for example stepping, microcode and MHz. `cpuFactsOfLog` gives them from the log of a job. */
  readonly facts?: Readonly<Record<string, string>> | undefined;
}

/** The options of the rule. Each has a default in `SPEED_DEFAULTS`. */
export interface SpeedOptions {
  /** A model with fewer rows gives no read. It is a whole number of 1 or more. The default is 6. */
  readonly minRuns?: number | undefined;
  /** Each band of two speeds has this count of rows or more. It is a whole number of 1 or more. The default is 3. */
  readonly minBandRuns?: number | undefined;
  /** The smallest factor between the medians of the two bands. It is a finite number of 1 or more. The default is 1.15. */
  readonly minFactor?: number | undefined;
}

/** The defaults of `SpeedOptions`. */
export const SPEED_DEFAULTS: { readonly minRuns: 6; readonly minBandRuns: 3; readonly minFactor: 1.15 } = { minRuns: 6, minBandRuns: 3, minFactor: 1.15 };

/** One band of the rows of a model. */
export interface SpeedBand {
  readonly runs: number;
  readonly median: number;
  readonly low: number;
  readonly high: number;
}

/** The verdict of one model. */
export type SpeedVerdict = "one speed" | "two speeds" | "no read";

/** The read of one CPU model name. */
export interface ModelSpeeds {
  readonly model: string;
  readonly runs: number;
  /** The repositories of the rows, in order. */
  readonly repos: readonly string[];
  readonly verdict: SpeedVerdict;
  /** The gap between the bands over the width of the wider band, in logs. It is null with no read. Two speeds need more than 1. */
  readonly separation: number | null;
  /** One band for one speed, the fast band and then the slow band for two speeds, and no band with no read. */
  readonly bands: readonly SpeedBand[];
  /** The median of the slow side over the median of the fast side at the largest gap. It is null with no read. */
  readonly factor: number | null;
  /** With two speeds, the facts with no value in both bands. Else, an empty list. */
  readonly factsDiffer: readonly string[];
  /** True when one reference for this model holds: one speed. Null with no read. */
  readonly referenceHolds: boolean | null;
}

/** The error of a row that the rule cannot read. */
export class SpeedRowError extends RangeError {
  /** The place of the row in the list, from 0. */
  readonly index: number;

  constructor(index: number, why: string) {
    super(`row ${index} of the speed rows: ${why}`);
    this.name = "SpeedRowError";
    this.index = index;
  }
}

/** This function gives the band of values in ascending order. */
function bandOf(sorted: readonly number[]): SpeedBand {
  return { runs: sorted.length, median: median(sorted), low: sorted[0] as number, high: sorted.at(-1) as number };
}

/** This function gives the index of the largest gap of the sorted logs with `minBand` values or more on each side. */
function largestGap(logs: readonly number[], minBand: number): number {
  let at = minBand;
  let widest = -1;
  for (let i = minBand; i <= logs.length - minBand; i += 1) {
    const gap = (logs[i] as number) - (logs[i - 1] as number);
    if (gap > widest) {
      widest = gap;
      at = i;
    }
  }
  return at;
}

/** This function gives the gap at `at` of the sorted logs over the width of the wider band. Two bands of equal values give Infinity. */
function separationOf(logs: readonly number[], at: number): number {
  const below = logs[at - 1] as number;
  const above = logs[at] as number;
  const width = Math.max(below - (logs[0] as number), (logs.at(-1) as number) - above);
  if (width === 0) return above > below ? Number.POSITIVE_INFINITY : 0;
  return (above - below) / width;
}

function factValues(rows: readonly SpeedRow[]): Map<string, Set<string>> {
  const values = new Map<string, Set<string>>();
  for (const row of rows) {
    for (const [key, value] of Object.entries(row.facts ?? {})) {
      const known = values.get(key);
      if (known === undefined) values.set(key, new Set([value]));
      else known.add(value);
    }
  }
  return values;
}

/** This function gives the names of the facts with no value in both groups of rows, in sorted order. A fact that only one group has is not in the list. */
export function factsThatDiffer(fast: readonly SpeedRow[], slow: readonly SpeedRow[]): string[] {
  const right = factValues(slow);
  return [...factValues(fast)]
    .filter(([key, values]) => {
      const others = right.get(key);
      return others !== undefined && ![...values].some((value) => others.has(value));
    })
    .map(([key]) => key)
    .sort();
}

function checkedRule(options: SpeedOptions): { readonly minRuns: number; readonly minBand: number; readonly minFactor: number } {
  const minRuns = options.minRuns ?? SPEED_DEFAULTS.minRuns;
  const minBand = options.minBandRuns ?? SPEED_DEFAULTS.minBandRuns;
  const minFactor = options.minFactor ?? SPEED_DEFAULTS.minFactor;
  if (!(Number.isSafeInteger(minRuns) && minRuns >= 1)) throw new RangeError(`speedsOfModel: minRuns is a whole number of 1 or more, not ${minRuns}.`);
  if (!(Number.isSafeInteger(minBand) && minBand >= 1)) throw new RangeError(`speedsOfModel: minBandRuns is a whole number of 1 or more, not ${minBand}.`);
  if (!(Number.isFinite(minFactor) && minFactor >= 1)) throw new RangeError(`speedsOfModel: minFactor is a finite number of 1 or more, not ${minFactor}.`);
  return { minRuns, minBand, minFactor };
}

function checkValue(row: SpeedRow, index: number): void {
  if (!Number.isFinite(row.value) || row.value <= 0) throw new SpeedRowError(index, `the value ${String(row.value)} is not finite and more than 0`);
}

/** This function gives the read of the rows of one model name. It throws a `SpeedRowError` for a value that is not finite and more than 0. */
export function speedsOfModel(model: string, rows: readonly SpeedRow[], options: SpeedOptions = {}): ModelSpeeds {
  const { minRuns, minBand, minFactor } = checkedRule(options);
  rows.forEach(checkValue);
  const repos = [...new Set(rows.flatMap((r) => (r.repo === undefined ? [] : [r.repo])))].sort();
  const base = { model, runs: rows.length, repos };
  if (rows.length < Math.max(minRuns, 2 * minBand)) return { ...base, verdict: "no read", separation: null, bands: [], factor: null, factsDiffer: [], referenceHolds: null };
  const sorted = [...rows].sort((a, b) => a.value - b.value);
  const values = sorted.map((r) => r.value);
  const logs = values.map((v) => Math.log(v));
  const at = largestGap(logs, minBand);
  const fast = bandOf(values.slice(0, at));
  const slow = bandOf(values.slice(at));
  const factor = slow.median / fast.median;
  const separation = separationOf(logs, at);
  const two = factor >= minFactor && separation > 1;
  return {
    ...base,
    verdict: two ? "two speeds" : "one speed",
    separation,
    bands: two ? [fast, slow] : [bandOf(values)],
    factor,
    factsDiffer: two ? factsThatDiffer(sorted.slice(0, at), sorted.slice(at)) : [],
    referenceHolds: !two,
  };
}

/**
 * This function gives the read of each model name of the rows, the most rows first. It throws a `SpeedRowError` for a row with
 * no model name or with a value that is not finite and more than 0.
 */
export function speedsOfModels(rows: readonly SpeedRow[], options: SpeedOptions = {}): ModelSpeeds[] {
  const groups = new Map<string, SpeedRow[]>();
  rows.forEach((row, index) => {
    const model = typeof row.model === "string" ? row.model.trim() : "";
    if (model === "") throw new SpeedRowError(index, "the row has no model name");
    checkValue(row, index);
    const group = groups.get(model);
    if (group === undefined) groups.set(model, [row]);
    else group.push(row);
  });
  return [...groups].map(([model, group]) => speedsOfModel(model, group, options)).sort((a, b) => b.runs - a.runs || (a.model < b.model ? -1 : 1));
}

const short = (v: number): string => (v >= 100 ? v.toFixed(0) : v.toPrecision(3));

/** This function gives the text of the read of one model on one line. */
export function modelSpeedsText(read: ModelSpeeds): string {
  const where = read.repos.length > 0 ? ` in ${read.repos.join(", ")}` : "";
  const band = (b: SpeedBand): string => `${b.runs} rows at a median of ${short(b.median)} (${short(b.low)} to ${short(b.high)})`;
  const [first, second] = read.bands;
  if (first === undefined) return `${read.model}: no read, ${read.runs} rows${where}`;
  if (second === undefined) return `${read.model}: one speed, ${band(first)}${where}`;
  const facts = read.factsDiffer.length > 0 ? `the facts ${read.factsDiffer.join(", ")} tell the bands apart` : "no fact tells the bands apart";
  return `${read.model}: two speeds, a factor of ${(read.factor ?? 0).toFixed(3)}: fast ${band(first)}, slow ${band(second)}${where}, ${facts}. One reference for this model does not hold`;
}
