// Real runs of load-check --collect on the fixture package of parts.json. The clean package passes, each part starts
// its test file, and the runner file names its Vitest. Then each fault in a test file gives exit code 1, the name of
// the file and its reason. Last, a lane that runs in place reads a file outside the folder, and passes.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "..", "build", "cli.js");
const lane = join(here, "parts.json");
const src = join(here, "parts", "src");
const out = mkdtempSync(join(tmpdir(), "load-collect-"));
const runner = join(out, "runner.json");
const MISSING = "rigor-mutation-missing-package";
const TEST = 'import { expect, it } from "vitest";\n\nit("passes", () => {\n  expect(1).toBe(1);\n});\n';

/** The files that a fault writes. The function fail removes them before it stops the check. */
const written = new Set<string>();

/** This function writes an error line for GitHub Actions and stops the check. */
const fail = (message: string): never => {
  console.log(`::error::${message}`);
  for (const file of written) rmSync(file, { force: true });
  process.exit(1);
};

/** This function starts load-check --collect on the fixture package. */
const check = (laneFile = lane): { status: number | null; text: string } => {
  const r = spawnSync(process.execPath, [cli, "load-check", "two", "--collect", "--lane", laneFile, "--runner", runner], { cwd: here, encoding: "utf8" });
  const text = `${r.stdout}${r.stderr}`;
  console.log(text);
  return { status: r.status, text };
};

const clean = check();
if (clean.status !== 0) fail(`load-check --collect on the clean package exited with ${String(clean.status)}, not 0.`);
if (!/^load-check two: Vitest \S+ loads 2 test files in a copy of parts, and the selections start each one$/m.test(clean.text)) {
  fail("load-check --collect did not load the 2 test files of the package in a copy, or a part did not start its test file.");
}
if (existsSync(join(here, "parts", ".stryker-tmp"))) fail("load-check --collect did not remove its copy of the folder.");
const runners = JSON.parse(readFileSync(runner, "utf8")) as Record<string, { version?: string; path?: string }>;
const two = runners["two"];
if (typeof two?.version !== "string" || !two.path?.endsWith("/dist/node.js")) fail(`the runner file does not name the Vitest of the package: ${JSON.stringify(runners)}`);

/** Each fault: its files, its lane when it is not parts.json, and the texts that the output must hold. */
const faults: { name: string; files: Record<string, string>; lane?: string; expect: string[] }[] = [
  { name: "a missing package, direct", files: { "flip.test.ts": `import "${MISSING}";\n${TEST}` }, expect: ["flip.test.ts: the file does not load", MISSING] },
  {
    name: "a missing package through a helper",
    files: { "flip.test.ts": `import "./flip-helper.ts";\n${TEST}`, "flip-helper.ts": `import "${MISSING}";\n` },
    expect: ["flip.test.ts: the file does not load", MISSING],
  },
  { name: "a test file with no test", files: { "flip.test.ts": "export {};\n" }, expect: ["flip.test.ts: the file holds no test"] },
  {
    // The file loads, but the related mode does not follow the import, so no part starts it.
    name: "a dynamic import of a module of the package by a computed path",
    files: { "flip.test.ts": `import { expect, it } from "vitest";\nconst { add } = (await import(["./add", "ts"].join("."))) as { add: (a: number, b: number) => number };\nit("adds", () => {\n  expect(add(1, 2)).toBe(3);\n});\n` },
    expect: ["src/flip.test.ts:2: a dynamic import with a computed path", "src/flip.test.ts: no selection starts the file"],
  },
  { name: "a test file that loads no file of a part", files: { "flip.test.ts": TEST }, expect: ["src/flip.test.ts: no selection starts the file"] },
  {
    // The path finds parts.json from the folder of the package, but not from the copy. The static check does not read a computed path.
    name: "a path that finds a file only in the folder of the package",
    files: { "flip.test.ts": `await import(["..", "..", "parts.json"].join("/"));\n${TEST}` },
    expect: ["flip.test.ts: the file does not load", "parts.json"],
  },
  {
    // The lane gives Stryker the ignorePatterns ["/src/flip-data.ts"]. The file is in the folder, but not in the sandbox.
    name: "a file that a test loads and that the ignorePatterns of Stryker leave out",
    files: { "flip.test.ts": `import { data } from "./flip-data.ts";\n${TEST}it("reads the data", () => {\n  expect(data).toBe(1);\n});\n`, "flip-data.ts": "export const data = 1;\n" },
    lane: join(here, "parts-ignore.json"),
    expect: ["flip.test.ts: the file does not load", "flip-data"],
  },
  {
    // The test files share a worker, so the coverage of each test is not complete.
    name: "a Vitest config with shared workers",
    files: { "../vitest.config.ts": "export default { test: { isolate: false } };\n" },
    expect: ['the Vitest config has "isolate": false'],
  },
];

for (const fault of faults) {
  for (const [file, text] of Object.entries(fault.files)) {
    written.add(join(src, file));
    writeFileSync(join(src, file), text);
  }
  try {
    const bad = check(fault.lane);
    if (bad.status !== 1) fail(`${fault.name}: load-check --collect exited with ${String(bad.status)}, not 1.`);
    for (const text of [...fault.expect, "No read: 1 packages"]) if (!bad.text.includes(text)) fail(`${fault.name}: the output does not hold "${text}".`);
  } finally {
    for (const file of Object.keys(fault.files)) rmSync(join(src, file), { force: true });
  }
  console.log(`${fault.name}: exit code 1, with the file and the reason.`);
}
/** The changes that a lane with a field of Stryker permits: the files, the lane, and the text of the pass. */
const passes: { name: string; files: Record<string, string>; lane: string; expect: string }[] = [
  {
    name: "a path that leaves the folder, in a run in place",
    files: { "flip.test.ts": `import lane from "../../parts.json" with { type: "json" };\nimport { expect, it } from "vitest";\nimport { add } from "./add.ts";\n\nit("adds", () => {\n  expect(add(1, Object.keys(lane.packages).length)).toBe(2);\n});\n` },
    lane: join(here, "parts-in-place.json"),
    expect: "loads 3 test files in parts, and the selections start each one",
  },
  {
    // No part starts flip.test.ts, and the run of Stryker does not start it either, because the config leaves it out.
    name: "a test file that the Vitest config leaves out",
    files: { "flip.test.ts": TEST, "../vitest.config.ts": 'export default { test: { exclude: ["src/flip.test.ts"] } };\n' },
    lane,
    expect: "not expected of the package: 1 test files that the Vitest config of two leaves out",
  },
  {
    name: "shared workers with the coverage of all tests",
    files: { "../vitest.config.ts": "export default { test: { isolate: false } };\n" },
    lane: join(here, "parts-all.json"),
    expect: "loads 2 test files in a copy of parts, and the selections start each one",
  },
];
for (const pass of passes) {
  for (const [file, text] of Object.entries(pass.files)) {
    written.add(join(src, file));
    writeFileSync(join(src, file), text);
  }
  try {
    const good = check(pass.lane);
    if (good.status !== 0) fail(`${pass.name}: load-check --collect exited with ${String(good.status)}, not 0.`);
    if (!good.text.includes(pass.expect)) fail(`${pass.name}: the output does not hold "${pass.expect}".`);
    if (!existsSync(join(src, "add.ts"))) fail(`${pass.name}: load-check --collect removed the folder of the package.`);
  } finally {
    for (const file of Object.keys(pass.files)) rmSync(join(src, file), { force: true });
  }
  console.log(`${pass.name}: exit code 0.`);
}
rmSync(out, { recursive: true, force: true });
console.log("load-check --collect passes the clean package. It fails each test file that does not load in the copy, holds no test or that no part starts.");
