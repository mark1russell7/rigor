import { chmodSync, copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, rmSync, symlinkSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A folder fixture with undo. A test file fills the base folder one time, and the fixture copies it to the folder of the tests.
 * After each test, `undo` puts back only the entries that the test changed, removed or added. So a test file with a large
 * fixture tree copies the tree one time, not one time for each test.
 *
 * The fixture finds the changes by a walk of the folder of the tests. It compares the kind, the size, the mode and the
 * modification time of each entry with the record of the base. The fixture sets each file to one old time (`BASE_TIME`).
 * A write gives the file the time of the write, so the walk finds a write that keeps the size of the file, also in the
 * same clock tick as the copy. Code that compares the times of two files of the fixture sees the same time.
 */

/** The modification time of each file of the folder of the tests, before a test changes it: 2001-01-01T00:00:00Z. */
export const BASE_TIME = new Date(Date.UTC(2001, 0, 1));

/** The kind of an entry of a folder tree. */
export type EntryKind = "file" | "folder" | "link";

/** The changes of the folder of the tests against the base. Each path is relative to the root, with `/` between its names. */
export interface FolderChanges {
  /** The entries of the base that the tests changed: their content, size, mode, time, kind or link target. */
  readonly changed: readonly string[];
  /** The entries of the base that the tests removed. A removed folder gives its path and the path of each entry in it. */
  readonly removed: readonly string[];
  /** The entries that the tests added. An added folder gives its path and the path of each entry in it. */
  readonly added: readonly string[];
}

/** The folder fixture of one test file. */
export interface FolderFixture {
  /** The folder of the tests. Its content is a copy of the base. */
  readonly root: string;
  /** The count of the files that the fixture copied from the base: the first copy and each file that `undo` put back. */
  readonly copies: number;
  /** This function gives the changes of the folder of the tests against the base. It changes no file. */
  changes(): FolderChanges;
  /** This function puts the folder of the tests back to the base, and gives the changes that it removed. */
  undo(): FolderChanges;
  /** This function removes the temporary folder, with the base and the folder of the tests. */
  remove(): void;
}

/** The options of a folder fixture. */
export interface FolderFixtureOptions {
  /** The start of the name of the temporary folder. The default is `rigor-testkit-folder-`. */
  readonly prefix?: string;
}

/** The record of one entry of a folder tree. */
interface Entry {
  readonly kind: EntryKind;
  readonly size: number;
  readonly mode: number;
  readonly mtimeMs: number;
  readonly target: string | undefined;
}

/** This function gives the kind of an entry from its stats, or undefined for a kind that the fixture does not copy. */
function kindOf(stats: ReturnType<typeof lstatSync>): EntryKind | undefined {
  if (stats.isSymbolicLink()) return "link";
  if (stats.isDirectory()) return "folder";
  if (stats.isFile()) return "file";
  return undefined;
}

/** This function gives the path of the entry `rel` in `root`. */
const pathOf = (root: string, rel: string): string => (rel === "" ? root : join(root, ...rel.split("/")));

/** This function adds the record of each entry under the folder `rel` of `root` to `out`, in the order of the names. */
function walk(root: string, rel: string, out: Map<string, Entry>): void {
  const names = readdirSync(pathOf(root, rel)).sort();
  for (const name of names) {
    const child = rel === "" ? name : `${rel}/${name}`;
    const path = pathOf(root, child);
    const stats = lstatSync(path);
    const kind = kindOf(stats);
    if (kind === undefined) throw new Error(`The folder fixture copies files, folders and links only, not the entry ${child}.`);
    out.set(child, {
      kind,
      size: kind === "file" ? stats.size : 0,
      mode: stats.mode,
      mtimeMs: kind === "file" ? stats.mtimeMs : 0,
      target: kind === "link" ? readlinkSync(path) : undefined,
    });
    if (kind === "folder") walk(root, child, out);
  }
}

/** This function gives the permission bits of an entry, for `chmod`. */
const modeOf = (entry: Entry | undefined): number => (entry?.mode ?? 0o666) & 0o7777;

/** This function gives true when the entry `now` is not the same as the entry `base` of the record. */
function differs(base: Entry, now: Entry): boolean {
  return base.kind !== now.kind || base.size !== now.size || base.mode !== now.mode || base.mtimeMs !== now.mtimeMs || base.target !== now.target;
}

/** This function gives true when `path` is inside one of the folders of `tops`. */
function under(path: string, tops: ReadonlySet<string>): boolean {
  for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
    if (tops.has(path.slice(0, end))) return true;
  }
  return false;
}

/**
 * This function makes a folder fixture. It starts `fill` one time with the empty base folder, and copies the base to the
 * folder of the tests. `fill` writes files, folders and links. The fixture copies no other kind of entry.
 */
export function folderFixture(fill: (base: string) => void, options: FolderFixtureOptions = {}): FolderFixture {
  const temp = mkdtempSync(join(tmpdir(), options.prefix ?? "rigor-testkit-folder-"));
  const base = join(temp, "base");
  const root = join(temp, "root");
  mkdirSync(base);
  fill(base);
  const record = new Map<string, Entry>();
  let copies = 0;

  /** This function sets the time of the file `rel` of the folder of the tests to `BASE_TIME`, and counts its copy. */
  const stamp = (rel: string): void => {
    utimesSync(pathOf(root, rel), BASE_TIME, BASE_TIME);
    copies += 1;
  };

  /** This function copies the entry `rel` of the base, with each entry in it, to the folder of the tests. */
  const putBack = (rel: string): void => {
    const entry = record.get(rel);
    if (entry === undefined) return;
    const target = pathOf(root, rel);
    if (entry.kind === "file") {
      copyFileSync(pathOf(base, rel), target);
      chmodSync(target, modeOf(entry));
      stamp(rel);
    } else if (entry.kind === "link") {
      symlinkSync(entry.target ?? "", target);
    } else {
      cpSync(pathOf(base, rel), target, { recursive: true, verbatimSymlinks: true });
      chmodSync(target, modeOf(entry));
      for (const [child, inner] of record) if (inner.kind === "file" && child.startsWith(`${rel}/`)) stamp(child);
    }
  };

  cpSync(base, root, { recursive: true, verbatimSymlinks: true });
  const first = new Map<string, Entry>();
  walk(root, "", first);
  for (const [rel, entry] of first) if (entry.kind === "file") stamp(rel);
  // The second walk reads the times that the file system keeps, so a file system with a coarse clock gives no false change.
  walk(root, "", record);

  /** This function gives the record of each entry of the folder of the tests. */
  const scan = (): Map<string, Entry> => {
    const now = new Map<string, Entry>();
    walk(root, "", now);
    return now;
  };

  /** This function gives the changes of the entries `now` against the base. */
  const diff = (now: ReadonlyMap<string, Entry>): FolderChanges => {
    const changed: string[] = [];
    const removed: string[] = [];
    const added: string[] = [];
    for (const [rel, entry] of record) {
      const current = now.get(rel);
      if (current === undefined) removed.push(rel);
      else if (differs(entry, current)) changed.push(rel);
    }
    for (const rel of now.keys()) if (!record.has(rel)) added.push(rel);
    return { changed, removed, added };
  };

  return {
    root,
    get copies() {
      return copies;
    },
    changes: () => diff(scan()),
    undo() {
      const now = scan();
      const found = diff(now);
      // A changed entry with a new kind, or a link with a new target, goes and comes back from the base.
      // A changed file gets its content back. A changed folder gets only its mode back, because its entries have their own changes.
      const replaced = new Set<string>();
      const contents = new Set<string>();
      const modes = new Set<string>();
      for (const rel of found.changed) {
        const entry = record.get(rel);
        const current = now.get(rel);
        if (entry === undefined || current === undefined) continue;
        if (entry.kind !== current.kind || entry.kind === "link") replaced.add(rel);
        else if (entry.kind === "file") contents.add(rel);
        else modes.add(rel);
      }
      // A folder gets its mode first, so the fixture can remove and copy the entries in it.
      for (const rel of modes) chmodSync(pathOf(root, rel), modeOf(record.get(rel)));
      // The sort puts each folder before the entries in it, so the fixture removes and copies only the top entry.
      const gone = new Set<string>();
      for (const rel of [...found.added, ...replaced].sort()) {
        if (under(rel, gone)) continue;
        gone.add(rel);
        rmSync(pathOf(root, rel), { recursive: true, force: true });
      }
      const back = new Set<string>();
      for (const rel of [...found.removed, ...replaced, ...contents].sort()) {
        if (under(rel, back)) continue;
        if (contents.has(rel)) rmSync(pathOf(root, rel), { force: true });
        putBack(rel);
        back.add(rel);
      }
      return found;
    },
    remove() {
      rmSync(temp, { recursive: true, force: true });
    },
  };
}
