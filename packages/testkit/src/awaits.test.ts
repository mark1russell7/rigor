import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { unawaitedProperties, unawaitedPropertiesOf } from "./awaits.ts";

/** The imports of each case. The body starts at line 5. */
const IMPORTS = `import * as fc from "fast-check";
import { runModel as model } from "./model.js";
import * as kit from "@mark1russell7/rigor-testkit/metamorphic";
import { expect, it, describe, beforeEach } from "vitest";
`;

/** This function gives the lost promises of one file, as `line: text`. */
const read = (body: string, waiters?: readonly string[]): readonly string[] => unawaitedPropertiesOf({ "a.test.ts": `${IMPORTS}${body}` }, { waiters }).lost.map(({ line, text }) => `${String(line)}: ${text}`);

/** This function gives the lost promises of some files, as `file:line`. */
const places = (sources: Readonly<Record<string, string>>): readonly string[] => unawaitedPropertiesOf(sources).lost.map(({ file, line }) => `${file}:${String(line)}`);

describe("a property that no code waits for", () => {
  it.each([
    ["a run with no await", `it("a", () => {\nfc.assert(p);\n});`, "6: fc.assert(p);"],
    ["a run with void", `it("a", () => {\nvoid fc.assert(p);\n});`, "6: void fc.assert(p);"],
    ["a run of the test kit with a new name", `it("a", () => {\nmodel<S, M>({});\n});`, "6: model<S, M>({});"],
    ["a run through the namespace of the test kit", `it("a", () => {\nkit.checkRelationsAsync(f, [], x);\n});`, "6: kit.checkRelationsAsync(f, [], x);"],
    ["a sample with no await", `it("a", () => {\nconst xs = fc.sample(p);\n});`, "6: const xs = fc.sample(p);"],
    ["a failure that the test drops", `it("a", async () => {\nawait fc.assert(p).catch(() => {});\n});`, "6: await fc.assert(p).catch(() => {});"],
    ["a failure that the second function of then takes", `it("a", async () => {\nawait fc.assert(p).then(f, g);\n});`, "6: await fc.assert(p).then(f, g);"],
    ["a failure that an empty catch drops", `it("a", async () => {\ntry { if (x) { await fc.assert(p); } } catch { /* no code */ }\n});`, "6: try { if (x) { await fc.assert(p); } } catch { /* no code */ }"],
    ["a run as the condition of a branch", `it("a", async () => {\nawait (fc.assert(p) ? x : y);\n});`, "6: await (fc.assert(p) ? x : y);"],
    ["a run on the left of &&", `it("a", async () => {\nawait (fc.assert(p) && x);\n});`, "6: await (fc.assert(p) && x);"],
    ["an async function in forEach", `it("a", async () => {\nawait ps.forEach(async (p) => { await fc.assert(p); });\n});`, "6: await ps.forEach(async (p) => { await fc.assert(p); });"],
    ["the run itself in forEach", `it("a", () => {\nps.forEach(fc.assert);\n});`, "6: ps.forEach(fc.assert);"],
    ["a list with no Promise.all", `it("a", async () => {\nawait ps.map(async (p) => { await fc.assert(p); });\n});`, "6: await ps.map(async (p) => { await fc.assert(p); });"],
    ["a list in Promise.allSettled", `it("a", async () => {\nawait Promise.allSettled([fc.assert(p)]);\n});`, "6: await Promise.allSettled([fc.assert(p)]);"],
    ["a run in the function of an arbitrary", `it("a", async () => {\nawait fc.assert(fc.property(x.map(async () => { await fc.assert(p); }), q));\n});`, "6: await fc.assert(fc.property(x.map(async () => { await fc.assert(p); }), q));"],
    ["a callback of a different function", `it("a", async () => {\nawait withDb(async () => { await fc.assert(p); });\n});`, "6: await withDb(async () => { await fc.assert(p); });"],
    ["a run in describe", `describe("a", async () => { await fc.assert(p); });`, `5: describe("a", async () => { await fc.assert(p); });`],
    ["a run in a describe of test", `it.describe("a", async () => { await fc.assert(p); });`, `5: it.describe("a", async () => { await fc.assert(p); });`],
    ["a step with no await", `it("a", async () => {\nit.step("b", async () => { await fc.assert(p); });\n});`, `6: it.step("b", async () => { await fc.assert(p); });`],
    ["a rejection with no await, with the expect of the test", `it("a", async ({ expect }) => {\nexpect(fc.assert(p)).rejects.toThrow();\n});`, "6: expect(fc.assert(p)).rejects.toThrow();"],
    ["a helper with no await", `async function holds() { await fc.assert(p); }\nit("a", () => {\nholds();\n});`, "7: holds();"],
    ["a helper that returns the run, with no await", `const holds = () => fc.assert(p);\nit("a", () => {\nholds();\n});`, "7: holds();"],
    ["a helper in forEach", `const holds = async (p) => { await fc.assert(p); };\nit("a", () => {\nps.forEach(holds);\n});`, "7: ps.forEach(holds);"],
    ["a helper that no code calls", `const holds = async () => { await fc.assert(p); };`, "5: const holds = async () => { await fc.assert(p); };"],
    ["an exported helper that no read file calls", `export const holds = async () => { await fc.assert(p); };`, "5: export const holds = async () => { await fc.assert(p); };"],
    ["a default export that no read file calls", `export default async function holds() { await fc.assert(p); }`, "5: export default async function holds() { await fc.assert(p); }"],
    ["a member of an object", `const laws = {\nasync holds() { await fc.assert(p); },\n};`, "6: async holds() { await fc.assert(p); },"],
    ["a rejection with no await", `it("a", async () => {\nexpect(() => kit.checkRelations(r)).rejects.toThrow();\n});`, "6: expect(() => kit.checkRelations(r)).rejects.toThrow();"],
    ["a promise that expect does not wait for", `it("a", async () => {\nawait expect(fc.assert(p)).toBeDefined();\n});`, "6: await expect(fc.assert(p)).toBeDefined();"],
    ["a variable that no code waits for", `it("a", async () => {\nconst run = fc.assert(p);\nrun.catch(() => {});\n});`, "6: const run = fc.assert(p);"],
    ["a list of pushed runs that no code waits for", `it("a", async () => {\nconst runs = [];\nruns.push(fc.assert(p));\n});`, "7: runs.push(fc.assert(p));"],
    ["a helper with the name of a test function", `it("a", () => {\nconst test = (f) => { f(); };\ntest(async () => { await fc.assert(p); });\n});`, "7: test(async () => { await fc.assert(p); });"],
  ])("finds %s", (_, body, line) => {
    expect(read(body)).toEqual([line]);
  });

  it.each([
    ["a namespace import", `import * as check from "fast-check";`, "check.assert(p);"],
    ["a default import", `import check from "fast-check";`, "check.assert(p);"],
    ["a default import by its name", `import { default as check } from "fast-check";`, "check.assert(p);"],
    ["a named import", `import { assert } from "fast-check";`, "assert(p);"],
    ["a named import with a new name", `import { assert as holds } from "fast-check";`, "holds(p);"],
    ["a new name in a variable", `import fc from "fast-check";\nconst holds = fc.assert;`, "holds(p);"],
    ["a name from a pattern", `import fc from "fast-check";\nconst { assert: holds } = fc;`, "holds(p);"],
    ["a member in brackets", `import fc from "fast-check";`, `fc["assert"](p);`],
    ["a load at run time", `const fc = await import("fast-check");`, "fc.assert(p);"],
  ])("finds a run of %s, and accepts it with an await", (_, head, call) => {
    const line = head.split("\n").length + 2;
    expect(places({ "a.test.ts": `${head}\nit("a", async () => {\n${call}\n});` })).toEqual([`a.test.ts:${String(line)}`]);
    expect(places({ "a.test.ts": `${head}\nit("a", async () => {\nawait ${call}\n});` })).toEqual([]);
  });

  it.each(["assert", "sample", "statistics", "asyncModelRun", "scheduledModelRun"])("finds a call of fc.%s with no await", (name) => {
    expect(read(`it("a", async () => {\nfc.${name}(x, y);\nawait fc.${name}(x, y);\n});`)).toEqual([`6: fc.${name}(x, y);`]);
  });

  it("finds a call of a helper of a different file, for each form of the import and the export", () => {
    const run = `import fc from "fast-check";\n`;
    const helper = `${run}export async function laws() { await fc.assert(p); }`;
    const test = (head: string, call: string): string => `${head}\nit("a", async () => {\n${call};\nawait ${call};\n});`;
    expect(places({ "src/a.test.ts": test(`import { laws } from "../test/laws.js";`, "laws()"), "test/laws.ts": helper })).toEqual(["src/a.test.ts:3"]);
    expect(places({ "a.test.ts": test(`import * as all from "./laws.ts";`, "all.laws()"), "laws.ts": helper })).toEqual(["a.test.ts:3"]);
    expect(places({ "a.test.ts": test(`import { check } from "./index.js";`, "check()"), "index.ts": `export { laws as check } from "./laws.js";`, "laws.ts": helper })).toEqual(["a.test.ts:3"]);
    expect(places({ "a.test.ts": test(`import { laws } from "./kit";`, "laws()"), "kit/index.ts": `export * from "../laws.js";`, "laws.ts": helper })).toEqual(["a.test.ts:3"]);
    expect(places({ "a.test.ts": test(`import laws from "./laws.js";`, "laws()"), "laws.ts": `${run}export default async () => { await fc.assert(p); };` })).toEqual(["a.test.ts:3"]);
    expect(places({ "a.test.ts": test(`import { holds } from "./laws.js";`, "holds()"), "laws.ts": `${run}const own = () => fc.assert(p);\nexport { own as holds };` })).toEqual(["a.test.ts:3"]);
    expect(places({ "a.test.ts": test(`import { assert } from "./fc.js";`, "assert(p)"), "fc.ts": `export * from "fast-check";` })).toEqual(["a.test.ts:3"]);
  });

  it("finds a call of a function of the test kit in its own repository", () => {
    const sources = { "model.ts": `import fc from "fast-check";\nexport function runModel(o) { return fc.assert(o); }`, "a.test.ts": `import { runModel } from "./model.ts";\nit("a", () => {\nrunModel(o);\n});` };
    expect(places(sources)).toEqual(["a.test.ts:3"]);
  });

  it("reads a file with JSX, and counts the files and the runs", () => {
    const sources = { "b.ts": "export {};", "a.test.tsx": `import fc from "fast-check";\nit("a", async () => {\nfc.assert(p(<Card />));\nawait fc.assert(q);\n});` };
    expect(unawaitedPropertiesOf(sources)).toEqual({ files: 2, calls: 2, lost: [{ file: "a.test.tsx", line: 3, text: "fc.assert(p(<Card />));" }] });
    // A JavaScript file can have JSX with each end of its name
    expect(places({ "a.test.js": sources["a.test.tsx"] })).toEqual(["a.test.js:3"]);
  });

  it("names the file that the parser cannot read", () => {
    expect(() => unawaitedPropertiesOf({ "src/broken.ts": "const = ;" })).toThrow("src/broken.ts");
  });
});

describe("a property that code waits for", () => {
  it.each([
    ["an await", `it("a", async () => { for (const p of ps) await fc.assert(p); });`],
    ["a returned run", `it.each(rows)("a", () => fc.assert(p));`],
    ["a run in a table of a template", "it.each`a | b`(\"a\", async () => { await fc.assert(p); });"],
    ["a run in a hook", `beforeEach(async () => { await fc.assert(p); });`],
    ["a run with a type or in a branch", `it("a", async () => { await (slow ? (fc.assert(p) as Promise<void>) : fc.assert(q)!); });`],
    ["a run on the right of &&", `it("a", async () => { await (slow && fc.assert(p)); });`],
    ["a run in a predicate", `it("a", async () => { await fc.assert(fc.property(x, async () => { await model({}); })); });`],
    ["a predicate of a named import", `import { assert, property } from "fast-check";\nit("a", () => assert(property(x, async () => { await fc.assert(p); })));`],
    ["a list in Promise.all", `it("a", async () => { await Promise.all(ps.map((p) => fc.assert(p))); });`],
    ["a list of lists in Promise.all", `it("a", async () => { await Promise.all([fc.assert(p), ...ps.map(async (p) => { await fc.assert(p); })]); });`],
    ["the run itself in a map", `it("a", async () => { await Promise.all(ps.map(fc.assert)); });`],
    ["a step after the run", `it("a", async () => { await fc.assert(p).then(f).finally(g); });`],
    ["a helper", `const holds = async () => { await model<S, M>({}); };\nit("a", async () => { await holds(); });\nit("b", holds);`],
    ["a helper that returns the run", `function holds() { return fc.assert(p); }\nit("a", async () => { await holds(); });`],
    ["a helper with a new name", `const holds = () => fc.assert(p);\nconst again = holds;\nit("a", again);`],
    ["a helper that calls itself", `async function holds(n) { await fc.assert(p); if (n > 0) await holds(n - 1); }\nit("a", () => holds(3));`],
    ["a rejection", `it("a", async () => { await expect(() => fc.assert(p)).rejects.toThrow(); await expect.soft(fc.assert(p)).rejects.toThrow(); });`],
    ["a rejection with the expect of the test", `it("a", async ({ expect }) => { await expect(() => fc.assert(p)).rejects.toThrow(); });\nit("b", async (t) => { await t.expect(fc.assert(p)).rejects.toThrow(); });`],
    ["a step", `it("a", async () => { await it.step("b", async () => { await fc.assert(p); }); });`],
    ["a try with a finally, and a catch that has code", `it("a", async () => { try { await fc.assert(p); } finally { f(); } try { await fc.assert(p); } catch (error) { g(error); } });`],
    ["an await in a function in a try", `it("a", async () => { let run; try { run = f(async () => 1); } catch {} await fc.assert(p); });`],
    ["a variable", `it("a", async () => { const run = fc.assert(p); stop(); await run; });`],
    ["a list of pushed runs", `it("a", async () => { const runs = []; for (const p of ps) runs.push(fc.assert(p)); await Promise.all(runs); });`],
    ["a function that runs at its place", `it("a", async () => { await (async () => { await fc.assert(p); })(); });`],
    ["a test function with fixtures", `const own = it.extend({});\nown("a", async () => { await fc.assert(p); });`],
    ["an await of the module", "await fc.assert(p);"],
    ["a type import", `import type { Arbitrary } from "fast-check";\nexport type A = Arbitrary<string>;`],
    ["a function with the name of a run", `const assert = (x) => {};\nit("a", () => { assert(p); });`],
    ["a key and a member with the name of a helper", `const holds = () => fc.assert(p);\nit("a", async () => { await holds(); expect({ holds: 1 }.holds).toBe(1); });`],
  ])("accepts %s", (_, body) => {
    expect(read(body)).toEqual([]);
  });

  it("accepts a callback of a waiter, only when the test waits for the waiter", () => {
    const waiters = ["withDb", "t.test"];
    expect(read(`it("a", async (t) => { await withDb(async () => { await fc.assert(p); }); await t.test("b", async () => { await fc.assert(p); }); });`, waiters)).toEqual([]);
    expect(read(`it("a", async () => {\nwithDb(async () => { await fc.assert(p); });\n});`, waiters)).toEqual(["6: withDb(async () => { await fc.assert(p); });"]);
  });
});

describe("the read of a folder", () => {
  it("reads the source files, and leaves out the build and the ignored files", () => {
    const folder = mkdtempSync(join(tmpdir(), "awaits-"));
    onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
    const lost = `import fc from "fast-check";\nit("a", () => {\n  fc.assert(p);\n});\n`;
    for (const file of ["one/src/a.test.ts", "one/src/b.test.mts", "one/build/a.test.js", "one/node_modules/x/a.test.js", "two/old/a.test.ts"]) {
      mkdirSync(join(folder, file, ".."), { recursive: true });
      writeFileSync(join(folder, file), lost);
    }
    expect(unawaitedProperties(folder, { ignore: ["two/old/**"] })).toEqual({
      files: 2,
      calls: 2,
      lost: ["one/src/a.test.ts", "one/src/b.test.mts"].map((file) => ({ file, line: 3, text: "fc.assert(p);" })),
    });
    expect(unawaitedProperties(folder, { include: ["two/**/*.ts"] }).lost.map(({ file }) => file)).toEqual(["two/old/a.test.ts"]);
  });
});

describe("the properties of this repository", () => {
  it("each reach the test function", () => {
    // These two helpers of the tests wait for the promise of their callback, and so does `catchFailure` of the entries
    const { calls, lost } = unawaitedProperties(join(import.meta.dirname, "../.."), { waiters: ["messageOf", "failure", "catchFailure"] });
    const counts: Record<string, number> = {};
    for (const { file } of lost) counts[file] = (counts[file] ?? 0) + 1;
    expect(counts).toEqual({
      // The tests of the result itself: nothing with version 4, and a promise with version 5
      "testkit/src/fast-check-versions.test.ts": 5,
      // A list of tasks, which `inOrder` waits for
      "testkit/src/metamorphic.ts": 1,
      // A member of the result of a fixture. Each test waits for it
      "testkit/src/property-limit.test.ts": 1,
      // Types only: no test runs this file
      "testkit/test/fast-check-4/types.ts": 1,
    });
    expect(calls).toBeGreaterThan(150);
  });

  it("run through each exported function of this package, or the function runs none", () => {
    const sources = readdirSync(import.meta.dirname)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => [file, readFileSync(join(import.meta.dirname, file), "utf8")] as const);
    // Each source that calls `fast-check` to run a property
    const runners = sources.filter(([file, code]) => unawaitedPropertiesOf({ [file]: code }).calls > 0);
    const names = runners.flatMap(([, code]) => [...code.matchAll(/^export (?:async )?function (\w+)/gm)].map(([, name]) => name!)).sort();
    const known = (name: string): boolean => unawaitedPropertiesOf({ "a.test.ts": `import { ${name} } from "@mark1russell7/rigor-testkit";\nit("a", () => { ${name}(x); });` }).calls === 1;
    // These functions make a step, a relation or a property, and they run none. A new function that runs a property goes into `TESTKIT_RUNS`
    const none = ["asyncStep", "composeRelations", "equivariant", "invariant", "permutationInvariant", "relationCases", "relationProperty", "relationPropertyAsync", "step", "withinTolerance"];
    expect({ run: names.filter(known), none: names.filter((name) => !known(name)) }).toEqual({ run: ["checkRelations", "checkRelationsAsync", "runModel", "runModelAsync"], none });
  });
});
