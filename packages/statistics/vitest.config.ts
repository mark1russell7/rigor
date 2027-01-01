import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // A run with RIGOR_PROPERTY_SEED gives each property test a new seed. A usual run keeps the fixed seeds.
    setupFiles: ["@mark1russell7/rigor-testkit/property-seeds/setup"],
    // Each test has a limit of 20 s, in place of the 5 s of vitest. A test with a limit of its own keeps it.
    // On CI, the slowest test with no limit of its own takes 4.4 s, and a slow runner takes twice the time.
    testTimeout: 20_000,
  },
});
