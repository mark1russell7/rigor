import { describe, expect, it } from "vitest";
import { type SampleCase, type SampleGrid, STALENESS_LIMIT, type StalenessRead, stalenessSample, stalenessVerdict } from "./index.ts";

const names = (start: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${start}${String(i)}`);
const GRID: SampleGrid = {
  rows: names("pack", 20),
  columns: names("router", 15),
  families: Object.fromEntries(names("family", 12).map((family, i) => [family, names(`${family}/s`, 1 + (i % 4))])),
  seed: "test/1",
};
const SAMPLE = stalenessSample(GRID);

/** This function is a small engine for the tests: the hash of a case. `moves` tells which cases have a changed placement. */
const hash = (item: SampleCase, moves: (item: SampleCase) => boolean = () => false): string => `h${String(SAMPLE.indexOf(item))}${moves(item) ? "*" : ""}`;
const readsOf = (moves?: (item: SampleCase) => boolean): StalenessRead[] => SAMPLE.map((item) => ({ case: item.case, base: hash(item), runs: [hash(item, moves), hash(item, moves)] }));
/** This function replaces the read of one case. */
const swap = (index: number, change: (read: StalenessRead) => StalenessRead): StalenessRead[] => readsOf().map((read, i) => (i === index ? change(read) : read));

describe("stalenessSample", () => {
  it("has one case for each row with each column, and each case has its own name", () => {
    expect(SAMPLE).toHaveLength(300);
    expect(new Set(SAMPLE.map((item) => `${item.row}+${item.column}`)).size).toBe(300);
    expect(new Set(SAMPLE.map((item) => item.case)).size).toBe(300);
    for (const item of SAMPLE) expect(GRID.families[item.family]).toContain(item.input);
  });

  it("gives the same cases for the same seed, in each order of the families, and others for another seed", () => {
    const turned = Object.fromEntries(Object.entries(GRID.families).reverse().map(([family, inputs]) => [family, [...inputs].reverse()]));
    expect(stalenessSample({ ...GRID, families: turned })).toEqual(SAMPLE);
    expect(stalenessSample({ ...GRID, seed: "test/2" })).not.toEqual(SAMPLE);
  });

  it("goes across the families", () => {
    expect(new Set(SAMPLE.map((item) => item.family)).size).toBe(12);
  });

  it("keeps each case when a row and a column join", () => {
    const more = stalenessSample({ ...GRID, rows: ["new", ...GRID.rows], columns: [...GRID.columns, "new"] });
    expect(more).toHaveLength(21 * 16);
    expect(more.filter((item) => item.row !== "new" && item.column !== "new")).toEqual(SAMPLE);
  });

  it("refuses an empty axis, an empty family and a name two times", () => {
    expect(() => stalenessSample({ ...GRID, rows: [] })).toThrow("no row");
    expect(() => stalenessSample({ ...GRID, families: {} })).toThrow("no family");
    expect(() => stalenessSample({ ...GRID, families: { empty: [] } })).toThrow("no input of the family empty");
    expect(() => stalenessSample({ ...GRID, columns: ["a", "a"] })).toThrow("two times");
  });
});

describe("stalenessVerdict", () => {
  it("reads the same hashes as same, with the limit as the last line", () => {
    const verdict = stalenessVerdict(SAMPLE, readsOf());
    expect(verdict).toMatchObject({ outcome: "same", compared: 300, moved: [], unstable: [], missing: [], lost: [], fresh: [], over: [] });
    expect(verdict.lines).toEqual(["Same: all 300 compared cases have the hash of the full run.", STALENESS_LIMIT]);
  });

  // The flip: an engine copy with one changed placement.
  it("reads one changed placement as changed, and names the case", () => {
    const target = SAMPLE[47] as SampleCase;
    const verdict = stalenessVerdict(SAMPLE, readsOf((item) => item === target));
    expect(verdict.outcome).toBe("changed");
    expect(verdict.moved).toEqual([{ case: target.case, base: "h47", head: "h47*" }]);
    expect(verdict.lines[0]).toBe("Changed: 1 of 300 compared cases have another hash than the full run.");
    expect(verdict.lines).toContain(`The case ${target.case} moved from h47 to h47*.`);
  });

  it("shows a change of one row in 15 cases, and a change of one column in 20 cases", () => {
    const row = stalenessVerdict(SAMPLE, readsOf((item) => item.row === "pack3"));
    expect(row.movedRows).toEqual({ pack3: 15 });
    expect(Object.keys(row.movedColumns)).toHaveLength(15);
    expect(stalenessVerdict(SAMPLE, readsOf((item) => item.column === "router2")).movedColumns).toEqual({ router2: 20 });
  });

  it("gives no read when one case has two hashes on the same engine, also with moved cases", () => {
    const unstable = swap(5, (read) => ({ ...read, runs: ["a", "b"] }));
    const verdict = stalenessVerdict(SAMPLE, unstable.map((read, i) => (i === 9 ? { ...read, runs: ["z", "z"] as const } : read)));
    expect(verdict.outcome).toBe("no read");
    expect(verdict.unstable).toEqual([SAMPLE[5]?.case]);
    expect(verdict.moved).toHaveLength(1);
    expect(verdict.lines[0]).toContain("two different hashes on the same engine");
  });

  it("gives no read when a case has no result, or when the full run lost its record", () => {
    const missing = stalenessVerdict(SAMPLE, readsOf().slice(1));
    expect([missing.outcome, missing.missing]).toEqual(["no read", [SAMPLE[0]?.case]]);
    const lost = stalenessVerdict(SAMPLE, swap(0, ({ base: _, ...read }) => read));
    expect([lost.outcome, lost.lost, lost.fresh]).toEqual(["no read", [SAMPLE[0]?.case], []]);
  });

  it("does not compare a new row, and tells it", () => {
    const reads = readsOf().map(({ base, ...read }, i) => (SAMPLE[i]?.row === "pack0" || base === undefined ? read : { ...read, base }));
    const verdict = stalenessVerdict(SAMPLE, reads);
    expect(verdict).toMatchObject({ outcome: "same", compared: 285, lost: [] });
    expect(verdict.fresh).toHaveLength(15);
    expect(verdict.lines[1]).toContain("15 cases have a row or a column that the full run does not have");
  });

  it("counts the cases over the time limit, and gives no read when no case is left", () => {
    const some = stalenessVerdict(SAMPLE, swap(2, (read) => ({ case: read.case, base: "h2", over: true })));
    expect(some).toMatchObject({ outcome: "same", compared: 299, over: [SAMPLE[2]?.case], missing: [] });
    expect(some.lines).toContain("Left out: 1 cases are over the time limit.");
    const all = stalenessVerdict(SAMPLE, SAMPLE.map((item) => ({ case: item.case, over: true })));
    expect([all.outcome, all.lines[0]]).toEqual(["no read", "No read: no case of the sample has a hash to compare."]);
  });

  it("names the rows and the columns that the sample does not cover", () => {
    const verdict = stalenessVerdict(SAMPLE, readsOf(), { rows: [...GRID.rows, "pack-new"], columns: [...GRID.columns, "router-new"] });
    expect(verdict.uncovered).toEqual({ rows: ["pack-new"], columns: ["router-new"] });
    expect(verdict.lines.slice(1, 3)).toEqual(["The sample does not cover the rows pack-new.", "The sample does not cover the columns router-new."]);
  });

  it("refuses a read of another sample, and two reads of one case", () => {
    expect(() => stalenessVerdict(SAMPLE, [{ case: "other" }])).toThrow("does not have the case other");
    expect(() => stalenessVerdict(SAMPLE, [...readsOf(), { case: SAMPLE[0]?.case ?? "" }])).toThrow("two reads");
  });
});
