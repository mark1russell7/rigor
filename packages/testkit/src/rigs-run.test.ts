import { describe, expect, it } from "vitest";
import { RIG_MAP_FORMAT, RIG_RECORDS_FORMAT, type Rig, type RigMap, type RigSource } from "./rigs.ts";
import { runRigs, type RigsIo } from "./rigs-run.ts";

const lab: Rig = { id: "lab", state: "built", gated: false, cells: [{ env: ["container"], fault: ["loss"] }] };
const map: RigMap = {
  format: RIG_MAP_FORMAT,
  dimensions: { env: ["process", "container"], fault: ["delay", "loss"] },
  rigs: [{ id: "proxy", state: "built", gated: true, cells: [{ env: ["process", "container"], fault: ["delay"] }] }],
  sources: [{ repo: "acme/lab", path: "docs/rigs.json" }],
};
const file = (rigs: unknown[]): string => JSON.stringify({ format: RIG_RECORDS_FORMAT, rigs });

/** This function gives a fake input and output: the files of GitHub, one local file, and the text that the run writes. */
function fake(local: string | undefined, env: Record<string, string> = { GITHUB_REPOSITORY: "acme/lab" }) {
  const reads: string[] = [];
  const out = { stdout: "", stderr: "", summary: "" };
  const io: RigsIo = {
    read: async (source: RigSource, ref?: string) => {
      reads.push(`${source.repo}:${source.path}@${ref ?? "default"}`);
      if (source.repo === "mark1russell7/rigor") return JSON.stringify(map);
      if (source.repo === "acme/lab") return file([lab]);
      throw new Error("404 Not Found");
    },
    readLocal: async (path) => {
      if (local === undefined || path !== "docs/rigs.json") throw new Error(`ENOENT: ${path}`);
      return local;
    },
    stdout: (text) => (out.stdout += text),
    stderr: (text) => (out.stderr += text),
    env,
    summary: async (markdown) => {
      out.summary += markdown;
    },
  };
  return { io, out, reads };
}

describe("runRigs", () => {
  it("reads the map on main and each source on its default branch, and holds a file that gains a gate", async () => {
    const { io, out, reads } = fake(file([{ ...lab, gated: true }]));
    expect(await runRigs(["check"], io)).toBe(0);
    expect(reads).toEqual(["mark1russell7/rigor:docs/rigs.json@main", "acme/lab:docs/rigs.json@default"]);
    expect(out.stdout).toContain("The change of acme/lab/docs/rigs.json holds the coverage of the rigs.");
    expect(out.stdout).toContain("- env=container&fault=loss: ungated to gated");
    expect(out.stdout).toContain("Update docs/rig-baseline.json of mark1russell7/rigor to keep the gain.");
    expect(out.summary).toContain("### The rig records of acme/lab/docs/rigs.json");
  });

  it("fails a file that loses a combination, a file with a problem, and a missing local file", async () => {
    const lost = fake(file([]));
    expect(await runRigs(["check"], lost.io)).toBe(1);
    expect(lost.out.stderr).toContain("Worse (1):\n- env=container&fault=loss: ungated to gap");
    const bad = fake(file([{ ...lab, cells: [{ env: ["mars"], fault: ["loss"] }] }]));
    expect(await runRigs(["check"], bad.io)).toBe(1);
    expect(bad.out.stderr).toContain('- Cell set 0 of the rig "lab" names the value "mars" of "env", which the space does not have.');
    const none = fake(undefined);
    expect(await runRigs(["check"], none.io)).toBe(1);
    expect(none.out.stderr).toContain("the local file docs/rigs.json has no read: ENOENT: docs/rigs.json");
  });

  it("takes the flags, and refuses a bad command, a bad flag and no repository", async () => {
    const other = fake(file([lab]), {});
    expect(await runRigs(["check", "--repo", "acme/x", "--map", "mark1russell7/rigor:docs/rigs.json", "--ref", "next"], other.io)).toBe(1);
    expect(other.reads[0]).toBe("mark1russell7/rigor:docs/rigs.json@next");
    expect(other.out.stderr).toContain("The file acme/x/docs/rigs.json is not a source of the map.");
    await expect(runRigs(["list"], fake("").io)).rejects.toThrow(/The command is "check"/);
    await expect(runRigs(["check", "--files", "x"], fake("").io)).rejects.toThrow(/not known/);
    await expect(runRigs(["check"], fake("", {}).io)).rejects.toThrow(/Give the repository/);
    await expect(runRigs(["check", "--map", "acme/x"], fake("").io)).rejects.toThrow(/Give the map/);
  });
});
