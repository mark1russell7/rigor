import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { seedOf } from "@mark1russell7/rigor-generators";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { BASE_TIME, folderFixture, type FolderFixture } from "./folder-fixture.ts";

/** The fixtures of the running test. Each test removes them at its end. */
const made: FolderFixture[] = [];
afterEach(() => {
  for (const fixture of made.splice(0)) fixture.remove();
});

/** This function makes a folder fixture with the files `files`, and removes it at the end of the test. */
function fixtureOf(files: Readonly<Record<string, string>>): FolderFixture {
  const fixture = folderFixture((base) => write(base, files));
  made.push(fixture);
  return fixture;
}

/** This function writes each file of `files` in `root`, with its folders. */
function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/** This function gives each entry of the tree `root` by its path: the text of a file and its write bit, or `/` for a folder. */
function tree(root: string, rel = "", out: Record<string, string> = {}): Record<string, string> {
  for (const name of readdirSync(join(root, rel)).sort()) {
    const child = rel === "" ? name : `${rel}/${name}`;
    const path = join(root, child);
    const stats = statSync(path);
    if (stats.isDirectory()) {
      out[child] = "/";
      tree(root, child, out);
    } else {
      out[child] = `${readFileSync(path, "utf8")}${stats.mode & 0o200 ? "" : " (read-only)"}`;
    }
  }
  return out;
}

const NONE = { changed: [], removed: [], added: [] };

describe("folderFixture", () => {
  it("copies the base one time, and each undo copies only the files that its test changed", () => {
    const files: Record<string, string> = {};
    for (let folder = 0; folder < 5; folder += 1) for (let file = 0; file < 10; file += 1) files[`f${folder}/n${file}.txt`] = `text ${folder} ${file}`;
    const fixture = fixtureOf(files);
    expect(fixture.copies).toBe(50);
    const base = tree(fixture.root);
    for (let test = 0; test < 5; test += 1) {
      writeFileSync(join(fixture.root, `f${test}/n${test}.txt`), "a new text of the test");
      expect(fixture.undo()).toEqual({ changed: [`f${test}/n${test}.txt`], removed: [], added: [] });
      expect(tree(fixture.root)).toEqual(base);
    }
    // The size law: 5 tests copy 50 + 5 files, not 5 × 50.
    expect(fixture.copies).toBe(55);
  });

  it("finds a write that keeps the size of a file, in the same clock tick as the copy", () => {
    const fixture = fixtureOf({ "a.txt": "aaaa", "b.txt": "bbbb" });
    expect(statSync(join(fixture.root, "b.txt")).mtime.getTime()).toBe(BASE_TIME.getTime());
    writeFileSync(join(fixture.root, "a.txt"), "zzzz");
    expect(fixture.changes()).toEqual({ changed: ["a.txt"], removed: [], added: [] });
    fixture.undo();
    expect(readFileSync(join(fixture.root, "a.txt"), "utf8")).toBe("aaaa");
    expect(fixture.changes()).toEqual(NONE);
  });

  it("puts back a removed file and a removed folder, and removes a new file and a new folder", () => {
    const fixture = fixtureOf({ "keep.txt": "k", "gone.txt": "g", "dir/one.txt": "1", "dir/sub/two.txt": "2" });
    const base = tree(fixture.root);
    rmSync(join(fixture.root, "gone.txt"));
    rmSync(join(fixture.root, "dir"), { recursive: true });
    write(fixture.root, { "new.txt": "n", "made/deep/three.txt": "3" });
    expect(fixture.changes()).toEqual({
      changed: [],
      removed: ["dir", "dir/one.txt", "dir/sub", "dir/sub/two.txt", "gone.txt"],
      added: ["made", "made/deep", "made/deep/three.txt", "new.txt"],
    });
    const copies = fixture.copies;
    fixture.undo();
    expect(tree(fixture.root)).toEqual(base);
    // The undo copies the 3 removed files: gone.txt and the 2 files of the removed folder.
    expect(fixture.copies - copies).toBe(3);
    expect(fixture.changes()).toEqual(NONE);
  });

  it("puts back an entry that changed its kind: a file that became a folder, and a folder that became a file", () => {
    const fixture = fixtureOf({ "was-file": "f", "was-folder/in.txt": "i" });
    const base = tree(fixture.root);
    rmSync(join(fixture.root, "was-file"));
    write(fixture.root, { "was-file/inside.txt": "x" });
    rmSync(join(fixture.root, "was-folder"), { recursive: true });
    writeFileSync(join(fixture.root, "was-folder"), "now a file");
    expect(fixture.changes()).toEqual({ changed: ["was-file", "was-folder"], removed: ["was-folder/in.txt"], added: ["was-file/inside.txt"] });
    fixture.undo();
    expect(tree(fixture.root)).toEqual(base);
    expect(fixture.changes()).toEqual(NONE);
  });

  it("puts back the mode of a file that a test made read-only", () => {
    const fixture = fixtureOf({ "a.txt": "a" });
    chmodSync(join(fixture.root, "a.txt"), 0o444);
    expect(fixture.changes().changed).toEqual(["a.txt"]);
    fixture.undo();
    expect(tree(fixture.root)).toEqual({ "a.txt": "a" });
  });

  it.skipIf(process.platform === "win32")("puts back the mode of a folder, before it removes the new entries in the folder", () => {
    const fixture = fixtureOf({ "dir/a.txt": "a" });
    write(fixture.root, { "dir/new.txt": "n" });
    chmodSync(join(fixture.root, "dir"), 0o555);
    expect(fixture.changes()).toEqual({ changed: ["dir"], removed: [], added: ["dir/new.txt"] });
    fixture.undo();
    expect(tree(fixture.root)).toEqual({ dir: "/", "dir/a.txt": "a" });
    expect(fixture.changes()).toEqual(NONE);
  });

  it("removes the temporary folder", () => {
    const fixture = folderFixture((base) => write(base, { "a.txt": "a" }), { prefix: "rigor-testkit-folder-remove-" });
    fixture.remove();
    expect(() => readdirSync(dirname(fixture.root))).toThrow();
  });
});

/** A path of a seeded plan: one to three names of a small set, so the plans often meet the same entries. */
const pathArb = fc.array(fc.constantFrom("a", "b", "c"), { minLength: 1, maxLength: 3 }).map((names) => names.join("/"));
/** One step of a seeded plan of a test. */
const stepArb = fc.oneof(
  fc.record({ op: fc.constant("write" as const), path: pathArb, text: fc.string({ maxLength: 6 }) }),
  fc.record({ op: fc.constant("remove" as const), path: pathArb }),
  fc.record({ op: fc.constant("mkdir" as const), path: pathArb }),
  fc.record({ op: fc.constant("lock" as const), path: pathArb }),
);
type Step = typeof stepArb extends fc.Arbitrary<infer T> ? T : never;
/** The files of a seeded base. A path that meets a file of an earlier path is not written. */
const baseArb = fc.array(fc.tuple(pathArb, fc.string({ maxLength: 6 })), { maxLength: 12 });

/** This function applies one step of a plan to `root`. A step that the file system refuses changes nothing. */
function apply(root: string, step: Step): void {
  const path = join(root, step.path);
  try {
    if (step.op === "write") {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, step.text);
    } else if (step.op === "remove") {
      rmSync(path, { recursive: true, force: true });
    } else if (step.op === "mkdir") {
      mkdirSync(path, { recursive: true });
    } else if (statSync(path).isFile()) {
      chmodSync(path, 0o444);
    }
  } catch {
    // A step on a path that meets a file, or on a missing path, is no change.
  }
}

/** This function writes a seeded base in `root`. */
function writeBase(root: string, files: readonly (readonly [string, string])[]): void {
  for (const [path, text] of files) apply(root, { op: "write", path, text });
}

describe("folderFixture with seeded plans", () => {
  it("gives the base tree back after each seeded plan of writes, removals, folders and modes", () => {
    fc.assert(
      fc.property(baseArb, fc.array(stepArb, { maxLength: 10 }), (files, plan) => {
        const fixture = folderFixture((base) => writeBase(base, files));
        try {
          const base = tree(fixture.root);
          for (const step of plan) apply(fixture.root, step);
          fixture.undo();
          expect(tree(fixture.root)).toEqual(base);
          expect(fixture.changes()).toEqual(NONE);
        } finally {
          fixture.remove();
        }
      }),
      { seed: seedOf("rigor-testkit folder fixture undo"), numRuns: 120 },
    );
  });

  it("gives the base tree back after each of many plans on one fixture, as the tests of one file do", () => {
    const fixture = fixtureOf({ "a/a": "1", "a/b/c": "2", b: "3", "c/c/c": "4" });
    const base = tree(fixture.root);
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 10 }), (plan) => {
        for (const step of plan) apply(fixture.root, step);
        fixture.undo();
        expect(tree(fixture.root)).toEqual(base);
      }),
      { seed: seedOf("rigor-testkit folder fixture plans"), numRuns: 200 },
    );
  });
});
