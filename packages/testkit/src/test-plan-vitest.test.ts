import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestModule, TestSpecification, TestUserConfig, Vitest } from "vitest/node";
import { planSequencer } from "./test-plan-vitest.ts";
import { planTests, vitestSeconds } from "./test-plan.ts";

/** The seconds of the test files of the suite. The file `new.test.js` has no time. */
const SECONDS: Readonly<Record<string, number>> = { "slow.test.js": 50, "b.test.js": 20, "c.test.js": 18, "d.test.js": 5 };
const FILES = [...Object.keys(SECONDS), "new.test.js"];
const factsOf = (path: string): { seconds?: number } => (SECONDS[path] === undefined ? {} : { seconds: SECONDS[path] });

let root = "";
beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rigor-test-plan-")));
  for (const file of FILES) writeFileSync(join(root, file), `it("passes in ${file}", () => { expect(1).toBe(1); });\n`);
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** This function runs vitest on the suite and gives the files that it ran, in the order of their start, as `<project>:<file>`. */
async function run(config: TestUserConfig): Promise<string[]> {
  const { createVitest } = await import("vitest/node");
  const stream = new Writable({ write: (_chunk, _encoding, done) => done() });
  const ran: string[] = [];
  const recorder = {
    onTestModuleStart(module: TestModule): void {
      ran.push(`${module.project.name}:${module.relativeModuleId}`);
    },
  };
  const exitCode = process.exitCode;
  const vitest = await createVitest(
    "test",
    { root, config: false, include: ["*.test.js"], globals: true, pool: "threads", maxWorkers: 1, watch: false, cache: false, reporters: [recorder], ...config },
    {},
    { stdout: stream, stderr: stream },
  );
  try {
    await vitest.start();
  } finally {
    await vitest.close();
    process.exitCode = exitCode;
  }
  return ran;
}

describe("planSequencer in a real run of vitest", () => {
  it("runs each file in one shard, in the split and the order of the plan", async () => {
    const sequence = { sequencer: planSequencer({ root, factsOf }) };
    const shards = [await run({ shard: "1/2", sequence }), await run({ shard: "2/2", sequence })];
    const plan = planTests(FILES.map((id) => ({ id, ...factsOf(id) })), { jobs: 2 });
    expect(shards).toEqual(plan.jobs.map((job) => job.tests.map((file) => `:${file}`)));
    expect(shards.flat().sort()).toEqual(FILES.map((file) => `:${file}`).sort());
    expect(shards[0]).toEqual([":slow.test.js", ":d.test.js"]);
  }, 60_000);

  it("runs each file of two projects one time in each project, and keeps the files of a project together", async () => {
    const projects = ["one", "two"].map((name) => ({ extends: true as const, test: { name } }));
    const sequence = { sequencer: planSequencer({ root, factsOf }) };
    const shards = [await run({ shard: "1/2", sequence, projects }), await run({ shard: "2/2", sequence, projects })];
    expect(shards.flat().sort()).toEqual(FILES.flatMap((file) => [`one:${file}`, `two:${file}`]).sort());
    for (const shard of shards) {
      const names = shard.map((file) => file.split(":")[0]);
      expect(names).toEqual([...names].sort((a, b) => names.indexOf(a) - names.indexOf(b)));
    }
  }, 60_000);

  it("gives the times of a real report of vitest to the next plan", async () => {
    const outputFile = join(root, "report.json");
    await run({ reporters: ["json"], outputFile });
    const seconds = vitestSeconds(JSON.parse(readFileSync(outputFile, "utf8")), root);
    expect([...seconds.keys()].sort()).toEqual([...FILES].sort());
    const plan = planTests([...seconds].map(([id, time]) => ({ id, seconds: time })), { jobs: 2 });
    expect(plan.unknown).toEqual([]);
  }, 60_000);
});

describe("the order of planSequencer", () => {
  const specification = (project: { readonly name: string; readonly config: { readonly sequence: { readonly groupOrder: number } } }, moduleId: string): TestSpecification => ({ project, moduleId }) as unknown as TestSpecification;
  const project = (name: string, groupOrder: number): { name: string; config: { sequence: { groupOrder: number } } } => ({ name, config: { sequence: { groupOrder } } });

  it("puts the group order of a project before the time of its files", async () => {
    const [late, early] = [project("late", 2), project("early", 1)];
    const Sequencer = planSequencer({ root: "/r", factsOf: () => ({}) });
    const sequencer = new Sequencer({ config: { shard: { index: 1, count: 1 } } } as unknown as Vitest);
    const files = [specification(late, "/r/a"), specification(early, "/r/b"), specification(late, "/r/c")];
    expect((await sequencer.sort(files)).map((file) => file.moduleId)).toEqual(["/r/b", "/r/a", "/r/c"]);
  });
});
