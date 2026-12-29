// This file changes the global configuration of fast-check, so the tests have their own file.
import * as fc from "fast-check";
import { afterEach, expect, it } from "vitest";
import { runModel, step } from "./model.ts";

afterEach(() => {
  fc.resetConfigureGlobal();
});

/** This function starts a model test with no steps, and gives the number of its runs. */
async function countRuns(numRuns?: number): Promise<number> {
  let runs = 0;
  await runModel({
    create: () => {
      runs += 1;
      return { sut: null, model: null };
    },
    steps: fc.constant(step("none", () => {})),
    check: () => {},
    ...(numRuns === undefined ? {} : { numRuns }),
  });
  return runs;
}

it("uses the global numRuns of fast-check when the option numRuns is absent", async () => {
  fc.configureGlobal({ numRuns: 7 });
  expect(await countRuns()).toBe(7);
});

it("uses the option numRuns before the global numRuns", async () => {
  fc.configureGlobal({ numRuns: 7 });
  expect(await countRuns(3)).toBe(3);
});

it("uses 200 runs when the option and the global configuration have no numRuns", async () => {
  expect(await countRuns()).toBe(200);
});
