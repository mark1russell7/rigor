import fs, { mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { threadId } from "node:worker_threads";

/**
 * The trace of the files that a test reads at run time. The import graph of a test does not have these files. Examples are a
 * fixture with a computed name and the source of a program that the test starts.
 *
 * The trace wraps the read functions of `node:fs` one time in a process. Each process of a test writes one record
 * `test-inputs/1`. This file imports only `node:` modules, because it also loads in each child process of a test.
 */

/** The format of the record of one process. */
export const TEST_INPUTS_FORMAT = "test-inputs/1";

/** The names of the environment variables of the trace. The trace gives them to the child processes of a test. */
export const TEST_INPUTS_ENV = {
  /** The folder of the records. With no value, there is no trace. */
  folder: "CI_TEST_INPUTS",
  /** The root of the repository. The default is `GITHUB_WORKSPACE`. */
  root: "CI_TEST_INPUTS_ROOT",
  /** The test file of a child process, from the root. The setup file sets it. */
  test: "CI_TEST_INPUTS_TEST",
} as const;

/** The record of one process of a test file. Each path starts at the root of the repository and has the separator `/`. */
export interface TestInputs {
  readonly format: typeof TEST_INPUTS_FORMAT;
  /** The path of the test file. */
  readonly test: string;
  /** The files that the process read or looked for, sorted. A file that does not exist is here too: a new file changes the result. */
  readonly files: readonly string[];
  /** The folders that the process listed, sorted. The root is an empty text. */
  readonly folders: readonly string[];
}

/** The settings of the trace, from the environment. */
export interface TestInputsSettings {
  readonly folder: string;
  readonly root: string;
}

/**
 * This function reads the settings of the trace. It gives `undefined` when `CI_TEST_INPUTS` has no value.
 *
 * @throws Error when the environment names a folder but no root. A trace with a wrong root gives paths that match no file
 */
export function testInputsSettings(env: Readonly<Record<string, string | undefined>> = process.env): TestInputsSettings | undefined {
  const folder = env[TEST_INPUTS_ENV.folder];
  if (folder === undefined || folder === "") return undefined;
  const root = env[TEST_INPUTS_ENV.root] ?? env["GITHUB_WORKSPACE"];
  if (root === undefined || root === "") throw new Error(`${TEST_INPUTS_ENV.folder} has a value, but ${TEST_INPUTS_ENV.root} and GITHUB_WORKSPACE have none.`);
  return { folder: resolve(folder), root: resolve(root) };
}

const real = (path: string): string => {
  try {
    return realpath(path);
  } catch {
    return path;
  }
};
// The original function: the wrappers change only the exports of node:fs.
const realpath = realpathSync.native;
const list = readdirSync;

/**
 * This function gives a path from the root, with the separator `/`. It gives `undefined` for a path outside of the root,
 * in `.git` or in `node_modules`. A package of the workspace is a link in `node_modules`, so it gets its true path.
 */
export function pathFromRoot(root: string, path: string): string | undefined {
  const from = (file: string): string | undefined => {
    const inside = relative(root, file).replaceAll("\\", "/");
    return inside === ".." || inside.startsWith("../") || isAbsolute(inside) ? undefined : inside;
  };
  const parts = (inside: string | undefined): readonly string[] => inside?.split("/") ?? [];
  const absolute = resolve(path);
  let inside = from(absolute);
  if (inside === undefined || parts(inside).includes("node_modules")) inside = from(real(absolute));
  const names = parts(inside);
  return names.includes("node_modules") || names[0] === ".git" ? undefined : inside;
}

/** The files and the folders that a process read since the last `clear`. */
export interface InputTrace {
  readonly files: ReadonlySet<string>;
  readonly folders: ReadonlySet<string>;
  /** This function adds a file, for example a module that the process loads. */
  addFile(path: string): void;
  clear(): void;
}

/** The read functions of `node:fs` and `node:fs/promises` with a file as the first argument. */
const FILE_READS = ["readFile", "open", "copyFile", "cp", "stat", "lstat", "access"];
const FILE_READS_ONLY_FS = ["createReadStream", "openAsBlob", "exists"];
const FOLDER_READS = ["readdir", "opendir"];

type Call = (this: unknown, ...args: unknown[]) => unknown;
const STATE = Symbol.for("@mark1russell7/rigor-testkit/test-inputs");
const holder = globalThis as unknown as Record<symbol, InputTrace | undefined>;

/** This function gives the text of a path argument. A file descriptor has no path: the call of `open` gave it. */
function pathOf(value: unknown): string | undefined {
  if (typeof value === "string") return value.startsWith("file:") ? undefined : value;
  if (value instanceof URL) return value.protocol === "file:" ? fileURLToPath(value) : undefined;
  return value instanceof Uint8Array ? new TextDecoder().decode(value) : undefined;
}

/**
 * This function wraps the read functions of `node:fs` and `node:fs/promises` one time in a process, and gives the trace.
 * The ESM named imports see the wrappers too. A second call gives the same trace.
 *
 * A wrapper adds the path before the read, so a read that fails also counts. A read that opens a file only to write it
 * does not count.
 */
export function traceInputs(root: string): InputTrace {
  const existing = holder[STATE];
  if (existing !== undefined) return existing;
  const files = new Set<string>();
  const folders = new Set<string>();
  const top = real(resolve(root));
  const add = (set: Set<string>, path: string): void => {
    const inside = pathFromRoot(top, path);
    if (inside !== undefined && !(set === files && inside === "")) set.add(inside);
  };
  const onFile = (args: readonly unknown[], name: string): void => {
    const path = pathOf(args[0]);
    if (path === undefined) return;
    if (name.startsWith("open") && typeof args[1] === "string" && /^[aw]/.test(args[1])) return;
    add(files, path);
  };
  const onFolder = (args: readonly unknown[]): void => {
    const path = pathOf(args[0]);
    if (path === undefined) return;
    add(folders, path);
    const options = args[1];
    if (typeof options !== "object" || options === null || (options as { recursive?: unknown }).recursive !== true) return;
    try {
      for (const entry of list(path, { recursive: true, withFileTypes: true })) if (entry.isDirectory()) add(folders, join(entry.parentPath, entry.name));
    } catch {
      // The folder does not exist or is not readable. The call of the test gives the error.
    }
  };
  const wrap = (owner: Record<string, unknown>, name: string, before: (args: readonly unknown[], name: string) => void): void => {
    const original = owner[name];
    if (typeof original !== "function") return;
    const wrapped: Call = function (this: unknown, ...args) {
      before(args, name);
      return Reflect.apply(original, this, args) as unknown;
    };
    // The own fields of a function have the form of util.promisify, for example.
    Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(original));
    owner[name] = wrapped;
  };
  const sync = fs as unknown as Record<string, unknown>;
  const promises = fs.promises as unknown as Record<string, unknown>;
  for (const name of FILE_READS) for (const [owner, key] of [[sync, name], [sync, `${name}Sync`], [promises, name]] as const) wrap(owner, key, onFile);
  for (const name of FILE_READS_ONLY_FS) for (const key of [name, `${name}Sync`]) wrap(sync, key, onFile);
  for (const name of FOLDER_READS) for (const [owner, key] of [[sync, name], [sync, `${name}Sync`], [promises, name]] as const) wrap(owner, key, onFolder);
  syncBuiltinESMExports();
  const trace: InputTrace = {
    files,
    folders,
    addFile: (path) => add(files, path),
    clear: () => {
      files.clear();
      folders.clear();
    },
  };
  holder[STATE] = trace;
  return trace;
}

let records = 0;

/**
 * This function writes the record of a process to the folder. It gives the path of the record. `path` writes the same
 * record again, with more inputs. Each record has a name of its own, so two processes do not write one file.
 */
export function writeTestInputs(folder: string, test: string, trace: Pick<InputTrace, "files" | "folders">, path?: string): string {
  const record: TestInputs = { format: TEST_INPUTS_FORMAT, test, files: [...trace.files].sort(), folders: [...trace.folders].sort() };
  mkdirSync(folder, { recursive: true });
  const file = path ?? join(folder, `${String(process.pid)}-${String(threadId)}-${Date.now().toString(36)}-${String(records++)}.json`);
  writeFileSync(file, `${JSON.stringify(record)}\n`);
  return file;
}

/**
 * This function sets the environment of the child processes of a test, so each Node.js child writes a record for the test.
 * `child` is the URL of the module `/test-inputs/child`. A child that gets an environment without `NODE_OPTIONS` has no trace.
 */
export function traceChildren(env: Record<string, string | undefined>, settings: TestInputsSettings, test: string, child: string): void {
  env[TEST_INPUTS_ENV.folder] = settings.folder;
  env[TEST_INPUTS_ENV.root] = settings.root;
  env[TEST_INPUTS_ENV.test] = test;
  const option = `--import=${child}`;
  const options = env["NODE_OPTIONS"] ?? "";
  if (!options.split(" ").includes(option)) env["NODE_OPTIONS"] = `${options} ${option}`.trim();
}

/** The time between two writes of the record of a child. A child that a signal stops loses only the reads of this time. */
const WRITE_MS = 200;

/**
 * This function starts the trace of a child process, with the modules that it loads. The child writes its record at its
 * exit, and also each 200 ms while it reads new files. Thus a server that a signal stops has a record too.
 *
 * A process with no test in its environment is a test process of `node --test`: its test is its main file. The process of
 * the command `node --test` has no main file, so it writes no record.
 */
export function traceChild(child: string, env: Record<string, string | undefined> = process.env, main: string | undefined = process.argv[1]): void {
  const settings = testInputsSettings(env);
  if (settings === undefined) return;
  const own = main === undefined ? undefined : pathFromRoot(real(settings.root), real(main));
  const test = env[TEST_INPUTS_ENV.test] ?? own;
  if (test === undefined || test === "") return;
  traceChildren(env, settings, test, child);
  const trace = traceInputs(settings.root);
  // Node.js has registerHooks from 22.15. An older version gives the main file and the file reads only.
  if (typeof registerHooks === "function") {
    registerHooks({
      load: (url, context, next) => {
        if (url.startsWith("file:")) trace.addFile(fileURLToPath(url));
        return next(url, context);
      },
    });
  }
  if (own !== undefined && own !== "") trace.addFile(join(settings.root, own));
  let written = 0;
  let path: string | undefined;
  const write = (): void => {
    const count = trace.files.size + trace.folders.size;
    if (count === written) return;
    path = writeTestInputs(settings.folder, test, trace, path);
    written = count;
  };
  setInterval(write, WRITE_MS).unref();
  process.on("exit", write);
}
