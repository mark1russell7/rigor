/**
 * The stamp of the code of a run, for Node only. A run keeps a saved record when the stamp of the record equals the stamp of the run.
 * A version number is a poor stamp. A release that changes no result throws away each record. A change that has no release keeps wrong records.
 * This entry hashes what can change a result. These are the code that the entries reach after a tree shake and the lock closure of the engines.
 * The stated data files and the Node major are also in the hash.
 * The bundler only makes the text that the hash reads, and no run uses that text. So its version is a part of the stamp and is not in the hash. A new version that gives another bundle moves `code`.
 * The computer is no part of the stamp. Each record keeps it as a field.
 * The bundler is the optional peer `esbuild`, so a caller that only reads verdicts installs no native binary.
 */
import { createReadStream } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { sha256Hex } from "@mark1russell7/rigor-generators/hash";
import { dataFileHash } from "./data-hash.ts";
import { type EngineClosure, lockChunksClosure } from "./lock-closure.ts";
import { hasWord } from "./read-words.ts";

export { type EngineClosure, lockClosure } from "./lock-closure.ts";

/** The engines of a run, which stay outside the bundle. The lock file gives what each engine pulls in. */
export interface CodeStampEngines {
  /** The package names. A subpath of a name also stays outside the bundle. */
  readonly names: readonly string[];
  /** The path of the `pnpm-lock.yaml`, from `cwd`. */
  readonly lockFile: string;
  /** The key of the package in `importers` of the lock file, for example `packages/joint`. */
  readonly importer: string;
}

/** The inputs of `codeStamp`. Each relative path starts at `cwd`. */
export interface CodeStampOptions {
  readonly cwd: string;
  /** The source files that a run starts from. Each export of these files stays in the bundle, so a new export of an entry moves the stamp. */
  readonly entries: readonly string[];
  readonly engines?: CodeStampEngines;
  /**
   * The files that the code reads when it runs, for example a corpus or a table. A bundle cannot see them, so each has its own hash.
   * The hash of a text file reads each line end as LF, so a checkout with CRLF gives the same stamp. A file with a NUL byte hashes as its bytes.
   */
  readonly dataFiles?: readonly string[];
  /** The words of `CODE_STAMP_READ_WORDS` that the caller expects in the bundle. A difference in either direction refuses the stamp. */
  readonly reads?: readonly string[];
  /** The Node major of the stamp. The default is the major of this process. */
  readonly node?: string;
}

/** The hash of each part of a stamp, so that a change of the stamp names its cause. */
export interface CodeStampParts {
  readonly code: string;
  readonly engines: string;
  readonly data: string;
  /** The name and the version of the bundler, for example `esbuild@0.28.2`. It tells the cause of a change of `code`, and it is not in the hash. */
  readonly bundler: string;
  readonly node: string;
}

/** The result of `codeStamp`. Only `hash` and `parts` are the stamp. The other fields tell what went in. */
export interface CodeStamp {
  readonly hash: string;
  readonly parts: CodeStampParts;
  /** The source files that put at least one byte in the bundle, with paths from `cwd`. */
  readonly inputs: readonly string[];
  /** The words of `CODE_STAMP_READ_WORDS` in the bundle. */
  readonly reads: readonly string[];
  readonly engines: readonly EngineClosure[];
}

/** The words in a bundle that show an input from outside the bundle. A word inside a text also counts, so the scan can only say too much. */
export const CODE_STAMP_READ_WORDS: readonly string[] = [
  "readFile",
  "readFileSync",
  "createReadStream",
  "readdir",
  "readdirSync",
  "opendir",
  "fetch",
  "WebAssembly",
  "require",
  "process.env",
  "import.meta.url",
  "import(",
];

/** The part of a bundler that this entry uses. */
interface Bundler {
  readonly version: string;
  build(options: Record<string, unknown>): Promise<{
    readonly outputFiles?: readonly { readonly text: string }[];
    readonly metafile?: { readonly outputs: Record<string, { readonly inputs: Record<string, { readonly bytesInOutput: number }> }> };
  }>;
}

async function loadBundler(): Promise<Bundler> {
  try {
    return (await import("esbuild")) as unknown as Bundler;
  } catch (cause) {
    throw new Error("The function codeStamp uses the optional peer esbuild. Add esbuild to the dependencies of the caller, so that its lock file pins the version.", { cause });
  }
}

const forwardSlashes = (path: string): string => path.split("\\").join("/");

const fromCwd = (cwd: string, path: string): string => forwardSlashes(relative(cwd, resolve(cwd, forwardSlashes(path))));

/**
 * This function gives the stamp of the code of a run. Only the options, the source files and the data files decide it, so another folder gives the same stamp.
 * A change in comments, blank space, line ends or types alone keeps the stamp. A new export that the entries do not reach also keeps it.
 * A change in a token that the entries reach moves `parts.code`. Identifiers stay as they are, so a rename also moves it. This gives a false rerun, not a false keep.
 * A bundle cannot see a file that the code reads when it runs. So a word of `CODE_STAMP_READ_WORDS` that `reads` does not state refuses the stamp, and `dataFiles` lists the files.
 */
export async function codeStamp(options: CodeStampOptions): Promise<CodeStamp> {
  const cwd = resolve(options.cwd);
  const entries = [...new Set(options.entries.map((entry) => fromCwd(cwd, entry)))].sort();
  if (entries.length === 0) throw new Error("A code stamp needs at least one entry.");
  const outside = entries.find((entry) => entry.startsWith("..") || isAbsolute(entry));
  if (outside !== undefined) throw new Error(`The entry ${outside} is outside ${cwd}. Another folder would give another stamp.`);
  const bundler = await loadBundler();
  const result = await bundler.build({
    stdin: { contents: entries.map((entry, i) => `export * as e${i} from "./${entry}";`).join("\n"), resolveDir: cwd, loader: "ts" },
    absWorkingDir: cwd,
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    outfile: "stamp.js",
    treeShaking: true,
    minifyWhitespace: true,
    legalComments: "none",
    metafile: true,
    logLevel: "silent",
    // The tsconfig file of a package is not an input: another compiler option in that file does not move the stamp.
    tsconfigRaw: {},
    external: [...(options.engines?.names ?? [])],
  });
  const text = (result.outputFiles ?? []).map((file) => file.text).join("\n");
  const reads = CODE_STAMP_READ_WORDS.filter((word) => hasWord(text, word));
  const stated = [...new Set(options.reads ?? [])];
  const notStated = reads.filter((word) => !stated.includes(word));
  const notFound = stated.filter((word) => !reads.includes(word));
  if (notStated.length > 0 || notFound.length > 0) {
    throw new Error(
      `The reads of the bundle differ from the option reads. In the bundle and not stated: ${notStated.join(", ") || "(none)"}. Stated and not in the bundle: ${notFound.join(", ") || "(none)"}. List each file that such a read opens in dataFiles.`,
    );
  }
  const inputs = new Set<string>();
  for (const output of Object.values(result.metafile?.outputs ?? {})) {
    for (const [input, facts] of Object.entries(output.inputs)) if (facts.bytesInOutput > 0 && input !== "<stdin>") inputs.add(forwardSlashes(input));
  }
  // The lock file is read line by line, so a large lock file does not make one string.
  const engines = options.engines === undefined ? [] : await lockChunksClosure(createReadStream(resolve(cwd, options.engines.lockFile)) as AsyncIterable<Uint8Array>, options.engines.importer, options.engines.names);
  const data: string[] = [];
  // Each data file is read in chunks, so a large corpus does not make one string.
  for (const file of [...new Set((options.dataFiles ?? []).map((path) => fromCwd(cwd, path)))].sort()) data.push(`${file} ${await dataFileHash(resolve(cwd, file))}`);
  const parts: CodeStampParts = {
    code: sha256Hex(text),
    engines: sha256Hex(JSON.stringify(engines)),
    data: sha256Hex(JSON.stringify(data)),
    bundler: `esbuild@${bundler.version}`,
    node: options.node ?? process.versions.node.split(".")[0]!,
  };
  const { bundler: _version, ...hashed } = parts;
  return { hash: sha256Hex(JSON.stringify(hashed)), parts, inputs: [...inputs].sort(), reads, engines };
}
