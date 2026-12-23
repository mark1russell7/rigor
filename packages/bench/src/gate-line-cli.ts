/**
 * The command line of `rigor-gate-line`. A shell step of a workflow gives the reads and the options as JSON, and the
 * command writes the gate line with `writeGateLine`. The work is in this file, so a test can start the same command.
 */
import { textLines } from "@mark1russell7/text/lines";

import { type CaseRead, type GateLineOptions, type JobEnv, type JobModel, gateLine, jobModels, writeGateLine, writeGateVerdict } from "./gate-line.ts";
import { type GateRecordCase, decidingRows, gateRecord, gateRunPlace, isGateRowKind, writeGateRecord } from "./gate-record.ts";
import type { ArmModels } from "./model.ts";

/** The help text of `rigor-gate-line`. */
export const GATE_LINE_HELP: string = `rigor-gate-line: the check line of a gate read, as an annotation and a line of the step summary.

  rigor-gate-line [--from <file>] [--reads <file>] [--stream stdout|stderr] [--summary <file>] [--verdict <file>] [--record-dir <dir>]

  --from <file>      the JSON document. Without it, the command reads the standard input.
  --reads <file>     the reads, one JSON object on each line. The document then has no "reads". The command
                     reads this file line by line, so the file has no limit on its size.
  --stream <name>    the stream of the annotation: stdout (the default) or stderr.
  --summary <file>   the file of the step summary. The default is the variable GITHUB_STEP_SUMMARY.
  --verdict <file>   the verdict file of the gate job. The default is the variable GATE_VERDICT_FILE.
  --record-dir <dir> the folder of the gate records (gate-run/1). The default is the variable GATE_RECORD_DIR.
  --help             this text.

  The JSON document:
    { "gate": "store-gate", "reads": [{ "case": "read-1", "outcome": "beyond", "value": 1.2, "high": 1.3, "limit": 1.1, "unit": "ratio" }],
      "options": { "title": "store gate", "enforced": false, "reason": "too few rounds", "models": ... },
      "jobs": [{ "cpu": "AMD EPYC 7763", "cores": 4 }], "cores": true }
  "jobs" gives the models of jobModels when "options" has no "models". With "cores": true, the line names the cores.

  An enforced read adds one line to the verdict file: pass, block or no-read. A read that only reports adds no line.

  With a record folder, each read writes the record <gate>.json, also a read with no line. The id "gate" is
  optional, and the default is the title. The numbers "value", "low", "high" and "limit" and the text "unit" of
  each read are optional. The "kind" of a read is "gate" (the default) or "catch". A catch read has an injected loss: its
  block gives no line, and a catch read that does not block is a no read. A workflow uploads the folder as an artifact whose name starts with gate-run.

  The exit code is 0 for a line and for no line. The step decides its own exit. A bad input gives the exit code 2.
`;

/** The longest JSON document of `rigor-gate-line`: the string limit of V8 on 64-bit platforms, in UTF-16 code units. */
export const GATE_LINE_MAX_LENGTH = 536_870_888;

/** The inputs and outputs of `gateLineCli`. The bin gives the files and the streams of the process. */
export interface GateLineCliIo {
  /** This function gives the content of a file: its text, or its UTF-8 bytes in chunks of any size. */
  readonly readFile: (path: string) => string | Iterable<Uint8Array>;
  /** This function gives the content of the standard input, in the same two forms. */
  readonly readStdin: () => string | Iterable<Uint8Array>;
  /** The longest JSON document, in UTF-16 code units. A longer document gives the exit code 2, and the rest of its chunks is not read. The default is `GATE_LINE_MAX_LENGTH`. */
  readonly maxLength?: number;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The environment. The command reads `GITHUB_STEP_SUMMARY`, `GATE_VERDICT_FILE`, `GATE_RECORD_DIR` and the variables of the run from it. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** This function gives the time of the record. The default is the clock of the process. */
  readonly now?: () => Date;
}

interface CliFlags {
  from?: string;
  reads?: string;
  stream: "stdout" | "stderr";
  summary?: string;
  verdict?: string;
  recordDir?: string;
  help: boolean;
}

function flags(argv: readonly string[]): CliFlags {
  const out: CliFlags = { stream: "stdout", help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--help" || arg === "-h") {
      out.help = true;
      continue;
    }
    const eq = arg.indexOf("=");
    const name = eq < 0 ? arg : arg.slice(0, eq);
    if (name !== "--from" && name !== "--reads" && name !== "--stream" && name !== "--summary" && name !== "--verdict" && name !== "--record-dir") throw new Error(`unknown argument "${arg}"`);
    let value: string | undefined;
    if (eq >= 0) value = arg.slice(eq + 1);
    else {
      i += 1;
      value = argv[i];
    }
    if (value === undefined) throw new Error(`${name} needs a value`);
    if (name === "--from") out.from = value;
    else if (name === "--reads") out.reads = value;
    else if (name === "--summary") out.summary = value;
    else if (name === "--verdict") out.verdict = value;
    else if (name === "--record-dir") out.recordDir = value;
    else if (value === "stdout" || value === "stderr") out.stream = value;
    else throw new Error(`--stream is stdout or stderr, not "${value}"`);
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) throw new Error(`${name} is not a list of strings`);
  return value;
}

const READ_NUMBERS = ["value", "low", "high", "limit"] as const;

/** This function checks one read. `at` names its place in an error text, and `field` names one of its fields. */
function caseRead(r: unknown, at: string, field: (name: string) => string): GateRecordCase {
  if (!isRecord(r) || typeof r["case"] !== "string" || typeof r["outcome"] !== "string") throw new Error(`${at} has no string "case" and "outcome"`);
  const read: { -readonly [K in keyof GateRecordCase]: GateRecordCase[K] } = { case: r["case"], outcome: r["outcome"] };
  for (const name of READ_NUMBERS) {
    const n = r[name];
    if (n === undefined) continue;
    if (typeof n !== "number" || !Number.isFinite(n)) throw new Error(`${field(name)} is not a finite number`);
    read[name] = n;
  }
  if (r["unit"] !== undefined) {
    if (typeof r["unit"] !== "string" || r["unit"] === "") throw new Error(`${field("unit")} is not a text`);
    read.unit = r["unit"];
  }
  if (r["kind"] !== undefined) {
    if (!isGateRowKind(r["kind"])) throw new Error(`${field("kind")} is not gate or catch`);
    read.kind = r["kind"];
  }
  return read;
}

function caseReads(value: unknown): GateRecordCase[] {
  if (!Array.isArray(value)) throw new Error(`"reads" is not a list`);
  return value.map((r, i) => caseRead(r, `"reads"[${i}]`, (name) => `"reads"[${i}].${name}`));
}

/** This function reads the file of `--reads`: one JSON object on each line. It holds one line at a time as text. */
async function lineReads(content: string | Iterable<Uint8Array>): Promise<GateRecordCase[]> {
  const reads: GateRecordCase[] = [];
  for await (const line of textLines(typeof content === "string" ? [new TextEncoder().encode(content)] : content)) {
    const at = `the line ${reads.length + 1} of --reads`;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (error) {
      throw new Error(`${at} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    reads.push(caseRead(value, at, (name) => `${at}: "${name}"`));
  }
  return reads;
}

function models(value: unknown): ArmModels | JobModel[] {
  if (Array.isArray(value)) {
    return value.map((m, i) => {
      if (!isRecord(m) || typeof m["model"] !== "string" || !isCount(m["jobs"])) throw new Error(`"options.models"[${i}] has no string "model" and count "jobs"`);
      const cores = m["cores"];
      if (cores === undefined) return { model: m["model"], jobs: m["jobs"] };
      if (!isCount(cores)) throw new Error(`"options.models"[${i}].cores is not a count`);
      return { model: m["model"], cores, jobs: m["jobs"] };
    });
  }
  if (!isRecord(value) || typeof value["one"] !== "boolean") throw new Error(`"options.models" is not a list of job models or the models of two arms`);
  return { a: strings(value["a"], `"options.models.a"`), b: strings(value["b"], `"options.models.b"`), one: value["one"] };
}

function jobEnvs(value: unknown): JobEnv[] {
  if (!Array.isArray(value)) throw new Error(`"jobs" is not a list`);
  return value.map((j, i) => {
    if (!isRecord(j) || typeof j["cpu"] !== "string") throw new Error(`"jobs"[${i}] has no string "cpu"`);
    const cores = j["cores"];
    if (cores === undefined) return { cpu: j["cpu"] };
    if (!isCount(cores)) throw new Error(`"jobs"[${i}].cores is not a count`);
    return { cpu: j["cpu"], cores };
  });
}

/** This function joins the text of the document. A chunk can end inside a character. It stops at the first chunk after the limit. */
function documentText(content: string | Iterable<Uint8Array>, maxLength: number): string {
  const parts: string[] = [];
  let length = 0;
  const add = (text: string): void => {
    length += text.length;
    if (length > maxLength) throw new Error(`the input is longer than ${maxLength} UTF-16 code units`);
    parts.push(text);
  };
  if (typeof content === "string") add(content);
  else {
    const decoder = new TextDecoder();
    for (const chunk of content) add(decoder.decode(chunk, { stream: true }));
    add(decoder.decode());
  }
  return parts.join("");
}

/** This function reads the JSON document of the command: the reads and the options of `gateLine`. With `apart`, the reads are in a file of their own. */
function document(text: string, apart: boolean): { gate: string; reads: GateRecordCase[]; options: GateLineOptions } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`the input is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(value)) throw new Error("the input is not a JSON object");
  if (apart && value["reads"] !== undefined) throw new Error(`give "reads" in the document or --reads, not both`);
  const o = value["options"];
  if (!isRecord(o) || typeof o["title"] !== "string") throw new Error(`"options" has no string "title"`);
  if (o["enforced"] !== undefined && typeof o["enforced"] !== "boolean") throw new Error(`"options.enforced" is not a boolean`);
  if (o["reason"] !== undefined && typeof o["reason"] !== "string") throw new Error(`"options.reason" is not a string`);
  if (value["cores"] !== undefined && typeof value["cores"] !== "boolean") throw new Error(`"cores" is not a boolean`);
  if (value["gate"] !== undefined && (typeof value["gate"] !== "string" || value["gate"] === "")) throw new Error(`"gate" is not a text`);
  if (o["models"] !== undefined && value["jobs"] !== undefined) throw new Error(`give "options.models" or "jobs", not both`);
  const from =
    o["models"] !== undefined ? models(o["models"]) : value["jobs"] !== undefined ? jobModels(jobEnvs(value["jobs"]), { cores: value["cores"] === true }) : undefined;
  const options: GateLineOptions = {
    title: o["title"],
    ...(o["enforced"] === undefined ? {} : { enforced: o["enforced"] }),
    ...(o["reason"] === undefined ? {} : { reason: o["reason"] }),
    ...(from === undefined ? {} : { models: from }),
  };
  return { gate: typeof value["gate"] === "string" ? value["gate"] : o["title"], reads: apart ? [] : caseReads(value["reads"]), options };
}

/**
 * This function is the command `rigor-gate-line`. It reads the JSON document, and writes the line with `writeGateLine`.
 * - With `--reads`, the reads come from a file with one JSON object on each line. The command reads it with `textLines`, line by line.
 * - An enforced read also writes its verdict with `writeGateVerdict`. A read that only reports writes no verdict.
 * - With a record folder, the command writes the record of the run with `writeGateRecord`, also for a read with no line.
 * - The exit code is 0 for a line and for no line, because the line informs. The step decides its own exit.
 * - A bad argument or a bad document gives the exit code 2, with the reason on the standard error.
 *
 * @param argv - The arguments after the name of the command.
 * @param io - The files, the streams and the environment.
 * @returns The exit code.
 */
export async function gateLineCli(argv: readonly string[], io: GateLineCliIo): Promise<number> {
  try {
    const f = flags(argv);
    if (f.help) {
      io.stdout(GATE_LINE_HELP);
      return 0;
    }
    const text = documentText(f.from === undefined ? io.readStdin() : io.readFile(f.from), io.maxLength ?? GATE_LINE_MAX_LENGTH);
    const { gate, reads: inside, options } = document(text, f.reads !== undefined);
    const reads = f.reads === undefined ? inside : await lineReads(io.readFile(f.reads));
    const write = f.stream === "stderr" ? io.stderr : io.stdout;
    const caseList: CaseRead[] = decidingRows(reads).map((r) => ({ case: r.case, outcome: r.outcome }));
    const line = gateLine(caseList, options);
    writeGateLine(line, { log: (text) => write(`${text}\n`), summary: f.summary ?? io.env["GITHUB_STEP_SUMMARY"] });
    // A read with no line passed in each case.
    if (options.enforced === true) writeGateVerdict(line?.outcome ?? "pass", f.verdict ?? io.env["GATE_VERDICT_FILE"]);
    const dir = f.recordDir ?? io.env["GATE_RECORD_DIR"];
    if (dir !== undefined && dir !== "") {
      const at = (io.now ?? (() => new Date()))();
      writeGateRecord(gateRecord({ gate, title: options.title, enforced: options.enforced === true, at, ...gateRunPlace(io.env), cases: reads }), dir);
    }
    return 0;
  } catch (error) {
    io.stderr(`rigor-gate-line: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}
