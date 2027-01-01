import { defineConfig } from "tsdown";

// The build for npm: ES modules in build/, with types. The workspace runs the source (main is src/index.ts).
// The root entry reads and writes files, so it runs in Node. The entry propagation uses the OpenTelemetry API only.
// The entries model, metamorphic and arbitrary use fast-check (an optional peer dependency), so the root entry does not load it.
// The entry otel uses the OpenTelemetry SDK (optional peer dependencies), so the other entries do not load it.
// The entry http is a scripted HTTP server on node:http, with no dependency. Its WebSocket routes load the frame codec of
// rigor-proxy (an optional peer dependency) only when a script has them. The entry otlp is a stand-in collector on it.
// The entry http-peer starts a scripted server in another process, and the bin rigor-peer (src/peer-cli.ts) is that process.
// The entry fakes has test fakes of browser objects, with no dependency.
// The entry child starts the child processes and the servers of a test on node:child_process. It has no peer.
// The entry stop runs a program of a test to a stop of a plan of rigor-chaos (an optional peer dependency), so the
// other entries do not load it.
// The entry stop-point is the child side of the entry stop. It imports only node: modules, so a copy of its built
// file works with no packages. The hook build:done stops the build when that file imports another module.
// The entry behavior compares two functions on the draws of rigor-generators (an optional peer dependency), so the
// other entries do not load it.
// The entry xmpp is a scripted XMPP server on node:net and node:tls. It reads the XML of the client with ltx (an
// optional peer dependency), so the other entries do not load it. The entry tls makes the certificates of a TLS server
// of a test with node:crypto, and it has no peer. The entry process-starts counts the starts of node:child_process, and
// the entry git-fixture makes the git repositories of a test with few git starts. They have no dependency.
// The entry folder-fixture copies a folder tree of a test file one time and undoes the writes of each test. It hashes
// with rigor-generators, and it loads the OpenTelemetry API (an optional peer dependency) only when the program has it.
// The entry outcome-pins holds the outcome of each known fail of a suite. It has no import, so it also runs in a browser.
// The entry rigs is the map of the rigs of a test program and its gap query. It uses the constrained coverage of
// rigor-generators (a dependency), so the other entries do not load it.
// The bin rigor-rigs (src/rigs-cli.ts) checks the rig records of a repository. It reads GitHub with the GitHub CLI gh.
// The entry flip runs the flip tests of a gate on node:child_process, and the bin rigor-flip (src/flip-cli.ts) reads them
// from a JSON file. It writes a span only when the program installs @opentelemetry/api (an optional peer dependency).
// The entry test-cpu compares the CPU time and the wall time of each test with its timeout. It imports only types of vitest (an optional
// peer dependency), so a config file can import its reporter. The entry test-cpu/setup is a setup file that imports vitest.
// The entry property-limit sets the time limit of fast-check (an optional peer dependency). The entry property-limit/setup is a setup file for it.
// The entry property-seeds gives each property a new seed from one run seed. The entry property-seeds/setup is a setup file for it.
// The entry test-inputs records the files that a test reads. It and test-inputs/child import only node: modules, because the
// child entry loads in each Node.js child of a test. The entry test-inputs/setup is a setup file that imports vitest.
// The entry test-plan splits the tests of a suite over CI jobs. The entry test-plan/vitest is its sequencer and imports vitest/node.
// The entry warm-pool keeps the slow resources of tests warm. The two load the OpenTelemetry API (an optional peer dependency)
// only when the program has it.
// The entry run-guards refuses fetches, counts disk flushes and limits a try. The entry clock-shift moves the clocks of a process, and
// clock-shift/setup is its preload. They import only node: modules, because each Node.js child of a test can load the preload.
// The entry document is a small page for tests in Node.js, and indexed-db is a fake of IndexedDB and of the locks. They have no dependency.
// The entry program-faults applies a plan of rigor-chaos (an optional peer dependency) to a fake program.
// The entry otel-active adds the async context and the propagator of a host to the entry otel. It uses two more optional peers
// (context-async-hooks and core), so the entry otel does not load it.
// The entry network-quiet waits until a page has no open request. It imports no browser library.
// The entry screen checks the layout width of a page before a screenshot. It imports no browser library.
// The entry awaits reads the source of tests with the parser of vitest/node (an optional peer dependency), so the other entries do not load it.
// The entry temp-folders makes the temporary folders of a test on node: modules only. The entries wait-until and fake-fetch import no
// node: module, so they also run in a browser.
export default defineConfig({
  entry: ["src/index.ts", "src/model.ts", "src/metamorphic.ts", "src/arbitrary.ts", "src/propagation.ts", "src/otel.ts", "src/http.ts", "src/http-peer.ts", "src/peer-cli.ts", "src/otlp.ts", "src/fakes.ts", "src/child.ts", "src/stop.ts", "src/stop-point.ts", "src/behavior.ts", "src/xmpp.ts", "src/tls.ts", "src/process-starts.ts", "src/git-fixture.ts", "src/folder-fixture.ts", "src/outcome-pins.ts", "src/rigs.ts", "src/rigs-cli.ts", "src/flip.ts", "src/flip-cli.ts", "src/test-cpu.ts", "src/test-cpu-setup.ts", "src/property-limit.ts", "src/property-limit-setup.ts", "src/property-seeds.ts", "src/property-seeds-setup.ts", "src/test-inputs.ts", "src/test-inputs-setup.ts", "src/test-inputs-child.ts", "src/test-plan.ts", "src/test-plan-vitest.ts", "src/warm-pool.ts", "src/screen.ts", "src/run-guards.ts", "src/document.ts", "src/indexed-db.ts", "src/program-faults.ts", "src/clock-shift.ts", "src/clock-shift-setup.ts", "src/network-quiet.ts", "src/otel-active.ts", "src/awaits.ts", "src/temp-folders.ts", "src/wait-until.ts", "src/fake-fetch.ts"],
  outDir: "build",
  format: "esm",
  platform: "node",
  fixedExtension: false,
  sourcemap: true,
  dts: true,
  unbundle: true,
  publint: true,
  hooks: {
    "build:done": ({ chunks }) => {
      const point = chunks.find((chunk) => chunk.type === "chunk" && chunk.fileName === "stop-point.js");
      if (point === undefined || point.type !== "chunk") throw new Error("The build has no file stop-point.js.");
      const imports = [...point.imports, ...point.dynamicImports];
      // The file imports node:fs and node:os. A list with no import shows that the check did not read the file.
      if (imports.length === 0) throw new Error("The build gives no imports for stop-point.js, so the check cannot read it.");
      const others = imports.filter((name) => !name.startsWith("node:"));
      if (others.length > 0) throw new Error(`stop-point.js imports ${others.join(", ")}. It imports only node: modules, so a copy works with no packages.`);
    },
  },
});
