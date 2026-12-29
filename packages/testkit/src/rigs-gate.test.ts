// The gate probe: a gated rig names its gate, and a pull request that changes its code starts a job of the gate.
import { describe, expect, it } from "vitest";
import { gateFiles, gateProblems, passesPathFilter, rigPaths, workflowsStartedBy, type GateJob, type GateWorkflow } from "./rigs-gate.ts";
import type { Rig } from "./rigs.ts";

const CHANGES = "mark1russell7/template/.github/actions/changes@4605cac4db7763867688c1461973008a85002fa6";
const work = (id: string, condition = ""): GateJob => ({ id, if: condition, uses: "", steps: [{ uses: "", with: {} }] });
const changes = (paths: string, ignore?: string): GateJob => ({
  id: "changes",
  if: "",
  uses: "",
  steps: [{ uses: CHANGES, with: ignore === undefined ? { paths } : { paths, "paths-ignore": ignore } }],
});
const workflow = (file: string, triggers: string[], jobs: GateJob[], filters: GateWorkflow["filters"] = {}): GateWorkflow => ({ file, triggers, filters, jobs });
const rig = (fields: Partial<Rig>): Rig => ({ id: "demo.rig", state: "built", gated: true, cells: [], ...fields });

describe("passesPathFilter", () => {
  it("takes the last pattern that matches, and a pattern with ! takes a file out again", () => {
    expect(passesPathFilter("packages/kind/src/a.ts", ["packages/kind/**"], undefined)).toBe(true);
    expect(passesPathFilter("packages/kind/docs/a.md", ["packages/kind/**", "!packages/kind/docs/**"], undefined)).toBe(false);
    expect(passesPathFilter("packages/kind/docs/a.md", ["packages/kind/**", "!packages/kind/docs/**", "**/*.md"], undefined)).toBe(true);
    expect(passesPathFilter("docs/a.md", undefined, ["docs/**"])).toBe(false);
    expect(passesPathFilter("src/a.ts", undefined, undefined)).toBe(true);
    // * does not match a slash
    expect(passesPathFilter("packages/kind/a.ts", ["packages/*"], undefined)).toBe(false);
  });
});

describe("gateFiles and rigPaths", () => {
  it("reads ci:<file> entries and the parts of path", () => {
    const one = rig({ runs: ["local", "ci:ci.yml (proxy-net.yml)", "ci:cells.yml", "ci"], path: "packages/proxy, packages/chaos" });
    expect(gateFiles(one)).toEqual(["ci.yml", "cells.yml"]);
    expect(rigPaths(one)).toEqual(["packages/proxy", "packages/chaos"]);
  });
});

describe("gateProblems", () => {
  it("finds a gate that starts only on a change of its own workflow file (the case of kind.yml)", () => {
    const kind = workflow("kind.yml", ["workflow_dispatch", "pull_request"], [changes(".github/workflows/kind.yml"), work("kind", "needs.changes.outputs.match == 'true'")]);
    const problems = gateProblems(rig({ id: "systems.kind", runs: ["ci:kind.yml"], path: "packages/kind" }), [kind]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("A pull request that changes packages/kind starts no job of kind.yml");
    const fixed = workflow("kind.yml", ["pull_request"], [changes(".github/workflows/kind.yml\npackages/kind/**"), work("kind")]);
    expect(gateProblems(rig({ runs: ["ci:kind.yml"], path: "packages/kind" }), [fixed])).toEqual([]);
  });

  it("gates only the jobs that read the action changes, not each job of the workflow (the case of ci.yml of this repository)", () => {
    const speed = work("speed", "needs.changes.outputs.match == 'true'");
    const shared = { id: "ci", if: "", uses: "mark1russell7/template/.github/workflows/reusable-ci.yml@main", steps: [] };
    const one = rig({ runs: ["ci:ci.yml"], path: "packages/proxy" });
    const filter = changes("packages/chaos/src/**");
    expect(gateProblems(one, [workflow("ci.yml", ["pull_request"], [shared, filter, speed])])).toEqual([]);
    expect(gateProblems(one, [workflow("ci.yml", ["pull_request"], [filter, speed])])).toHaveLength(1);
    // Two jobs with the action: each one gates only the jobs that read it.
    const second = { ...changes("packages/proxy/**"), id: "proxy-files" };
    const both = (id: string) => workflow("ci.yml", ["pull_request"], [filter, second, work("run", `needs.${id}.outputs.match == 'true'`)]);
    expect(gateProblems(one, [both("proxy-files")])).toEqual([]);
    expect(gateProblems(one, [both("changes")])).toHaveLength(1);
  });

  it("does not count a job that waits for a gated job, or a job that only reports the results of other jobs", () => {
    const filter = changes("packages/chaos/**");
    const build = work("build", "needs.changes.outputs.match == 'true'");
    const after: GateJob = { ...work("test"), needs: ["build"] };
    const report: GateJob = { ...work("ci-ok", "${{ !cancelled() }}"), needs: ["changes", "build", "test"] };
    const flow = workflow("ci.yml", ["pull_request"], [filter, build, after, report]);
    expect(gateProblems(rig({ runs: ["ci:ci.yml"], path: "packages/proxy" }), [flow])).toHaveLength(1);
    expect(gateProblems(rig({ runs: ["ci:ci.yml"], path: "packages/chaos" }), [flow])).toEqual([]);
    // A job that waits for a job with no filter starts, also when that job has a status function in its condition.
    const chain = workflow("ci.yml", ["pull_request"], [filter, work("first"), { ...work("ci", "${{ !cancelled() }}"), needs: ["first"] }, { ...work("test"), needs: ["ci"] }]);
    expect(gateProblems(rig({ runs: ["ci:ci.yml"], path: "packages/proxy" }), [chain])).toEqual([]);
    const free = workflow("ci.yml", ["pull_request"], [filter, work("lint"), { ...work("test"), needs: ["lint", "changes"] }]);
    expect(gateProblems(rig({ runs: ["ci:ci.yml"], path: "packages/proxy" }), [free])).toEqual([]);
  });

  it("follows a workflow with no pull request event to its caller (the case of capacity lab.yml)", () => {
    const lab = workflow("lab.yml", ["workflow_dispatch", "schedule", "workflow_call", "push"], [work("plans")]);
    const caller = workflow("pull-request.yml", ["pull_request"], [{ id: "lab", if: "", uses: "./.github/workflows/lab.yml", steps: [] }]);
    const one = rig({ runs: ["ci:lab.yml"], path: "packages/lab" });
    expect(gateProblems(one, [lab, caller])).toEqual([]);
    expect(gateProblems(one, [lab])[0]).toContain("starts no job of lab.yml");
  });

  it("reads the path filter of the pull request event (the case of wirelab rig.yml)", () => {
    const filtered = (paths: string[]) => workflow("rig.yml", ["pull_request", "schedule"], [work("probe")], { pull_request: { paths } });
    const one = rig({ runs: ["ci:rig.yml"], path: "packages/rig" });
    expect(gateProblems(one, [filtered(["packages/rig/**", ".github/workflows/rig.yml"])])).toEqual([]);
    expect(gateProblems(one, [filtered([".github/workflows/rig.yml"])])).toHaveLength(1);
  });

  it("skips a job whose condition excludes the pull request event, with mayRun", () => {
    const flow = workflow("cells.yml", ["pull_request", "schedule"], [work("cells", "github.event_name == 'schedule'")]);
    const mayRun = (condition: string, event: string): boolean => !condition.includes("event_name == 'schedule'") || event === "schedule";
    const one = rig({ runs: ["ci:cells.yml"], path: "packages/harness" });
    expect(gateProblems(one, [flow], { mayRun })).toHaveLength(1);
    expect(gateProblems(one, [flow])).toEqual([]);
  });

  it("does not count a workflow with only the job changes, or a job of another workflow", () => {
    const only = workflow("gate.yml", ["pull_request"], [changes("**")]);
    const other = workflow("ci.yml", ["pull_request"], [work("test")]);
    expect(gateProblems(rig({ runs: ["ci:gate.yml"], path: "src" }), [only, other])).toHaveLength(1);
    expect([...workflowsStartedBy("src/index.ts", [only, other])]).toEqual(["ci.yml"]);
  });

  it("gives a problem for no named workflow, a missing file and no path, and none for a rig with no gate", () => {
    expect(gateProblems(rig({ id: "systems.clock", runs: ["local", "ci"], path: "packages/algebra" }), [])).toEqual([
      'The gated rig "systems.clock" names no workflow of its gate. Write "ci:<file>" in its runs.',
    ]);
    const problems = gateProblems(rig({ runs: ["ci:gone.yml"] }), [workflow("ci.yml", ["pull_request"], [work("test")])]);
    expect(problems).toEqual([
      'The gated rig "demo.rig" names ci:gone.yml, and its repository has no workflow .github/workflows/gone.yml.',
      'The gated rig "demo.rig" has no path, so no change of its code is known to start its gate.',
    ]);
    expect(gateProblems(rig({ gated: false, runs: [] }), [])).toEqual([]);
    expect(gateProblems(rig({ state: "planned", runs: [] }), [])).toEqual([]);
  });

  it("reads paths-ignore of the action changes", () => {
    const flow = workflow("ci.yml", ["pull_request"], [changes("**", "docs/**"), work("test", "needs.changes.outputs.match == 'true'")]);
    expect(gateProblems(rig({ runs: ["ci:ci.yml"], path: "docs" }), [flow])).toHaveLength(1);
    expect(gateProblems(rig({ runs: ["ci:ci.yml"], path: "src" }), [flow])).toEqual([]);
  });
});
