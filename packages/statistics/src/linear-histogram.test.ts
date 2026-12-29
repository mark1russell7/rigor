import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { uniformDouble } from "@mark1russell7/rigor-testkit/arbitrary";
import { linearHistogram } from "./index.ts";

const finite = uniformDouble({ min: -1e6, max: 1e6 });

describe("the linear histogram", () => {
  it("counts each value in its equal part, with the end of the range in the last part", () => {
    const h = linearHistogram([0, 0.5, 1, 2.5, 3.99, 4], { lo: 0, hi: 4, bins: 4 });
    expect(h).toEqual({ lo: 0, hi: 4, width: 1, counts: [2, 1, 1, 2], below: 0, above: 0, n: 6 });
  });

  it("counts the values outside the range apart, or in the end parts with clamp", () => {
    const values = [-3, 1, 5, 12, 20];
    expect(linearHistogram(values, { lo: 0, hi: 10, bins: 2 })).toMatchObject({ counts: [1, 1], below: 1, above: 2, n: 5 });
    expect(linearHistogram(values, { lo: 0, hi: 10, bins: 2, clamp: true })).toMatchObject({ counts: [2, 3], below: 0, above: 0, n: 5 });
  });

  it("gives empty parts for no value", () => {
    expect(linearHistogram([], { lo: -1, hi: 1, bins: 3 })).toEqual({ lo: -1, hi: 1, width: 2 / 3, counts: [0, 0, 0], below: 0, above: 0, n: 0 });
  });

  it("keeps each value: the parts, below and above add up to the count, and clamp moves only the outside values", async () => {
    await fc.assert(
      fc.property(fc.array(finite, { maxLength: 60 }), finite, uniformDouble({ min: 1e-3, max: 1e6 }), fc.integer({ min: 1, max: 50 }), (xs, lo, length, bins) => {
        const hi = lo + length;
        const open = linearHistogram(xs, { lo, hi, bins });
        const closed = linearHistogram(xs, { lo, hi, bins, clamp: true });
        expect(open.counts).toHaveLength(bins);
        expect(open.counts.reduce((a, b) => a + b, 0) + open.below + open.above).toBe(xs.length);
        expect([open.below, open.above]).toEqual([xs.filter((x) => x < lo).length, xs.filter((x) => x > hi).length]);
        const moved = [...open.counts];
        moved[0] = (moved[0] ?? 0) + open.below;
        moved[bins - 1] = (moved[bins - 1] ?? 0) + open.above;
        expect(closed.counts).toEqual(moved);
        expect([closed.below, closed.above, closed.n]).toEqual([0, 0, xs.length]);
      }),
    );
  });

  it("puts a value in the part whose bounds hold it", async () => {
    await fc.assert(
      fc.property(uniformDouble({ min: 0, max: 1 }), fc.integer({ min: 1, max: 100 }), (share, bins) => {
        const lo = 10;
        const hi = 30;
        const value = lo + share * (hi - lo);
        const index = linearHistogram([value], { lo, hi, bins }).counts.indexOf(1);
        const width = (hi - lo) / bins;
        // A tolerance of one rounding step at the edge of a part.
        expect(value).toBeGreaterThanOrEqual(lo + index * width - 1e-9);
        expect(value).toBeLessThanOrEqual(lo + (index + 1) * width + 1e-9);
      }),
    );
  });

  it("gives the counts of a local loop of a share of the range times the count of parts", async () => {
    await fc.assert(
      fc.property(fc.array(uniformDouble({ min: 0, max: 200 }), { maxLength: 60 }), uniformDouble({ min: 1, max: 150 }), (xs, max) => {
        const local = new Array<number>(36).fill(0);
        for (const x of xs) {
          const bin = Math.min(35, Math.floor(Math.min(x / max, 1) * 36));
          local[bin] = (local[bin] ?? 0) + 1;
        }
        expect(linearHistogram(xs, { lo: 0, hi: max, bins: 36, clamp: true }).counts).toEqual(local);
      }),
    );
  });

  it("refuses a range, a count of parts or a value that is not correct", () => {
    expect(() => linearHistogram([], { lo: 1, hi: 1, bins: 2 })).toThrow(RangeError);
    expect(() => linearHistogram([], { lo: 2, hi: 1, bins: 2 })).toThrow(RangeError);
    expect(() => linearHistogram([], { lo: 0, hi: Infinity, bins: 2 })).toThrow(RangeError);
    expect(() => linearHistogram([], { lo: 0, hi: 1, bins: 0 })).toThrow(RangeError);
    expect(() => linearHistogram([], { lo: 0, hi: 1, bins: 1.5 })).toThrow(RangeError);
    expect(() => linearHistogram([0.5, Number.NaN], { lo: 0, hi: 1, bins: 2 })).toThrow(RangeError);
  });
});
