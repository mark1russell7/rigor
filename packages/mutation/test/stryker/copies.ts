// Real runs on a lane with copies (copies.json). The mutated package has no test: only the test of a different package
// detects its mutants, so a score of 100 % shows that Stryker reads the copy of that test. One of the two tests is on
// `node:test`, so the score also shows that the stand-in of the entry `/node-test` works in Stryker. Then two faults give exit
// code 1: a lane with no copy of the test, and a setup file that loads the mutated file.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "..", "build", "cli.js");
const lane = join(here, "copies.json");
const pkg = join(here, "pair", "lane");
const setup = join(here, "pair", "setup", "setup.ts");
const setupText = readFileSync(setup, "utf8");
const noTest = join(here, "copies-no-test.json");
const out = mkdtempSync(join(tmpdir(), "stryker-copies-"));

/** This function removes what the check writes into the fixture. */
const clean = (): void => {
  writeFileSync(setup, setupText);
  for (const path of [noTest, out, join(pkg, "work"), join(pkg, "reports"), join(pkg, ".stryker-tmp")]) rmSync(path, { recursive: true, force: true });
};

/** This function writes an error line for GitHub Actions and stops the check. */
const fail = (message: string): never => {
  console.log(`::error::${message}`);
  clean();
  process.exit(1);
};

/** This function starts one command of the CLI. */
const start = (...argv: string[]): { status: number | null; text: string } => {
  const r = spawnSync(process.execPath, [cli, ...argv], { cwd: here, encoding: "utf8" });
  const text = `${r.stdout}${r.stderr}`;
  console.log(text);
  return { status: r.status, text };
};

clean();
const checked = start("load-check", "--collect", "--lane", lane);
if (checked.status !== 0) fail(`load-check --collect on the lane with copies exited with ${String(checked.status)}, not 0.`);

const config = join(out, "stryker.json");
if (start("config", "pair", "--lane", lane, "--concurrency", "1", "--out", config).status !== 0) fail("config of the lane with copies failed.");
const run = spawnSync("pnpm", ["exec", "stryker", "run", config], { cwd: pkg, encoding: "utf8" });
if (run.status !== 0) fail(`Stryker exited with ${String(run.status)}:\n${run.stdout}\n${run.stderr}`);
const score = start("scores", "pair", "--lane", lane, "--test-files");
if (score.status !== 0 || !score.text.startsWith("pair: 100.00 % (4 of 4")) fail("the test of the different package did not detect each mutant of the copies, or the test on node:test did not start.");

writeFileSync(noTest, readFileSync(lane, "utf8").replace('        { "from": "pair/user", "to": "work/user" },\n', ""));
rmSync(join(pkg, "work"), { recursive: true, force: true });
const without = start("load-check", "--collect", "--lane", noTest);
if (without.status !== 1 || !without.text.includes("Vitest finds no test file")) fail("a lane with no copy of the test did not fail.");

writeFileSync(setup, `import "../lib/double.ts";\n${setupText}`);
const loads = start("load-check", "--collect", "--lane", lane);
if (loads.status !== 1 || !loads.text.includes("work/setup/setup.ts: the setup file loads the mutated file work/lib/double.ts")) fail("a setup file that loads the mutated file did not fail.");
if (existsSync(join(pkg, ".stryker-tmp"))) fail("a command did not remove its copy of the folder.");
clean();
console.log("A test of a different package detects the mutants of the copies. A lane with no copy of it fails, and so does a setup file that loads a mutated file.");
