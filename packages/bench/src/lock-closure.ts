/**
 * The lock closure of the engines of a code stamp. The reader takes the lines of a pnpm lock file one at a time and keeps only the maps
 * that a closure needs. Thus the size of the lock file does not limit the read.
 */
import { textLines } from "@mark1russell7/text/lines";

/** One engine of a stamp: the version in the lock file, and each package of its closure with its peers. */
export interface EngineClosure {
  readonly name: string;
  readonly version: string;
  readonly closure: readonly string[];
}

/** A lock document, read to the version line and the three maps that a closure needs. */
interface LockDocument {
  /** The line of `lockfileVersion`. */
  version: string | undefined;
  /** This value is `true` when a line holds `importers:`. A document with no importers, for example the one of the pnpm version, does not count. */
  hasImporters: boolean;
  /** The key of each importer, then the name and the version of each of its packages. */
  readonly importers: Map<string, Map<string, string>>;
  /** The resolution line of each package, with no peers in the key. */
  readonly packages: Map<string, string>;
  /** The key of each snapshot, with the keys of its dependencies. */
  readonly snapshots: Map<string, string[]>;
}

const emptyDocument = (): LockDocument => ({ version: undefined, hasImporters: false, importers: new Map(), packages: new Map(), snapshots: new Map() });

const unquote = (text: string): string => text.trim().replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1");

/** The first colon outside quotes ends a key. For example, the key `'@a/b@1.0.0'` holds no colon outside its quotes. */
function splitKey(line: string): readonly [string, string] {
  const body = line.trim();
  if (body.startsWith("'") || body.startsWith('"')) {
    const end = body.indexOf(body[0]!, 1);
    return [body.slice(1, end), body.slice(end + 1).replace(/^:/, "").trim()];
  }
  const colon = body.indexOf(":");
  return colon < 0 ? [body, ""] : [body.slice(0, colon), body.slice(colon + 1).trim()];
}

const indentOf = (line: string): number => line.length - line.trimStart().length;

/** A value in `dependencies` of a snapshot is a version with peers, or a whole key when the name is an alias. */
function keyOfDependency(name: string, value: string): string {
  return /^[^\d(].*@\d/.test(value) ? value : `${name}@${value}`;
}

const withoutPeers = (key: string): string => key.replace(/\(.*$/, "");

/** The reader of a lock file. It takes each line, and then it gives the last document that has importers. */
interface LockReader {
  readonly line: (line: string) => void;
  readonly end: () => LockDocument;
}

/** This function gives a reader of the lines of a pnpm lock file. It reads only lines that the closure needs. */
function lockReader(): LockReader {
  let last = emptyDocument();
  let doc = emptyDocument();
  let section = "";
  let top = "";
  let group = "";
  let name = "";
  /** This function ends a document. The last document with importers stays. */
  const end = (): LockDocument => {
    if (doc.hasImporters) last = doc;
    doc = emptyDocument();
    section = top = group = name = "";
    return last;
  };
  const line = (text: string): void => {
    if (text === "---") {
      end();
      return;
    }
    if (text.trim() === "") return;
    if (text.includes("importers:")) doc.hasImporters = true;
    if (text.startsWith("lockfileVersion:")) doc.version ??= text;
    const indent = indentOf(text);
    const [key, value] = splitKey(text);
    if (indent === 0) {
      section = key;
      return;
    }
    if (indent === 2) {
      top = key;
      group = "";
      if (section === "importers") doc.importers.set(top, new Map());
      if (section === "snapshots") doc.snapshots.set(top, []);
      return;
    }
    if (section === "packages" && indent === 4 && key === "resolution") doc.packages.set(top, value);
    if (section === "snapshots") {
      if (indent === 4) group = key;
      else if (indent === 6 && (group === "dependencies" || group === "optionalDependencies")) doc.snapshots.get(top)!.push(keyOfDependency(key, unquote(value)));
    }
    if (section === "importers") {
      if (indent === 4) group = key;
      else if (indent === 6) name = key;
      else if (indent === 8 && key === "version") doc.importers.get(top)!.set(name, unquote(value));
    }
  };
  return { line, end };
}

/** This function gives the closure of each engine from a lock document, in the order of `names`. */
function closuresOf(doc: LockDocument, importer: string, names: readonly string[]): readonly EngineClosure[] {
  const { version } = doc;
  if (version === undefined || !/^9\./.test(unquote(version.slice("lockfileVersion:".length)))) throw new Error(`The lock file has the version line ${version ?? "(none)"}. This reader knows only lock version 9.`);
  const packages = doc.importers.get(importer);
  if (packages === undefined) throw new Error(`The lock file has no importer ${importer}.`);
  return names.map((name) => {
    const resolved = packages.get(name);
    if (resolved === undefined) throw new Error(`The importer ${importer} has no package ${name} in the lock file.`);
    if (resolved.startsWith("link:")) throw new Error(`The engine ${name} is a workspace package (${resolved}). It has no lock closure, so leave it out of the engines and let it enter the bundle.`);
    const start = keyOfDependency(name, resolved);
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length > 0) {
      const key = stack.pop()!;
      if (seen.has(key)) continue;
      const dependencies = doc.snapshots.get(key);
      if (dependencies === undefined) throw new Error(`The lock file has no snapshot ${key}, which ${name} pulls in.`);
      seen.add(key);
      stack.push(...dependencies);
    }
    const closure = [...seen].sort().map((key) => `${key} ${doc.packages.get(withoutPeers(key)) ?? ""}`);
    return { name, version: withoutPeers(resolved), closure };
  });
}

/**
 * This function gives the closure of each engine from the text of a pnpm lock file of version 9, in the order of `names`.
 * A closure holds each package that the engine pulls in, with its peers, in sorted order.
 * It refuses another lock version, an unknown importer or name, and a workspace package, which belongs in the bundle.
 */
export function lockClosure(lockText: string, importer: string, names: readonly string[]): readonly EngineClosure[] {
  const reader = lockReader();
  for (const line of lockText.split(/\r?\n/)) reader.line(line);
  return closuresOf(reader.end(), importer, names);
}

/**
 * This function gives the result of `lockClosure` from the UTF-8 bytes of a lock file, in chunks of any size. A chunk can end
 * inside a character or inside a line. A line of more than 1,048,576 UTF-16 code units is a `RangeError` of `textLines`.
 */
export async function lockChunksClosure(chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, importer: string, names: readonly string[]): Promise<readonly EngineClosure[]> {
  const reader = lockReader();
  for await (const line of textLines(chunks)) reader.line(line);
  return closuresOf(reader.end(), importer, names);
}
