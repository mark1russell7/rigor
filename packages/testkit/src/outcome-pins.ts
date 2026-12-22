/**
 * The outcome pins of a suite with known fails. A gate that compares only the lines of the failed cells stays green when
 * a known fail changes its outcome. A pin holds the outcome of one fail of one report, thus a change of the outcome is a
 * problem.
 *
 * The core names no suite. A reader gives the line and the observation of a result (`PinReader`). The pins are data
 * (`PinsFile`), and `pinsFromRuns` makes them again from the reports of runs in CI. This entry has no dependency and
 * imports no module of Node.js.
 */

/**
 * The rule of a pin. `exact`: the outcome is the text of the pin. `one-of`: the outcome is one of the texts of the
 * pin. `measured`: the outcome is the template of the pin, with a whole number at each mark `{ms}`.
 */
export type PinRule = "exact" | "one-of" | "measured";

/** The mark of a measured time in the template of a pin with the rule `measured`. */
export const MEASURED_MARK = "{ms}";

/** The three parts of a result that the pins use. The type `R` is the type of a result of the suite. */
export interface PinReader<R> {
  /** This function tells if the result is a fail. The pins hold only the fails. */
  readonly failed: (result: R) => boolean;
  /** This function gives the line of the cell of the result. Each cell of a report has a different line. */
  readonly line: (result: R) => string;
  /** This function gives the text of the outcome of the result. */
  readonly observation: (result: R) => string;
}

/** One pin: the outcome of one fail of one report, with its context. */
export interface OutcomePin {
  /** The name of the report. */
  readonly report: string;
  /** The line of the failed cell, from the reader. */
  readonly line: string;
  readonly rule: PinRule;
  /** The texts of the outcome. A pin with the rule `exact` or `measured` has one text. */
  readonly outcomes: readonly string[];
  /** The reason for the rule `one-of` or `measured`. */
  readonly reason?: string;
}

/** A run that gave the outcomes of the pins: its id, and its day. */
export interface PinSource {
  readonly run: number | string;
  readonly date: string;
}

/** A rule that takes the reports with a prefix out of the gate, with its reason. */
export interface PinSkip {
  readonly prefix: string;
  readonly reason: string;
}

/** The pins of each report, the runs that gave them, and the reports out of the gate. */
export interface OutcomePins {
  readonly sources: readonly PinSource[];
  readonly skip: readonly PinSkip[];
  readonly pins: readonly OutcomePin[];
}

/** One pin in the file. It has the field `outcome` (exact), `oneOf` (one-of) or `measured` (measured), and only one. */
export interface PinRecord {
  readonly line: string;
  readonly outcome?: string;
  readonly oneOf?: readonly string[];
  readonly measured?: string;
  readonly reason?: string;
}

/** The form of a file of pins: the pins of each report, in the order of the cells. */
export interface PinsFile {
  readonly sources: readonly PinSource[];
  readonly skip: readonly PinSkip[];
  readonly reports: Readonly<Record<string, readonly PinRecord[]>>;
}

/**
 * The kind of a problem. `changed`: the outcome of a fail does not agree with its pin. `unpinned`: a fail has no pin.
 * `gone`: a pin has no fail in the report.
 */
export type PinProblemKind = "changed" | "unpinned" | "gone";

/** One problem of the gate, with its context: the report, the line, the pin and the outcome of the run. */
export interface PinProblem {
  readonly kind: PinProblemKind;
  readonly report: string;
  readonly line: string;
  /** The pin of the line, when the line has a pin. */
  readonly pin?: OutcomePin;
  /** The outcome of the fail, when the report has a fail on the line. */
  readonly observed?: string;
}

/** This function tells if `char` is a decimal digit. */
const isDigit = (char: string | undefined): boolean => char !== undefined && char >= "0" && char <= "9";

/** This function tells if a skip rule takes the report out of the gate. */
const isSkipped = (report: string, skip: readonly PinSkip[]): boolean => skip.some((rule) => report.startsWith(rule.prefix));

/**
 * This function tells if `observed` is the template `template`, with a whole number at each mark `{ms}`. The number
 * takes each digit at its mark, thus a template with a digit after a mark agrees with no text.
 */
export function measuredHolds(template: string, observed: string): boolean {
  let at = 0;
  for (const [index, part] of template.split(MEASURED_MARK).entries()) {
    if (index > 0) {
      const start = at;
      while (isDigit(observed[at])) at++;
      if (at === start) return false;
    }
    if (!observed.startsWith(part, at)) return false;
    at += part.length;
  }
  return at === observed.length;
}

/** This function tells if the outcome `observed` agrees with the pin `pin`. */
export function pinHolds(pin: OutcomePin, observed: string): boolean {
  if (pin.rule === "measured") return pin.outcomes.some((template) => measuredHolds(template, observed));
  return pin.outcomes.includes(observed);
}

/** This function gives the pin of one record of the file. */
function pinOf(report: string, record: PinRecord): OutcomePin {
  const rules = [record.outcome, record.oneOf, record.measured].filter((one) => one !== undefined).length;
  if (rules !== 1) throw new Error(`The pin "${report}: ${record.line}" has ${String(rules)} of the fields outcome, oneOf and measured. It needs 1.`);
  const reason = record.reason === undefined ? {} : { reason: record.reason };
  if (record.oneOf !== undefined) return { report, line: record.line, rule: "one-of", outcomes: record.oneOf, ...reason };
  if (record.measured !== undefined) return { report, line: record.line, rule: "measured", outcomes: [record.measured], ...reason };
  return { report, line: record.line, rule: "exact", outcomes: [record.outcome ?? ""], ...reason };
}

/** This function gives the record of the file for the pin `pin`. */
function pinRecordOf(pin: OutcomePin): PinRecord {
  const reason = pin.reason === undefined ? {} : { reason: pin.reason };
  if (pin.rule === "one-of") return { line: pin.line, oneOf: pin.outcomes, ...reason };
  if (pin.rule === "measured") return { line: pin.line, measured: pin.outcomes[0] ?? "", ...reason };
  return { line: pin.line, outcome: pin.outcomes[0] ?? "", ...reason };
}

/**
 * This function gives the pins of the file `file`, as records with their report.
 *
 * @throws Error when a record has no rule, or more than one rule
 */
export function pinsOf(file: PinsFile): OutcomePins {
  const pins = Object.entries(file.reports).flatMap(([report, records]) => records.map((record) => pinOf(report, record)));
  return { sources: file.sources, skip: file.skip, pins };
}

/**
 * This function gives each problem of the pins themselves. These are problems:
 *
 * - two pins of one line,
 * - a pin with the rule `one-of` and fewer than 2 different texts,
 * - a pin with the rule `measured` and no mark `{ms}`, or with a digit or a mark immediately after a mark,
 * - a pin with the rule `one-of` or `measured` and no reason,
 * - a pin of a report that a skip rule takes out of the gate.
 */
export function pinSetProblems(pins: OutcomePins): string[] {
  const problems: string[] = [];
  const seen = new Map<string, Set<string>>();
  for (const pin of pins.pins) {
    const name = `${pin.report}: ${pin.line}`;
    const lines = seen.get(pin.report) ?? new Set<string>();
    if (lines.has(pin.line)) problems.push(`${name}: the line has 2 pins.`);
    seen.set(pin.report, lines.add(pin.line));
    if (pin.rule === "one-of" && new Set(pin.outcomes).size < 2) problems.push(`${name}: the rule one-of needs 2 different texts or more.`);
    if (pin.rule === "measured") {
      if (!pin.outcomes.every((one) => one.includes(MEASURED_MARK))) problems.push(`${name}: the rule measured needs the mark ${MEASURED_MARK}.`);
      if (pin.outcomes.some((one) => /\{ms\}(?:\d|\{ms\})/.test(one))) problems.push(`${name}: a digit or a mark comes immediately after a mark ${MEASURED_MARK}, so no outcome agrees.`);
    }
    if (pin.rule !== "exact" && (pin.reason ?? "") === "") problems.push(`${name}: the rule ${pin.rule} needs a reason.`);
    if (isSkipped(pin.report, pins.skip)) problems.push(`${name}: a skip rule takes the report out of the gate.`);
  }
  return problems;
}

/**
 * This function gives each problem of the report `report` with the results `results`. A problem is a fail whose
 * outcome does not agree with its pin, a fail with no pin, or a pin with no fail. A report with the prefix of a skip
 * rule has no problem.
 */
export function pinProblems<R>(report: string, results: Iterable<R>, pins: OutcomePins, reader: PinReader<R>): PinProblem[] {
  if (isSkipped(report, pins.skip)) return [];
  const ofReport = new Map(pins.pins.filter((pin) => pin.report === report).map((pin) => [pin.line, pin]));
  const problems: PinProblem[] = [];
  const failed = new Set<string>();
  for (const result of results) {
    if (!reader.failed(result)) continue;
    const line = reader.line(result);
    const observed = reader.observation(result);
    const pin = ofReport.get(line);
    failed.add(line);
    if (pin === undefined) problems.push({ kind: "unpinned", report, line, observed });
    else if (!pinHolds(pin, observed)) problems.push({ kind: "changed", report, line, pin, observed });
  }
  for (const pin of ofReport.values()) if (!failed.has(pin.line)) problems.push({ kind: "gone", report, line: pin.line, pin });
  return problems;
}

/** This function gives one line of text for a problem: its kind, its line, the pin and the outcome of the run. */
export function pinProblemText(problem: PinProblem): string {
  const pin = problem.pin === undefined ? "no pin" : `pin ${problem.pin.rule} ${JSON.stringify(problem.pin.outcomes)}`;
  const observed = problem.observed === undefined ? "no fail" : `outcome ${JSON.stringify(problem.observed)}`;
  return `${problem.kind}: ${problem.line}: ${pin}, ${observed}`;
}

/** The error of the gate. It holds the report and each problem as a record. */
export class OutcomePinError extends Error {
  override readonly name: string = "OutcomePinError";
  readonly report: string;
  readonly problems: readonly PinProblem[];

  constructor(report: string, problems: readonly PinProblem[]) {
    super([`The report "${report}" breaks its outcome pins. The count of the problems is ${String(problems.length)}:`, ...problems.map(pinProblemText)].join("\n"));
    this.report = report;
    this.problems = problems;
  }
}

/**
 * This function starts the gate of the pins on one report.
 *
 * @throws OutcomePinError when the report has a problem
 */
export function holdOutcomePins<R>(report: string, results: Iterable<R>, pins: OutcomePins, reader: PinReader<R>): void {
  const problems = pinProblems(report, results, pins, reader);
  if (problems.length > 0) throw new OutcomePinError(report, problems);
}

/** The reports of one run: the name of each report, and its results. */
export interface RunReports<R> {
  readonly source: PinSource;
  readonly reports: ReadonlyMap<string, readonly R[]>;
}

/**
 * This function gives the template of `outcomes` when they differ only in measured times: in the numbers before the
 * text " ms". It gives undefined when they differ in another part.
 */
function measuredTemplate(outcomes: readonly string[]): string | undefined {
  const split = outcomes.map((one) => one.split(/(\d+)(?= ms)/));
  const first = split[0];
  if (first === undefined || split.some((parts) => parts.length !== first.length)) return undefined;
  const parts = first.map((part, index) => {
    if (split.every((one) => one[index] === part)) return part;
    return index % 2 === 1 ? MEASURED_MARK : undefined;
  });
  return parts.includes(undefined) ? undefined : parts.join("");
}

/** This function gives the record of a line with the outcomes `seen` and the pin `old` of an earlier file. */
function mergedPinRecord(line: string, seen: readonly string[], old: OutcomePin | undefined): PinRecord {
  const counts = new Map<string, number>();
  for (const one of seen) counts.set(one, (counts.get(one) ?? 0) + 1);
  const distinct = [...counts.keys()];
  if (old !== undefined && old.rule !== "exact" && distinct.every((one) => pinHolds(old, one))) return pinRecordOf(old);
  if (distinct.length === 1) return { line, outcome: distinct[0] ?? "" };
  const template = measuredTemplate(distinct);
  if (template !== undefined) return { line, measured: template, reason: `The outcome holds a measured time. ${String(seen.length)} runs gave ${String(distinct.length)} different times.` };
  const texts = [...counts.values()].map((count, index) => `${String(count)} for the text ${String(index + 1)}`);
  return { line, oneOf: distinct, reason: `${String(seen.length)} runs gave ${String(distinct.length)} outcomes: ${texts.join(", ")}.` };
}

/** The input of `pinsFromRuns`. */
export interface PinBuild<R> {
  /** The reports of one or more runs, the earliest run first. */
  readonly runs: readonly RunReports<R>[];
  readonly reader: PinReader<R>;
  /** The pins of the earlier file. The default is no pin and no skip rule. */
  readonly before?: OutcomePins;
  /** The skip rules of the new file. The default is the rules of `before`. */
  readonly skip?: readonly PinSkip[];
}

/**
 * This function gives the file of the pins of the fails of `runs`. A line with one outcome in each run gets the rule
 * `exact`. A line whose outcomes differ only in measured times gets the rule `measured`. Another line with more than
 * one outcome gets the rule `one-of`. A pin of `before` with the rule `measured` or `one-of` keeps its rule and its
 * reason, when it agrees with each new outcome. The lines keep the order of the cells of the earliest report.
 *
 * A report of `before` that no run has keeps its pins, and the sources of `before` stay. For example, a test can stop
 * at the gate of its first report, and then it writes no later report. A report that a run has with no fail loses its
 * pins.
 *
 * @throws Error when two fails of one report of one run have one line and different outcomes, because one pin holds one cell
 */
export function pinsFromRuns<R>(build: PinBuild<R>): PinsFile {
  const { runs, reader } = build;
  const before = build.before ?? { sources: [], skip: [], pins: [] };
  const skip = build.skip ?? before.skip;
  const old = new Map<string, Map<string, OutcomePin>>();
  for (const pin of before.pins) old.set(pin.report, (old.get(pin.report) ?? new Map<string, OutcomePin>()).set(pin.line, pin));
  const names = new Set(runs.flatMap((run) => [...run.reports.keys()]));
  const kept = [...old.keys()].filter((name) => !names.has(name) && !isSkipped(name, skip));
  const records = new Map<string, PinRecord[]>(kept.map((name) => [name, [...(old.get(name)?.values() ?? [])].map(pinRecordOf)]));
  for (const name of names) {
    if (isSkipped(name, skip)) continue;
    const outcomes = new Map<string, string[]>();
    for (const run of runs) {
      const lines = new Map<string, string>();
      for (const result of run.reports.get(name) ?? []) {
        if (!reader.failed(result)) continue;
        const line = reader.line(result);
        const observed = reader.observation(result);
        const other = lines.get(line);
        if (other === observed) continue;
        if (other !== undefined) throw new Error(`The report "${name}" of the run ${String(run.source.run)} has 2 outcomes on the line "${line}". Give each cell a different line.`);
        lines.set(line, observed);
        const seen = outcomes.get(line) ?? [];
        seen.push(observed);
        outcomes.set(line, seen);
      }
    }
    if (outcomes.size > 0) records.set(name, [...outcomes].map(([line, seen]) => mergedPinRecord(line, seen, old.get(name)?.get(line))));
  }
  const fresh = runs.map((run) => run.source);
  const sources = kept.length === 0 ? fresh : [...before.sources.filter((one) => !fresh.some((other) => other.run === one.run)), ...fresh];
  const reports = Object.fromEntries([...records].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { sources, skip, reports };
}
