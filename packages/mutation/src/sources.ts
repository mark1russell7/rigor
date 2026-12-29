/**
 * The source files of the packages of a lane. Each command of the CLI reads them here. So each one
 * leaves out the same files: the outputs, the dot folders and the files that Stryker makes.
 */
import { existsSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { Lane } from "./lane.ts";
import { isSetupOfStryker, tempDirOf } from "./sandbox.ts";

/** The name of a source file. */
export const SOURCE: RegExp = /\.(?:[cm]?[jt]s|tsx)$/;
/** The name of a test file. */
export const TEST: RegExp = /\.(?:test|spec)\.[^.]+$/;
const SKIP = new Set(["node_modules", "build", "dist", "reports", "coverage"]);

/** The files of a folder. */
interface Walked {
  /** The source files, with the tests. */
  readonly sources: readonly string[];
  /** The setup files that a stopped run of Stryker left behind. */
  readonly leftOver: readonly string[];
}

/** This function reads the files of the folder `dir`, as full paths. It does not go into the folders of `temps`. */
function walk(dir: string, temps: ReadonlySet<string>): Walked {
  const sources: string[] = [];
  const leftOver: string[] = [];
  const crawl = (folder: string): void => {
    for (const e of readdirSync(folder, { withFileTypes: true }).toSorted((x, y) => x.name.localeCompare(y.name))) {
      const path = resolve(folder, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith(".") && !SKIP.has(e.name) && !temps.has(path)) crawl(path);
      } else if (e.isFile() && isSetupOfStryker(e.name)) leftOver.push(path);
      else if (e.isFile() && SOURCE.test(e.name)) sources.push(path);
    }
  };
  crawl(dir);
  return { sources, leftOver };
}

/** This function gives the folder of the sandboxes and the backups of Stryker (`tempDirName`) of each package, as full paths. */
const tempFolders = (lane: Lane, laneDir: string): Set<string> => new Set(Object.values(lane.packages).map((p) => resolve(laneDir, p.dir, tempDirOf(p.stryker ?? {}))));

const from = (root: string, path: string): string => relative(root, path).replaceAll("\\", "/");

/**
 * This function gives each source file of the folder `dir` of a package, from `dir`, with `/`. It skips the outputs, the
 * dot folders and the files that Stryker makes. It also skips the tests when `tests` is false.
 */
export function sourcesOf(lane: Lane, laneDir: string, dir: string, tests = false): string[] {
  const { sources } = walk(dir, tempFolders(lane, laneDir));
  return sources.filter((path) => tests || !TEST.test(path)).map((path) => from(dir, path));
}

/**
 * This function gives each setup file that a stopped run of Stryker left behind. A path is from the folder of the lane
 * file. The function reads the folders of the packages and the folders that their copies read.
 */
export function leftOverSetups(lane: Lane, laneDir: string): string[] {
  const temps = tempFolders(lane, laneDir);
  const folders = Object.values(lane.packages).flatMap((p) => [p.dir, ...(p.copies ?? []).map((copy) => copy.from)]);
  const found = new Set<string>();
  for (const folder of new Set(folders.map((f) => resolve(laneDir, f)))) {
    if (existsSync(folder)) for (const path of walk(folder, temps).leftOver) found.add(from(laneDir, path));
  }
  return [...found].toSorted();
}
