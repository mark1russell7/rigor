// This script gives the gap query of the map of the rigs in docs/rigs.json, as JSON.
//
//   node scripts/rig-map.ts                      writes the report to the standard output
//   node scripts/rig-map.ts --out rig-map.json   writes the report to a file
//   node scripts/rig-map.ts --local ..           reads the sources from the checkouts next to this repository
//   node scripts/rig-map.ts --baseline docs/rig-baseline.json            compares the coverage with the baseline
//   node scripts/rig-map.ts --baseline docs/rig-baseline.json --update   writes the coverage as the new baseline
//   node scripts/rig-map.ts --map mark1russell7/wirelab:docs/probe-map.json   gives the report of a second map
//
// The map names its sources: the files of rig records in other repositories. The script reads each source from the main
// branch on GitHub with the GitHub CLI (gh api), or from a local checkout with --local. A source that gives no good records
// is a problem of the report.
//
// The report has the counts of each state, the gaps, the combinations that only one gated rig holds, the problems of the
// map, five matrices for a heat map, and three run plans: few runs that hold each pair that the gated rigs, the built rigs
// or all rigs hold.
//
// With --baseline, the script compares the coverage with a baseline of the state of each combination. A combination that is
// worse, a combination that the space lost and a new gap fail the run. A gain passes, and the script asks for an update.
//
// With --map <owner/name:path>, the script reads a second map from another repository, by gh api or from --local. A second
// map has its own dimensions. The report has a matrix only for the pairs of dimensions that the map has. The values of env
// in the second map must be values of env in docs/rigs.json. A different value is a problem of the report.
//
// The gate probe reads the workflows of the repository of each gated rig, with one GraphQL read of each repository, or from
// --local. A gated rig whose code a pull request can change with no start of its gate is a problem of the report.
import { execFile } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { mayRun, parseWorkflow } from "@mark1russell7/conventions";
import { CELL_STATES, checkRigBaseline, gateProblems, type GateWorkflow, compareCoverage, joinRigs, readRigSources, rigBaseline, rigCoverage, rigMatrix, rigPlan, sharedWordProblems, type CellChange, type CoverageChange, type PlanFrom, type RigBaseline, type RigMap, type RigSource } from "../packages/testkit/src/rigs.ts";

const { values: flags } = parseArgs({ options: { out: { type: "string" }, local: { type: "string" }, map: { type: "string" }, baseline: { type: "string" }, update: { type: "boolean" } }, strict: true });

const run = promisify(execFile);
/** This function reads one source: from the checkout of its repository with --local, or from GitHub. */
const read = async (source: RigSource): Promise<string> => {
  if (flags.local !== undefined) return readFile(join(flags.local, source.repo.split("/")[1]!, source.path), "utf8");
  const { stdout } = await run("gh", ["api", "-H", "Accept: application/vnd.github.raw", `repos/${source.repo}/contents/${source.path}`], { maxBuffer: 1 << 24 });
  return stdout;
};

/** This function reads the map that --map names, as `<owner>/<name>:<path>`. */
const second = (spec: string): RigSource => {
  const at = spec.indexOf(":");
  const repo = spec.slice(0, at);
  if (at < 0 || !/^[\w.-]+\/[\w.-]+$/.test(repo) || at === spec.length - 1) throw new Error(`rig-map: --map is <owner>/<name>:<path>, not "${spec}".`);
  return { repo, path: spec.slice(at + 1) };
};

const main = JSON.parse(await readFile(new URL("../docs/rigs.json", import.meta.url), "utf8")) as RigMap;
const own = flags.map === undefined ? main : (JSON.parse(await read(second(flags.map))) as RigMap);
const joined = joinRigs(own, await readRigSources(own, read));
const map = joined.map;
const coverage = rigCoverage(map);
// A second map keeps the env words of the main map, thus the two maps name each environment with one word.
const shared = flags.map === undefined ? [] : sharedWordProblems(own, main, "env").map((problem) => `${problem} The other map is docs/rigs.json.`);
/**
 * This function reads the workflows of a repository: of this repository from its checkout, of another from its checkout with
 * --local, or else from its default branch on GitHub.
 */
const workflowsOf = async (repo: string): Promise<GateWorkflow[]> => {
  const texts: [string, string][] = [];
  const here = repo === "mark1russell7/rigor";
  if (here || flags.local !== undefined) {
    const folder = here ? fileURLToPath(new URL("../.github/workflows", import.meta.url)) : join(flags.local!, repo.split("/")[1]!, ".github", "workflows");
    for (const file of (await readdir(folder)).filter((name) => /\.ya?ml$/.test(name))) texts.push([file, await readFile(join(folder, file), "utf8")]);
  } else {
    const [owner, name] = repo.split("/");
    const query = "query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { object(expression: \"HEAD:.github/workflows\") { ... on Tree { entries { name object { ... on Blob { text } } } } } } }";
    const { stdout } = await run("gh", ["api", "graphql", "-f", `query=${query}`, "-F", `owner=${owner!}`, "-F", `name=${name!}`], { maxBuffer: 1 << 24 });
    const entries = (JSON.parse(stdout) as { data: { repository: { object: { entries?: { name: string; object: { text?: string } }[] } | null } } }).data.repository.object?.entries ?? [];
    for (const entry of entries) if (/\.ya?ml$/.test(entry.name) && entry.object.text !== undefined) texts.push([entry.name, entry.object.text]);
  }
  return texts.map(([file, text]) => parseWorkflow(file, text));
};
// The gate probe: a rig with a gate names the workflow of its gate, and a change of its code starts a job of it.
const gated = flags.map === undefined ? map.rigs.filter((rig) => rig.state === "built" && rig.gated) : [];
const gates: string[] = [];
for (const repo of [...new Set(gated.map((rig) => rig.repo ?? "mark1russell7/rigor"))]) {
  const workflows = await workflowsOf(repo);
  for (const rig of gated.filter((one) => (one.repo ?? "mark1russell7/rigor") === repo)) gates.push(...gateProblems(rig, workflows, { mayRun }));
}
const problems = [...joined.problems, ...coverage.problems, ...shared, ...gates];
const matrix = (rows: string, columns: string) => ({
  rows: map.dimensions[rows],
  columns: map.dimensions[columns],
  squares: rigMatrix(map, rows, columns).map((row) => row.map((square) => ({ state: square.state, rigs: square.rigs }))),
});
// The pairs of the main map, then each other pair of the map with a dimension that the main pairs do not name.
const MAIN_PAIRS: readonly (readonly [string, string])[] = [["fault", "env"], ["fault", "layer"], ["env", "layer"], ["fault", "load"], ["env", "load"]];
const names = Object.keys(map.dimensions);
const named = new Set(MAIN_PAIRS.flat());
const pairs = [
  ...MAIN_PAIRS.filter(([rows, columns]) => names.includes(rows) && names.includes(columns)),
  ...names.flatMap((rows, i) => names.slice(i + 1).filter((columns) => !named.has(rows) || !named.has(columns)).map((columns) => [rows, columns] as const)),
];
const plan = (from: PlanFrom) => {
  const { strength, cells, tuples, runs } = rigPlan(map, { from });
  return { strength, cells, tuples, runs: runs.map((run) => ({ rig: run.rig, key: run.key })) };
};
const report = {
  format: "rigor-rig-report/1",
  ...(flags.map === undefined ? {} : { map: flags.map }),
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
  matrices: Object.fromEntries(pairs.map(([rows, columns]) => [`${rows}-${columns}`, matrix(rows, columns)])),
  plans: { gated: plan("gated"), built: plan("built"), all: plan("all") },
};
if (flags.update === true && flags.baseline === undefined) throw new Error("rig-map: --update needs --baseline <file>.");
let change: CoverageChange | undefined;
if (flags.baseline !== undefined && flags.update === true) {
  if (problems.length === 0) await writeFile(flags.baseline, `${JSON.stringify(rigBaseline(coverage), null, 2)}\n`);
} else if (flags.baseline !== undefined) {
  const baseline = JSON.parse(await readFile(flags.baseline, "utf8")) as unknown;
  const bad = checkRigBaseline(baseline);
  change = bad.length > 0 ? { worse: [], better: [], added: [], removed: [], problems: bad, holds: false } : compareCoverage(baseline as RigBaseline, coverage);
}
const text = `${JSON.stringify(change === undefined ? report : { ...report, baseline: change }, null, 2)}\n`;
if (flags.out !== undefined) await writeFile(flags.out, text);
else process.stdout.write(text);
if (problems.length > 0) {
  process.stderr.write(`The map has ${problems.length} problems:\n${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
  process.exitCode = 1;
}
if (change !== undefined) {
  const lines = (title: string, changes: readonly CellChange[]): string[] =>
    changes.length === 0 ? [] : [`${title} (${String(changes.length)}):`, ...changes.map((c) => `- ${c.key}: ${c.from ?? "none"} -> ${c.to ?? "none"}`)];
  const update = `node scripts/rig-map.ts --baseline ${flags.baseline!} --update`;
  const out = [
    ...change.problems.map((problem) => `- ${problem}`),
    ...lines("Worse than the baseline", change.worse),
    ...lines("Lost from the space", change.removed),
    ...lines("New gaps", change.added.filter((c) => c.to === "gap")),
    ...lines("Better than the baseline", change.better),
    ...lines("New and held", change.added.filter((c) => c.to !== "gap")),
  ];
  if (!change.holds) {
    process.stderr.write(`The coverage does not hold the baseline ${flags.baseline!}:\n${out.join("\n")}\nTo accept the change, start: ${update}\n`);
    process.exitCode = 1;
  } else if (out.length > 0) {
    process.stderr.write(`The coverage holds the baseline ${flags.baseline!}, and it changed:\n${out.join("\n")}\nTo keep the gain, start: ${update}\n`);
  }
}
