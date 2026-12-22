import { type TestAPI, it } from "vitest";

/**
 * This test function is for a study: a test that reads a law over hundreds of seeded samples, and takes 0.5 s or more. The mutation
 * lane does not start a study (`MUTATION_LANE` in `vitest.mutation.config.ts`). The counters of Stryker make its loops more than
 * 10 times slower, and the exact tests of the same module detect the mutants.
 */
export const study: TestAPI = (process.env["MUTATION_LANE"] === "1" ? it.skip : it) as TestAPI;
