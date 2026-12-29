import { random } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { correlationRatio } from "./correlation-ratio.ts";
import { mean } from "./describe.ts";

const RUNS = { seed: 20261222, numRuns: 200 } as const;

describe("correlationRatio", () => {
  it("gives the values of a hand calculation", () => {
    // The means are 2, 5 and 5, and the mean of all is 4. SSB = 3 * (4 + 1 + 1) = 18, SSW = 2 + 2 + 2 = 6, SST = 24.
    const ratio = correlationRatio([1, 2, 3, 4, 5, 6, 4, 5, 6], ["x", "x", "x", "y", "y", "y", "z", "z", "z"]);
    expect(ratio.eta2).toBeCloseTo(18 / 24, 14);
    expect(ratio.eps2).toBeCloseTo((18 - 2 * (6 / 6)) / 24, 14);
  });

  it("gives 1 when the group sets the value, and 0 or less when each group has the same mean", () => {
    expect(correlationRatio([1, 1, 2, 2], ["x", "x", "y", "y"])).toEqual({ eta2: 1, eps2: 1 });
    expect(correlationRatio([1, 2, 1, 2], ["x", "x", "y", "y"])).toEqual({ eta2: 0, eps2: -0.5 });
  });

  it("gives 0 for equal values, for one value and for one value in each group", () => {
    expect(correlationRatio([0.1, 0.1, 0.1], ["x", "y", "y"])).toEqual({ eta2: 0, eps2: 0 });
    expect(correlationRatio([4], ["x"])).toEqual({ eta2: 0, eps2: 0 });
    expect(correlationRatio([1, 2, 3], ["x", "y", "z"])).toEqual({ eta2: 0, eps2: 0 });
  });

  it("does not change with the order, the scale and the offset of the values, and stays from 0 to 1", async () => {
    const rows = fc.array(fc.tuple(fc.integer({ min: -50, max: 50 }), fc.integer({ min: 0, max: 3 })), { minLength: 5, maxLength: 40 });
    await fc.assert(
      fc.property(rows, fc.integer({ min: 1, max: 9 }), fc.integer({ min: -99, max: 99 }), (list, scale, offset) => {
        const read = correlationRatio(list.map((r) => r[0]), list.map((r) => r[1]));
        const other = [...list].reverse();
        const moved = correlationRatio(other.map((r) => scale * r[0] + offset), other.map((r) => r[1]));
        expect(moved.eta2).toBeCloseTo(read.eta2, 9);
        expect(moved.eps2).toBeCloseTo(read.eps2, 9);
        expect(read.eta2).toBeGreaterThanOrEqual(0);
        expect(read.eta2).toBeLessThanOrEqual(1);
        expect(read.eps2).toBeLessThanOrEqual(read.eta2 + 1e-12);
      }),
      RUNS,
    );
  });

  it("corrects the bias: groups with no effect give a mean ε² near 0, and a mean η² of (k - 1) / (n - 1)", () => {
    const r = random("correlation-ratio");
    const reads = Array.from({ length: 2000 }, () => correlationRatio(Array.from({ length: 20 }, () => r.next()), Array.from({ length: 20 }, (_, i) => i % 5)));
    expect(Math.abs(mean(reads.map((x) => x.eps2)))).toBeLessThan(0.015);
    expect(Math.abs(mean(reads.map((x) => x.eta2)) - 4 / 19)).toBeLessThan(0.015);
  });

  it("refuses no values, another number of labels and a value that is not finite", () => {
    expect(() => correlationRatio([], [])).toThrow(/no values/u);
    expect(() => correlationRatio([1, 2], ["x"])).toThrow(/1 labels for 2 values/u);
    expect(() => correlationRatio([1, Number.NaN], ["x", "x"])).toThrow(RangeError);
  });
});
