import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { armDecision, runArmBench } from "./bench-arms.ts";

test("an interval fully outside the noise is a decision, in each direction", () => {
  const noise = { low: 0.97, high: 1.02 };
  assert.equal(armDecision({ low: 0.8, high: 0.96 }, noise), "faster");
  assert.equal(armDecision({ low: 1.03, high: 1.2 }, noise), "slower");
  assert.equal(armDecision({ low: 0.9, high: 0.98 }, noise), "none");
  assert.equal(armDecision({ low: 1.01, high: 1.2 }, noise), "none");
  // An A/A interval that is on one side of 1 does not move the point of no change.
  assert.equal(armDecision({ low: 1.005, high: 1.01 }, { low: 0.9, high: 0.95 }), "slower");
  assert.equal(armDecision({ low: 0.96, high: 0.99 }, { low: 0.9, high: 0.95 }), "none");
});

test("a ratio above the highest one is a red exit, and different outputs are an error", async () => {
  const folder = mkdtempSync(join(tmpdir(), "rigor-bench-arms-"));
  try {
    // The child gives fixed times, so the decision has no noise.
    const child = join(folder, "child.mjs");
    const script = (digest: string, ms = 20): string => `const arm = process.argv.at(-1); console.log(JSON.stringify({ ms: arm === "new" ? ${ms} : 10, digest: ${digest} }));`;
    writeFileSync(child, script('"same"'));
    const out = join(folder, "out.json");
    const report = { child, base: "old", next: "new", work: "no work", out };
    const bench = { ...report, highest: 0.96 };
    const args = ["--rounds", "2"];
    assert.equal(await runArmBench(bench, args), 1);
    const record = JSON.parse(readFileSync(out, "utf8")) as { decision: string; ms: Record<string, number[]> };
    assert.equal(record.decision, "slower");
    assert.deepEqual(Object.keys(record.ms), ["old", "old-aa", "new"]);
    assert.equal(await runArmBench(report, args), 0);
    // An arm that is still faster is red when most of its gain is gone.
    writeFileSync(child, script('"same"', 9.7));
    assert.equal(await runArmBench(bench, args), 1);
    assert.equal((JSON.parse(readFileSync(out, "utf8")) as { decision: string }).decision, "faster");
    writeFileSync(child, script('"same"', 9.6));
    assert.equal(await runArmBench(bench, args), 0);
    writeFileSync(child, script("arm"));
    await assert.rejects(runArmBench(bench, args), /different outputs/);
    writeFileSync(child, script("undefined"));
    await assert.rejects(runArmBench(bench, args), /gave no digest/);
    // A wrong or unknown option stops the bench before the first child.
    await assert.rejects(runArmBench(bench, ["--rounds", "1"]), /rounds/);
    await assert.rejects(runArmBench(bench, ["--round", "2"]), /--round/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
