import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rigCoverage, rigProblems, type RigMap } from "./rigs.ts";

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
});
