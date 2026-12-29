import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { collectFaults, computedImports, isConfigFile, leavingPaths, loadGraph, mutatedSetups, relatedIn, relatedTestFiles, sharedWorkerFaults, type Collected, type PackageFile } from "./load.ts";

describe("leavingPaths", () => {
  it("refuses each loaded path of a test file that leaves the folder, with its line (V-072)", () => {
    const text = [
      'import { fc } from "../../testkit/src/fc-timeout.ts";',
      'import "../../pilots/src/setup.ts";',
      'const m = await import("../../pilots/src/m.ts");',
      'vi.mock("../../other/src/x.ts", () => ({}));',
      'const data = new URL("../../data/a.json", import.meta.url);',
      'export * from "../../shared/index.ts";',
    ].join("\n");
    expect(leavingPaths([{ file: "test/a.test.ts", text }])).toEqual([
      { file: "test/a.test.ts", line: 1, path: "../../testkit/src/fc-timeout.ts" },
      { file: "test/a.test.ts", line: 2, path: "../../pilots/src/setup.ts" },
      { file: "test/a.test.ts", line: 3, path: "../../pilots/src/m.ts" },
      { file: "test/a.test.ts", line: 4, path: "../../other/src/x.ts" },
      { file: "test/a.test.ts", line: 5, path: "../../data/a.json" },
      { file: "test/a.test.ts", line: 6, path: "../../shared/index.ts" },
    ]);
  });

  it("refuses a relative path string of a config file that leaves the folder", () => {
    const text = 'import { timeout } from "../testkit/src/fc-timeout.ts";\nexport default { test: { setupFiles: ["../testkit/src/fc-setup.ts", "./test/setup.ts"] } };\n';
    expect(leavingPaths([{ file: "vitest.config.ts", text }])).toEqual([
      { file: "vitest.config.ts", line: 1, path: "../testkit/src/fc-timeout.ts" },
      { file: "vitest.config.ts", line: 2, path: "../testkit/src/fc-setup.ts" },
    ]);
    const nested = 'export default { test: { setupFiles: ["../../testkit/setup.ts", "../test/setup.ts"] } };';
    expect(leavingPaths([{ file: "config/mutation.ts", text: nested }], "config/mutation.ts")).toEqual([{ file: "config/mutation.ts", line: 1, path: "../../testkit/setup.ts" }]);
  });

  it("passes the paths in the folder, the package imports, the comments and the type imports", () => {
    const text = [
      'import { a } from "./a.ts";',
      'import { b } from "../src/b.ts";',
      'import { vex } from "@mark1russell7/vex";',
      'import { readFileSync } from "node:fs";',
      '// import { old } from "../../old/src/old.ts";',
      'import type { T } from "../../types/src/t.ts";',
      'const p = import(`../../${name}.ts`);',
      'vi.stubEnv("NODE_ENV", "test");',
    ].join("\n");
    expect(leavingPaths([{ file: "test/a.test.ts", text }])).toEqual([]);
    expect(leavingPaths([{ file: "src/deep/x.test.ts", text: 'import { y } from "../../src/y.ts";' }])).toEqual([]);
  });

  it("reads a line with many spaces before a path in one pass, and still finds the path", () => {
    const spaces = " ".repeat(20000);
    expect(leavingPaths([{ file: "a.test.ts", text: `import${spaces}x` }])).toEqual([]);
    expect(leavingPaths([{ file: "a.test.ts", text: `await import(${spaces}"../b.ts")` }]).map((p) => p.path)).toEqual(["../b.ts"]);
  });

  it("refuses a path to the folder above, also from the top of the folder", () => {
    expect(leavingPaths([{ file: "a.test.ts", text: 'import x from "..";\nimport y from "../b.ts";' }]).map((p) => p.path)).toEqual(["..", "../b.ts"]);
  });

  it("reads each file that a test loads through the folder, and not the files that no test loads", () => {
    const files = [
      { file: "src/a.test.ts", text: 'import { a } from "./a.js";\nimport { h } from "../test/helpers";' },
      { file: "src/a.ts", text: 'export { b } from "../../shared/src/b.ts";' },
      { file: "test/helpers/index.ts", text: 'export { fc } from "../../../testkit/src/fc.ts";' },
      { file: "bench/gate.ts", text: 'import { measure } from "../../core/bench/measure.ts";' },
    ];
    expect(leavingPaths(files)).toEqual([
      { file: "src/a.ts", line: 1, path: "../../shared/src/b.ts" },
      { file: "test/helpers/index.ts", line: 1, path: "../../../testkit/src/fc.ts" },
    ]);
  });
});

describe("isConfigFile", () => {
  it("knows the config files of Vitest and Vite, and the vitestConfig of the lane", () => {
    expect(["vitest.config.ts", "vite.config.mjs", "test/vitest.workspace.ts", "vitest.config.cts"].map((f) => isConfigFile(f))).toEqual([true, true, true, true]);
    expect(["src/config.ts", "vitest.setup.ts", "my-vitest.config.ts"].map((f) => isConfigFile(f))).toEqual([false, false, false]);
    expect(isConfigFile("config/mutation.ts", "./config/mutation.ts")).toBe(true);
  });
});

describe("relatedTestFiles", () => {
  // The flip: each test file with a load of the part is related, and the test files with no such load are not.
  it("gives the test files that load a file of the selection, directly or through other files", () => {
    const files = [
      { file: "src/core/c.ts", text: "export const c = 1;" },
      { file: "src/core/c.test.ts", text: 'import { c } from "./c.ts";' },
      { file: "src/via.ts", text: 'export { c as via } from "./core/c.js";' },
      { file: "src/via.test.ts", text: 'import { via } from "./via";' },
      { file: "src/a.ts", text: "export const a = 2;" },
      { file: "src/a.test.ts", text: 'import { a } from "./a.ts";\n// import { c } from "./core/c.ts";' },
      { file: "src/types.test.ts", text: 'import type {\n  C,\n} from "./core/c.ts";\nexport type { D } from "./core/c.ts";' },
      { file: "src/mock.test.ts", text: 'vi.mock("./core/c.ts");' },
      { file: "src/loop.test.ts", text: 'import "./loop-a.ts";' },
      { file: "src/loop-a.ts", text: 'import "./loop-b.ts";' },
      { file: "src/loop-b.ts", text: 'import "./loop-a.ts";' },
    ];
    const core = (f: string): boolean => f.startsWith("src/core/");
    expect(relatedTestFiles(files, core)).toEqual(["src/core/c.test.ts", "src/via.test.ts", "src/mock.test.ts"]);
    expect(relatedTestFiles(files, (f) => f === "src/a.ts")).toEqual(["src/a.test.ts"]);
    expect(relatedTestFiles(files, () => false)).toEqual([]);
  });

  it("does not count a test file as a file of the selection", () => {
    const files = [
      { file: "src/x.test.ts", text: 'import { helper } from "./y.test.ts";' },
      { file: "src/y.test.ts", text: "export const helper = 1;" },
    ];
    expect(relatedTestFiles(files, () => true)).toEqual([]);
  });

  // The model: one walk forward from each test file. The files are a random graph, also with loops.
  it("gives the test files that a walk forward from each test file gives", async () => {
    const edges = fc.array(fc.tuple(fc.nat(11), fc.nat(11)), { maxLength: 40 });
    await fc.assert(
      fc.property(edges, fc.uniqueArray(fc.nat(11), { maxLength: 6 }), (pairs, chosen) => {
        const name = (i: number): string => (i % 3 === 0 ? `src/f${String(i)}.test.ts` : `src/f${String(i)}.ts`);
        const names = Array.from({ length: 12 }, (_, i) => name(i));
        const files = names.map((file, i) => ({ file, text: pairs.flatMap(([a, b]) => (a === i ? [`import "./${name(b).slice(4)}";`] : [])).join("\n") }));
        const marked = new Set(chosen.map(name));
        const reaches = (start: string): boolean => {
          const seen = new Set<string>();
          const queue = [start];
          for (const next of queue) {
            for (const [a, b] of pairs) {
              if (name(a) !== next || seen.has(name(b))) continue;
              seen.add(name(b));
              queue.push(name(b));
            }
          }
          return [...seen].some((f) => marked.has(f) && !f.endsWith(".test.ts"));
        };
        expect(relatedTestFiles(files, (f) => marked.has(f))).toEqual(names.filter((f) => f.endsWith(".test.ts") && reaches(f)));
      }),
    );
  });

  // The gate of the speed: a walk from each test file asks 200 times for each file of the chain, thus 40,000 times.
  it("asks one time for each file, with one read of each text for all the selections", () => {
    let reads = 0;
    let asks = 0;
    const file = (name: string, text: string): PackageFile => ({
      file: name,
      get text() {
        reads += 1;
        return text;
      },
    });
    const chain = Array.from({ length: 200 }, (_, i) => file(`src/c${String(i)}.ts`, `import "./c${String(i + 1)}.ts";`));
    const tests = Array.from({ length: 200 }, (_, i) => file(`src/t${String(i)}.test.ts`, 'import "./c0.ts";'));
    const graph = loadGraph([...chain, ...tests]);
    for (const last of ["src/c199.ts", "src/c100.ts"]) {
      asks = 0;
      const related = relatedIn(graph, (f) => {
        asks += 1;
        return f === last;
      });
      expect(related).toHaveLength(200);
      expect(asks).toBe(200);
    }
    expect(reads).toBe(400);
  });
});

describe("collectFaults", () => {
  const base: Collected = { version: "5.0.5", path: "node_modules/vitest/dist/node.js", files: [], unhandled: [], selections: {} };
  const file = (name: string, errors: string[], children: number) => ({ file: name, errors, children });

  it("gives no fault when each test file loads and holds a test", () => {
    expect(collectFaults({ ...base, files: [file("src/a.test.ts", [], 2), file("src/b.test.ts", [], 1)] })).toEqual([]);
  });

  it("gives a file that does not load with its errors, and a file with no test (V-090)", () => {
    const files = [file("src/a.test.ts", ["Cannot find package 'gone'", "a second error"], 0), file("src/b.test.ts", [], 0), file("src/c.test.ts", [], 1)];
    expect(collectFaults({ ...base, files })).toEqual([
      "src/a.test.ts: the file does not load: Cannot find package 'gone' a second error",
      "src/b.test.ts: the file holds no test",
    ]);
  });

  it("gives each error outside a test file, and a package with no test file", () => {
    expect(collectFaults({ ...base, unhandled: ["setup failed"] })).toEqual(["an error outside a test file: setup failed", "Vitest finds no test file"]);
  });
});

describe("sharedWorkerFaults", () => {
  it("names each project with shared workers, and gives none for isolated files", () => {
    expect(sharedWorkerFaults({})).toEqual([]);
    expect(sharedWorkerFaults({ sharedWorkers: [] })).toEqual([]);
    const faults = sharedWorkerFaults({ sharedWorkers: ["", "node"] });
    expect(faults).toHaveLength(2);
    expect(faults[0]).toMatch(/^the Vitest config has "isolate": false\./);
    expect(faults[1]).toMatch(/^the Vitest project "node" has "isolate": false\./);
  });
});

describe("mutatedSetups", () => {
  const files = [
    { file: "src/budget.ts", text: "export const budget = 1;\n" },
    { file: "src/helper.ts", text: 'export * from "./budget.ts";\n' },
    { file: "src/deep.setup.ts", text: 'import "./helper.ts";\n' },
    { file: "src/type.setup.ts", text: 'import type { Budget } from "./budget.ts";\n// import "./budget.ts";\n' },
  ];

  it("gives each setup file that is a mutated file or loads one, also through other files", () => {
    const setups = ["src/deep.setup.ts", "src/type.setup.ts", "src/budget.ts", "../outside.ts"];
    expect(mutatedSetups(files, setups, (f) => f === "src/budget.ts")).toEqual([
      { setup: "src/deep.setup.ts", file: "src/budget.ts" },
      { setup: "src/budget.ts", file: "src/budget.ts" },
    ]);
    expect(mutatedSetups(files, setups, () => false)).toEqual([]);
  });
});

describe("computedImports", () => {
  it("gives each dynamic import with a computed path in a file that the run loads, and keeps the imports of one string", () => {
    const files = [
      { file: "src/a.test.ts", text: 'import "./helper.ts";\nconst m = await import(name);\nawait import("./b.ts");\nawait import(`./c.ts`);' },
      { file: "src/helper.ts", text: "// await import(name) in a comment\nexport const load = (n: string) => import(`./ops/${n}.ts`);" },
      { file: "src/unloaded.ts", text: "await import(name);" },
      { file: "vitest.config.ts", text: "await import(name);" },
    ];
    expect(computedImports(files)).toEqual([
      { file: "src/a.test.ts", line: 2 },
      { file: "src/helper.ts", line: 2 },
    ]);
  });

  it("does not take an import of a type, vi.importActual or import.meta", () => {
    const text = 'type T = typeof import("vitest/node");\nconst real = await vi.importActual(name);\nconst url = import.meta.url;';
    expect(computedImports([{ file: "src/a.test.ts", text }])).toEqual([]);
  });
});
