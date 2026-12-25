import { defineConfig } from "tsdown";

// The build for npm: ES modules in build/, with types. The workspace runs the source (main is src/index.ts).
// The root entry has no Node imports, so it also runs in a browser. The entries fresh, supervise and speed-gate start child processes, so they are for Node only.
// The entries bandwidth, compute and cpu-profile run in a browser too. The entry bandwidth-node starts threads, so it is for Node only.
// The entry allocated reads the heap statistics of V8, so it is for Node only too.
// The entry cli is the bin rigor-gate-line, the entry stamp-bin is the bin rigor-stamp, and the entry pinned-bin is the bin rigor-pinned, each with the shebang of its source.
export default defineConfig({
  entry: ["src/index.ts", "src/bandwidth.ts", "src/bandwidth-node.ts", "src/compute.ts", "src/code-stamp.ts", "src/fresh.ts", "src/supervise.ts", "src/speed-gate.ts", "src/stamp-gate.ts", "src/cli.ts", "src/stamp-bin.ts", "src/pinned-entry.ts", "src/pinned-bin.ts", "src/file-budget.ts", "src/cpu-profile.ts", "src/test-failures.ts", "src/allocated.ts"],
  outDir: "build",
  format: "esm",
  platform: "neutral",
  fixedExtension: false,
  // The shared chunk of the two entries gets a fixed name, so the API report does not change with each build.
  hash: false,
  sourcemap: true,
  dts: true,
  publint: true,
});
