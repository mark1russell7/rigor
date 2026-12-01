// This script gives the gap query of the map of the rigs in docs/rigs.json, as JSON.
//
//   node scripts/rig-map.ts                      writes the report to the standard output
//   node scripts/rig-map.ts --out rig-map.json   writes the report to a file
//
// The report has the counts of each state, the gaps, the combinations that only one gated rig holds, the problems of the
// map, five matrices for a heat map, and three run plans: few runs that hold each pair that the gated rigs, the built rigs
// or all rigs hold.
import { readFileSync, writeFileSync } from "node:fs";
import { CELL_STATES, rigCoverage, rigMatrix, rigPlan, type PlanFrom, type RigMap } from "../packages/testkit/src/rigs.ts";

const args = process.argv.slice(2);
if (args.length !== 0 && (args.length !== 2 || args[0] !== "--out")) throw new Error(`Give no flag, or the flag --out with a file. Not ${args.join(" ")}.`);

const map = JSON.parse(readFileSync(new URL("../docs/rigs.json", import.meta.url), "utf8")) as RigMap;
const coverage = rigCoverage(map);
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
  rigs: map.rigs.map((rig) => ({ id: rig.id, title: rig.title, repo: rig.repo, path: rig.path, runs: rig.runs, state: rig.state, gated: rig.gated, note: rig.note })),
  strength: coverage.strength,
  tuples: coverage.tuples,
  infeasible: coverage.infeasible,
  counts: coverage.counts,
  gaps: coverage.gaps.map((cell) => cell.key),
  single: coverage.single,
  problems: coverage.problems,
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
if (args.length === 2) writeFileSync(args[1]!, text);
else process.stdout.write(text);
if (coverage.problems.length > 0) {
  process.stderr.write(`The map has ${coverage.problems.length} problems:\n${coverage.problems.map((problem) => `- ${problem}`).join("\n")}\n`);
  process.exitCode = 1;
}
