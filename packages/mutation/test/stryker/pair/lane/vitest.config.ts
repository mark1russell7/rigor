import { defineConfig } from "vitest/config";

export default defineConfig({
  // The stand-in of `node:test`. Without it, half.test.ts holds no test for Vitest, and its mutants survive.
  resolve: { alias: { "node:test": "@mark1russell7/rigor-mutation/node-test" } },
  test: { include: ["work/**/*.test.ts"], setupFiles: ["./work/setup/setup.ts"] },
});
