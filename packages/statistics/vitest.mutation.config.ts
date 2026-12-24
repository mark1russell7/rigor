// The test files of the mutation lane. It leaves out the files that `notRead` of mutation.json names, with the reason of each one.
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: [...configDefaults.exclude, "src/calibration/**", "src/response-source.test.ts", "src/tree-shake.test.ts"],
    // The clock of the lane (`timeoutMS` and `dryRunTimeoutMinutes`) stops a mutant. The added code of Stryker makes each test slower.
    testTimeout: 120_000,
    // The tests of `test/study.ts` do not start in the lane.
    env: { MUTATION_LANE: "1" },
  },
});
