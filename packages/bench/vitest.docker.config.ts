import { defineConfig } from "vitest/config";

// The tests of the workflow bench-docker.yml. They start real Docker containers, so they run only in CI.
export default defineConfig({
  test: {
    include: ["src/**/*.docker.test.ts"],
    testTimeout: 180_000,
  },
});
