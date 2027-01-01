import { defineConfig } from "tsdown";

// The build for npm: ES modules in build/, with types. The workspace runs the source (main is src/index.ts).
// The library has no Node imports, so it runs in Node and in a browser.
export default defineConfig({
  // The root entry has the seeded random numbers. Each other subject has its own entry (see the exports of package.json).
  entry: ["src/index.ts", "src/covering.ts", "src/hash.ts", "src/recorded.ts", "src/shrink.ts", "src/entries/*.ts"],
  outDir: "build",
  format: "esm",
  platform: "neutral",
  fixedExtension: false,
  sourcemap: true,
  dts: true,
  // One output file for each source file: with `sideEffects: false`, a bundler drops each file that a user does not import.
  unbundle: true,
  publint: true,
});
