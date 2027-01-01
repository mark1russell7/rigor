import { random } from "@mark1russell7/rigor-generators";
import { familyMap, saltelliDesign, saltelliOutputs } from "@mark1russell7/rigor-generators/designs";
import { describe, expect, it } from "vitest";
import { bootstrap } from "./bootstrap.ts";
import { type SaltelliRow, saltelliIndices } from "./saltelli.ts";

/** This function runs a Saltelli design of `n` rows over factors that are uniform from 0 to 1. */
function design(n: number, factors: number, f: (x: readonly number[]) => number): SaltelliRow[] {
  const r = random("saltelli");
  const draw = (): number[] => Array.from({ length: factors }, () => r.next());
  return Array.from({ length: n }, () => {
    const a = draw();
    const b = draw();
    return { a: f(a), b: f(b), ab: a.map((_, i) => f(a.map((x, k) => (k === i ? (b[i] as number) : x)))) };
  });
}

describe("saltelliIndices", () => {
  it("gives the values of a hand calculation", () => {
    // The outputs of A and B are 0, 2, 4, 2: the mean is 2 and the variance is 2.
    // first = ((2 - 2) * (1 - 0) + (2 - 2) * (3 - 4)) / 2 / 2 = 0 and total = (1 + 1) / 2 / 4 = 0.25.
    // For the second factor, AB_i is equal to B: first = 0, and total = (4 + 4) / 2 / 4 = 1.
    const indices = saltelliIndices([{ a: 0, b: 2, ab: [1, 2] }, { a: 4, b: 2, ab: [3, 2] }]);
    expect(indices).toEqual([{ first: 0, total: 0.25 }, { first: 0, total: 1 }]);
    // The outputs are 0, 4, 4, 0: the mean is 2 and the variance is 4. The factor sets the output, so both indices are 1 or more.
    // first = (2 * 4 + -2 * -4) / 2 / 4 = 2 and total = (16 + 16) / 2 / 8 = 2.
    expect(saltelliIndices([{ a: 0, b: 4, ab: [4] }, { a: 4, b: 0, ab: [0] }])).toEqual([{ first: 2, total: 2 }]);
  });

  it("finds the known indices of a sum, and gives 0 to a factor that the output does not read", () => {
    // The variances of x and 2y are 1/12 and 4/12, so the indices are 0.2 and 0.8.
    const indices = saltelliIndices(design(20_000, 3, (x) => (x[0] as number) + 2 * (x[1] as number)));
    for (const [i, known] of [0.2, 0.8].entries()) {
      expect(Math.abs((indices[i]?.first ?? NaN) - known)).toBeLessThan(0.03);
      expect(Math.abs((indices[i]?.total ?? NaN) - known)).toBeLessThan(0.03);
    }
    expect(indices[2]).toEqual({ first: 0, total: 0 });
  });

  it("shows an interaction as a total above the first index", () => {
    // For (x - 0.5) * (y - 0.5) the output has only the interaction: the first indices are 0 and the totals are 1.
    for (const index of saltelliIndices(design(20_000, 2, (x) => ((x[0] as number) - 0.5) * ((x[1] as number) - 0.5)))) {
      expect(Math.abs(index.first)).toBeLessThan(0.05);
      expect(Math.abs(index.total - 1)).toBeLessThan(0.05);
    }
  });

  it("does not change with a large offset of the outputs", () => {
    const f = (x: readonly number[]): number => (x[0] as number) + 2 * (x[1] as number);
    const near = saltelliIndices(design(500, 2, f));
    const far = saltelliIndices(design(500, 2, (x) => f(x) + 1e6));
    near.forEach((index, i) => {
      expect(far[i]?.first).toBeCloseTo(index.first, 7);
      expect(far[i]?.total).toBeCloseTo(index.total, 7);
    });
  });

  it("is a statistic of the rows for bootstrap", () => {
    const rows = design(400, 2, (x) => (x[0] as number) + 2 * (x[1] as number));
    const point = saltelliIndices(rows)[1]?.total ?? NaN;
    const interval = bootstrap(rows, (sample) => saltelliIndices(sample)[1]?.total ?? NaN, { runs: 400, seed: 1 });
    expect(interval.low).toBeLessThan(point);
    expect(interval.high).toBeGreaterThan(point);
  });

  it("gives 0 for equal outputs, and no index for no factor", () => {
    expect(saltelliIndices([{ a: 0.1, b: 0.1, ab: [0.1] }, { a: 0.1, b: 0.1, ab: [0.1] }, { a: 0.1, b: 0.1, ab: [0.1] }])).toEqual([{ first: 0, total: 0 }]);
    expect(saltelliIndices([{ a: 1, b: 2, ab: [] }])).toEqual([]);
  });

  it("refuses no rows, rows with other factors and an output that is not finite", () => {
    expect(() => saltelliIndices([])).toThrow(/no rows/u);
    expect(() => saltelliIndices([{ a: 1, b: 2, ab: [1] }, { a: 1, b: 2, ab: [1, 2] }])).toThrow(/row 1 has 2 factors, and row 0 has 1/u);
    expect(() => saltelliIndices([{ a: 1, b: 2, ab: [Number.NaN] }])).toThrow(/NaN in row 0/u);
  });
});

describe("saltelliIndices of a design over a family", () => {
  it("takes the outputs of saltelliDesign, also for a dimension of levels", () => {
    // The levels add 0, 1, 2 and 3 (variance 1.25), and 1.5 x on [-1, 1] adds 0.75. Thus the shares are 0.625, 0.375 and 0.
    const cost: Record<string, number> = { p: 0, q: 1, r: 2, s: 3 };
    const family = { name: "joined", dimensions: [{ name: "kind", levels: ["p", "q", "r", "s"] }, { name: "x", min: -1, max: 1 }, { name: "idle", min: 0, max: 1 }] };
    const point = familyMap(family, random("family"));
    const rows: SaltelliRow[] = saltelliOutputs(saltelliDesign(16_384, 3, random("design")), (unit) => {
      const { kind, x } = point(unit);
      return cost[kind as string]! + 1.5 * (x as number);
    });
    const [kind, x, idle] = saltelliIndices(rows);
    // The tolerance is the one of the tests of `sobolIndices`: four errors at this number of rows.
    for (const index of ["first", "total"] as const) {
      expect(Math.abs(kind![index] - 0.625)).toBeLessThan(0.04);
      expect(Math.abs(x![index] - 0.375)).toBeLessThan(0.04);
      expect(idle![index]).toBe(0);
    }
  });
});
