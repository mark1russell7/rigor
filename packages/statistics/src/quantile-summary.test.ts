import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { quantile, quantileSummary, summarize } from "./index.ts";

describe("quantileSummary", () => {
  it("gives the nearest-rank numbers of min, p25, median, p75, p90 and max", () => {
    expect(quantileSummary([5, 1, 3, 2, 4])).toEqual({ min: 1, p25: 2, median: 3, p75: 4, p90: 5, max: 5 });
    // 10 values: ranks ceil(0.25 * 10) = 3, ceil(0.5 * 10) = 5, ceil(0.75 * 10) = 8, ceil(0.9 * 10) = 9.
    expect(quantileSummary([10, 20, 30, 40, 50, 60, 70, 80, 90, 100])).toEqual({ min: 10, p25: 30, median: 50, p75: 80, p90: 90, max: 100 });
  });

  it("gives the lower middle value as the median of an even list, and the midpoint with the linear method", () => {
    expect(quantileSummary([1, 2, 3, 4]).median).toBe(2);
    expect(quantileSummary([1, 2, 3, 4], "linear").median).toBe(2.5);
  });

  it("gives the one value for a list of one value", () => {
    expect(quantileSummary([7])).toEqual({ min: 7, p25: 7, median: 7, p75: 7, p90: 7, max: 7 });
  });

  it("does not change the list, and throws for an empty list or a NaN", () => {
    const values = [3, 1, 2];
    quantileSummary(values);
    expect(values).toEqual([3, 1, 2]);
    expect(() => quantileSummary([])).toThrow(RangeError);
    expect(() => quantileSummary([1, Number.NaN])).toThrow(RangeError);
  });

  it("agrees with quantile and summarize, with the order of the numbers kept", async () => {
    await fc.assert(
      fc.property(fc.array(fc.integer({ min: -1000, max: 1000 }), { minLength: 1, maxLength: 50 }), (values) => {
        const q = quantileSummary(values);
        expect(q.p25).toBe(quantile(values, 0.25, "nearest-rank"));
        expect(q.p90).toBe(quantile(values, 0.9, "nearest-rank"));
        expect([q.min, q.p25, q.median, q.p75, q.p90, q.max]).toEqual([...[q.min, q.p25, q.median, q.p75, q.p90, q.max]].sort((a, b) => a - b));
        expect(values).toContain(q.median);
        const s = summarize(values);
        expect(q.min).toBe(s.min);
        expect(q.max).toBe(s.max);
        const linear = quantileSummary(values, "linear");
        expect(linear.p25).toBe(s.q1);
        expect(linear.p75).toBe(s.q3);
      }),
    );
  });
});
