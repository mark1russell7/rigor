// This script gives the gap query of the map of the rigs in docs/rigs.json, as JSON.
//
//   node scripts/rig-map.ts                      writes the report to the standard output
//   node scripts/rig-map.ts --out rig-map.json   writes the report to a file
//   node scripts/rig-map.ts --local ..           reads the sources from the checkouts next to this repository
//
// The map names its sources: the files of rig records in other repositories. The script reads each source from the main
// branch on GitHub with the GitHub CLI (gh api), or from a local checkout with --local. A source that gives no good records
// is a problem of the report.
//
// The report has the counts of each state, the gaps, the combinations that only one gated rig holds, the problems of the
// map, five matrices for a heat map, and three run plans: few runs that hold each pair that the gated rigs, the built rigs
// or all rigs hold.
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";
import { CELL_STATES, joinRigs, readRigSources, rigCoverage, rigMatrix, rigPlan, type PlanFrom, type RigMap, type RigSource } from "../packages/testkit/src/rigs.ts";

const { values: flags } = parseArgs({ options: { out: { type: "string" }, local: { type: "string" } }, strict: true });

const run = promisify(execFile);
/** This function reads one source: from the checkout of its repository with --local, or from GitHub. */
const read = async (source: RigSource): Promise<string> => {
  if (flags.local !== undefined) return readFile(join(flags.local, source.repo.split("/")[1]!, source.path), "utf8");
  const { stdout } = await run("gh", ["api", "-H", "Accept: application/vnd.github.raw", `repos/${source.repo}/contents/${source.path}`], { maxBuffer: 1 << 24 });
  return stdout;
};

const own = JSON.parse(await readFile(new URL("../docs/rigs.json", import.meta.url), "utf8")) as RigMap;
const joined = joinRigs(own, await readRigSources(own, read));
const map = joined.map;
const coverage = rigCoverage(map);
const problems = [...joined.problems, ...coverage.problems];
const matrix = (rows: string, columns: string) => ({
  rows: map.dimensions[rows],
  columns: map.dimensions[columns],
  squares: rigMatrix(map, rows, columns).map((row) => row.map((square) => ({ state: square.state, rigs: square.rigs }))),
});
const plan = (from: PlanFrom) => {
  const { strength, cells, tuples, runs } = rigPlan(map, { from });
  return { strength, cells, tuples, runs: runs.map((run) => ({ rig: run.rig, key: run.key })) };
};
const report = {
  format: "rigor-rig-report/1",
  states: CELL_STATES,
  dimensions: map.dimensions,
  sources: own.sources ?? [],
  rigs: map.rigs.map((rig) => ({ id: rig.id, title: rig.title, repo: rig.repo, path: rig.path, runs: rig.runs, state: rig.state, gated: rig.gated, note: rig.note })),
  strength: coverage.strength,
  tuples: coverage.tuples,
  infeasible: coverage.infeasible,
  counts: coverage.counts,
  gaps: coverage.gaps.map((cell) => cell.key),
  single: coverage.single,
  problems,
  matrices: {
    "fault-env": matrix("fault", "env"),
    "fault-layer": matrix("fault", "layer"),
    "env-layer": matrix("env", "layer"),
    "fault-load": matrix("fault", "load"),
    "env-load": matrix("env", "load"),
  },
  plans: { gated: plan("gated"), built: plan("built"), all: plan("all") },
};
const text = `${JSON.stringify(report, null, 2)}\n`;
if (flags.out !== undefined) await writeFile(flags.out, text);
else process.stdout.write(text);
if (problems.length > 0) {
  process.stderr.write(`The map has ${problems.length} problems:\n${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
  process.exitCode = 1;
}
