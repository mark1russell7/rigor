import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mean, timeWeightedMean } from "./index.ts";

const level = fc.double({ min: -1e6, max: 1e6, noNaN: true });

describe("timeWeightedMean", () => {
  it("gives each reading the weight of the time around it", () => {
    // The level is 0 for 10 s, and it goes to 10 over 2 s. The area is 0 + 10, and the time is 12 s.
    expect(timeWeightedMean([0, 10, 12], [0, 0, 10])).toBeCloseTo(10 / 12, 14);
  });

  it("does not move when a burst of readings comes at one level, and the plain mean does", () => {
    // The level is 100 at the start and 0 from 10 s. Ten more readings come between 20 s and 21 s.
    const steady = { times: [0, 10, 20, 30], values: [100, 0, 0, 0] };
    const burst = Array.from({ length: 10 }, (_, i) => 20 + (i + 1) / 10);
    const times = [0, 10, 20, ...burst, 30];
    const values = [100, 0, 0, ...burst.map(() => 0), 0];
    expect(timeWeightedMean(times, values)).toBeCloseTo(timeWeightedMean(steady.times, steady.values), 12);
    expect(mean(values)).toBeLessThan(mean(steady.values) / 3);
  });

  it("gives the same mean when a reading on the line between its neighbours is missing", () => {
    expect(timeWeightedMean([0, 1, 3, 4], [0, 1, 3, 4])).toBeCloseTo(timeWeightedMean([0, 1, 2, 3, 4], [0, 1, 2, 3, 4]), 14);
    expect(mean([0, 3, 4])).not.toBeCloseTo(mean([0, 1, 2, 3, 4]), 2);
    expect(timeWeightedMean([0, 3, 4], [0, 3, 4])).toBeCloseTo(2, 14);
  });

  it("gives the value of one reading, and the plain mean of readings at one time", () => {
    expect(timeWeightedMean([7], [3])).toBe(3);
    expect(timeWeightedMean([7, 7, 7], [1, 2, 6])).toBe(3);
  });

  it("gives exactly the value of a level that does not change", () => {
    expect(timeWeightedMean([0, 0.1, 0.7, 3], [0.1, 0.1, 0.1, 0.1])).toBe(0.1);
  });

  it("is between the least and the greatest value, and it does not read the start and the unit of the time", async () => {
    await fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 1000 }), level), { minLength: 1, maxLength: 20 }), fc.integer({ min: 0, max: 1e6 }), (steps, start) => {
        let at = 0;
        const times = steps.map(([step]) => (at += step));
        const values = steps.map(([, value]) => value);
        const m = timeWeightedMean(times, values);
        expect(m).toBeGreaterThanOrEqual(Math.min(...values) - 1e-6);
        expect(m).toBeLessThanOrEqual(Math.max(...values) + 1e-6);
        expect(Math.abs(timeWeightedMean(times.map((t) => start + 1000 * t), values) - m)).toBeLessThan(1e-6);
      }),
    );
  });

  it("refuses an empty list, two lengths, a value that is not finite and a time that goes back", () => {
    expect(() => timeWeightedMean([], [])).toThrow("the list is empty");
    expect(() => timeWeightedMean([1], [1, 2])).toThrow("1 times and 2 values");
    expect(() => timeWeightedMean([1, 2], [1, Number.NaN])).toThrow("reading 1 has a time or a value that is not finite");
    expect(() => timeWeightedMean([Number.POSITIVE_INFINITY], [1])).toThrow("reading 0");
    expect(() => timeWeightedMean([2, 1], [1, 2])).toThrow("reading 1 is before the time of reading 0");
  });
});
