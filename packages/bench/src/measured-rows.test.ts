import { random, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type KindedRow, type RowKindRule, measuredRows, ratioRead, rowKind, runLimit } from "./index.ts";

interface Row extends KindedRow {
  readonly leak?: number;
  readonly ms: number;
}
/** The probe writes `flip` for a run with a leak on purpose. An old row has only its leak. */
const RULE: RowKindRule<Row> = { format: 1, words: { gate: "gate", flip: "catch" }, old: (row) => ((row.leak ?? 0) > 0 ? "catch" : "gate") };

describe("rowKind", () => {
  it("takes the kind that the row names, and gives the kind of an old row by the rule", () => {
    expect(rowKind({ format: 1, kind: "gate", leak: 8, ms: 1 }, RULE)).toEqual({ kind: "gate", source: "record" });
    expect(rowKind({ format: 1, kind: "flip", leak: 0, ms: 1 }, RULE)).toEqual({ kind: "catch", source: "record" });
    expect(rowKind({ leak: 8, ms: 1 }, RULE)).toEqual({ kind: "catch", source: "rule" });
    expect(rowKind({ ms: 1 }, RULE)).toEqual({ kind: "gate", source: "rule" });
  });

  it("refuses a kind and a format that it does not know, and an old row with no rule", () => {
    expect(rowKind({ format: 1, kind: "catch", ms: 1 }, RULE)).toEqual({ kind: undefined, problem: 'the kind "catch" is not gate or flip' });
    expect(rowKind({ format: 1, kind: "toString", ms: 1 }, RULE).kind).toBeUndefined();
    expect(rowKind({ format: 1, ms: 1 }, RULE)).toEqual({ kind: undefined, problem: "the kind null is not gate or flip" });
    expect(rowKind({ format: 2, kind: "gate", ms: 1 }, RULE)).toEqual({ kind: undefined, problem: "the format 2 is not 1" });
    expect(rowKind({ kind: "gate", ms: 1 }, RULE)).toEqual({ kind: undefined, problem: "the format null is not 1" });
    expect(rowKind({}, { format: 1 })).toEqual({ kind: undefined, problem: "the row has no format and no kind" });
    expect(rowKind({ format: 1, kind: "catch" }, { format: 1 })).toEqual({ kind: "catch", source: "record" });
  });
});

describe("measuredRows", () => {
  it("divides the rows, and counts each kind, each source and each problem", () => {
    const rows: Row[] = [{ format: 1, kind: "gate", ms: 1 }, { format: 1, kind: "flip", ms: 2 }, { ms: 3 }, { leak: 8, ms: 4 }, { format: 1, kind: "x", ms: 5 }, { format: 1, kind: "x", ms: 6 }, { format: 3, ms: 7 }];
    expect(measuredRows(rows, RULE)).toEqual({
      gate: [rows[0], rows[2]],
      catches: [rows[1], rows[3]],
      refused: 3,
      tally: [
        { kind: "gate", source: "record", count: 1 },
        { kind: "catch", source: "record", count: 1 },
        { kind: "gate", source: "rule", count: 1 },
        { kind: "catch", source: "rule", count: 1 },
        { kind: "refused", source: "record", count: 3 },
      ],
      problems: ['2 rows refused: the kind "x" is not gate or flip', "1 row refused: the format 3 is not 1"],
    });
  });

  it("gives each row one place, and a catch row or a refused row never moves a limit", () => {
    for (let i = 0; i < 200; i += 1) {
      const r = random(seedOf(`measured-rows/${i}`));
      const some = (n: number): Row[] =>
        Array.from({ length: n }, () => {
          const format = r.pick([1, 2, undefined]);
          const kind = r.pick(["gate", "flip", "fault", undefined]);
          return { ms: r.range(1, 5000), leak: r.pick([0, 8]), ...(format === undefined ? {} : { format }), ...(kind === undefined ? {} : { kind }) };
        });
      const rows = some(r.int(0, 30));
      const read = measuredRows(rows, RULE);
      expect(read.gate.length + read.catches.length + read.refused).toBe(rows.length);
      expect(read.tally.reduce((sum, t) => sum + t.count, 0)).toBe(rows.length);
      const other = some(10).filter((row) => rowKind(row, RULE).kind !== "gate");
      expect(measuredRows([...other, ...rows], RULE).gate).toEqual(read.gate);
      const values = read.gate.map((row) => row.ms);
      if (values.length >= 5) expect(runLimit(measuredRows([...rows, ...other], RULE).gate.map((row) => row.ms))).toEqual(runLimit(values));
    }
  });
});

describe("ratioRead", () => {
  const AA = [1, 0.9, 1.1, 1.05, 1];

  it("reads an effect when the median is above each A/A ratio, and the measure when it is not", () => {
    expect(ratioRead([1.5, 1.4, 1.6], AA)).toEqual({ ratio: { runs: 3, median: 1.5, min: 1.4, max: 1.6 }, aa: { runs: 5, median: 1, min: 0.9, max: 1.1 }, reading: "effect" });
    expect(ratioRead([1.5, 1.4, 1.6], AA.map((v) => v * 1.5)).reading).toBe("measure");
    expect(ratioRead([1.1, 1.1, 1.1], AA).reading).toBe("measure");
  });

  it("gives no read with too few A/A ratios, with none and with no ratio", () => {
    expect(ratioRead([1.5], AA.slice(1)).reading).toBe("no read");
    expect(ratioRead([1.5], AA.slice(1), 4).reading).toBe("effect");
    expect(ratioRead([1.5], [])).toMatchObject({ aa: null, reading: "no read" });
    expect(ratioRead([], AA)).toMatchObject({ ratio: null, reading: "no read" });
  });

  it("refuses a ratio that is not a finite number above 0, and a bad minimum", () => {
    expect(() => ratioRead([0], AA)).toThrow("each ratio is a finite number above 0, not 0");
    expect(() => ratioRead([1], [...AA, Number.NaN])).toThrow("each A/A ratio is a finite number above 0, not NaN");
    expect(() => ratioRead([1], AA, 0)).toThrow("the minimum is a whole number of 1 or more");
  });
});
