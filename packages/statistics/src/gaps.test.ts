import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { gapReading } from "./gaps.ts";

describe("gapReading", () => {
  it("gives the count, the shortest gap and the count of gaps under the limit of sorted times", () => {
    expect(gapReading([0, 10, 25, 26], 5)).toEqual({ gaps: 3, least: 1, under: 1 });
    expect(gapReading([0, 10, 20], 10)).toEqual({ gaps: 2, least: 10, under: 0 });
  });

  it("sorts a copy: the order of the times does not matter and the list stays", () => {
    const times = [26, 0, 25, 10];
    expect(gapReading(times, 5)).toEqual({ gaps: 3, least: 1, under: 1 });
    expect(times).toEqual([26, 0, 25, 10]);
  });

  it("gives a gap of 0 for two equal times, and counts it under any limit above 0", () => {
    expect(gapReading([5, 5, 100], 1)).toEqual({ gaps: 2, least: 0, under: 1 });
  });

  it("throws for fewer than 2 times, a time that is not finite and a limit that is NaN", () => {
    expect(() => gapReading([], 1)).toThrow(RangeError);
    expect(() => gapReading([1], 1)).toThrow(RangeError);
    expect(() => gapReading([1, Number.NaN], 1)).toThrow(RangeError);
    expect(() => gapReading([1, Number.POSITIVE_INFINITY], 1)).toThrow(RangeError);
    expect(() => gapReading([1, 2], Number.NaN)).toThrow(RangeError);
  });

  const times = fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 }), { minLength: 2, maxLength: 40 });

  it("agrees with a direct pair scan of the sorted times", async () => {
    await fc.assert(
      fc.property(times, fc.integer({ min: 0, max: 100_000 }), (list, limit) => {
        const s = [...list].sort((a, b) => a - b);
        const gaps = s.slice(1).map((t, i) => t - (s[i] as number));
        const reading = gapReading(list, limit);
        expect(reading.gaps).toBe(gaps.length);
        expect(reading.least).toBe(Math.min(...gaps));
        expect(reading.under).toBe(gaps.filter((g) => g < limit).length);
      }),
    );
  });

  it("does not change when each time moves by one amount", async () => {
    await fc.assert(
      fc.property(times, fc.integer({ min: 1, max: 1000 }), (list, shift) => {
        expect(gapReading(list.map((t) => t + shift), 7)).toEqual(gapReading(list, 7));
      }),
    );
  });
});
