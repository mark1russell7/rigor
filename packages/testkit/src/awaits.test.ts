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
    ["a run in describe with no await", `describe("a", () => { fc.assert(p); });`, `5: describe("a", () => { fc.assert(p); });`],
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

/** The run of a property in three forms. Each has a loss, with the line of the loss, and the same code with the wait. */
const OBJECT_FORMS: readonly (readonly [string, string, string, string])[] = [
  ["a method", "const laws = {\nasync holds() { await fc.assert(p); },\n};", "laws.holds()", "9: laws.holds();"],
  ["a function in a field", "const laws = {\nholds: async () => { await fc.assert(p); },\n};", "laws.holds()", "9: laws.holds();"],
  ["the run itself in a field", "const laws = {\nholds: fc.assert,\n};", "laws.holds(p)", "9: laws.holds(p);"],
  ["a helper by its short name", "const holds = () => fc.assert(p);\nconst laws = { holds } as const;\n", "laws.holds()", "9: laws.holds();"],
  ["an object in an object", "const laws = { list: {\nholds: () => fc.assert(p),\n} };", "laws.list.holds()", "9: laws.list.holds();"],
  ["an object with a spread", "const own = { holds: () => fc.assert(p) };\nconst laws = { ...own, other: 1 };\n", `laws["holds"]()`, `9: laws["holds"]();`],
  ["a name from a pattern", "const laws = { holds: () => fc.assert(p) };\nconst { holds: check } = laws;\n", "check()", "9: check();"],
  ["a name of a member", "const laws = { holds: () => fc.assert(p) };\nconst check = laws.holds;\n", "check()", "9: check();"],
];

describe("a function that an object holds", () => {
  it.each(OBJECT_FORMS)("follows %s to its call", (_, head, call, lost) => {
    expect(read(`${head}\nit("a", async () => {\n${call};\n});`)).toEqual([lost]);
    expect(read(`${head}\nit("a", async () => {\nawait ${call};\n});`)).toEqual([]);
  });

  it("follows an object of a different file, and a member that a function takes", () => {
    const laws = `import fc from "fast-check";\nexport const laws = { async holds() { await fc.assert(p); } };`;
    const test = (line: string): Record<string, string> => ({ "laws.ts": laws, "a.test.ts": `import { laws } from "./laws.js";\nit("a", async () => {\n${line}\n});` });
    expect(places(test("laws.holds();"))).toEqual(["a.test.ts:3"]);
    expect(places(test("ps.forEach(laws.holds);"))).toEqual(["a.test.ts:3"]);
    expect(places(test("await laws.holds();"))).toEqual([]);
    expect(places({ "laws.ts": laws, "a.test.ts": `import { laws } from "./laws.js";\nit("a", laws.holds);` })).toEqual([]);
  });

  it.each([
    ["a function with a block", "function make() { const p = q; return { calls: 1, run: async () => fc.assert(p) }; }"],
    ["a short function", "const make = () => ({ run: async () => fc.assert(p) });"],
    ["a name in its result", "const make = function () { const made = { run: () => fc.assert(p) }; return made; };"],
  ])("follows an object that %s gives", (_, head) => {
    const test = (line: string): readonly string[] => read(`${head}\nit("a", async () => {\nconst made = make();\n${line}\n});`);
    expect(test("made.run();")).toEqual(["8: made.run();"]);
    expect(test("make().run();")).toEqual(["8: make().run();"]);
    expect(test("await made.run();")).toEqual([]);
    expect(test("await make().run();")).toEqual([]);
    expect(test("await expect(made.run).rejects.toThrow();")).toEqual([]);
    expect(test("await made.run(); make().run();")).toHaveLength(1);
  });

  it("reports the object of an early return, and the object of a promise", () => {
    const early = `function make(a) {\nif (a) return { run: () => fc.assert(p) };\nreturn { run: () => fc.assert(p) };\n}`;
    expect(read(`${early}\nit("a", async () => { await make().run(); });`)).toEqual(["6: if (a) return { run: () => fc.assert(p) };"]);
    expect(read(`const make = async () => ({ run: () => fc.assert(p) });\nit("a", async () => { await (await make()).run(); });`)).toHaveLength(1);
  });

  it("takes the last field of a name, and reports a member that no code reads", () => {
    expect(read(`const laws = { holds: () => fc.assert(p), ...{ holds: () => 1 } };\nit("a", async () => { await laws.holds(); });`)).toEqual([
      "5: const laws = { holds: () => fc.assert(p), ...{ holds: () => 1 } };",
    ]);
    // The code can call these members with a name that the check does not know
    expect(read(`const laws = { ["a" + b]: () => fc.assert(p) };`)).toEqual([`5: const laws = { ["a" + b]: () => fc.assert(p) };`]);
    expect(read(`const holds = () => fc.assert(p);\nconst laws = { holds };`)).toEqual(["6: const laws = { holds };"]);
    expect(read(`const laws = { get holds() { return fc.assert(p); } };\nit("a", async () => { await laws.holds(); });`)).toHaveLength(1);
  });
});

/** The functions of the rows of a list. Each has a read of the rows with a loss at line 7, and the same read with the wait. */
const LIST_FORMS: readonly (readonly [string, string, string, string])[] = [
  ["a loop", "const rows = [{ run: () => fc.assert(p) }];", "for (const row of rows) row.run();", "for (const row of rows) await row.run();"],
  ["a loop with a pattern", "const rows = [{ run: () => fc.assert(p) }] as const;", "for (const { run } of rows) run();", "for (const { run } of rows) await run();"],
  ["a loop over the list itself", "const q = p;", "for (const row of [{ run: () => fc.assert(q) }]) row.run();", "for (const row of [{ run: () => fc.assert(q) }]) await row.run();"],
  ["a map", "const rows = [{ run: () => fc.assert(p) }];", "rows.map(async (row) => ({ result: await row.run() }));", "await Promise.all(rows.map(async (row) => ({ result: await row.run() })));"],
  ["a flatMap with a pattern", "const rows = [{ run: () => fc.assert(p) }];", "rows.flatMap(async ({ run }) => run());", "await Promise.all(rows.flatMap(async ({ run }) => run()));"],
  ["a list of functions", "const rows = [() => fc.assert(p)];", "for (const run of rows) run();", "for (const run of rows) await run();"],
  ["a list of names of functions", "const holds = () => fc.assert(p); const rows = [holds];", "for (const run of rows) run();", "for (const run of rows) await run();"],
  ["a name with a type in a list", "const holds = () => fc.assert(p); const rows = [holds as Law, (holds)!];", "for (const run of rows) run();", "for (const run of rows) await run();"],
  ["an index", "const rows = [{ run: () => fc.assert(p) }];", "rows[0].run();", "await rows[0]!.run();"],
  ["a part of a list", "const rows = [{ run: () => fc.assert(p) }];", "rows.filter(f).slice(1).map((row) => row.run());", "await Promise.all(rows.filter(f).slice(1).map((row) => row.run()));"],
  ["a sorted list", "const rows = [{ run: () => fc.assert(p) }];", "for (const row of rows.toSorted(f)) row.run();", "for (const row of rows.toSorted(f)) await row.run();"],
  ["a list in the other order", "const rows = [{ run: () => fc.assert(p) }];", "for (const row of rows.toReversed()) row.run();", "for (const row of rows.toReversed()) await row.run();"],
  ["a list in a field of a row", "const groups = [{ rows: [{ run: () => fc.assert(p) }] }];", "for (const group of groups) for (const row of group.rows) row.run();", "for (const group of groups) for (const row of group.rows) await row.run();"],
  ["a part of a list in a row", "const groups = [{ rows: [{ run: () => fc.assert(p) }] }];", "for (const group of groups) for (const row of group.rows.filter(f)) row.run();", "for (const group of groups) for (const row of group.rows.filter(f)) await row.run();"],
  ["a part that a function gives", "const rows = [{ run: () => fc.assert(p) }]; const some = () => rows.filter(f);", "for (const row of some()) row.run();", "for (const row of some()) await row.run();"],
  ["a found row", "const rows = [{ run: () => fc.assert(p) }];", "rows.find(f)!.run();", "await rows.find(f)!.run();"],
  ["the last row", "const rows = [{ run: () => fc.assert(p) }];", "rows.at(-1)?.run();", "await rows.at(-1)?.run();"],
  ["a found function", "const rows = [() => fc.assert(p)];", "rows.at(0)!();", "await rows.at(0)!();"],
  ["a function by an index", "const rows = [() => fc.assert(p)];", "rows[0]!();", "await rows[0]!();"],
  ["a row that a function gives", "const rows = [{ run: () => fc.assert(p) }]; const pick = () => rows.find(f)!;", "pick().run();", "await pick().run();"],
  ["the last found row", "const rows = [{ run: () => fc.assert(p) }];", "rows.findLast(f)!.run();", "await rows.findLast(f)!.run();"],
  ["a name of one element", "const rows = [() => fc.assert(p)];", "const run = rows[0]!; run();", "const run = rows[0]!; await run();"],
  ["a name with a type", "const holds = () => fc.assert(p); const laws = { holds: holds as Law };", "const run = laws.holds as Law; run();", "const run = laws.holds as Law; await run();"],
  ["one of two lists", "const all = [{ run: () => fc.assert(p) }];", "for (const row of quick ? [] : all) row.run();", "for (const row of quick ? [] : all) await row.run();"],
  ["an optional function", "const rows = [{ run: () => fc.assert(p) }, {}];", "for (const row of rows) { if (row.run) row.run(); }", "for (const row of rows) { if (row.run) await row.run(); }"],
  ["an optional function with &&", "const rows = [{ run: () => fc.assert(p) }, {}];", "for (const row of rows) row.run && row.run();", "for (const row of rows) await (row.run && row.run());"],
  ["the run itself in a row", "const rows = [{ run: fc.assert }];", "for (const row of rows) row.run(p);", "for (const row of rows) await row.run(p);"],
  ["a list with a spread", "const own = [{ run: () => fc.assert(p) }]; const rows = [...own, other];", "for (const row of rows) row.run();", "for (const row of rows) await row.run();"],
  ["a list that a function gives", "const rowsOf = (q) => [{ run: () => fc.assert(q) }];", "for (const row of rowsOf(p)) row.run();", "for (const row of rowsOf(p)) await row.run();"],
  ["a list of a map", "const rows = ps.map((p) => ({ name: p.name, run: () => fc.assert(p) }));", "for (const row of rows) row.run();", "for (const row of rows) await row.run();"],
  ["a list of a map with a block", "const rows = ps.map((p) => { const run = () => fc.assert(p); return { run }; });", "for (const row of rows) row.run();", "for (const row of rows) await row.run();"],
  ["a map that a function gives", "const rowsOf = () => ps.map((p) => ({ run: () => fc.assert(p) }));", "const [first] = rowsOf(); first?.run();", "const [first] = rowsOf(); await first?.run();"],
  ["a pattern of a list", "const rows = [{ run: () => fc.assert(p) }];", "const [{ name }, last = f] = [...rows, ...rows]; last.run();", "const [{ name }, last = f] = [...rows, ...rows]; await last.run();"],
  ["the rest of a list", "const rows = [f, { run: () => fc.assert(p) }, { run: 1 }];", "const [first, ...others] = rows; for (const row of others) row.run();", "const [first, ...others] = rows; for (const row of others) await row.run();"],
  ["a row that is a list", "const rows = [[\"a\", () => fc.assert(p)]] as const;", "for (const [, run] of rows) run();", "for (const [, run] of rows) await run();"],
];

/** The functions that get a list from their caller. Each has a read of the list with a loss at line 6, the same read with the wait, and the call. */
const PASSED_FORMS: readonly (readonly [string, string, string, string])[] = [
  ["a loop", "async function all(rows) { for (const row of rows) row.run(); }", "async function all(rows) { for (const row of rows) await row.run(); }", "await all(rows);"],
  ["a map", "const all = (rows: readonly Row[]) => { rows.map((row) => row.run()); };", "const all = (rows: readonly Row[]) => Promise.all(rows.map((row) => row.run()));", "await all(rows);"],
  ["the second parameter", "async function all(name, rows) { rows[0].run(); }", "async function all(name, rows) { await rows[0].run(); }", "await all(\"a\", rows);"],
  ["a part of the list", "async function all(rows) { for (const row of rows) row.run(); }", "async function all(rows) { for (const row of rows) await row.run(); }", "await all(rows.filter(f));"],
  ["a field of the argument", "async function all({ rows }) { for (const row of rows) row.run(); }", "async function all({ rows }) { for (const row of rows) await row.run(); }", "await all({ rows });"],
  ["the default of the parameter", "async function all(list = rows) { for (const row of list) row.run(); }", "async function all(list = rows) { for (const row of list) await row.run(); }", "await all();"],
  ["a function of an object", "const kit = { all: async (rows) => { for (const row of rows) row.run(); } };", "const kit = { all: async (rows) => { for (const row of rows) await row.run(); } };", "await kit.all(rows);"],
  ["a function that gives it to a function", "const all = (list) => one(list); async function one(rows) { for (const row of rows) row.run(); }", "const all = (list) => one(list); async function one(rows) { for (const row of rows) await row.run(); }", "await all(rows);"],
  ["a function that calls itself", "async function all(rows) { rows[0].run(); await all(rows.slice(1)); }", "async function all(rows) { await rows[0].run(); await all(rows.slice(1)); }", "await all(rows);"],
  ["a field of a parameter with no pattern", "async function all(options) { for (const row of options.rows) row.run(); }", "async function all(options) { for (const row of options.rows) await row.run(); }", "await all({ rows });"],
  ["one row", "async function one(row) { row.run(); }", "async function one(row) { await row.run(); }", "for (const row of rows) await one(row);"],
  ["a pattern of one row", "const one = async ({ run }) => { run(); };", "const one = async ({ run }) => { await run(); };", "await one(rows[0]);"],
];

describe("a function in a list", () => {
  it.each(LIST_FORMS)("follows %s to its call", (_, head, lost, waits) => {
    const test = (line: string): readonly string[] => read(`${head}\nit("a", async () => {\n${line}\n});`);
    expect(test(lost)).toEqual([`7: ${lost}`]);
    expect(test(waits)).toEqual([]);
  });

  it.each(PASSED_FORMS)("follows an argument of a function to its read: %s", (_, lost, waits, call) => {
    const test = (all: string): readonly string[] => read(`const rows = [{ run: () => fc.assert(p) }];\n${all}\nit("a", async () => { ${call} });`);
    expect(test(lost)).toEqual([`6: ${lost}`]);
    expect(test(waits)).toEqual([]);
  });

  it("follows the lists of each caller, also from a different file", () => {
    const all = (wait: string): string => `export async function all(cases) {\nfor (const each of cases) ${wait}each.run();\n}`;
    const user = (name: string): string => `${IMPORTS}import { all } from "./all.ts";\nconst ${name} = [{ run: () => fc.assert(p) }];\nit("a", async () => { await all(${name}); });`;
    const test = (wait: string): readonly string[] => places({ "all.ts": all(wait), "a.test.ts": user("rows"), "b.test.ts": user("others") });
    expect(test("await ")).toEqual([]);
    expect(test("")).toEqual(["all.ts:2"]);
  });

  it("reports a row that a function with the list does not read", () => {
    const test = (reads: string): readonly string[] => read(`const rows = [\n{ run: () => fc.assert(p) },\n{ run: () => fc.assert(q) },\n];\nasync function all(rows) { ${reads} }\nit("a", async () => { await all(rows); });`);
    for (const reads of ["await rows[0].run();", "const [first] = rows; await first.run();"]) expect(test(reads)).toEqual(["7: { run: () => fc.assert(q) },"]);
    expect(test("const [, ...others] = rows; for (const row of others) await row.run();")).toEqual(["6: { run: () => fc.assert(p) },"]);
    expect(test("const [first, second] = rows; await first.run(); await second.run();")).toEqual([]);
  });

  it("gives each element of a row of each to its own parameter", () => {
    const test = (each: string, parameters: string, line: string): readonly string[] => read(`const rows = [["a", () => fc.assert(p)]] as const;\n${each}(rows)("%s", async (${parameters}) => {\n${line}\n});`);
    for (const each of ["it.each", "describe.each"]) {
      expect(test(each, "_, run", "await run();")).toEqual([]);
      expect(test(each, "_, run", "run();")).toEqual(["7: run();"]);
      expect(test(each, "run, _", "await run();")).toEqual(["5: const rows = [[\"a\", () => fc.assert(p)]] as const;"]);
    }
    // `for` gives the whole row to the first parameter
    expect(test("it.for", "[, run]", "await run();")).toEqual([]);
    expect(test("it.for", "_, run", "await run();")).toHaveLength(1);
  });

  it("does not know the position of an argument after a spread, or the element of a rest parameter", () => {
    const row = "const rows = [{ run: () => fc.assert(p) }];";
    expect(read(`${row}\nasync function all(a, rows) { for (const row of rows) await row.run(); }\nit("a", async () => { await all(...more, rows); });`)).toEqual([`5: ${row}`]);
    expect(read(`${row}\nasync function all(...rows) { for (const row of rows) await row.run(); }\nit("a", async () => { await all(rows); });`)).toEqual([`5: ${row}`]);
  });

  it("does not follow the list of a map with an async function, because its elements are promises", () => {
    const rows = "const rows = ps.map(async (p) => ({ run: () => fc.assert(p) }));";
    expect(read(`${rows}\nit("a", async () => { for (const row of rows) await row.run(); });`)).toEqual([`5: ${rows}`]);
  });

  it("follows each row of the list, and reports each loop that does not wait", () => {
    const rows = "const rows = [{ run: () => fc.assert(p) }, { run: async () => { await fc.assert(q); } }, { run: () => 1 }];";
    expect(read(`${rows}\nit("a", async () => {\nfor (const row of rows) await row.run();\nfor (const row of rows) row.run();\n});`)).toEqual(["8: for (const row of rows) row.run();"]);
  });

  it("follows a function whose name or type the code also reads", () => {
    const test = (line: string): readonly string[] => read(`const rows = [() => fc.assert(p)];\nit("a", async () => {\nfor (const run of rows) {\nif (run === undefined || typeof run !== "function") throw new Error(run.name);\n${line}\n}\n});`);
    expect(test("await run();")).toEqual([]);
    expect(test("run();")).toEqual(["9: run();"]);
    // No code calls the function here
    expect(test("")).toEqual(["5: const rows = [() => fc.assert(p)];"]);
    expect(test("await run(); seen.push(run.bind(1));")).toHaveLength(1);
  });

  it.each(["every", "filter", "find", "findIndex", "findLast", "findLastIndex", "flatMap", "forEach", "map", "some"])("reports the call in the function of %s", (method) => {
    expect(read(`const rows = [{ run: () => fc.assert(p) }];\nit("a", () => {\nrows.${method}((row) => {\nrow.run();\n});\n});`)).toEqual(["8: row.run();"]);
  });

  it.each(["it.each", "test.for", "it.skip.each", "describe.each"])("follows the rows of %s to the test", (each) => {
    const test = (line: string): readonly string[] => read(`const rows = [{ run: () => fc.assert(p) }];\n${each}(rows)("a", async ({ run }) => {\n${line}\n});`);
    expect(test("run();")).toEqual(["7: run();"]);
    expect(test("await run();")).toEqual([]);
  });

  it("knows the runners that wait for the callback of a group", () => {
    const test = (from: string, name: string): readonly string[] => places({ "a.test.ts": `import * as fc from "fast-check";\n${from}\n${name}("a", async () => { await fc.assert(p); });` });
    expect(test(`import { describe } from "vitest";`, "describe.skip")).toEqual([]);
    expect(test(`import { describe as group } from "node:test";`, "group")).toEqual([]);
    expect(test(`import { suite } from "node:test";`, "suite")).toEqual([]);
    // The check does not know these runners
    expect(test(`import { describe } from "other";`, "describe")).toEqual(["a.test.ts:3"]);
    expect(test("", "describe")).toEqual(["a.test.ts:3"]);
  });

  it("follows an index to its own row, and reports the other row", () => {
    const test = (rows: string, index: string): readonly string[] => read(`const rows = [\n${rows}\n];\nit("a", async () => { await rows[${index}].run(); });`);
    const two = "{ run: () => fc.assert(p) },\n{ run: () => fc.assert(q) },";
    expect(test(two, "0")).toEqual(["7: { run: () => fc.assert(q) },"]);
    expect(test(two, "1")).toEqual(["6: { run: () => fc.assert(p) },"]);
    expect(test(two, "2")).toHaveLength(2);
    expect(read(`const rows = [\n${two}\n];\nit("a", async () => { await rows.at(0)!.run(); });`)).toEqual(["7: { run: () => fc.assert(q) },"]);
    // The check does not know the row of these reads, so it can be each one
    expect(test(two, "n")).toEqual([]);
    expect(test(`...more,\n${two}`, "1")).toEqual([]);
    const part = `const rows = [\n${two}\n].slice(1);\nit("a", async () => { await rows[0].run(); });`;
    expect(read(part)).toEqual([]);
  });

  it("reports a read by an index that does not wait, next to a loop that waits", () => {
    const rows = "const rows = [{ run: () => fc.assert(p) }];";
    expect(read(`${rows}\nit("a", async () => {\nfor (const row of rows) await row.run();\nrows[0].run();\nrows.slice(1).forEach((row) => row.run());\nrows.at(0).run();\n});`)).toEqual(["8: rows[0].run();", "9: rows.slice(1).forEach((row) => row.run());", "10: rows.at(0).run();"]);
  });

  it("reports a forEach, because it does not wait for its function", () => {
    expect(read(`const rows = [{ run: () => fc.assert(p) }];\nit("a", () => {\nrows.forEach(async (row) => { await row.run(); });\n});`)).toEqual(["7: rows.forEach(async (row) => { await row.run(); });"]);
  });

  it("follows a promise that the code adds to a list in a row", () => {
    const test = (line: string): readonly string[] => read(`it("a", async () => {\nfor (const { runs } of [{ runs: [] }]) {\nruns.push(fc.assert(p));\n${line}\n}\n});`);
    expect(test("await Promise.all(runs);")).toEqual([]);
    expect(test("Promise.all(runs);")).toEqual(["7: runs.push(fc.assert(p));"]);
  });

  it("reports a call in a list, because its element is a promise and not a function", () => {
    const made = "const made = () => fc.assert(p);";
    expect(read(`${made}\nit("a", async () => {\nfor (const each of [made()]) seen.push(each);\n});`)).toEqual(["7: for (const each of [made()]) seen.push(each);"]);
  });

  it("follows a promise that the code adds to a part of a list", () => {
    const test = (line: string): readonly string[] => read(`const rows = [{ run: f }];\nit("a", async () => {\nconst runs = rows.slice(1);\nruns.push(fc.assert(p));\n${line}\n});`);
    expect(test("await Promise.all(runs);")).toEqual([]);
    expect(test("Promise.all(runs);")).toEqual(["8: runs.push(fc.assert(p));"]);
  });

  it("reports the name of a function in a list that no code reads", () => {
    expect(read("const holds = () => fc.assert(p);\nconst rows = [holds];")).toEqual(["6: const rows = [holds];"]);
  });

  it("does not take the field of a row for a field of an object in the row", () => {
    const rows = "const rows = [{ law: other, run: () => fc.assert(p) }];";
    expect(read(`${rows}\nit("a", async () => { for (const { law: { run } } of rows) await run(); });`)).toEqual([`5: ${rows}`]);
  });

  it("reports a row whose reader it does not find", () => {
    expect(read("const rows = [{ run: () => fc.assert(p) }];\nhand(rows);")).toEqual(["5: const rows = [{ run: () => fc.assert(p) }];"]);
    expect(read("const rows = [{ run: () => fc.assert(p) }];\nrows.reduce((row) => row.run());")).toHaveLength(1);
    expect(read("const rows = [{ run: () => fc.assert(p) }];\nrows.map(f, async (row) => { await row.run(); });")).toHaveLength(1);
  });

  it("ends at a list that holds itself", () => {
    expect(read(`const rows = [...more, { run: () => fc.assert(p) }];\nconst more = [...rows];\nit("a", async () => { for (const row of rows) await row.run(); });`)).toEqual([]);
  });
});

describe("a promise with the two functions of then", () => {
  const FAILS: readonly (readonly [string, string, string])[] = [
    ["a function with code", "", "(error) => { expect(error).toBe(1); }"],
    ["a function that gives the failure", "", "(error) => error"],
    ["a helper", "const failed = (error) => { throw error; };\n", "failed"],
    ["a function by its declaration", "function failed(error) { seen.push(error); }\n", "failed"],
    ["a short function that keeps the failure", "", "(error) => void seen.push(error)"],
    ["no function", "", "undefined"],
  ];
  it.each(FAILS)("follows then with %s as its second function", (_, head, failed) => {
    const line = head === "" ? 6 : 7;
    const call = `fc.assert(p).then(() => f(), ${failed});`;
    expect(read(`${head}it("a", async () => {\n${call}\n});`)).toEqual([`${String(line)}: ${call}`]);
    expect(read(`${head}it("a", async () => {\nawait ${call}\n});`)).toEqual([]);
  });

  it.each(["() => {}", "() => undefined", "() => void 0", "() => null", "() => { return; }", "function () {}", "unknown", "nothing"])("reports a failure that %s drops", (failed) => {
    expect(read(`const nothing = () => {};\nit("a", async () => {\nawait fc.assert(p).then(f, ${failed});\n});`)).toEqual([`7: await fc.assert(p).then(f, ${failed});`]);
  });

  it("reports a second function that is a parameter, because the caller can give an empty one", () => {
    expect(read(`async function holds(failed) {\nawait fc.assert(p).then(f, failed);\n}\nit("a", async () => { await holds(() => {}); });`)).toEqual(["6: await fc.assert(p).then(f, failed);"]);
  });
});

describe("a function of a package of the read files", () => {
  const LAWS = `import fc from "fast-check";\nexport async function laws() { await fc.assert(p); }`;
  const test = (from: string, wait: string): string => `import { laws } from "${from}";\nit("a", async () => {\n${wait}laws();\n});`;
  const manifest = (fields: object): string => JSON.stringify({ name: "@scope/kit", ...fields });

  it.each<readonly [string, string, object, string]>([
    ["main", "@scope/kit", { main: "./src/index.ts" }, "kit/src/index.ts"],
    ["no entry", "@scope/kit", {}, "kit/index.js"],
    ["a text in exports", "@scope/kit", { exports: "./src/index.ts" }, "kit/src/index.ts"],
    ["conditions", "@scope/kit", { exports: { types: "./types.d.ts", default: "./src/index.ts" } }, "kit/src/index.ts"],
    ["an entry of the build", "@scope/kit", { exports: { ".": { import: "./dist/index.js" } } }, "kit/src/index.ts"],
    ["a named entry", "@scope/kit/laws", { exports: { ".": "./no.ts", "./laws": { import: { default: "./src/deep/laws.ts" } } } }, "kit/src/deep/laws.ts"],
    ["a pattern", "@scope/kit/laws", { exports: { "./*": "./no/*.ts", "./l*": "./src/l*.ts" } }, "kit/src/laws.ts"],
    ["a path with no exports", "@scope/kit/test/laws.js", {}, "kit/test/laws.ts"],
  ])("follows an import by %s", (_, from, fields, path) => {
    const sources = (wait: string): Record<string, string> => ({ "kit/package.json": manifest(fields), [path]: LAWS, "app/a.test.ts": test(from, wait) });
    expect(places(sources(""))).toEqual(["app/a.test.ts:3"]);
    expect(places(sources("await "))).toEqual([]);
  });

  it("reports the helper when the package does not export it", () => {
    const sources = { "kit/package.json": manifest({ exports: { ".": "./src/index.ts" } }), "kit/src/laws.ts": LAWS, "a.test.ts": test("@scope/kit/src/laws.ts", "await ") };
    expect(places(sources)).toEqual(["kit/src/laws.ts:2"]);
  });

  it("takes the package nearest to the root, and leaves a file out that is no package", () => {
    const sources = { "app/fixtures/kit/package.json": manifest({}), "kit/package.json": manifest({ main: "laws.ts" }), "kit/laws.ts": LAWS, "x/package.json": "{", "y/package.json": "[]", "a.test.ts": test("@scope/kit", "") };
    expect(places(sources)).toEqual(["a.test.ts:3"]);
    expect(unawaitedPropertiesOf(sources).files).toBe(2);
  });

  it("knows the functions of the runner from a package that gives them", () => {
    const sources = { "kit/package.json": manifest({ main: "index.ts" }), "kit/index.ts": "export const it = make();\nexport const expect = make();" };
    const body = `import fc from "fast-check";\nimport { it, expect } from "@scope/kit";\nit("a", async () => { await expect(fc.assert(p)).rejects.toThrow(); });`;
    expect(places({ ...sources, "a.test.ts": body })).toEqual([]);
  });

  it("reads the packages of a folder", () => {
    const folder = mkdtempSync(join(tmpdir(), "awaits-packages-"));
    onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
    for (const [file, text] of Object.entries({ "kit/package.json": manifest({ exports: "./dist/index.js" }), "kit/src/index.ts": LAWS, "app/src/a.test.ts": test("@scope/kit", "") })) {
      mkdirSync(join(folder, file, ".."), { recursive: true });
      writeFileSync(join(folder, file), text);
    }
    expect(unawaitedProperties(folder, { include: ["**/*.ts"] })).toEqual({ files: 2, calls: 1, lost: [{ file: "app/src/a.test.ts", line: 3, text: "laws();" }] });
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
