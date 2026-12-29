import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { median } from "./describe.ts";
import { kaplanMeier, survivalAt, survivalQuantile, type TimeToEvent } from "./survival.ts";

// Waits of 8 jobs in a queue, in minutes. A job that never started has a censored wait: it left the queue or it was still queued at the read.
// The wait at 5 has an end and a censor at one time. The end comes first, so the censored job is at risk at 5.
const WAITS: TimeToEvent[] = [
  { time: 2 },
  { time: 3 },
  { time: 5 },
  { time: 5, censored: true },
  { time: 6 },
  { time: 30, censored: true },
  { time: 30, censored: true },
  { time: 30, censored: true },
];

describe("the Kaplan-Meier curve of queue waits that never ended", () => {
  it("gives the chance and the Greenwood error computed by hand, with the end before the censor at one time", () => {
    const curve = kaplanMeier(WAITS);
    // At risk 8, 7, 6, 4. At 5 two jobs leave (one end, one censor), so 4 are at risk at 6.
    expect(curve.steps.map((step) => [step.time, step.atRisk, step.events])).toEqual([
      [2, 8, 1],
      [3, 7, 1],
      [5, 6, 1],
      [6, 4, 1],
    ]);
    const chances = [7 / 8, (7 / 8) * (6 / 7), (6 / 8) * (5 / 6), (5 / 8) * (3 / 4)];
    // The running sum of d / (n (n - d)): 1/56, 1/56 + 1/42 = 1/24, 1/24 + 1/30 = 3/40, 3/40 + 1/12 = 19/120.
    const sums = [1 / 56, 1 / 24, 3 / 40, 19 / 120];
    curve.steps.forEach((step, index) => {
      expect(step.chance).toBeCloseTo(chances[index] ?? Number.NaN, 12);
      expect(step.se).toBeCloseTo((chances[index] ?? Number.NaN) * Math.sqrt(sums[index] ?? Number.NaN), 12);
    });
    expect(chances).toEqual([0.875, 0.75, 0.625, 0.46875]);
    expect(curve.steps[3]?.se).toBeCloseTo(0.46875 * Math.sqrt(19 / 120), 12);
    expect([curve.count, curve.events, curve.censored, curve.last]).toEqual([8, 4, 4, 30]);
  });

  it("would give another chance at 5 when the censor came first, so the order of the tie matters", () => {
    // With the censor first, 5 jobs would be at risk at 5: 0.75 * 4/5 = 0.6, not 0.625.
    expect(survivalAt(kaplanMeier(WAITS), 5)).toBe(0.625);
    expect(survivalAt(kaplanMeier(WAITS), 5)).not.toBeCloseTo(0.6, 6);
  });

  it("flips: the plain median of the same waits is lower than the Kaplan-Meier median", () => {
    // The plain median reads each censored wait as a wait that ended at its time: it is (5 + 6) / 2.
    const plain = median(WAITS.map((wait) => wait.time));
    const curve = kaplanMeier(WAITS);
    expect(plain).toBe(5.5);
    expect(survivalQuantile(curve, 0.5)).toBe(6);
    expect(plain).toBeLessThan(survivalQuantile(curve, 0.5) ?? Number.NaN);
  });

  it("gives no value for a quantile that the curve does not get to, where a plain quantile gives a number", () => {
    // 3 waits ended at 1, 2 and 3. Five jobs were censored at 10, so the chance stays above 0.5.
    const waits: TimeToEvent[] = [{ time: 1 }, { time: 2 }, { time: 3 }, { time: 10, censored: true, count: 5 }];
    const curve = kaplanMeier(waits);
    expect(curve.steps.map((step) => step.chance)).toEqual([0.875, 0.75, 0.625]);
    expect(survivalQuantile(curve, 0.5)).toBeUndefined();
    expect(survivalQuantile(curve, 0.25)).toBeUndefined();
    expect(survivalQuantile(curve, 0.4)).toBeUndefined();
    expect(survivalQuantile(curve, 0.9)).toBe(1);
    // The plain median reads the five censored waits as ended waits at 10, so it gives a number: 10.
    expect(median([1, 2, 3, 10, 10, 10, 10, 10])).toBe(10);
  });

  it("gives no step and no quantile when no wait ended", () => {
    const curve = kaplanMeier([{ time: 4, censored: true }, { time: 9, censored: true, count: 2 }]);
    expect(curve.steps).toEqual([]);
    expect([curve.count, curve.events, curve.censored, curve.last]).toEqual([3, 0, 3, 9]);
    expect(survivalQuantile(curve, 0.5)).toBeUndefined();
    expect(survivalQuantile(curve, 0.01)).toBeUndefined();
    expect(survivalAt(curve, 3)).toBe(1);
    expect(survivalAt(curve, 9)).toBe(1);
    expect(survivalAt(curve, 10)).toBeUndefined();
  });

  it("refuses an empty list of waits", () => {
    expect(() => kaplanMeier([])).toThrow(RangeError);
  });

  it("gives the p90 wait with the chance 0.1, and the median with the chance 0.5", () => {
    const curve = kaplanMeier(WAITS);
    expect(survivalQuantile(curve, 0.5)).toBe(6);
    // The chance gets down to 0.46875 only, so the chance 0.1 has no read: no wait is known to be the p90 of the queue.
    expect(survivalQuantile(curve, 0.1)).toBeUndefined();
    const ended = kaplanMeier([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((time) => ({ time })));
    expect(survivalQuantile(ended, 0.1)).toBe(9);
  });

  it("gives the quantile of the plain order statistic when no wait is censored", async () => {
    // The level of `survivalQuantile` is a chance. For m in 1..9 and the level m / 10, the result is the smallest time with at most m / 10 of the times above it.
    // Thus the p90 wait is `survivalQuantile(curve, 0.1)`.
    const waits = fc.array(fc.integer({ min: 0, max: 12 }), { minLength: 1, maxLength: 15 });
    await fc.assert(
      fc.property(waits, fc.integer({ min: 1, max: 9 }), (times, m) => {
        const curve = kaplanMeier(times.map((time) => ({ time })));
        const expected = [...new Set(times)]
          .sort((a, b) => a - b)
          .find((time) => (times.length - times.filter((other) => other <= time).length) * 10 <= m * times.length);
        expect(survivalQuantile(curve, m / 10)).toBe(expected);
      }),
      { numRuns: 200 },
    );
  });
});
