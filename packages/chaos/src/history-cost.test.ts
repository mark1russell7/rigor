import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type CostKind, costOf, kneeByLaw, STEPS_PER_PAIR, stepsByLaw } from "./history-cost.fixture.ts";

/** This function gives the middle value of 3 seeded runs. */
const middleSteps = (kind: CostKind, bad: boolean, clients: number, length: number): number =>
  [0, 1, 2].map((seed) => costOf(kind, bad, clients, length, `cost/${clients}/${seed}`).stepsEach).sort((a, b) => a - b)[1]!;

/** This limit ends a search that does not end, in milliseconds. It is not a measure of speed: the tests count steps. */
const LIMIT_MS = 120_000;

describe.each<CostKind>(["operations", "transactions"])("the cost of the check of %s", { timeout: LIMIT_MS }, (kind) => {
  it.each([false, true])("doubles with each client and not with the length, with a fault: %s", (bad) => {
    // The search of a run that passes goes back in a few places only, thus a short run is far from the law. Its lengths are 4 times larger.
    const lengths = bad ? [500, 2000] : [2000, 8000];
    for (const [clients, length] of [[6, lengths[1]!], [8, lengths[0]!], [8, lengths[1]!], [10, lengths[0]!]] as const) {
      const steps = middleSteps(kind, bad, clients, length);
      const law = stepsByLaw(kind, bad, clients);
      expect(steps, `${clients} clients, ${length} operations`).toBeGreaterThan(law / 2);
      expect(steps, `${clients} clients, ${length} operations`).toBeLessThan(law * 2);
    }
  });

  // The law holds to a factor of 2, thus the measured knee is not more than one client below the knee of the law.
  it.each([false, true])("gets an answer up to one client below the knee of the law, and Unknown at 4 clients above it, with a fault: %s", (bad) => {
    const limits = { maxPairs: 40_000 };
    const knee = kneeByLaw(kind, bad, 2000, limits.maxPairs);
    for (const seed of ["knee/0", "knee/1", "knee/2"]) {
      expect(costOf(kind, bad, knee - 1, 2000, seed, limits).result, seed).toBe(bad ? "Illegal" : "Ok");
      expect(costOf(kind, bad, knee + 4, 2000, seed, limits).result, seed).toBe("Unknown");
    }
  });

  it("takes no fewer steps for each pair than the count of the knee", () => {
    const maxPairs = 20_000;
    for (const clients of [10, 12, 14]) {
      const { result, stepsEach, length } = costOf(kind, true, clients, 4000, "pairs", { maxPairs });
      expect(result).toBe("Unknown");
      expect((stepsEach * length) / maxPairs, `${clients} clients`).toBeGreaterThanOrEqual(STEPS_PER_PAIR);
    }
  });
});

it.each([false, true])("gets an answer at the knee of the table for 1000 operations, at the default limit, with a fault: %s", { timeout: LIMIT_MS }, (bad) => {
  expect(costOf("operations", bad, kneeByLaw("operations", bad, 1000), 1000, "table").result).toBe(bad ? "Illegal" : "Ok");
});

it("has the knees of the law in the table of the README", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  for (const length of [1000, 10_000, 100_000]) {
    const knees = (["operations", "transactions"] as const).flatMap((kind) => [false, true].map((bad) => kneeByLaw(kind, bad, length)));
    expect(readme).toContain(`| ${length >= 10_000 ? length.toLocaleString("en-US") : length} | ${knees.join(" | ")} |\n`);
  }
});
