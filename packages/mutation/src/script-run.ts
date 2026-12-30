/**
 * The start of a script of this package in a new process. The function reads the output of the process as a stream and
 * keeps only its end. Thus the size of the output does not limit the script.
 */
import { spawn } from "node:child_process";

/** The count of the last characters of each output that `runScript` keeps. */
export const SCRIPT_TAIL = 65_536;

/** The options of `runScript`. */
export interface ScriptOptions {
  readonly cwd: string;
  /** The time limit in milliseconds. After it, the process stops with `SIGKILL`. The default is no limit. */
  readonly timeoutMs?: number;
  /** The count of the last characters of each output to keep. The default is `SCRIPT_TAIL`. */
  readonly tail?: number;
}

/** The end of a script. */
export interface ScriptEnd {
  /** The exit code, or null when a signal stopped the process. */
  readonly status: number | null;
  /** The signal that stopped the process, when `runScript` did not send it. */
  readonly signal?: NodeJS.Signals;
  /** The end of the standard output, then the end of the standard error. */
  readonly output: string;
  /** The reason when the process did not start, or when it took too long. */
  readonly error?: string;
}

/** The exit code of a process that `SIGKILL` stopped, as a shell gives it: 128 + 9. */
const KILLED = 137;

/**
 * This function gives the text of the end of a script with no result. A stop with `SIGKILL` names the memory.
 * A stop at the limit of `runScript` has its own text. The usual sender of another `SIGKILL` is a system with no free memory.
 */
export function endText(end: ScriptEnd): string {
  if (end.error !== undefined) return end.error;
  if (end.signal === "SIGKILL" || end.status === KILLED) {
    return `the process stopped with the exit code ${String(KILLED)} (SIGKILL), and not at a time limit. The usual cause is that the system had no free memory. Start fewer processes at the same time, or use a runner with more memory`;
  }
  return end.signal === undefined ? `the process stopped with the exit code ${String(end.status)}` : `the process stopped with the signal ${end.signal}`;
}

/** This function starts `node` with the arguments, and gives the end of the process. The promise does not reject. */
export function runScript(args: readonly string[], options: ScriptOptions): Promise<ScriptEnd> {
  const keep = options.tail ?? SCRIPT_TAIL;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: options.cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const tails = ["", ""];
    [child.stdout, child.stderr].forEach((stream, i) => {
      // The stream joins the parts of a character that two chunks split.
      stream.setEncoding("utf8");
      stream.on("data", (text: string) => {
        tails[i] = (tails[i] + text).slice(-keep);
      });
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (status: number | null, error?: string, signal?: NodeJS.Signals | null): void => {
      clearTimeout(timer);
      resolve({ status, output: tails.join(""), ...(error === undefined ? {} : { error }), ...(signal == null ? {} : { signal }) });
    };
    child.once("error", (error) => end(null, error.message));
    child.once("close", (status, signal) => end(status, undefined, signal));
    const { timeoutMs } = options;
    if (timeoutMs === undefined) return;
    timer = setTimeout(() => {
      child.kill("SIGKILL");
      // A process that the script started can hold the pipes open.
      child.stdout.destroy();
      child.stderr.destroy();
      end(null, `the script did not end in ${String(timeoutMs)} ms`);
    }, timeoutMs);
  });
}
