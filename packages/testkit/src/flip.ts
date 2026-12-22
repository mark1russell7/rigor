import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { Span } from "@opentelemetry/api";

/**
 * The flip test of a gate. A gate that cannot fail holds nothing, and a green run does not show that it can fail. A flip
 * starts the check on a clean copy, which must pass. Then it starts the check again with each fault. Each fault must turn
 * the check red, and the output of that run must state the reason. A check that is red for any other reason, for example
 * a crash or a failed install, does not hold the flip.
 *
 * `runFlip` runs one flip and `judgeFault` gives the verdict from the two runs. The bin `rigor-flip` reads flips from a
 * JSON file.
 */

/** A text that an output must have: a literal text, or a pattern. */
export type FlipText = string | RegExp;

/** A command: the program and its arguments. The runner starts it with no shell. */
export interface FlipCommand {
  readonly argv: readonly [string, ...string[]];
  /** The folder of the command. The default is the root of the flip. */
  readonly cwd?: string;
  /** Variables to add to the environment of this process. */
  readonly env?: Readonly<Record<string, string>>;
}

/** The result of one run of a check. The code `null` is a run with no exit code: a signal, a time limit or no start. */
export interface FlipRun {
  readonly code: number | null;
  /** The standard output and the standard error of the run, in the order of arrival. */
  readonly output: string;
}

/** A check: a command, or a function of the test process. */
export type FlipCheck = FlipCommand | (() => FlipRun | Promise<FlipRun>);

/** A change of one file for a fault. The runner puts the old bytes of the file back after the run. */
export type FlipEdit =
  | {
      readonly file: string;
      /** The exact text of the fault site. It must occur one time in the file. */
      readonly from: string;
      /** The text with the fault. */
      readonly to: string;
    }
  | {
      readonly file: string;
      /** The full text of the file with the fault. The file can be new. */
      readonly text: string;
    };

/** A fault of a stated size, and the reason that its red run must print. */
export interface FlipFault {
  /** The fault and its size, for example `one bundle 2 kB above its budget`. */
  readonly name: string;
  /** The texts that the output of the red run must have. It has one or more, and the clean run must not have them. */
  readonly reasons: readonly FlipText[];
  /** The changes of files that make the fault. */
  readonly edits?: readonly FlipEdit[];
  /** The check on a copy that has the fault, for a fault that is not an edit. The default is the check of the flip. */
  readonly check?: FlipCheck;
}

/** The flip test of one gate. */
export interface Flip {
  /** The name of the gate. */
  readonly gate: string;
  readonly check: FlipCheck;
  /** A command to start before each run of the check, and after the last fault. It is, for example, a build. */
  readonly prepare?: FlipCommand;
  /** A text that the clean run must have. It finds a filter that selects no test, which also exits with 0. */
  readonly passes?: FlipText;
  readonly faults: readonly FlipFault[];
}

/**
 * The verdict of one fault:
 *
 * - `holds`: the clean run passed, and the fault turned the check red for the stated reason.
 * - `clean-red`: the clean run failed, so the red run shows nothing.
 * - `clean-empty`: the clean run exited with 0, but it does not have the text `passes`.
 * - `reason-in-clean`: the clean run also has the text of the reason, so that text does not tell a red run from a green run.
 * - `stays-green`: the fault did not fail the check.
 * - `other-reason`: the check failed, but its output does not state the reason.
 * - `no-read`: a run gave no exit code, or the fault did not go in.
 */
export type FlipVerdict = "holds" | "clean-red" | "clean-empty" | "reason-in-clean" | "stays-green" | "other-reason" | "no-read";

/** The result of one fault. */
export interface FlipRow {
  readonly fault: string;
  readonly verdict: FlipVerdict;
  /** One sentence that tells what the runs gave. */
  readonly detail: string;
  readonly cleanCode: number | null;
  /** The exit code of the run with the fault. It is absent when that run did not start. */
  readonly faultCode?: number | null;
}

/** The result of a flip. */
export interface FlipResult {
  readonly gate: string;
  /** The value is `true` when the flip has one or more faults and each one holds. */
  readonly holds: boolean;
  readonly rows: readonly FlipRow[];
}

/** The options of `runFlip`. */
export interface FlipOptions {
  /** The folder of the relative paths. The default is the current folder. */
  readonly root?: string;
  /** The time limit in ms of each command. The default is 20 minutes. After it, the run is a `no-read`. */
  readonly timeoutMs?: number;
  /** A signal that stops the flip. The runner stops the command, puts the files back and rejects. */
  readonly signal?: AbortSignal;
  /** The runner gives each finished run to this function, for the log. */
  readonly onRun?: (name: string, run: FlipRun) => void;
}

const TIMEOUT_MS = 20 * 60_000;

/** This function tells if an output, with no colors, has a text. */
function has(output: string, text: FlipText): boolean {
  if (typeof text === "string") return output.includes(text);
  // A pattern with the flag g or y keeps its place between two calls of test()
  return new RegExp(text.source, text.flags.replace(/[gy]/g, "")).test(output);
}

const show = (text: FlipText): string => (typeof text === "string" ? JSON.stringify(text) : String(text));

/** This function gives the verdict of one fault from the clean run and the run with the fault. */
export function judgeFault(fault: Pick<FlipFault, "name" | "reasons">, clean: FlipRun, faulty: FlipRun, passes?: FlipText): FlipRow {
  const broken = judgeClean(fault, clean, passes);
  if (broken !== undefined) return broken;
  const row = (verdict: FlipVerdict, detail: string): FlipRow => ({ fault: fault.name, verdict, detail, cleanCode: clean.code, faultCode: faulty.code });
  if (faulty.code === null) return row("no-read", "The run with the fault gave no exit code.");
  if (faulty.code === 0) return row("stays-green", "The check passes with the fault.");
  const output = stripVTControlCharacters(faulty.output);
  const missing = fault.reasons.filter((reason) => !has(output, reason));
  if (missing.length > 0) return row("other-reason", `The check is red with the code ${faulty.code}, but it does not state ${missing.map(show).join(" and ")}.`);
  return row("holds", `The check is red with the code ${faulty.code}, and it states ${fault.reasons.map(show).join(" and ")}.`);
}

/** This function gives the row of a fault that the clean run alone breaks, or `undefined`. */
function judgeClean(fault: Pick<FlipFault, "name" | "reasons">, clean: FlipRun, passes: FlipText | undefined): FlipRow | undefined {
  // A fault with no reason holds for a crash, so it proves nothing
  if (fault.reasons.length === 0 || fault.reasons.some((reason) => typeof reason === "string" && reason.trim() === "")) {
    throw new RangeError(`The fault ${JSON.stringify(fault.name)} states no reason. Give the text that its red run must print.`);
  }
  const row = (verdict: FlipVerdict, detail: string): FlipRow => ({ fault: fault.name, verdict, detail, cleanCode: clean.code });
  if (clean.code === null) return row("no-read", "The clean run gave no exit code.");
  if (clean.code !== 0) return row("clean-red", `The clean run failed with the code ${clean.code}.`);
  const output = stripVTControlCharacters(clean.output);
  if (passes !== undefined && !has(output, passes)) return row("clean-empty", `The clean run passed, but it does not state ${show(passes)}.`);
  const early = fault.reasons.filter((reason) => has(output, reason));
  if (early.length > 0) return row("reason-in-clean", `The clean run also states ${early.map(show).join(" and ")}.`);
  return undefined;
}

/** This function stops a command and each process that it started: they can hold its output open. */
function killTree(child: ChildProcess): void {
  try {
    if (child.pid !== undefined && process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
    else child.kill("SIGKILL");
  } catch (error) {
    // The processes ended before the signal
    if ((error as { readonly code?: unknown }).code !== "ESRCH") throw error;
  }
}

/**
 * This function starts a command with no shell, and gives its code and its output. A time limit or a stop ends the
 * command first. Thus no process of a run reads a file after the runner puts it back.
 */
function runCommand(command: FlipCommand, root: string, options: FlipOptions): Promise<FlipRun> {
  const { signal, timeoutMs = TIMEOUT_MS } = options;
  signal?.throwIfAborted();
  const [program, ...args] = command.argv;
  return new Promise((done, fail) => {
    const chunks: Buffer[] = [];
    const child = spawn(program, args, {
      cwd: command.cwd === undefined ? root : resolve(root, command.cwd),
      env: { ...process.env, NO_COLOR: "1", ...command.env },
      stdio: ["ignore", "pipe", "pipe"],
      // A group of its own, so that killTree stops each process of the command
      detached: process.platform !== "win32",
    });
    let late = false;
    const stop = (): void => killTree(child);
    const timer = setTimeout(() => {
      late = true;
      stop();
    }, timeoutMs);
    signal?.addEventListener("abort", stop, { once: true });
    const end = (code: number | null, more = ""): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      if (signal?.aborted === true) fail(signal.reason as Error);
      else done({ code: late ? null : code, output: `${Buffer.concat(chunks).toString("utf8")}${late ? `The command passed its time limit of ${timeoutMs} ms.\n` : more}` });
    };
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.once("error", (error) => end(null, `${error.message}\n`));
    child.once("close", (code) => end(code));
  });
}

/** This function puts the edits in the files, and gives a function that puts the old bytes back. */
function applyEdits(edits: readonly FlipEdit[], root: string): () => void {
  const old = new Map<string, Buffer | undefined>();
  const restore = (): void => {
    for (const [path, bytes] of old) {
      if (bytes === undefined) rmSync(path, { force: true });
      else writeFileSync(path, bytes);
    }
  };
  try {
    for (const edit of edits) {
      const path = resolve(root, edit.file);
      const bytes = readOrUndefined(path);
      let text: string;
      if ("text" in edit) text = edit.text;
      else {
        if (bytes === undefined) throw new Error(`The file ${edit.file} of the fault does not exist.`);
        const before = bytes.toString("utf8");
        const count = edit.from === "" ? 0 : before.split(edit.from).length - 1;
        if (count !== 1) throw new Error(`The fault site occurs ${count} times in ${edit.file}, not one time.`);
        text = before.replace(edit.from, () => edit.to);
      }
      if (bytes?.toString("utf8") === text) throw new Error(`The fault does not change ${edit.file}.`);
      if (!old.has(path)) old.set(path, bytes);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
  } catch (error) {
    restore();
    throw error;
  }
  return restore;
}

/** This function reads the bytes of a file, or gives `undefined` for a file that does not exist. */
function readOrUndefined(path: string): Buffer | undefined {
  try {
    return readFileSync(path);
  } catch (error) {
    if ((error as { readonly code?: unknown }).code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * This function runs the flip test of one gate: the clean run first, then one run for each fault. When the clean run
 * does not pass, the faults do not start. The function puts each changed file back, also after an error or a stop.
 *
 * It throws a `RangeError` for a flip with no fault, and for a fault that states no reason. When a program installs
 * `@opentelemetry/api`, each fault is a span with the name `rigor.flip.fault`.
 */
export async function runFlip(flip: Flip, options: FlipOptions = {}): Promise<FlipResult> {
  if (flip.faults.length === 0) throw new RangeError(`The flip of ${JSON.stringify(flip.gate)} has no fault, so it proves nothing.`);
  const empty: FlipRun = { code: 0, output: "" };
  // The reasons are checked before the first run, which can take minutes
  for (const fault of flip.faults) judgeClean(fault, empty, undefined);
  const root = resolve(options.root ?? ".");

  const run = async (name: string, check: FlipCheck): Promise<FlipRun> => {
    let result: FlipRun | undefined;
    if (flip.prepare !== undefined) {
      const prepared = await runCommand(flip.prepare, root, options);
      options.onRun?.(`${name}: prepare`, prepared);
      // A failed build is not a red of the check, so the run has no read
      if (prepared.code !== 0) result = { code: null, output: prepared.output };
    }
    result ??= typeof check === "function" ? await check() : await runCommand(check, root, options);
    options.onRun?.(name, result);
    return result;
  };

  const clean = await run("clean", flip.check);
  const rows: FlipRow[] = [];
  let edited = false;
  for (const fault of flip.faults) {
    rows.push(
      await inSpan(flip.gate, fault.name, async () => {
        const broken = judgeClean(fault, clean, flip.passes);
        if (broken !== undefined) return broken;
        options.signal?.throwIfAborted();
        let restore: () => void;
        try {
          restore = applyEdits(fault.edits ?? [], root);
        } catch (error) {
          return { fault: fault.name, verdict: "no-read", detail: error instanceof Error ? error.message : String(error), cleanCode: clean.code };
        }
        edited ||= (fault.edits ?? []).length > 0;
        try {
          return judgeFault(fault, clean, await run(fault.name, fault.check ?? flip.check), flip.passes);
        } finally {
          restore();
        }
      }),
    );
  }
  // The last build has a fault in it, so a build of the restored files replaces it
  if (edited && flip.prepare !== undefined) {
    const last = await runCommand(flip.prepare, root, options);
    options.onRun?.("the restored files: prepare", last);
    if (last.code !== 0) throw new Error(`The prepare command failed on the restored files of ${JSON.stringify(flip.gate)}, so its output can hold a fault.`);
  }
  return { gate: flip.gate, holds: rows.every((row) => row.verdict === "holds"), rows };
}

/** This function gives the result of a flip as Markdown, for the summary of a CI job. */
export function flipReport(result: FlipResult): string {
  const cell = (text: string): string => text.replaceAll("|", "\\|").replaceAll(/\r?\n/g, " ");
  const lines = [`### The flip test of ${cell(result.gate)}: ${result.holds ? "holds" : "does not hold"}`, "", "| Fault | Verdict | Detail |", "|---|---|---|"];
  for (const row of result.rows) lines.push(`| ${cell(row.fault)} | ${row.verdict} | ${cell(row.detail)} |`);
  return `${lines.join("\n")}\n`;
}

/** The API of OpenTelemetry, when the program installs this optional peer. */
function telemetry(): typeof import("@opentelemetry/api") | undefined {
  try {
    return createRequire(import.meta.url)("@opentelemetry/api") as typeof import("@opentelemetry/api");
  } catch (error) {
    if ((error as { readonly code?: unknown }).code === "MODULE_NOT_FOUND") return undefined;
    throw error;
  }
}

/** This function runs one fault in a span. A verdict that is not `holds` gives the span the status error. */
async function inSpan(gate: string, fault: string, work: () => Promise<FlipRow>): Promise<FlipRow> {
  const api = telemetry();
  if (api === undefined) return work();
  return api.trace.getTracer("@mark1russell7/rigor-testkit/flip").startActiveSpan("rigor.flip.fault", { attributes: { "rigor.flip.gate": gate, "rigor.flip.fault": fault } }, async (span: Span) => {
    try {
      const row = await work();
      span.setAttribute("rigor.flip.verdict", row.verdict);
      if (row.verdict !== "holds") span.setStatus({ code: api.SpanStatusCode.ERROR, message: row.detail });
      return row;
    } catch (error) {
      span.recordException(error instanceof Error ? error : String(error));
      span.setStatus({ code: api.SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}
