import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rigCoverage, rigMatrix, rigProblems, type RigMap } from "./rigs.ts";

// The map of the rigs of the test program is docs/rigs.json. This test keeps it free of problems: each cell names known
// values, and no rig holds a cell that cannot exist.
const map = JSON.parse(readFileSync(new URL("../../../docs/rigs.json", import.meta.url), "utf8")) as RigMap;

describe("docs/rigs.json", () => {
  it("has no problems", () => {
    expect(rigProblems(map)).toEqual([]);
  });

  it("gives a state to each feasible pair, and each rig holds a pair", () => {
    const coverage = rigCoverage(map);
    const total = Object.values(coverage.counts).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(coverage.tuples);
    const holders = new Set(coverage.cells.flatMap((cell) => cell.rigs));
    expect(map.rigs.filter((rig) => !holders.has(rig.id)).map((rig) => rig.id)).toEqual([]);
  });

  it("tells the meaning of each word of fault one time in docs/RIGS.md, and of no other word", () => {
    const text = readFileSync(new URL("../../../docs/RIGS.md", import.meta.url), "utf8");
    const table = text.slice(text.indexOf("### The words of `fault`"), text.indexOf("### The cells that cannot exist"));
    const words = [...table.matchAll(/^\| (`[^|]+`) \|/gm)].flatMap((row) => [...row[1]!.matchAll(/`([^`]+)`/g)].map((word) => word[1]!));
    expect(words.toSorted()).toEqual([...map.dimensions["fault"]!].sort());
  });

  /** This function gives the values of `dimension` that can hold the fault. */
  const holds = (fault: string, dimension: string): readonly string[] => {
    const row = rigMatrix(map, "fault", dimension)[map.dimensions["fault"]!.indexOf(fault)]!;
    return map.dimensions[dimension]!.filter((_, at) => row[at]!.state !== "infeasible");
  };

  it("holds each planned operation on a process, in each environment", () => {
    for (const fault of ["stop", "drain", "failover", "step-down"]) {
      expect(holds(fault, "layer"), fault).toEqual(["process"]);
      expect(holds(fault, "env"), fault).toEqual(map.dimensions["env"]);
    }
  });

  it("holds each fault of a call or a connection only on the layers that have it", () => {
    expect(holds("unreachable", "layer")).toEqual(["L3"]);
    // An ICMP answer needs a network stack of its own, thus one process cannot give it.
    expect(holds("unreachable", "env")).toEqual(map.dimensions["env"]!.filter((env) => env !== "process"));
    expect(holds("deny", "layer")).toEqual(["L4", "TLS", "L7"]);
    for (const fault of ["call-gap", "error-reply", "proxy-event"]) expect(holds(fault, "layer"), fault).toEqual(["L7"]);
  });
});
