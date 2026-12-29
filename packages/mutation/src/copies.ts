/**
 * The copies of a package of the lane. Stryker reads only the files of the folder of a package, so a test in another
 * folder detects no mutant of it. With `copies`, the lane puts other folders of the repository into the folder first.
 * Then the tests of one package also detect the mutants of a different package.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";

import { isRecord } from "@mark1russell7/optional/read";
import { isSetupOfStryker, tempFolders } from "./sandbox.ts";

/** A folder of the repository that the lane copies into the folder of a package. */
export interface Copy {
  /** This field gives the folder to copy, from the folder of the lane file. */
  readonly from: string;
  /** This field gives the folder of the copy, from `dir` of the package. The folder holds only the copy, so git ignores it. */
  readonly to: string;
  /** With false, the copy leaves out the test files. The default is true. */
  readonly tests?: boolean;
  /**
   * Each key is the start of a relative path in the files of the copy, and its value is the new start. The longest key
   * that fits a path applies. A path of the repository can thus find its file in the copies.
   */
  readonly imports?: Readonly<Record<string, string>>;
}

/** The copies of one package of the lane. */
export interface CopiesOf {
  readonly dir: string;
  readonly copies?: readonly Copy[] | undefined;
  /** The Stryker config of the package. A copy leaves out the folder of its `tempDirName`. */
  readonly stryker?: Readonly<Record<string, unknown>> | undefined;
}

/** This file marks a folder that the lane made. The lane changes no other folder that has files. */
export const COPY_MARK = ".rigor-mutation-copy";

const SKIP = new Set(["node_modules", "build", "dist", "reports", "coverage"]);
const TEST = /\.(?:test|spec)\.[^.]+$/;
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** A relative path in quotes: an import, a mock, or the path of a `new URL`. */
const RELATIVE = /(["'`])(\.\.?\/[^"'`\r\n]*)\1/g;

/** This function gives a folder with `/`, with no `./` at its start and no `/` at its end. */
const folder = (path: string): string => posix.normalize(path.replaceAll("\\", "/")).replace(/(?<=.)\/$/, "");

/** This function tells if a relative path names a folder below the folder that it starts from. An absolute path does not. */
const staysBelow = (path: string): boolean => path !== "." && path !== ".." && !path.startsWith("../") && !posix.isAbsolute(path) && !/^[A-Za-z]:/.test(path);

/** This function tells if one of two folders is the other folder or holds it. */
const overlap = (a: string, b: string): boolean => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/** This function examines the field `copies` of a package. It gives the errors, with the name of the package. */
export function copyErrors(name: string, dir: unknown, copies: unknown): string[] {
  if (!Array.isArray(copies) || copies.length === 0) return [`${name}: "copies" is not a list of copies`];
  const errors: string[] = [];
  const made: string[] = [];
  const read: string[] = [];
  for (const copy of copies as unknown[]) {
    if (!isRecord(copy) || typeof copy["from"] !== "string" || typeof copy["to"] !== "string") {
      errors.push(`${name}: a copy does not have the folders "from" and "to"`);
      continue;
    }
    const { from, to, tests, imports } = copy;
    if (!staysBelow(folder(from as string))) errors.push(`${name}: "from" of the copy "${String(from)}" is not a folder in the folder of the lane file`);
    if (!staysBelow(folder(to as string))) errors.push(`${name}: "to" of the copy "${String(to)}" is not a folder in "dir"`);
    else if (made.some((other) => overlap(other, folder(to as string)))) errors.push(`${name}: the folder "${String(to)}" is in two copies`);
    if (tests !== undefined && typeof tests !== "boolean") errors.push(`${name}: "tests" of the copy "${String(to)}" is not true or false`);
    if (imports !== undefined && !(isRecord(imports) && Object.entries(imports).every(([start, next]) => /^\.\.?\//.test(start) && typeof next === "string" && /^\.\.?\//.test(next)))) {
      errors.push(`${name}: "imports" of the copy "${String(to)}" is not an object from the start of a relative path to its new start`);
    }
    made.push(folder(to as string));
    read.push(folder(from as string));
  }
  // The lane writes and removes files in "to", so a folder that a copy reads cannot be there.
  if (errors.length === 0 && typeof dir === "string") {
    for (const to of made.map((path) => folder(posix.join(folder(dir), path)))) {
      for (const from of read.filter((path) => overlap(path, to))) errors.push(`${name}: the copy "${to}" and the folder "${from}" that a copy reads overlap`);
    }
  }
  return errors;
}

/** This function gives the text of a file in the copy, with the change of its relative paths. */
export function textInCopy(copy: Copy, text: string): string {
  const starts = Object.entries(copy.imports ?? {}).toSorted(([a], [b]) => b.length - a.length);
  if (starts.length === 0) return text;
  return text.replace(RELATIVE, (all: string, quote: string, path: string) => {
    const pair = starts.find(([start]) => path.startsWith(start));
    return pair === undefined ? all : `${quote}${pair[1]}${path.slice(pair[0].length)}${quote}`;
  });
}

/** This function gives each file of a folder, from that folder, with `/`. It skips the outputs, the dot folders and the folders of `temps`. */
function filesIn(dir: string, temps: ReadonlySet<string>, under = ""): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => {
    const path = under === "" ? e.name : `${under}/${e.name}`;
    if (e.isDirectory()) return e.name.startsWith(".") || SKIP.has(e.name) || temps.has(resolve(dir, path)) ? [] : filesIn(dir, temps, path);
    return e.isFile() ? [path] : [];
  });
}

/** This function makes one copy. It writes only the files that differ, so a second command does not disturb a run. */
function makeCopy(laneDir: string, dir: string, copy: Copy, temps: ReadonlySet<string>): void {
  const from = resolve(laneDir, copy.from);
  const to = resolve(laneDir, dir, copy.to);
  if (!existsSync(from)) throw new Error(`the folder ${copy.from} of a copy does not exist`);
  const mark = join(to, COPY_MARK);
  const before = existsSync(to) ? filesIn(to, new Set()) : [];
  if (before.length > 0 && !existsSync(mark)) {
    throw new Error(`the folder ${posix.join(folder(dir), folder(copy.to))} has files, and the lane did not make it. Give the copy a folder of its own, or remove the folder`);
  }
  mkdirSync(to, { recursive: true });
  if (!existsSync(mark)) writeFileSync(mark, `rigor-mutation made this folder from ${folder(copy.from)}. Do not edit it.\n`);
  const files = filesIn(from, temps).filter((f) => (copy.tests !== false || !TEST.test(f)) && !isSetupOfStryker(posix.basename(f)));
  const wanted = new Set([...files, COPY_MARK]);
  for (const f of before) if (!wanted.has(f)) rmSync(join(to, f));
  for (const f of files) {
    const bytes = readFileSync(join(from, f));
    const next = copy.imports !== undefined && SOURCE.test(f) ? Buffer.from(textInCopy(copy, bytes.toString("utf8"))) : bytes;
    const out = join(to, f);
    if (existsSync(out) && readFileSync(out).equals(next)) continue;
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, next);
  }
}

/**
 * This function makes the copies of each package. A file that the source folder no longer has goes away.
 *
 * @throws Error when a source folder does not exist, or when the folder of a copy has files that the lane did not make
 */
export function makeCopies(laneDir: string, packages: Iterable<CopiesOf>): void {
  const all = [...packages];
  const temps = tempFolders(all, laneDir);
  for (const p of all) for (const copy of p.copies ?? []) makeCopy(laneDir, p.dir, copy, temps);
}

/**
 * This function gives changed paths with the paths of their copies. A change of a file of the repository thus selects
 * the file of the copy that the lane mutates.
 */
export function withCopiedPaths(packages: Iterable<CopiesOf>, changed: readonly string[]): string[] {
  const all = [...packages].flatMap((p) => (p.copies ?? []).map((copy) => ({ copy, to: posix.join(folder(p.dir), folder(copy.to)) })));
  const copied = changed.flatMap((path) => {
    const file = folder(path);
    return all.flatMap(({ copy, to }) => (file.startsWith(`${folder(copy.from)}/`) && (copy.tests !== false || !TEST.test(file)) ? [`${to}/${file.slice(folder(copy.from).length + 1)}`] : []));
  });
  return [...new Set([...changed, ...copied])];
}

/** This function gives the path in the repository of a file of a package: the file of `from` for a file of a copy. */
export function sourceOfCopy(p: CopiesOf, file: string): string {
  for (const copy of p.copies ?? []) {
    const to = `${folder(copy.to)}/`;
    if (file.startsWith(to)) return `${folder(copy.from)}/${file.slice(to.length)}`;
  }
  return posix.join(folder(p.dir), file);
}
