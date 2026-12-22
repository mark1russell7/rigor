import { execFile } from "node:child_process";

/** The largest output of one `gh api` call, in bytes: 128 MiB. The raw read of a file of GitHub has a limit of 100 MB. */
export const GH_OUTPUT_LIMIT: number = 1 << 27;

/** The options of `ghApi`. */
export interface GhApiOptions {
  /** The program and its first arguments. The default is `["gh", "api"]`. A test gives a stand-in. */
  readonly command?: readonly [string, ...string[]];
  /** The largest output in bytes. The default is `GH_OUTPUT_LIMIT`. */
  readonly maxBytes?: number;
}

/**
 * This function starts `gh api` with the arguments and gives its output as one text, because its callers parse JSON.
 *
 * The promise rejects when the command fails. For an output over the limit, it rejects with a `RangeError` that names the
 * limit. It does not give a cut text.
 */
export function ghApi(args: readonly string[], options: GhApiOptions = {}): Promise<string> {
  const [program, ...first] = options.command ?? ["gh", "api"];
  const maxBytes = options.maxBytes ?? GH_OUTPUT_LIMIT;
  return new Promise((resolve, reject) => {
    execFile(program, [...first, ...args], { encoding: "buffer", maxBuffer: maxBytes, windowsHide: true }, (error, stdout, stderr) => {
      if (error === null) resolve(stdout.toString("utf8"));
      else if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") reject(new RangeError(`${[program, ...first, ...args].join(" ")}: the output is larger than ${String(maxBytes)} bytes.`, { cause: error }));
      else reject(new Error(`${[program, ...first, ...args].join(" ")}: ${stderr.toString("utf8").trim() || error.message}`, { cause: error }));
    });
  });
}

/** This function gives the arguments of `ghApi` for the raw text of a file of a repository. */
export function rawFileArgs(source: { readonly repo: string; readonly path: string }, ref?: string): string[] {
  const query = ref === undefined ? "" : `?ref=${encodeURIComponent(ref)}`;
  return ["-H", "Accept: application/vnd.github.raw", `repos/${source.repo}/contents/${source.path}${query}`];
}
