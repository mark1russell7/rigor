import { type ChildProcess, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import type { Readable } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import type { ChildExit } from "./child-exit.ts";
import { OUTPUT_LIMIT, describeExit, outputTail, within } from "./process.ts";

/**
 * The child processes of a test. `startChild` starts a program, and the test waits for a line of its output or for its
 * end. `childGroup` stops each child at the end of the test.
 *
 * `startChildServer` starts a server. The child listens on the port 0 and reports the port that it got. The report is
 * a line of its standard output or standard error, a ready file, or a place that a read function finds. The fixture gives
 * that port to the test. Thus no other process can take the port between a pick and a listen.
 */

/** This is how the child reports its port. */
export type PortReport =
  | {
      /** The child writes a line with its port to its standard output or its standard error. A newline ends the line. */
      readonly from: "stdout" | "stderr";
      /** The first group of this pattern matches the port in one line. The default is `PORT_LINE`. */
      readonly pattern?: RegExp;
    }
  | {
      /** The child writes its port to a file. */
      readonly from: "file";
      readonly path: string;
      /** This function gives the port from the text of the file, or `undefined` while the file is not complete. The default is `portOfText`. */
      readonly parse?: (text: string) => number | undefined;
    }
  | {
      /** The fixture starts `read` again after each `pollMs` until it gives a port. */
      readonly from: "poll";
      readonly read: (child: ChildProcess) => number | undefined | Promise<number | undefined>;
    };

/** A line that holds only a port, with spaces around it or no spaces. */
export const PORT_LINE: RegExp = /^\s*(\d+)\s*$/;

/** The options of each child. */
export interface ChildCommand {
  /** The program, for example `process.execPath`. The fixture starts it with no shell. */
  readonly command: string;
  readonly args?: readonly string[];
  readonly cwd?: string;
  /** The environment of the child. The default is the environment of this process. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The time in ms between `SIGTERM` and `SIGKILL` at a stop. The default is 2 000. */
  readonly stopGraceMs?: number;
}

/** The options of a child that is not a server. */
export interface ChildOptions extends ChildCommand {
  /** With `pipe`, the test writes to `child.stdin`. The default is `ignore`. */
  readonly stdin?: "ignore" | "pipe";
  /** With `true`, the test and a Node.js child send messages with `child.send` and `process.send`. The default is false. */
  readonly ipc?: boolean;
}

/** The options of a child server. */
export interface ChildServerOptions extends ChildCommand {
  /** How the child reports its port. The default is a line with only the port on the standard output. */
  readonly report?: PortReport;
  /**
   * The child writes a line that matches this pattern when it is ready, on its standard output or its standard error.
   * The fixture then waits for the port and for this line. The line can come before the report of the port, or after it.
   * Thus `output()` holds each line that the child wrote before it was ready.
   */
  readonly ready?: RegExp;
  /** The time in ms for the report of the port. The default is 10 000. After it, the fixture stops the child and rejects. */
  readonly timeoutMs?: number;
  /** The time in ms between two reads of a file or of a read function. The default is 20. */
  readonly pollMs?: number;
  /** A signal that stops the start. The fixture then stops the child and rejects. */
  readonly signal?: AbortSignal;
}

export type { ChildExit } from "./child-exit.ts";
export { type ReservePortOptions, type ReservedPort, reservePort } from "./reserve-port.ts";

/** A child that runs or that ended. */
export interface RunningChild {
  readonly child: ChildProcess;
  /** This function gives the last 256 KiB of the standard output and the standard error of the child. */
  output(): string;
  /** This function stops the child with `SIGTERM`, and with `SIGKILL` after `stopGraceMs`. Each call gives the same promise. */
  stop(): Promise<ChildExit>;
}

/** A child that is not a server. */
export interface TestChild extends RunningChild {
  /** The end of the child. The promise does not reject. */
  readonly ended: Promise<ChildExit>;
  /**
   * This function gives the match of the first line that matches the pattern, on the standard output or on the standard
   * error. It also finds a line that the child wrote before the call. It rejects with a `ChildError` when the child ends
   * with no such line, and when `timeoutMs` (10 000 by default) ends.
   */
  line(pattern: RegExp, options?: { readonly timeoutMs?: number }): Promise<RegExpExecArray>;
}

/** A child server with the port that it reported. */
export interface ChildServer extends RunningChild {
  readonly port: number;
}

/** A set of children that stop together, for the end of each test. */
export interface ChildGroup {
  /** This function starts a child and adds it to the group. */
  start(options: ChildOptions): Promise<TestChild>;
  /** This function starts a child server and adds it to the group. */
  startServer(options: ChildServerOptions): Promise<ChildServer>;
  /** This function stops each child of the group, also a child that is not ready, and empties the group. */
  stopAll(): Promise<void>;
}

/** The options of a group of children. */
export interface ChildGroupOptions {
  /**
   * The hook that starts `stopAll`, for example `afterEach` of Vitest or of `node:test`. The hook runs after a failed test
   * too. With no hook, the caller starts `stopAll`.
   */
  readonly after?: (stopAll: () => Promise<void>) => unknown;
}

/** A set of child servers that stop together, for the end of each test. */
export interface ChildServerGroup {
  /** This function starts a child server and adds it to the group. */
  start(options: ChildServerOptions): Promise<ChildServer>;
  /** This function stops each child server of the group, and empties the group. */
  stopAll(): Promise<void>;
}

/** The error of a child, with the last lines of its output. */
export class ChildError extends Error {
  /** The process id of the child, or `undefined` when it did not start. */
  readonly pid: number | undefined;
  /** The last 256 KiB of the output of the child. */
  readonly output: string;
  /** The end of the child, or `undefined` when it did not start or when it runs. */
  readonly exit: ChildExit | undefined;

  constructor(message: string, details: { pid: number | undefined; output: string; exit: ChildExit | undefined }, options?: ErrorOptions) {
    const tail = details.output.slice(-MESSAGE_OUTPUT_LIMIT);
    super(tail === "" ? message : `${message}\nThe last output of the child:\n${tail}`, options);
    this.name = "ChildError";
    this.pid = details.pid;
    this.output = details.output;
    this.exit = details.exit;
  }
}

/** The error of a child that did not report a port. The fixture stopped the child before the error. */
export class ChildServerError extends ChildError {
  constructor(...args: ConstructorParameters<typeof ChildError>) {
    super(...args);
    this.name = "ChildServerError";
  }
}

/** The message of an error holds this number of the last characters of the output. */
const MESSAGE_OUTPUT_LIMIT = 2_000;
/** After the exit of a child, the fixture waits this time in ms for the end of its output. */
const CLOSE_WAIT_MS = 250;

/**
 * This function gives the port in the text of a ready file: a number alone, or a JSON object with a number field
 * `port`. It gives `undefined` for other text, and for a file that the child did not write completely.
 */
export function portOfText(text: string): number | undefined {
  const trimmed = text.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  try {
    const value: unknown = JSON.parse(trimmed);
    if (typeof value === "object" && value !== null && "port" in value && typeof value.port === "number") return value.port;
  } catch {
    // The child did not write the complete file
  }
  return undefined;
}

/** A child process with its output and its stop, for the two kinds of a start. */
interface Spawned extends RunningChild {
  /** The standard output and the standard error. */
  readonly streams: { readonly stdout: Readable; readonly stderr: Readable };
  /** The end of the child, or `undefined` while it runs. */
  exit(): ChildExit | undefined;
  readonly exited: Promise<ChildExit>;
  /** This promise resolves after the end of the child and of its output. */
  readonly closed: Promise<void>;
}

/** This function starts a program with no shell, and keeps the end of its output. */
function spawnChild(options: ChildCommand, stdin: "ignore" | "pipe", ipc: boolean): Spawned {
  const stopGraceMs = options.stopGraceMs ?? 2_000;
  const child = spawn(options.command, options.args ?? [], {
    cwd: options.cwd,
    env: options.env ?? process.env,
    stdio: ipc ? [stdin, "pipe", "pipe", "ipc"] : [stdin, "pipe", "pipe"],
    windowsHide: true,
  });
  // An error after the start (a failed kill) is not an error of the test
  child.on("error", () => undefined);
  // A write to a child that closed its input is not an error of the test process. The callback of the write gets the error
  child.stdin?.on("error", () => undefined);
  const { stdout, stderr } = child;
  if (stdout === null || stderr === null) throw new Error("The child has no output pipes.");

  let output = "";
  const keep = (text: string): void => {
    output = outputTail(output + text);
  };
  stdout.setEncoding("utf8");
  stderr.setEncoding("utf8");
  stdout.on("data", keep);
  stderr.on("data", keep);

  let exit: ChildExit | undefined;
  const exited = new Promise<ChildExit>((resolve) => {
    child.once("exit", (code, signal) => {
      exit = { code, signal };
      resolve(exit);
    });
  });
  const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));

  let stopping: Promise<ChildExit> | undefined;
  const stop = (): Promise<ChildExit> => {
    stopping ??= (async () => {
      if (exit) return exit;
      if (child.pid === undefined) return { code: null, signal: null };
      child.kill("SIGTERM");
      const ended = await within(exited, stopGraceMs);
      if (ended) return ended;
      child.kill("SIGKILL");
      return exited;
    })();
    return stopping;
  };
  return { child, streams: { stdout, stderr }, output: () => output, exit: () => exit, exited, closed, stop };
}

/**
 * This function starts a program and gives the child when the program runs. It rejects with a `ChildError` when the
 * program does not start. Use a `childGroup`, which stops the child at the end of the test.
 */
export async function startChild(options: ChildOptions): Promise<TestChild> {
  checkTimes("startChild", { stopGraceMs: options.stopGraceMs });
  const { child, streams, output, exit, exited, closed, stop } = spawnChild(options, options.stdin ?? "ignore", options.ipc ?? false);

  const lines: string[] = [];
  let size = 0;
  const listeners = new Set<(line: string) => void>();
  const onLine = (line: string): void => {
    lines.push(line);
    size += line.length + 1;
    while (size > OUTPUT_LIMIT && lines.length > 1) size -= (lines.shift() ?? "").length + 1;
    for (const listener of listeners) listener(line);
  };
  onLines(streams.stdout, onLine, { last: true });
  onLines(streams.stderr, onLine, { last: true });

  await new Promise<void>((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", (error) => reject(new ChildError(`The child did not start: ${error.message}`, { pid: undefined, output: "", exit: undefined }, { cause: error })));
  });

  const line: TestChild["line"] = async (pattern, { timeoutMs = 10_000 } = {}) => {
    checkTimes("line", { timeoutMs });
    const stateless = withoutStateFlags(pattern);
    for (const text of lines) {
      const match = matchLine(stateless, text);
      if (match) return match;
    }
    const failed = (message: string): ChildError => new ChildError(message, { pid: child.pid, output: output(), exit: exit() });
    let listener: ((text: string) => void) | undefined;
    const found = new Promise<RegExpExecArray>((resolve) => {
      listener = (text) => {
        const match = matchLine(stateless, text);
        if (match) resolve(match);
      };
      listeners.add(listener);
    });
    // The wait goes on to the end of the output. A process that the child started can hold the output open.
    const over = exited.then(() => within(closed, CLOSE_WAIT_MS)).then(() => "ended" as const);
    try {
      const first = await within(Promise.race([found, over]), timeoutMs);
      if (first === undefined) throw failed(`The child wrote no line that matches ${String(pattern)} in ${timeoutMs} ms.`);
      if (first === "ended") throw failed(`The child ended before a line that matches ${String(pattern)} (${describeExit(exit())}).`);
      return first;
    } finally {
      if (listener) listeners.delete(listener);
    }
  };
  return { child, output, stop, ended: exited, line };
}

/**
 * This function starts a child process and waits until the child reports its port. Give the child the port 0. Then the
 * child listens on a free port, and no other process can take that port before the listen.
 *
 * The promise rejects with a `ChildServerError` when the child ends or does not start, or when `signal` aborts. It also
 * rejects when the child reports no port or writes no `ready` line in `timeoutMs`, or reports a number that is not a
 * port. The fixture stops the child before it rejects.
 */
export async function startChildServer(options: ChildServerOptions): Promise<ChildServer> {
  checkOptions(options);
  const timeoutMs = options.timeoutMs ?? 10_000;
  const pollMs = options.pollMs ?? 20;
  const report: PortReport = options.report ?? { from: "stdout" };
  if (options.signal?.aborted) {
    throw new ChildServerError("The signal stopped the start before the child started.", { pid: undefined, output: "", exit: undefined }, { cause: options.signal.reason });
  }

  const { child, streams, output, exit, closed, stop } = spawnChild(options, "ignore", false);

  const port = await new Promise<number>((resolve, reject) => {
    let settled = false;
    const cleanups: Array<() => void> = [];
    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      for (const cleanup of cleanups) cleanup();
      finish();
    };
    const fail = (message: string, cause?: unknown): void => {
      settle(() => {
        void stop().then(() => reject(new ChildServerError(message, { pid: child.pid, output: output(), exit: exit() }, cause === undefined ? undefined : { cause })));
      });
    };
    // The start ends when the child reported its port and, with `ready`, wrote the ready line
    let reported: number | undefined;
    let ready = options.ready === undefined;
    const finish = (): void => {
      const value = reported;
      if (value !== undefined && ready) settle(() => resolve(value));
    };
    const found = (value: number): void => {
      if (reported !== undefined) return;
      if (!isPort(value)) return fail(`The child reported ${String(value)}, which is not a port from 1 to 65535.`);
      reported = value;
      finish();
    };
    const missing = (): string =>
      reported === undefined ? "no port" : `the port ${reported}, but no line that matches ${String(options.ready)}`;

    const timer = setTimeout(() => fail(`The child reported ${missing()} in ${timeoutMs} ms.`), timeoutMs);
    cleanups.push(() => clearTimeout(timer));
    const signal = options.signal;
    if (signal) {
      const onAbort = (): void => fail("The signal stopped the start of the child.", signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      cleanups.push(() => signal.removeEventListener("abort", onAbort));
    }
    child.once("error", (error) => fail(`The child did not start: ${error.message}`, error));
    child.once("exit", () => {
      // The fixture waits for the end of the output, so the error holds the last lines of the child
      void within(closed, CLOSE_WAIT_MS).then(() => {
        const before = reported === undefined ? "it reported a port" : `a line that matches ${String(options.ready)}`;
        fail(`The child ended before ${before} (${describeExit(exit())}).`);
      });
    });

    if (options.ready !== undefined) {
      const readyLine = withoutStateFlags(options.ready);
      const onLine = (line: string): void => {
        if (ready || !matchLine(readyLine, line)) return;
        ready = true;
        finish();
      };
      cleanups.push(onLines(streams.stdout, onLine), onLines(streams.stderr, onLine));
    }

    switch (report.from) {
      case "stdout":
      case "stderr": {
        const pattern = withoutStateFlags(report.pattern ?? PORT_LINE);
        const onLine = (line: string): void => {
          const text = matchLine(pattern, line)?.[1];
          if (text !== undefined) found(Number(text));
        };
        cleanups.push(onLines(report.from === "stdout" ? streams.stdout : streams.stderr, onLine));
        break;
      }
      case "file":
      case "poll": {
        let read: () => number | undefined | Promise<number | undefined>;
        if (report.from === "file") {
          read = fileReader(report.path, report.parse ?? portOfText);
        } else {
          const readPort = report.read;
          read = () => readPort(child);
        }
        void (async () => {
          while (!settled) {
            let value: number | undefined;
            try {
              value = await read();
            } catch (error) {
              return fail(`The read of the port failed: ${error instanceof Error ? error.message : String(error)}`, error);
            }
            if (settled) return;
            if (value !== undefined) return found(value);
            await new Promise((resolve) => setTimeout(resolve, pollMs));
          }
        })();
        break;
      }
    }
  });
  return { port, child, output, stop };
}

/**
 * This function makes a group of children. With `after`, the hook of the test framework stops them. Without it, give
 * `stopAll` to the end of each test.
 */
export function childGroup(options: ChildGroupOptions = {}): ChildGroup {
  let starts: Array<Promise<RunningChild | undefined>> = [];
  let round = new AbortController();
  // The group keeps the start, not the child: a test that fails during a start gives no child to stop
  const keep = <T extends RunningChild>(starting: Promise<T>): Promise<T> => {
    starts.push(starting.catch(() => undefined));
    return starting;
  };
  const stopAll = async (): Promise<void> => {
    const [stopping, last] = [starts, round];
    starts = [];
    round = new AbortController();
    last.abort(new Error("The group of the child stopped."));
    await Promise.all(stopping.map(async (starting) => (await starting)?.stop()));
  };
  options.after?.(stopAll);
  return {
    start: (child) => keep(startChild(child)),
    startServer: (server) => keep(startChildServer({ ...server, signal: server.signal ? AbortSignal.any([server.signal, round.signal]) : round.signal })),
    stopAll,
  };
}

/**
 * This function makes a group of child servers. Give `stopAll` to the `afterEach` of the test framework. `childGroup` also
 * starts children that are not servers.
 */
export function childServerGroup(): ChildServerGroup {
  const { startServer, stopAll } = childGroup();
  return { start: startServer, stopAll };
}

/** This function throws a `RangeError` for a time that is not a positive number. */
function checkTimes(name: string, times: Readonly<Record<string, number | undefined>>): void {
  for (const [time, value] of Object.entries(times)) {
    if (value !== undefined && !(Number.isFinite(value) && value > 0)) throw new RangeError(`${name}: ${time} must be a positive number of ms, not ${String(value)}.`);
  }
}

function checkOptions(options: ChildServerOptions): void {
  checkTimes("startChildServer", { timeoutMs: options.timeoutMs, pollMs: options.pollMs, stopGraceMs: options.stopGraceMs });
  const report = options.report;
  if ((report?.from === "stdout" || report?.from === "stderr") && report.pattern !== undefined && groupCount(report.pattern) < 1) {
    throw new RangeError(`startChildServer: the pattern ${String(report.pattern)} has no group for the port.`);
  }
}

/** This function gives the number of the capture groups of a pattern. */
function groupCount(pattern: RegExp): number {
  // The empty alternative matches each text, and the match has one entry for each group
  return (new RegExp(`${pattern.source}|`).exec("")?.length ?? 1) - 1;
}

/** This function gives a copy of a pattern without the flags `g` and `y`, so that each test of a line starts at its start. */
function withoutStateFlags(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ""));
}

/** This function matches a line, and then the same line without its colors. `FORCE_COLOR` gives a color to a port that a child logs. */
function matchLine(pattern: RegExp, line: string): RegExpExecArray | null {
  return pattern.exec(line) ?? pattern.exec(stripVTControlCharacters(line));
}

/**
 * This function gives each line of a stream to `onLine`, without its newline and its carriage return. With
 * `last`, it also gives a last line with no line break. The report of a port has no `last`: a child that ends in the
 * middle of the line gives a part of the port. The function that it gives stops the reads.
 */
function onLines(stream: Readable, onLine: (line: string) => void, { last = false }: { readonly last?: boolean } = {}): () => void {
  let partial = "";
  const onData = (chunk: string): void => {
    const lines = (partial + chunk).split("\n");
    partial = (lines.pop() ?? "").slice(-OUTPUT_LIMIT);
    for (const line of lines) onLine(line.replace(/\r$/, ""));
  };
  const onEnd = (): void => {
    if (last && partial !== "") onLine(partial.replace(/\r$/, ""));
    partial = "";
  };
  stream.on("data", onData).once("end", onEnd);
  return () => stream.off("data", onData).off("end", onEnd);
}

function fileReader(path: string, parse: (text: string) => number | undefined): () => Promise<number | undefined> {
  return async () => {
    try {
      return parse(await readFile(path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  };
}

function isPort(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 65_535;
}
