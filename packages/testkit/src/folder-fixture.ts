/**
 * A folder fixture with an undo. A test file copies a folder tree one time. After each test, `undo` puts the tree back
 * to the base. It puts back each file that the test changed or removed, and it removes each new file.
 *
 * - The copy keeps the times of the source files, and the fixture keeps a base record of each entry (kind, mode, size
 *   and modification time).
 * - `undo` walks the tree and compares each entry with the base record. It copies only the changed entries from the
 *   source. Thus the work of an undo grows with the writes of a test, not with the size of the tree.
 * - A write can keep the size and the modification time of a file when the base time is near the time of the copy. The
 *   fixture keeps a hash of each such file, and `undo` compares the hash when the size and the time are the same.
 *
 * The entry sends a span, metrics and log records through the global OpenTelemetry API, when the program has the
 * package `@opentelemetry/api` (an optional peer dependency). With no SDK, the API does nothing.
 */
import {
  chmodSync,
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  utimesSync,
  type BigIntStats,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { Attributes, Meter, Span, Tracer } from "@opentelemetry/api";
import { createSha256 } from "@mark1russell7/rigor-generators";

/** The kind of an entry of a folder tree */
export type FolderEntryKind = "file" | "folder" | "link";

/** The options of a folder fixture */
export interface FolderFixtureOptions {
  /**
   * This function selects the entries to copy. It gets the path in the tree, with `/` between the names, and the kind of
   * the entry. A folder that it does not select is not copied, and its entries are not read. With no filter, the fixture
   * copies each entry.
   */
  readonly filter?: (path: string, kind: FolderEntryKind) => boolean;
  /**
   * The files that `undo` compares by hash when their size and time are the same as the base. With `"racy"` (the
   * default), it is only the files with a base time near the time of the copy. With `"all"`, it is each file: then an
   * undo reads each file of the tree.
   */
  readonly hash?: "racy" | "all";
  /** The prefix of the name of the temporary folder. The default is `folder-fixture-`. */
  readonly prefix?: string;
}

/** The report of one undo */
export interface FolderUndo {
  /** The paths that the undo put back from the source: changed, removed or replaced entries. */
  readonly restored: readonly string[];
  /** The paths of the new entries that the undo removed. A removed folder counts as one path. */
  readonly removed: readonly string[];
  /** The count of the entries that the undo examined. */
  readonly walked: number;
  /** The count of the files that the undo read to compare a hash. */
  readonly hashed: number;
  /** The count of the bytes that the undo copied from the source. */
  readonly bytes: number;
}

/** The counts of a folder fixture since it started */
export interface FolderFixtureCounts {
  /** The count of the copies of the whole tree. It is 1 for each fixture. */
  readonly copies: number;
  /** The count of the files in the base. */
  readonly files: number;
  /** The count of the folders in the base, without the root. */
  readonly folders: number;
  /** The count of the symbolic links in the base. */
  readonly links: number;
  /** The count of the bytes that the base copy copied. */
  readonly bytes: number;
  /** The count of the undo calls. */
  readonly undos: number;
  /** The count of the paths that the undo calls put back. */
  readonly restored: number;
  /** The count of the paths that the undo calls removed. */
  readonly removed: number;
  /** The count of the bytes that the undo calls copied. */
  readonly undoBytes: number;
}

/** The fixture of a folder tree for one test file */
export interface FolderFixture {
  /** The source folder of the copy. `undo` reads the base files from it. */
  readonly source: string;
  /** The root of the copy. The tests read and change the files in it. */
  readonly root: string;
  /** The temporary folder of the fixture. It holds `root`. */
  readonly temp: string;
  /** This function puts the tree in `root` back to the base, and gives the report. Use it after each test. */
  undo(): FolderUndo;
  /** This function gives the counts of the fixture. */
  counts(): FolderFixtureCounts;
  /** This function removes the temporary folder. After it, `undo` throws a `FolderFixtureError`. */
  close(): void;
}

/** The kinds of the errors of a folder fixture */
export type FolderFixtureFault = "source-changed" | "closed" | "not-a-folder";

/** An error of a folder fixture, with its kind and the path in the tree */
export class FolderFixtureError extends Error {
  override readonly name = "FolderFixtureError";
  /** The kind of the error */
  readonly fault: FolderFixtureFault;
  /** The path in the tree, or `""` for the root */
  readonly path: string;

  constructor(fault: FolderFixtureFault, path: string, message: string) {
    super(message);
    this.fault = fault;
    this.path = path;
  }
}

/** The base record of a file */
interface FileEntry {
  readonly kind: "file";
  readonly mode: number;
  size: bigint;
  mtimeNs: bigint;
  readonly sourceSize: bigint;
  readonly sourceMtimeNs: bigint;
  readonly atime: number;
  readonly mtime: number;
  readonly hash: string | undefined;
}

/** The base record of an entry of the tree */
type Entry = FileEntry | { readonly kind: "folder"; readonly mode: number } | { readonly kind: "link"; readonly target: string };

/**
 * The time before the copy in which a base time is near the copy. In that time, a write can get the same modification
 * time as the base. Some file systems keep the time in steps of 2 s.
 */
const RACY_NS = 2_000_000_000n;

/** The name of the instrumentation scope of the telemetry */
const SCOPE = "@mark1russell7/rigor-testkit";

/** The parts of the OpenTelemetry API that the fixture uses */
interface OtelApi {
  readonly trace: { getTracer(name: string): Tracer };
  readonly metrics: { getMeter(name: string): Meter };
  readonly logs?: { getLogger(name: string): { emit(record: { severityNumber: number; severityText: string; body: string; attributes: Attributes }): void } };
  readonly SpanStatusCode: { readonly ERROR: number };
}

/**
 * This function gives the OpenTelemetry API, or `null` when the program does not have the package. Any other error of
 * `load` goes to the caller.
 *
 * @internal
 */
export function otelApiOf(load: (id: string) => unknown = createRequire(import.meta.url)): OtelApi | null {
  try {
    return load("@opentelemetry/api") as OtelApi;
  } catch (error) {
    if ((error as { readonly code?: unknown }).code === "MODULE_NOT_FOUND") return null;
    throw error;
  }
}

/** The telemetry of the fixtures: the tracer, the instruments and the logger of the global API */
interface Telemetry {
  run<T>(name: string, body: (span: Span | undefined) => T): T;
  copied(attributes: Attributes): void;
  undone(seconds: number, restored: number, removed: number, attributes: Attributes): void;
}

/** This function gives the telemetry on the global API, or a telemetry that does nothing. */
function telemetryOf(api: OtelApi | null): Telemetry {
  if (api === null) {
    return { run: (_name, body) => body(undefined), copied() {}, undone() {} };
  }
  const tracer = api.trace.getTracer(SCOPE);
  const meter = api.metrics.getMeter(SCOPE);
  const copies = meter.createCounter("rigor.folder_fixture.copies", { description: "The copies of a whole folder tree", unit: "{copy}" });
  const changes = meter.createCounter("rigor.folder_fixture.changes", { description: "The paths that an undo put back or removed", unit: "{path}" });
  const errors = meter.createCounter("rigor.folder_fixture.errors", { description: "The errors of the folder fixtures", unit: "{error}" });
  const duration = meter.createHistogram("rigor.folder_fixture.undo.duration", { description: "The duration of an undo", unit: "s" });
  const logger = api.logs?.getLogger(SCOPE);
  return {
    run(name, body) {
      return tracer.startActiveSpan(name, (span) => {
        try {
          return body(span);
        } catch (error) {
          const type = error instanceof FolderFixtureError ? error.fault : error instanceof Error ? error.name : "unknown";
          const message = error instanceof Error ? error.message : String(error);
          span.recordException(error instanceof Error ? error : message);
          span.setStatus({ code: api.SpanStatusCode.ERROR, message });
          span.setAttribute("error.type", type);
          errors.add(1, { "error.type": type, "rigor.folder_fixture.operation": name });
          logger?.emit({
            severityNumber: 17,
            severityText: "ERROR",
            body: `${name} failed`,
            attributes: { "error.type": type, "exception.type": error instanceof Error ? error.name : typeof error, "exception.message": message, ...(error instanceof FolderFixtureError ? { "rigor.folder_fixture.path": error.path } : {}) },
          });
          throw error;
        } finally {
          span.end();
        }
      });
    },
    copied(attributes) {
      copies.add(1);
      logger?.emit({ severityNumber: 5, severityText: "DEBUG", body: "folder fixture copy", attributes });
    },
    undone(seconds, restored, removed, attributes) {
      duration.record(seconds);
      if (restored > 0) changes.add(restored, { "rigor.folder_fixture.change": "restored" });
      if (removed > 0) changes.add(removed, { "rigor.folder_fixture.change": "removed" });
      logger?.emit({ severityNumber: 5, severityText: "DEBUG", body: "folder fixture undo", attributes });
    },
  };
}

/** This function gives the kind of an entry, or `undefined` for a kind that the fixture does not copy (a socket or a pipe). */
function kindOf(stats: BigIntStats): FolderEntryKind | undefined {
  if (stats.isSymbolicLink()) return "link";
  if (stats.isDirectory()) return "folder";
  if (stats.isFile()) return "file";
  return undefined;
}

/** This function gives the SHA-256 of the bytes of a file. */
function hashFile(path: string): string {
  return createSha256().update(readFileSync(path)).digest();
}

/** The mode bits of a file that the fixture keeps: the permissions, with set-user-id, set-group-id and sticky */
const MODE_BITS = 0o7777;

/**
 * This function copies the folder tree `source` to a new temporary folder one time, and gives the fixture. Use `undo`
 * after each test of the file, and `close` after the last test.
 *
 * The tests of one file share the copy. Thus they must not operate in parallel.
 */
export function folderFixture(source: string, options: FolderFixtureOptions = {}): FolderFixture {
  const from = resolve(source);
  const telemetry = telemetryOf(otelApiOf());
  const filter = options.filter;
  const hashAll = options.hash === "all";
  if (options.hash !== undefined && options.hash !== "racy" && options.hash !== "all") {
    throw new RangeError(`folderFixture: hash is "racy" or "all", not ${String(options.hash)}.`);
  }
  const record = new Map<string, Entry>();
  let copies = 0;
  let files = 0;
  let folders = 0;
  let links = 0;
  let bytes = 0;
  let undos = 0;
  let restoredCount = 0;
  let removedCount = 0;
  let undoBytes = 0;
  let closed = false;

  const temp = mkdtempSync(join(tmpdir(), options.prefix ?? "folder-fixture-"));
  const root = join(temp, "tree");
  const native = (path: string): string => (sep === "/" ? path : path.split("/").join(sep));
  const sourceOf = (path: string): string => join(from, native(path));
  const workOf = (path: string): string => (path === "" ? root : join(root, native(path)));

  /** This function copies one file of the source with its mode and times, and gives its record and the copied bytes. */
  const copyFile = (path: string, racyFrom: bigint | undefined, previous?: FileEntry): FileEntry => {
    const src = sourceOf(path);
    const dst = workOf(path);
    const stats = lstatSync(src, { bigint: true });
    if (previous !== undefined && (stats.size !== previous.sourceSize || stats.mtimeNs !== previous.sourceMtimeNs || !stats.isFile())) {
      throw new FolderFixtureError("source-changed", path, `folderFixture: the source file ${path} changed after the copy, so the undo cannot put it back.`);
    }
    copyFileSync(src, dst, constants.COPYFILE_FICLONE);
    const mode = Number(stats.mode) & MODE_BITS;
    chmodSync(dst, mode);
    const atime = Number(stats.atimeNs) / 1e9;
    const mtime = Number(stats.mtimeNs) / 1e9;
    utimesSync(dst, atime, mtime);
    const work = lstatSync(dst, { bigint: true });
    if (previous !== undefined) {
      previous.size = work.size;
      previous.mtimeNs = work.mtimeNs;
      return previous;
    }
    const racy = racyFrom !== undefined && stats.mtimeNs >= racyFrom;
    return {
      kind: "file",
      mode,
      size: work.size,
      mtimeNs: work.mtimeNs,
      sourceSize: stats.size,
      sourceMtimeNs: stats.mtimeNs,
      atime,
      mtime,
      hash: hashAll || racy ? hashFile(dst) : undefined,
    };
  };

  /** This function makes one entry of the base in the tree from the source or the record, and gives the copied bytes. */
  const restore = (path: string, entry: Entry): number => {
    const dst = workOf(path);
    if (entry.kind === "folder") {
      // The folder stays open until the end of the undo, so that the undo can put back its entries.
      mkdirSync(dst, { mode: 0o700 | entry.mode });
      chmodSync(dst, 0o700 | entry.mode);
      return 0;
    }
    if (entry.kind === "link") {
      symlinkSync(entry.target, dst);
      return 0;
    }
    const copied = copyFile(path, undefined, entry);
    return Number(copied.size);
  };

  const copyTree = (): void => {
    const rootStats = lstatSync(from, { bigint: true, throwIfNoEntry: false });
    if (rootStats === undefined || !rootStats.isDirectory()) {
      throw new FolderFixtureError("not-a-folder", "", `folderFixture: the source ${from} is not a folder.`);
    }
    const racyFrom = BigInt(Date.now()) * 1_000_000n - RACY_NS;
    mkdirSync(root);
    const walk = (folder: string): void => {
      const names = readdirSync(folder === "" ? from : sourceOf(folder)).sort();
      for (const name of names) {
        const path = folder === "" ? name : `${folder}/${name}`;
        const stats = lstatSync(sourceOf(path), { bigint: true });
        const kind = kindOf(stats);
        if (kind === undefined || (filter !== undefined && !filter(path, kind))) continue;
        if (kind === "folder") {
          const mode = Number(stats.mode) & MODE_BITS;
          mkdirSync(workOf(path));
          record.set(path, { kind, mode });
          folders++;
          walk(path);
          chmodSync(workOf(path), mode);
        } else if (kind === "link") {
          const target = readlinkSync(sourceOf(path));
          symlinkSync(target, workOf(path));
          record.set(path, { kind, target });
          links++;
        } else {
          const entry = copyFile(path, racyFrom);
          record.set(path, entry);
          files++;
          bytes += Number(entry.size);
        }
      }
    };
    walk("");
    copies++;
  };

  try {
    telemetry.run("rigor.folder_fixture.copy", (span) => {
      copyTree();
      const attributes = { "rigor.folder_fixture.files": files, "rigor.folder_fixture.folders": folders, "rigor.folder_fixture.links": links, "rigor.folder_fixture.bytes": bytes };
      span?.setAttributes(attributes);
      telemetry.copied(attributes);
    });
  } catch (error) {
    rmSync(temp, { recursive: true, force: true });
    throw error;
  }

  const undo = (): FolderUndo =>
    telemetry.run("rigor.folder_fixture.undo", (span) => {
      if (closed) throw new FolderFixtureError("closed", "", "folderFixture: the fixture is closed, so it cannot undo.");
      const start = performance.now();
      const restored: string[] = [];
      const removed: string[] = [];
      const seen = new Set<string>();
      let walked = 0;
      let hashed = 0;
      let copiedBytes = 0;
      // The folders to set to their base mode at the end, after the undo put back their entries.
      const modes: string[] = [];
      const putBack = (path: string, entry: Entry): void => {
        copiedBytes += restore(path, entry);
        restored.push(path);
        if (entry.kind === "folder" && (entry.mode & 0o700) !== 0o700) modes.push(path);
      };

      const walk = (folder: string): void => {
        for (const name of readdirSync(workOf(folder)).sort()) {
          const path = folder === "" ? name : `${folder}/${name}`;
          const dst = workOf(path);
          const stats = lstatSync(dst, { bigint: true });
          walked++;
          const entry = record.get(path);
          if (entry === undefined) {
            rmSync(dst, { recursive: true, force: true });
            removed.push(path);
            continue;
          }
          seen.add(path);
          const kind = kindOf(stats);
          if (kind !== entry.kind) {
            // The children of a folder that the undo makes again are not in `seen`, so the second pass puts them back.
            rmSync(dst, { recursive: true, force: true });
            putBack(path, entry);
            continue;
          }
          if (entry.kind === "folder") {
            // A folder with no write permission blocks the undo of its entries. The undo opens it, and closes it at the end.
            const mode = Number(stats.mode) & MODE_BITS;
            if ((mode & 0o700) !== 0o700) chmodSync(dst, 0o700 | mode);
            if (mode !== entry.mode || (mode & 0o700) !== 0o700) modes.push(path);
            walk(path);
            continue;
          }
          if (entry.kind === "link") {
            if (readlinkSync(dst) !== entry.target) {
              rmSync(dst, { force: true });
              putBack(path, entry);
            }
            continue;
          }
          let changed = stats.size !== entry.size || stats.mtimeNs !== entry.mtimeNs || (Number(stats.mode) & MODE_BITS) !== entry.mode;
          if (!changed && entry.hash !== undefined) {
            hashed++;
            changed = hashFile(dst) !== entry.hash;
          }
          if (changed) {
            rmSync(dst, { force: true });
            putBack(path, entry);
          }
        }
      };
      walk("");
      // The second pass puts back each entry that the test removed. A parent comes before its children in the record.
      for (const [path, entry] of record) {
        if (seen.has(path)) continue;
        seen.add(path);
        putBack(path, entry);
      }
      // A child comes after its parent in `modes`. Thus the reverse order closes a child before its parent.
      for (const path of modes.reverse()) {
        const entry = record.get(path);
        if (entry?.kind === "folder") chmodSync(workOf(path), entry.mode);
      }

      undos++;
      restoredCount += restored.length;
      removedCount += removed.length;
      undoBytes += copiedBytes;
      const report: FolderUndo = { restored, removed, walked, hashed, bytes: copiedBytes };
      const attributes = {
        "rigor.folder_fixture.restored": restored.length,
        "rigor.folder_fixture.removed": removed.length,
        "rigor.folder_fixture.walked": walked,
        "rigor.folder_fixture.hashed": hashed,
        "rigor.folder_fixture.bytes": copiedBytes,
      };
      span?.setAttributes(attributes);
      telemetry.undone((performance.now() - start) / 1000, restored.length, removed.length, attributes);
      return report;
    });

  return {
    source: from,
    root,
    temp,
    undo,
    counts: () => ({ copies, files, folders, links, bytes, undos, restored: restoredCount, removed: removedCount, undoBytes }),
    close() {
      if (closed) return;
      closed = true;
      telemetry.run("rigor.folder_fixture.close", () => {
        // A test can remove the write permission of a folder. Then rmSync cannot remove its entries.
        const open = (folder: string): void => {
          for (const entry of readdirSync(folder, { withFileTypes: true })) {
            if (entry.isDirectory()) {
              chmodSync(join(folder, entry.name), 0o700);
              open(join(folder, entry.name));
            }
          }
        };
        try {
          open(temp);
        } catch {
          // The remove below reports a real fault.
        }
        rmSync(temp, { recursive: true, force: true });
      });
    },
  };
}
