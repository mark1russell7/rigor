import { defineConfig } from "vitest/config";

// The entries on fast-check accept its versions 4 and 5, so their tests run with each one. The development version is 5, and
// the package fast-check-4 is version 4 under another name. Thus one install and one `pnpm test` cover the two versions.
export default defineConfig({
  test: {
    // Each property stops after the time limit, and a stop is a failure (see the entry property-limit).
    setupFiles: ["./src/property-limit-setup.ts"],
    // Each test has a limit of 20 s, in place of the 5 s of vitest. A test with a limit of its own keeps it.
    // On CI, the slowest test with no limit of its own takes 4.4 s, and a slow runner takes twice the time.
    testTimeout: 20_000,
    projects: [
      {
        extends: true,
        test: { name: "fast-check 5", include: ["src/**/*.{test,spec}.{ts,tsx}"], provide: { fastCheckMajor: 5 } },
      },
      {
        extends: true,
        resolve: { alias: { "fast-check": "fast-check-4" } },
        test: {
          name: "fast-check 4",
          include: ["src/{arbitrary,fast-check-versions,metamorphic,model*,property-limit}.test.ts"],
          provide: { fastCheckMajor: 4 },
        },
      },
    ],
  },
});
