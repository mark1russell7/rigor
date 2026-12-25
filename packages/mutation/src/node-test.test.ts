import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "node:test";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const dir = fileURLToPath(new URL("../test/node-test", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "rigor-node-test-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

type Outcomes = Record<string, "passed" | "failed" | "skipped">;

/** The outcome of each test of the fixture in `node:test`, by its name. The names of the suites are not in it. */
async function nodeOutcomes(): Promise<Outcomes> {
  const outcomes: Outcomes = {};
  for await (const event of run({ files: [join(dir, "rules.fixture.ts")], isolation: "process" })) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    const { name, skip, details } = event.data;
    if (details.type === "suite") continue;
    outcomes[name] = skip !== undefined ? "skipped" : event.type === "test:pass" ? "passed" : "failed";
  }
  return outcomes;
}

/** The outcome of each test of the fixture in Vitest through the stand-in, by its name. */
function vitestOutcomes(): Outcomes {
  const out = join(temp, "report.json");
  const vitest = fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url));
  // This process is a worker of Vitest, and a Vitest below it must not read the marks of the worker
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("VITEST")));
  const { status, stderr } = spawnSync(process.execPath, [vitest, "run", "--root", dir, "--config", join(dir, "vitest.config.ts"), "--reporter=json", `--outputFile=${out}`], { encoding: "utf8", env });
  expect(status, stderr).toBe(1);
  const report = JSON.parse(readFileSync(out, "utf8")) as { testResults: { assertionResults: { title: string; status: "passed" | "failed" | "skipped" | "pending" }[] }[] };
  return Object.fromEntries(report.testResults.flatMap((file) => file.assertionResults.map(({ title, status: state }) => [title, state === "pending" ? "skipped" : state])));
}

describe("the stand-in of node:test", () => {
  it("gives each test of one file the outcome that node:test gives it", async () => {
    const node = await nodeOutcomes();
    const vitest = vitestOutcomes();
    // Vitest has no subtests: the subtests of the fixture are parts of their tests. It names the tests of a suite that is left out.
    const { a, b, bad, next, "left out": leftOut, ...tests } = node;
    expect([a, b, bad, next, leftOut]).toEqual(["passed", "passed", "failed", "passed", "skipped"]);
    const { never, ...same } = vitest;
    expect(never).toBe("skipped");
    expect(same).toEqual(tests);
    // The fixture has each outcome, so an empty run does not pass
    expect(new Set(Object.values(same))).toEqual(new Set(["passed", "failed", "skipped"]));
    expect(Object.keys(same).length).toBeGreaterThan(20);
  });
});
