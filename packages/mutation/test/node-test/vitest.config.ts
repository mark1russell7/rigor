import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The fixture runs through the stand-in, as a lane with the alias does. node-test.test.ts starts it.
export default defineConfig({
  resolve: { alias: { "node:test": fileURLToPath(new URL("../../src/node-test.ts", import.meta.url)) } },
  test: { include: ["*.fixture.ts"], maxWorkers: 1 },
});
