import { chmodSync, existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tempFolders } from "./temp-folders.ts";

const temp = tempFolders({ prefix: "rigor-temp-", after: afterEach });

describe("tempFolders", () => {
  it("makes no folder before the first call, and a new empty folder at each call", () => {
    const parent = temp.folder();
    const inner = tempFolders({ parent, prefix: "in-" });
    const folders = [inner.folder(), inner.folder(), dirname(inner.file("a.db"))];
    expect(new Set(folders).size).toBe(3);
    for (const folder of folders) {
      expect(dirname(folder)).toBe(parent);
      expect(basename(folder)).toMatch(/^in-/);
    }
  });

  it("gives the path of a file in a new folder, and does not make the file", () => {
    const file = temp.file("items.db");
    expect(basename(file)).toBe("items.db");
    expect(existsSync(dirname(file))).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it("removes each folder with its files, and a second call does nothing", () => {
    const inner = tempFolders({ parent: temp.folder() });
    const folders = [inner.folder(), inner.folder()];
    for (const folder of folders) {
      mkdirSync(join(folder, "a", "b"), { recursive: true });
      writeFileSync(join(folder, "a", "b", "c.txt"), "text");
    }
    inner.removeAll();
    expect(folders.map((folder) => existsSync(folder))).toEqual([false, false]);
    inner.removeAll();
  });

  it("gives the hook the function that removes the folders", () => {
    const hooks: (() => void)[] = [];
    const inner = tempFolders({ parent: temp.folder(), after: (run) => hooks.push(run) });
    const folder = inner.folder();
    expect(hooks).toHaveLength(1);
    hooks[0]?.();
    expect(existsSync(folder)).toBe(false);
  });

  it.skipIf(process.platform === "win32")("gives the real path when the parent is a link", () => {
    const parent = temp.folder();
    const link = join(temp.folder(), "link");
    symlinkSync(parent, link);
    const folder = tempFolders({ parent: link }).folder();
    expect(folder).toBe(realpathSync.native(folder));
    expect(dirname(folder)).toBe(parent);
  });

  // The administrator of the computer can remove each file, so the case needs another user
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("removes the other folders when one stays, names it, and tries it again", () => {
    const parent = temp.folder();
    const inner = tempFolders({ parent });
    const [locked, free] = [inner.folder(), inner.folder()];
    const inside = join(locked, "read-only");
    mkdirSync(inside);
    writeFileSync(join(inside, "file"), "");
    chmodSync(inside, 0o500);
    try {
      expect(() => inner.removeAll()).toThrow(`The fixture did not remove ${locked}.`);
      expect(existsSync(free)).toBe(false);
    } finally {
      chmodSync(inside, 0o700);
    }
    inner.removeAll();
    expect(existsSync(locked)).toBe(false);
  });
});
