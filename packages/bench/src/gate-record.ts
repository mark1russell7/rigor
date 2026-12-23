/**
 * The record of one gate run (`gate-run/1`). A gate line and a verdict file stay in the log of one job. A record keeps
 * the outcome, the value, the interval and the limit of each case as data. A workflow uploads the folder of the records
 * as an artifact. The name of the artifact starts with `gate-run`. Thus a reader outside the job can get the newest run of each gate.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BudgetVerdict } from "./budget.ts";
import type { BenchEnv } from "./fresh.ts";
import type { GateOutcome } from "./gate.ts";
import { isBlock, isNoRead } from "./gate-line.ts";
import type { LimitVerdict } from "./limit.ts";

/** The schema of a gate record. */
export const GATE_RECORD_SCHEMA = "gate-run/1";

/** The start of the name of each artifact that holds gate records. A reader lists the artifacts with this start. */
export const GATE_RECORD_ARTIFACT = "gate-run";

/**
 * The kind of a row of a gate run.
 * - `gate`: the row measures the change. It decides the outcome and the margin of the run.
 * - `catch`: the row measures the change with a known loss in it. It shows that the gate sees such a loss, so a block is its good result.
 */
export type GateRowKind = "gate" | "catch";

/**
 * The record of one case of a gate run. The claim of each case is "the measure is at most the limit".
 * - The field `outcome` is a word of a verdict, as `CaseRead` gives it. The words `beyond` and `slower` are blocks.
 * - The field `high` is the end of the interval that decides the claim. Without an interval, the value decides.
 */
export interface GateRecordCase {
  readonly case: string;
  readonly outcome: string;
  /** The point value of the measure, for example the median ratio of the two arms. */
  readonly value?: number;
  /** The low end of the interval of the measure. */
  readonly low?: number;
  /** The high end of the interval of the measure. The margin uses it. */
  readonly high?: number;
  /** The largest value that the claim permits. */
  readonly limit?: number;
  /** The unit of the value, the interval and the limit, for example `ratio` or `ms`. */
  readonly unit?: string;
  /** The kind of the row. A row with no kind is a gate row. */
  readonly kind?: GateRowKind;
}

/** The record of one gate run. */
export interface GateRecord {
  readonly schema: typeof GATE_RECORD_SCHEMA;
  /** The id of the gate. It does not change between runs, so a reader can find the newest run of each gate. */
  readonly gate: string;
  /** The name of the gate for a person. */
  readonly title?: string;
  /** The outcome of the run: a block decides before a no-read, and a run with no cases is a no-read. */
  readonly outcome: GateOutcome;
  /** The value is `true` when the gate decides the check of the run. */
  readonly enforced: boolean;
  /** The time of the run, an ISO time. */
  readonly at: string;
  /** The repository, as `owner/name`. */
  readonly repo?: string;
  /** The commit that the run measured. */
  readonly commit?: string;
  /** The address of the run. */
  readonly run?: string;
  /** The computer of the run, as `benchEnv({ speed: true })` of the entry `/fresh` gives it. */
  readonly env?: BenchEnv;
  readonly cases: readonly GateRecordCase[];
}

/** The input of `gateRecord`. The function gives the schema and the outcome. */
export interface GateRecordInput {
  readonly gate: string;
  readonly title?: string;
  /** The default is `false`. */
  readonly enforced?: boolean;
  /** The time of the run. */
  readonly at: Date | string;
  readonly repo?: string;
  readonly commit?: string;
  readonly run?: string;
  readonly env?: BenchEnv;
  readonly cases: readonly GateRecordCase[];
}

/** The repository, the commit and the run of a GitHub Actions job. */
export interface GateRunPlace {
  readonly repo?: string;
  readonly commit?: string;
  readonly run?: string;
}

const NUMBER_FIELDS = ["value", "low", "high", "limit"] as const;
const CASE_FIELDS: ReadonlySet<string> = new Set(["case", "outcome", ...NUMBER_FIELDS, "unit", "kind"]);
const ROW_KINDS: ReadonlySet<unknown> = new Set<GateRowKind>(["gate", "catch"]);
const RECORD_FIELDS: ReadonlySet<string> = new Set(["schema", "gate", "title", "outcome", "enforced", "at", "repo", "commit", "run", "env", "cases"]);
const OUTCOMES: ReadonlySet<string> = new Set<GateOutcome>(["pass", "block", "no read"]);

/** This function tells if a value is the kind of a row. */
export function isGateRowKind(value: unknown): value is GateRowKind {
  return ROW_KINDS.has(value);
}

/** This function gives the gate rows of a record. Use it before you compare the values of runs, so that no injected loss reads as a move. */
export function gateRows(record: Pick<GateRecord, "cases">): GateRecordCase[] {
  return record.cases.filter((c) => c.kind !== "catch");
}

/**
 * This function gives the rows that decide the outcome of a run.
 * - Each gate row stays as it is.
 * - A catch row that blocks goes away, because the gate saw the injected loss.
 * - Each other catch row becomes a no-read, because its gate did not see the loss. The same is true when the run has no gate row.
 */
export function decidingRows<Row extends Pick<GateRecordCase, "outcome" | "kind">>(cases: readonly Row[]): Row[] {
  const measured = cases.some((c) => c.kind !== "catch");
  return cases.flatMap((c) => (c.kind !== "catch" ? [c] : measured && isBlock(c.outcome) ? [] : [{ ...c, outcome: "no read" }]));
}

/**
 * This function gives the outcome of a gate run from the words of its cases. The rows of `decidingRows` decide it.
 * - The result is "block" when a gate row is a block, and else "no read" when a row is a no-read.
 * - A run with no cases is "no read". Each other run is "pass".
 */
export function gateRecordOutcome(cases: readonly Pick<GateRecordCase, "outcome" | "kind">[]): GateOutcome {
  const rows = decidingRows(cases);
  if (rows.some((c) => isBlock(c.outcome))) return "block";
  if (rows.length === 0 || rows.some((c) => isNoRead(c.outcome))) return "no read";
  return "pass";
}

/** This function gives the repository, the commit and the address of the run from the variables of a GitHub Actions job. */
export function gateRunPlace(env: Readonly<Record<string, string | undefined>>): GateRunPlace {
  const repo = env["GITHUB_REPOSITORY"] || undefined;
  const commit = env["GITHUB_SHA"] || undefined;
  const server = env["GITHUB_SERVER_URL"] || "https://github.com";
  const id = env["GITHUB_RUN_ID"] || undefined;
  const run = repo !== undefined && id !== undefined ? `${server}/${repo}/actions/runs/${id}` : undefined;
  return { ...(repo === undefined ? {} : { repo }), ...(commit === undefined ? {} : { commit }), ...(run === undefined ? {} : { run }) };
}

/**
 * This function gives the record of a gate run, and checks it with `readGateRecord`.
 *
 * @throws RangeError when the input does not make a record of `gate-run/1`
 */
export function gateRecord(input: GateRecordInput): GateRecord {
  const at = input.at instanceof Date ? input.at.toISOString() : input.at;
  const record = {
    schema: GATE_RECORD_SCHEMA,
    gate: input.gate,
    ...(input.title === undefined ? {} : { title: input.title }),
    outcome: gateRecordOutcome(input.cases),
    enforced: input.enforced ?? false,
    at,
    ...(input.repo === undefined ? {} : { repo: input.repo }),
    ...(input.commit === undefined ? {} : { commit: input.commit }),
    ...(input.run === undefined ? {} : { run: input.run }),
    ...(input.env === undefined ? {} : { env: input.env }),
    cases: input.cases.map((c) => ({ ...c })),
  };
  return readGateRecord(record);
}

/** This function gives the record cases of a limit verdict. The value is the ratio, and the interval is the floor and the bound of each case. */
export function limitRecordCases(verdict: Pick<LimitVerdict, "limit" | "cases">): GateRecordCase[] {
  return verdict.cases.map((c) => ({ case: c.case, outcome: c.outcome, value: c.ratio, low: c.floor, high: c.bound, limit: verdict.limit, unit: "ratio" }));
}

/** This function gives the record cases of a budget verdict. The value is the median, with the interval of the median. */
export function budgetRecordCases(verdict: Pick<BudgetVerdict, "limit" | "cases">, unit?: string): GateRecordCase[] {
  return verdict.cases.map((c) => ({ case: c.case, outcome: c.outcome, value: c.median, low: c.low, high: c.high, limit: verdict.limit, ...(unit === undefined ? {} : { unit }) }));
}

/**
 * This function gives the margin of a case to its limit, as a share of the limit: `(limit - high) / limit`.
 * - Without `high`, the value decides. A negative margin is a case above its limit.
 * - The result is undefined when the case has no limit, no value and no high end, or a limit of 0.
 */
export function gateCaseMargin(c: GateRecordCase): number | undefined {
  const top = c.high ?? c.value;
  if (c.limit === undefined || top === undefined || c.limit === 0) return undefined;
  return (c.limit - top) / Math.abs(c.limit);
}

/** This function gives the smallest margin of the gate rows of a record, or undefined when no gate row has a margin. */
export function gateRecordMargin(record: Pick<GateRecord, "cases">): number | undefined {
  let least: number | undefined;
  for (const c of gateRows(record)) {
    const margin = gateCaseMargin(c);
    if (margin !== undefined && (least === undefined || margin < least)) least = margin;
  }
  return least;
}

/**
 * This function reads a gate record from a parsed JSON value. It refuses a field that `gate-run/1` does not know.
 *
 * @throws RangeError when the value is not a record of `gate-run/1`, or when its outcome is not the outcome of its cases
 */
export function readGateRecord(value: unknown): GateRecord {
  const fail = (what: string): never => {
    throw new RangeError(`readGateRecord: ${what}.`);
  };
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObject(value)) return fail("the record is not an object");
  for (const key of Object.keys(value)) if (!RECORD_FIELDS.has(key)) fail(`the field ${key} is not known`);
  if (value["schema"] !== GATE_RECORD_SCHEMA) fail(`the schema is not ${GATE_RECORD_SCHEMA}`);
  const text = (v: unknown, name: string, optional: boolean): void => {
    if (v === undefined && optional) return;
    if (typeof v !== "string" || v === "") fail(`the field ${name} is not a text`);
  };
  text(value["gate"], "gate", false);
  for (const name of ["title", "repo", "commit", "run"]) text(value[name], name, true);
  text(value["at"], "at", false);
  if (Number.isNaN(Date.parse(value["at"] as string))) fail("the field at is not a time");
  if (typeof value["enforced"] !== "boolean") fail("the field enforced is not a boolean");
  if (typeof value["outcome"] !== "string" || !OUTCOMES.has(value["outcome"])) fail("the field outcome is not pass, block or no read");
  const env = value["env"];
  if (env !== undefined) {
    if (!isObject(env)) return fail("the field env is not an object");
    for (const name of ["cpu", "os", "arch", "node"]) text(env[name], `env.${name}`, false);
    if (!Number.isSafeInteger(env["cores"]) || (env["cores"] as number) < 0) fail("the field env.cores is not a count");
    const speed = env["speed"];
    if (speed !== undefined && !(isObject(speed) && typeof speed["format"] === "string" && Number.isFinite(speed["ms"]))) fail("the field env.speed is not a speed probe");
  }
  const cases = value["cases"];
  if (!Array.isArray(cases)) return fail("the field cases is not a list");
  cases.forEach((c: unknown, i) => {
    if (!isObject(c)) return fail(`the case ${i} is not an object`);
    for (const key of Object.keys(c)) if (!CASE_FIELDS.has(key)) fail(`the field ${key} of the case ${i} is not known`);
    text(c["case"], `case of the case ${i}`, false);
    text(c["outcome"], `outcome of the case ${i}`, false);
    text(c["unit"], `unit of the case ${i}`, true);
    if (c["kind"] !== undefined && !isGateRowKind(c["kind"])) fail(`the field kind of the case ${i} is not gate or catch`);
    for (const name of NUMBER_FIELDS) {
      const n = c[name];
      if (n !== undefined && (typeof n !== "number" || !Number.isFinite(n))) fail(`the field ${name} of the case ${i} is not a finite number`);
    }
    return undefined;
  });
  const record = value as unknown as GateRecord;
  const outcome = gateRecordOutcome(record.cases);
  if (record.outcome !== outcome) fail(`the outcome is ${record.outcome}, but the cases give ${outcome}`);
  return record;
}

/** This function gives the file name of the record of a gate. Each character of the id that is not a letter, a digit, `.`, `_` or `-` becomes `-`. */
export function gateRecordFile(gate: string): string {
  return `${gate.replace(/[^A-Za-z0-9._-]/g, "-")}.json`;
}

/**
 * This function writes a gate record as JSON into a folder, and gives the path of the file.
 * - The default folder is the variable `GATE_RECORD_DIR`. With no folder, the function writes nothing and gives undefined.
 * - The function makes the folder when it does not exist. A second record of the same gate replaces the first.
 */
export function writeGateRecord(record: GateRecord, dir: string | undefined = process.env["GATE_RECORD_DIR"]): string | undefined {
  if (dir === undefined || dir === "") return undefined;
  mkdirSync(dir, { recursive: true });
  const path = join(dir, gateRecordFile(record.gate));
  writeFileSync(path, `${JSON.stringify(readGateRecord(record), null, 2)}\n`);
  return path;
}
