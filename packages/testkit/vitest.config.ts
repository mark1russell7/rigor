import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Each property stops after the time limit, and a stop is a failure (see the entry property-limit).
    setupFiles: ["./src/property-limit-setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Each test has a limit of 20 s, in place of the 5 s of vitest. A test with a limit of its own keeps it.
    // On CI, the slowest test with no limit of its own takes 4.4 s, and a slow runner takes twice the time.
    testTimeout: 20_000,
  },
});
