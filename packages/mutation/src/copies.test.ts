import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COPY_MARK, copyErrors, makeCopies, sourceOfCopy, textInCopy, withCopiedPaths, type Copy } from "./copies.ts";

let root = "";
const put = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const text = (file: string): string => readFileSync(join(root, file), "utf8");
const make = (...copies: Copy[]): void => makeCopies(root, [{ dir: "lane", copies }]);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rigor-mutation-copies-"));
  put("packages/core/src/a.ts", "export const a = 1;\n");
  put("packages/core/src/a.test.ts", 'import { a } from "./a.ts";\n');
  put("packages/core/src/sub/data.json", "{}\n");
  put("packages/core/src/node_modules/x/index.ts", "export {};\n");
  put("packages/core/src/.cache/y.ts", "export {};\n");
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("copyErrors", () => {
  it("accepts copies in the folder of the package", () => {
    expect(copyErrors("p", "tools/mutation", [{ from: "packages/core/src", to: "work/core" }, { from: "./packages/core/src/", to: "work/plain", tests: false, imports: { "../src/": "../core/" } }])).toEqual([]);
  });

  it.each([
    ["no list", "lane", {}, '"copies" is not a list of copies'],
    ["an empty list", "lane", [], '"copies" is not a list of copies'],
    ["no folder", "lane", [{ from: "a" }], 'a copy does not have the folders "from" and "to"'],
    ["from outside the repository", "lane", [{ from: "../a", to: "w" }], '"from" of the copy "../a" is not a folder in the folder of the lane file'],
    ["from is the repository", "lane", [{ from: ".", to: "w" }], '"from" of the copy "." is not a folder in the folder of the lane file'],
    ["to outside the package", "lane", [{ from: "a", to: "../w" }], '"to" of the copy "../w" is not a folder in "dir"'],
    ["to through a parent", "lane", [{ from: "a", to: "w/../.." }], '"to" of the copy "w/../.." is not a folder in "dir"'],
    ["an absolute folder", "lane", [{ from: "a", to: "/w" }], '"to" of the copy "/w" is not a folder in "dir"'],
    ["one folder for two copies", "lane", [{ from: "a", to: "w" }, { from: "b", to: "w/" }], 'the folder "w/" is in two copies'],
    ["a copy in a copy", "lane", [{ from: "a", to: "w" }, { from: "b", to: "w/b" }], 'the folder "w/b" is in two copies'],
    ["tests of another type", "lane", [{ from: "a", to: "w", tests: "no" }], '"tests" of the copy "w" is not true or false'],
    ["a package name in imports", "lane", [{ from: "a", to: "w", imports: { react: "./x" } }], '"imports" of the copy "w" is not an object from the start of a relative path to its new start'],
    ["a copy into its source", "a", [{ from: "a", to: "w" }], 'the copy "a/w" and the folder "a" that a copy reads overlap'],
    ["a copy over a source", ".", [{ from: "a", to: "b" }, { from: "b/c", to: "d" }], 'the copy "b" and the folder "b/c" that a copy reads overlap'],
  ])("refuses %s", (_name, dir, copies, message) => {
    expect(copyErrors("p", dir, copies)).toEqual([`p: ${message}`]);
  });
});

describe("textInCopy", () => {
  it("changes the start of each relative path, with the longest key first", () => {
    const copy: Copy = { from: "a", to: "b", imports: { "../src/": "../compiler/", "../src/key.ts": "../../plain/key.ts" } };
    const before = `import { k } from "../src/key.ts";\nimport { m } from '../src/m.ts';\nvi.mock("../src/m.ts", () => vi.importActual<typeof M>("../src/m.ts"));\nimport "./x.ts";\nimport "vex/../src/m.ts";\n`;
    expect(textInCopy(copy, before)).toBe(`import { k } from "../../plain/key.ts";\nimport { m } from '../compiler/m.ts';\nvi.mock("../compiler/m.ts", () => vi.importActual<typeof M>("../compiler/m.ts"));\nimport "./x.ts";\nimport "vex/../src/m.ts";\n`);
    expect(textInCopy({ from: "a", to: "b" }, before)).toBe(before);
  });
});

describe("makeCopies", () => {
  it("copies each file but the outputs and the dot folders, and leaves out the tests on request", () => {
    make({ from: "packages/core/src", to: "work/core" }, { from: "packages/core/src", to: "work/plain", tests: false });
    expect(text("lane/work/core/a.test.ts")).toBe('import { a } from "./a.ts";\n');
    expect(text("lane/work/core/sub/data.json")).toBe("{}\n");
    expect(existsSync(join(root, "lane/work/core/node_modules"))).toBe(false);
    expect(existsSync(join(root, "lane/work/core/.cache"))).toBe(false);
    expect(text("lane/work/plain/a.ts")).toBe("export const a = 1;\n");
    expect(existsSync(join(root, "lane/work/plain/a.test.ts"))).toBe(false);
  });

  it("follows the source folder, and does not write a file that is the same", () => {
    const copy: Copy = { from: "packages/core/src", to: "work/core", imports: { "./a.ts": "./b.ts" } };
    make(copy);
    expect(text("lane/work/core/a.test.ts")).toBe('import { a } from "./b.ts";\n');
    const before = statSync(join(root, "lane/work/core/a.ts"), { bigint: true }).mtimeNs;
    put("packages/core/src/b.ts", "export const a = 2;\n");
    rmSync(join(root, "packages/core/src/sub"), { recursive: true });
    make(copy);
    expect(text("lane/work/core/b.ts")).toBe("export const a = 2;\n");
    expect(existsSync(join(root, "lane/work/core/sub/data.json"))).toBe(false);
    expect(statSync(join(root, "lane/work/core/a.ts"), { bigint: true }).mtimeNs).toBe(before);
    expect(text(`lane/work/core/${COPY_MARK}`)).toContain("packages/core/src");
  });

  it("does not touch a folder with files that the lane did not make", () => {
    put("lane/src/own.ts", "export const own = 1;\n");
    expect(() => make({ from: "packages/core/src", to: "src" })).toThrow(/the folder lane\/src has files, and the lane did not make it/);
    expect(text("lane/src/own.ts")).toBe("export const own = 1;\n");
    expect(existsSync(join(root, "lane/src/a.ts"))).toBe(false);
  });

  it("refuses a source folder that does not exist", () => {
    expect(() => make({ from: "packages/none", to: "work/none" })).toThrow(/the folder packages\/none of a copy does not exist/);
  });
});

describe("the paths of a copy", () => {
  const p = { dir: "lane", copies: [{ from: "packages/core/src", to: "work/core" }, { from: "packages/core/src/", to: "./work/plain", tests: false }] };

  it("adds the path of each copy of a changed file", () => {
    expect(withCopiedPaths([p, { dir: "other" }], ["packages/core/src/a.ts", "packages/core/src/a.test.ts", "packages/core/srcs/z.ts"])).toEqual([
      "packages/core/src/a.ts",
      "packages/core/src/a.test.ts",
      "packages/core/srcs/z.ts",
      "lane/work/core/a.ts",
      "lane/work/plain/a.ts",
      "lane/work/core/a.test.ts",
    ]);
  });

  it("gives the file of the repository for a file of a copy", () => {
    expect(sourceOfCopy(p, "work/plain/a.ts")).toBe("packages/core/src/a.ts");
    expect(sourceOfCopy(p, "src/a.ts")).toBe("lane/src/a.ts");
    expect(sourceOfCopy({ dir: "." }, "src/a.ts")).toBe("src/a.ts");
  });
});
