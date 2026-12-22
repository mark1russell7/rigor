// The work of the bin `rigor-flip`: it reads flips from a JSON file and runs them. The bin gives the reads and the
// writes, so a test can give fakes.
import { flipReport, runFlip, type Flip, type FlipCommand, type FlipEdit, type FlipFault, type FlipOptions, type FlipText } from "./flip.ts";

/** The input and output of `runFlips`. */
export interface FlipsIo {
  /** This function gives the text of a local file. */
  readonly read: (path: string) => Promise<string>;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** This function adds Markdown to the summary of the job, when the job has one. */
  readonly summary?: (markdown: string) => Promise<void>;
  /** The options of each flip, for example a signal. */
  readonly options?: Pick<FlipOptions, "root" | "signal">;
}

export const FLIPS_USAGE = `Usage: rigor-flip [--file <path>] [--only <gate>] [--timeout-minutes <count>]

The command runs the flip tests of a JSON file. The check of each gate must pass on the clean copy. Each fault must turn
the check red, and the output of that run must have the reasons of the fault.
  --file             the file of the flips. The default is flips.json.
  --only             the name of one gate of the file.
  --timeout-minutes  the time limit of each command. The default is 20.
It exits with 1 when a fault does not hold, and with 2 for a bad argument or a bad file.
`;

/** An error in the arguments or in the file of the flips. */
export class FlipFileError extends Error {}

type Fields = Readonly<Record<string, unknown>>;

/** This function gives the fields of an object, and refuses a field that is not in `known`. A wrong name can hide a reason. */
function fields(value: unknown, at: string, known: readonly string[]): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new FlipFileError(`${at} is not an object.`);
  for (const key of Object.keys(value)) if (!known.includes(key)) throw new FlipFileError(`${at} has the unknown field ${JSON.stringify(key)}. The fields are ${known.join(", ")}.`);
  return value as Fields;
}

function text(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new FlipFileError(`${at} is not a text, or it is empty.`);
  return value;
}

function list(value: unknown, at: string): readonly unknown[] {
  if (!Array.isArray(value) || value.length === 0) throw new FlipFileError(`${at} is not a list with one item or more.`);
  return value;
}

/** A text of the file: a literal text, or `{ "pattern": "..." }` for a regular expression. */
function flipText(value: unknown, at: string): FlipText {
  if (typeof value === "string") return text(value, at);
  const pattern = text(fields(value, at, ["pattern"])["pattern"], `${at}.pattern`);
  try {
    return new RegExp(pattern);
  } catch (error) {
    throw new FlipFileError(`${at}.pattern is not a regular expression.`, { cause: error });
  }
}

function command(value: unknown, at: string): FlipCommand {
  const from = fields(value, at, ["argv", "cwd", "env"]);
  const argv = list(from["argv"], `${at}.argv`).map((item, index) => {
    if (typeof item !== "string") throw new FlipFileError(`${at}.argv[${index}] is not a text.`);
    return item;
  });
  const env = from["env"] === undefined ? undefined : (from["env"] as Fields);
  if (env !== undefined && (typeof env !== "object" || env === null || Object.values(env).some((item) => typeof item !== "string"))) throw new FlipFileError(`${at}.env is not an object of texts.`);
  return {
    argv: argv as [string, ...string[]],
    ...(from["cwd"] === undefined ? {} : { cwd: text(from["cwd"], `${at}.cwd`) }),
    ...(env === undefined ? {} : { env: env as Readonly<Record<string, string>> }),
  };
}

function edit(value: unknown, at: string): FlipEdit {
  const from = fields(value, at, ["file", "from", "to", "text"]);
  const file = text(from["file"], `${at}.file`);
  if (from["text"] !== undefined) {
    if (typeof from["text"] !== "string" || from["from"] !== undefined || from["to"] !== undefined) throw new FlipFileError(`${at} needs the field text alone, or the fields from and to.`);
    return { file, text: from["text"] };
  }
  if (typeof from["to"] !== "string") throw new FlipFileError(`${at}.to is not a text.`);
  if (typeof from["from"] !== "string" || from["from"] === "") throw new FlipFileError(`${at}.from is not a text, or it is empty.`);
  return { file, from: from["from"], to: from["to"] };
}

function fault(value: unknown, at: string): FlipFault {
  const from = fields(value, at, ["name", "reasons", "edits", "check"]);
  if (from["edits"] === undefined && from["check"] === undefined) throw new FlipFileError(`${at} has no edits and no check of its own, so it is not a fault.`);
  return {
    name: text(from["name"], `${at}.name`),
    reasons: list(from["reasons"], `${at}.reasons`).map((item, index) => flipText(item, `${at}.reasons[${index}]`)),
    ...(from["edits"] === undefined ? {} : { edits: list(from["edits"], `${at}.edits`).map((item, index) => edit(item, `${at}.edits[${index}]`)) }),
    ...(from["check"] === undefined ? {} : { check: command(from["check"], `${at}.check`) }),
  };
}

/**
 * This function gives the flips of a JSON file: `{ "flips": [ … ] }`, with the fields of `Flip`. A reason is a literal
 * text, or `{ "pattern": "…" }`. It throws a `FlipFileError` that names the bad field.
 */
export function parseFlips(json: string, source = "flips.json"): readonly Flip[] {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (error) {
    throw new FlipFileError(`${source} is not JSON.`, { cause: error });
  }
  const flips = list(fields(value, source, ["$schema", "flips"])["flips"], `${source}: flips`).map((item, index): Flip => {
    const at = `${source}: flips[${index}]`;
    const from = fields(item, at, ["gate", "check", "prepare", "passes", "faults"]);
    return {
      gate: text(from["gate"], `${at}.gate`),
      check: command(from["check"], `${at}.check`),
      ...(from["prepare"] === undefined ? {} : { prepare: command(from["prepare"], `${at}.prepare`) }),
      ...(from["passes"] === undefined ? {} : { passes: flipText(from["passes"], `${at}.passes`) }),
      faults: list(from["faults"], `${at}.faults`).map((one, place) => fault(one, `${at}.faults[${place}]`)),
    };
  });
  const gates = flips.map((flip) => flip.gate);
  const twice = gates.find((gate, index) => gates.indexOf(gate) !== index);
  if (twice !== undefined) throw new FlipFileError(`${source} has the gate ${JSON.stringify(twice)} two times.`);
  return flips;
}

/** This function parses the arguments, and throws a `FlipFileError` with the usage for a bad argument. */
function parseArguments(argv: readonly string[]): { readonly file: string; readonly only?: string; readonly timeoutMs?: number } {
  const flags = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index]!;
    const value = argv[index + 1];
    if (!["--file", "--only", "--timeout-minutes"].includes(name) || value === undefined) throw new FlipFileError(`The argument ${name} is not known or has no value.\n\n${FLIPS_USAGE}`);
    flags.set(name, value);
  }
  const only = flags.get("--only");
  const minutes = flags.get("--timeout-minutes");
  if (minutes !== undefined && !(Number(minutes) > 0)) throw new FlipFileError(`--timeout-minutes needs a number above 0, not ${JSON.stringify(minutes)}.`);
  return {
    file: flags.get("--file") ?? "flips.json",
    ...(only === undefined ? {} : { only }),
    ...(minutes === undefined ? {} : { timeoutMs: Number(minutes) * 60_000 }),
  };
}

/** This function runs the bin `rigor-flip`, and gives its exit code: 0 when each fault holds, 1 when one does not. */
export async function runFlips(argv: readonly string[], io: FlipsIo): Promise<number> {
  const { file, only, timeoutMs } = parseArguments(argv);
  const all = parseFlips(await io.read(file), file);
  const flips = only === undefined ? all : all.filter((flip) => flip.gate === only);
  if (flips.length === 0) throw new FlipFileError(`${file} has no gate ${JSON.stringify(only)}. The gates are ${all.map((flip) => flip.gate).join(", ")}.`);
  let holds = true;
  for (const flip of flips) {
    const result = await runFlip(flip, {
      ...io.options,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      onRun: (name, run) => io.stdout(`::group::${flip.gate}: ${name} (exit ${run.code ?? "none"})\n${run.output.replace(/\n?$/, "\n")}::endgroup::\n`),
    });
    holds &&= result.holds;
    const report = flipReport(result);
    if (result.holds) io.stdout(report);
    else io.stderr(report);
    await io.summary?.(`${report}\n`);
  }
  return holds ? 0 : 1;
}
