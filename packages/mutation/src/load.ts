/**
 * The load check. Stryker copies the folder of a package to `<dir>/.stryker-tmp/sandbox-*` and starts the tests there.
 * A relative path that leaves the folder then finds no file. A test file that does not load gives no failed test, so
 * each mutant that it detects survives with no error (V-072 of Vex). This check finds these paths before Stryker. It
 * reads only the files that the run loads, so a script of the folder that no test loads can leave the folder.
 */
import { posix } from "node:path";

/** A relative path in a file of a package that leaves the folder of the package. */
export interface LeavingPath {
  /** The file, from the folder of the package, with `/`. */
  readonly file: string;
  /** The line of the path, from 1. */
  readonly line: number;
  /** The path as the file writes it. */
  readonly path: string;
}

/** A file of a package and its text. */
export interface PackageFile {
  /** The file, from the folder of the package, with `/`. */
  readonly file: string;
  readonly text: string;
}

// The paths that a module loads: import and export from, import(), require(), vi.mock() and the other vi functions,
// and new URL(path, import.meta.url).
// The optional "(" and its spaces are one group, so that each space has one match (no slow backtracking).
const LOADED = /(?:\bfrom|\bimport|\brequire|\bvi\.\w+|\bnew\s+URL)\s*(?:\(\s*)?(["'`])([^"'`\r\n]*)\1/g;
// Each relative path string of a config file, for example setupFiles: ["../testkit/setup.ts"].
const CONFIG_PATH = /(["'`])(\.\.?\/[^"'`\r\n]*)\1/g;
// A type import or export: the test runner removes it, so it loads no file.
const TYPE_ONLY = /^\s*(?:import|export)\s+type\b/;
const COMMENT = /^\s*(?:\/\/|\/\*|\*)/;
const CONFIG_FILE = /(?:^|\/)vite(?:st)?\.(?:config|workspace)\.[cm]?[jt]s$/;

/**
 * This function tells if a file is a config file of Vitest or Vite. Each relative path string of a config file must
 * stay in the folder.
 *
 * @param vitestConfig - the field `vitestConfig` of the lane, from the folder of the package
 */
export function isConfigFile(file: string, vitestConfig?: string): boolean {
  return CONFIG_FILE.test(file) || (vitestConfig !== undefined && posix.normalize(vitestConfig.replaceAll("\\", "/")) === file);
}

function leaves(file: string, path: string): boolean {
  if (!(path === "." || path === ".." || path.startsWith("./") || path.startsWith("../")) || path.includes("${")) return false;
  const target = posix.normalize(posix.join(posix.dirname(file), path));
  return target === ".." || target.startsWith("../");
}

const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", "/index.ts", "/index.js"];

/** This function gives each relative path of one file, with its line. It does not read comments and type imports. */
function pathsOf(file: string, text: string, vitestConfig: string | undefined): { line: number; path: string }[] {
  const pattern = isConfigFile(file, vitestConfig) ? CONFIG_PATH : LOADED;
  return text.split("\n").flatMap((lineText, i) => {
    if (COMMENT.test(lineText) || TYPE_ONLY.test(lineText)) return [];
    return [...lineText.matchAll(pattern)].map((m) => ({ line: i + 1, path: m[2] ?? "" })).filter((p) => p.path.startsWith("."));
  });
}

/** This function gives the file of the package that a relative path in the folder loads, or undefined. */
function target(file: string, path: string, known: ReadonlySet<string>): string | undefined {
  const base = posix.normalize(posix.join(posix.dirname(file), path));
  const stem = base.replace(/\.(?:[cm]?js|jsx)$/, "");
  return [...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.slice(1).map((e) => stem + e)].find((f) => known.has(f));
}

/**
 * This function gives each relative path of the files that leaves the folder of the package. It reads the files that
 * the run loads. These are the test files, the config files, and each file that they load in the folder.
 * In a config file it reads each relative path string, for example a setup file. It does not read comments and type
 * imports.
 *
 * @param files - the files of the package, from its folder
 * @param vitestConfig - the field `vitestConfig` of the lane
 */
export function leavingPaths(files: readonly PackageFile[], vitestConfig?: string): LeavingPath[] {
  return loadWalk(files, vitestConfig).leaving.toSorted(byPlace);
}

/** This function orders places by file, then by line. */
function byPlace(a: { readonly file: string; readonly line: number }, b: { readonly file: string; readonly line: number }): number {
  if (a.file === b.file) return a.line - b.line;
  return a.file < b.file ? -1 : 1;
}

/** This function walks the files that the run loads, from the test files and the config files. It gives them and the paths that leave the folder. */
function loadWalk(files: readonly PackageFile[], vitestConfig: string | undefined): { readonly loaded: ReadonlySet<string>; readonly leaving: LeavingPath[] } {
  const texts = new Map(files.map((f) => [f.file, f.text]));
  const known = new Set(texts.keys());
  const queue = files.map((f) => f.file).filter((f) => TEST.test(f) || isConfigFile(f, vitestConfig));
  const loaded = new Set(queue);
  const leaving: LeavingPath[] = [];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const { line, path } of pathsOf(next, texts.get(next) ?? "", vitestConfig)) {
      if (leaves(next, path)) leaving.push({ file: next, line, path });
      else {
        const t = target(next, path, known);
        if (t !== undefined && !loaded.has(t)) {
          loaded.add(t);
          queue.push(t);
        }
      }
    }
  }
  return { loaded, leaving };
}

// A dynamic import whose path is not one string: a name, a call, or a template with an expression.
const COMPUTED_IMPORT = /\bimport\s*\(\s*(?!(["'])[^"'`\r\n]*\1|`[^`$\r\n]*`)/;

/** A dynamic import with a computed path in a file that the run loads. */
export interface ComputedImport {
  /** The file, from the folder of the package, with `/`. */
  readonly file: string;
  /** The line of the import, from 1. */
  readonly line: number;
}

/**
 * This function gives each dynamic import with a computed path in the files that the run loads. The related walk of
 * Vitest does not follow this type of import. So no selection starts a test file that reaches the mutated files only through
 * it, and each mutant of these files survives. The function does not read comments and config files.
 *
 * @param files - the files of the package, from its folder
 * @param vitestConfig - the field `vitestConfig` of the lane
 */
export function computedImports(files: readonly PackageFile[], vitestConfig?: string): ComputedImport[] {
  const { loaded } = loadWalk(files, vitestConfig);
  return files
    .filter((f) => loaded.has(f.file) && !isConfigFile(f.file, vitestConfig))
    .flatMap((f) => f.text.split("\n").flatMap((lineText, i) => (COMMENT.test(lineText) || !COMPUTED_IMPORT.test(lineText) ? [] : [{ file: f.file, line: i + 1 }])))
    .toSorted(byPlace);
}

// A type import or export to its semicolon, also on more than one line. The test runner removes it.
const TYPE_STATEMENT = /^[ \t]*(?:import|export)[ \t]+type\b[^;]*;/gm;

/** This function replaces each type import and export with its line ends, so the lines of the other paths stay. */
function withoutTypeStatements(text: string): string {
  return text.replace(TYPE_STATEMENT, (statement) => statement.replace(/[^\n]/g, ""));
}

/** The loads between the files of a package. A gate makes it one time for each package and uses it for each selection. */
export interface LoadGraph {
  /** The files of the package, from its folder, in their order. */
  readonly files: readonly string[];
  /** The files of the package that each file loads. */
  readonly loads: ReadonlyMap<string, readonly string[]>;
  /** The files of the package that load each file. */
  readonly loadedBy: ReadonlyMap<string, readonly string[]>;
}

/**
 * This function gives the loads between the files of a package. It reads the text of each file one time. It does not
 * read comments and type imports.
 *
 * @param files - the files of the package, from its folder
 */
export function loadGraph(files: readonly PackageFile[]): LoadGraph {
  const known = new Set(files.map((f) => f.file));
  const loads = new Map<string, string[]>();
  const loadedBy = new Map<string, string[]>();
  for (const { file, text } of files) {
    const targets = new Set(
      pathsOf(file, withoutTypeStatements(text), undefined).flatMap(({ path }) => {
        const t = target(file, path, known);
        return t === undefined ? [] : [t];
      }),
    );
    loads.set(file, [...targets]);
    for (const t of targets) {
      const by = loadedBy.get(t);
      if (by === undefined) loadedBy.set(t, [file]);
      else by.push(file);
    }
  }
  return { files: files.map((f) => f.file), loads, loadedBy };
}

/**
 * This function gives the test files that the related mode of the Vitest runner starts for a selection. A test file
 * is related when it loads a file of the selection, directly or through other files of the package. The function
 * does not read comments and type imports. The order is the order of `files`.
 *
 * @param files - the files of the package, from its folder
 * @param selected - the function that tells if a file is a file of the selection
 */
export function relatedTestFiles(files: readonly PackageFile[], selected: (file: string) => boolean): string[] {
  return relatedIn(loadGraph(files), selected);
}

/**
 * This function gives the related test files of a selection from the loads of its package. It is one walk back from the
 * files of the selection. Thus its time grows with the count of the loads, and not with the count of the test files.
 *
 * @param graph - the loads between the files of the package
 * @param selected - the function that tells if a file is a file of the selection
 */
export function relatedIn(graph: LoadGraph, selected: (file: string) => boolean): string[] {
  const queue = graph.files.filter((f) => !TEST.test(f) && selected(f));
  const seen = new Set(queue);
  const related = new Set<string>();
  // The loop also reads the files that it adds to the queue.
  for (const file of queue) {
    for (const by of graph.loadedBy.get(file) ?? []) {
      related.add(by);
      if (seen.has(by)) continue;
      seen.add(by);
      queue.push(by);
    }
  }
  return graph.files.filter((f) => TEST.test(f) && related.has(f));
}

/**
 * This function gives a walk over the files of a package. The walk starts at a file and gives the first selected file
 * that it loads, directly or through other files, or undefined. The start file itself does not count.
 */
function reachOf(files: readonly PackageFile[], selected: (file: string) => boolean): (start: string) => string | undefined {
  const { loads } = loadGraph(files);
  return (start) => {
    const queue = [start];
    const loaded = new Set(queue);
    for (const next of queue) {
      for (const t of loads.get(next) ?? []) {
        if (!TEST.test(t) && selected(t)) return t;
        if (loaded.has(t)) continue;
        loaded.add(t);
        queue.push(t);
      }
    }
    return undefined;
  };
}

/** A setup file that loads a mutated file. */
export interface MutatedSetup {
  /** The setup file, from the folder of the package, with `/`. */
  readonly setup: string;
  /** The first mutated file that it loads, or the setup file itself. */
  readonly file: string;
}

/**
 * This function gives each setup file of the tests that is a mutated file or loads one. For such a file, the related
 * mode of Vitest 5 starts each test file of the package. Each mutant of the file then costs a run of all the tests. The
 * check of the test files also cannot fail, because the selection starts each test file. The walk follows relative
 * paths only.
 *
 * @param files - the files of the package, from its folder
 * @param setupFiles - the setup files of the Vitest config, from the folder of the package
 * @param mutated - the function that tells if a selection mutates a file
 */
export function mutatedSetups(files: readonly PackageFile[], setupFiles: readonly string[], mutated: (file: string) => boolean): MutatedSetup[] {
  const reached = reachOf(files, mutated);
  return setupFiles.flatMap((setup) => {
    const file = mutated(setup) ? setup : reached(setup);
    return file === undefined ? [] : [{ setup, file }];
  });
}

/** A test file as the collect of Vitest gives it (`load-check --collect`). */
export interface CollectedFile {
  /** The file, with `/`. */
  readonly file: string;
  /** The messages of the errors of the file. A file that does not load has one or more. */
  readonly errors: readonly string[];
  /** The number of tests and suites at the top of the file. */
  readonly children: number;
}

/** The collect of Vitest in the folder of a package. */
export interface Collected {
  /** The version of Vitest that the folder of the package resolves. */
  readonly version: string;
  /** The real path of the entry `vitest/node` that the folder resolves. */
  readonly path: string;
  readonly files: readonly CollectedFile[];
  /** The messages of the errors outside a test file. */
  readonly unhandled: readonly string[];
  /** The test files that the related mode of Vitest starts for each selection, by the name of the selection. */
  readonly selections: Readonly<Record<string, readonly string[]>>;
  /** The setup files of the Vitest config, from the folder of the package. */
  readonly setupFiles?: readonly string[];
  /** The names of the Vitest projects with `isolate: false`. A project with no name has the name `""`. */
  readonly sharedWorkers?: readonly string[];
}

/** The request of the collect script: the folder, the options of Vitest, and the mutated files of each selection. */
export interface CollectRequest {
  /** The folder where Vitest collects: the copy of the folder of the package, or the folder itself for a run in place. */
  readonly dir: string;
  /** The options that find the test files, as in the request of `matched.ts`. */
  readonly options: MatchedRequest;
  /** The mutated files of each selection, from `dir`, by the name of the selection. */
  readonly selections: Readonly<Record<string, readonly string[]>>;
}

/** The request of the script `matched.ts`: the options of the Vitest runner of Stryker that find the test files. */
export interface MatchedRequest {
  /** The config of Vitest, from the folder of the package. Without it, Vitest finds its config in the folder. */
  readonly configFile?: string;
  /** The folder where Vitest finds the test files, from the folder of the package. */
  readonly dir?: string;
}

/** The result of the script `matched.ts`: the test files of the config from the folder of the package, or the reason of a failed read. */
export type MatchedResult = { readonly files: readonly string[] } | { readonly error: string };

/**
 * This function gives a fault for each Vitest project with `isolate: false`. Its test files share a worker, so a module
 * loads one time for more than one file. Stryker then finds no test for most mutants (`NoCoverage`) with
 * `coverageAnalysis: "perTest"`, and the score is too low but looks real.
 */
export function sharedWorkerFaults(collected: Pick<Collected, "sharedWorkers">): string[] {
  return (collected.sharedWorkers ?? []).map(
    (name) =>
      `${name === "" ? "the Vitest config" : `the Vitest project ${JSON.stringify(name)}`} has "isolate": false. The coverage of each test then misses the modules that an earlier test file loaded, so most mutants read NoCoverage. Give the lane a "vitestConfig" with "isolate": true, or set "coverageAnalysis" of "stryker" to "all" or "off"`,
  );
}

/**
 * This function gives the reason of each fault of a collect. A test file that does not load gives no failed test, so
 * each mutant that it detects survives (V-090 of Vex). A test file with no test detects no mutant. An error outside a
 * test file and a package with no test file are faults too.
 */
export function collectFaults(collected: Collected): string[] {
  const faults = collected.files.flatMap((f) => {
    if (f.errors.length > 0) return [`${f.file}: the file does not load: ${f.errors.join(" ")}`];
    return f.children === 0 ? [`${f.file}: the file holds no test`] : [];
  });
  faults.push(...collected.unhandled.map((e) => `an error outside a test file: ${e}`));
  if (collected.files.length === 0) faults.push("Vitest finds no test file");
  return faults;
}
