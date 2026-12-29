import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { median, quantile } from "./describe.ts";
import { kaplanMeier, survivalAt, survivalQuantile, type TimeToEvent } from "./survival.ts";

// Eight waits in a queue, in minutes. A wait with `censored` never ended: the job was cancelled or it was still queued at the read.
// At the time 3, one wait ended and one wait was censored: the end comes first, so the censored wait is still at risk.
const WAITS: readonly TimeToEvent[] = [
  { time: 1 },
  { time: 2 },
  { time: 3 },
  { time: 3, censored: true },
  { time: 5 },
  { time: 6, censored: true },
  { time: 9, censored: true },
  { time: 9, censored: true },
];

describe("the Kaplan-Meier curve of queue waits, with censored waits", () => {
  const curve = kaplanMeier(WAITS);

  it("gives the steps that a hand count gives, with the end before the censor at one time", () => {
    // t=1: 8 at risk, 1 end: S = 7/8.
    // t=2: 7 at risk, 1 end: S = 7/8 * 6/7 = 3/4.
    // t=3: 6 at risk (the censored wait at 3 is still at risk), 1 end: S = 3/4 * 5/6 = 5/8. Then 4 stay at risk.
    // t=5: 4 at risk, 1 end: S = 5/8 * 3/4 = 15/32. The three later waits are censored.
    expect(curve.steps.map((step) => [step.time, step.atRisk, step.events])).toEqual([
      [1, 8, 1],
      [2, 7, 1],
      [3, 6, 1],
      [5, 4, 1],
    ]);
    const chances = [7 / 8, 3 / 4, 5 / 8, 15 / 32];
    curve.steps.forEach((step, index) => expect(step.chance).toBeCloseTo(chances[index] ?? Number.NaN, 12));
    expect([curve.count, curve.events, curve.censored, curve.last]).toEqual([8, 4, 4, 9]);
  });

  it("gives the Greenwood variance as a running sum of d / (n (n - d)), checked by hand", () => {
    // V(1) = 1/56, V(2) = V(1) + 1/42, V(3) = V(2) + 1/30 = 63/840, V(5) = V(3) + 1/12 = 133/840.
    const sums = [1 / 56, 1 / 56 + 1 / 42, 63 / 840, 133 / 840];
    expect(sums[2]).toBeCloseTo(0.075, 12);
    curve.steps.forEach((step, index) => {
      expect((step.se / step.chance) ** 2).toBeCloseTo(sums[index] ?? Number.NaN, 12);
    });
    expect(curve.steps[2]?.se).toBeCloseTo(0.625 * Math.sqrt(0.075), 12);
    expect(curve.steps[3]?.se).toBeCloseTo((15 / 32) * Math.sqrt(133 / 840), 12);
  });

  it("gives a chance at 3 of 5/8: a censor ordered before the end would give 3/5", () => {
    expect(survivalAt(curve, 3)).toBeCloseTo(5 / 8, 12);
    // With the censored wait moved to 2.5, the end at 3 has 5 at risk: S(3) = 3/4 * 4/5.
    const censorFirst = kaplanMeier(WAITS.map((wait) => (wait.censored === true && wait.time === 3 ? { ...wait, time: 2.5 } : wait)));
    expect(survivalAt(censorFirst, 3)).toBeCloseTo(3 / 5, 12);
  });

  it("gives a median above the plain median of the same times: the plain quantile reads low", () => {
    // The first time with S <= 1/2 is 5. The plain median of the times 1 2 3 3 5 6 9 9 is (3 + 5) / 2 = 4.
    expect(survivalQuantile(curve, 0.5)).toBe(5);
    const times = WAITS.map((wait) => wait.time);
    expect(median(times)).toBe(4);
    expect(survivalQuantile(curve, 0.5)).toBeGreaterThan(median(times));
    // The level of `survivalQuantile` is the chance: the p90 of the waits is the level 0.1. The curve stays at 15/32 or more.
    // The plain p90 is a number, and the Kaplan-Meier p90 has no read.
    expect(quantile(times, 0.9)).toBeGreaterThan(0);
    expect(survivalQuantile(curve, 0.1)).toBeUndefined();
    // The p25 of the waits is the level 0.75: the first step with S <= 3/4 is at 2.
    expect(survivalQuantile(curve, 0.75)).toBe(2);
  });

  it("gives no read of the quantile when no wait ended, and a step curve of 1 with no step", () => {
    const open = kaplanMeier([4, 7, 7].map((time) => ({ time, censored: true })));
    expect(open.steps).toEqual([]);
    expect([open.count, open.events, open.censored, open.last]).toEqual([3, 0, 3, 7]);
    expect(survivalQuantile(open, 0.5)).toBeUndefined();
    expect(survivalAt(open, 5)).toBe(1);
    expect(survivalAt(open, 8)).toBeUndefined();
  });

  it("refuses no data: there is no curve of an empty list", () => {
    expect(() => kaplanMeier([])).toThrow(RangeError);
  });

  it("holds the quantile of the curve at or after the quantile of the same times with each wait as an end", async () => {
    // A censored wait keeps its weight in the curve to its time, so S with censors is never below S with ends only.
    const wait = fc.record({ time: fc.integer({ min: 0, max: 30 }), censored: fc.boolean() });
    await fc.assert(
      fc.property(fc.array(wait, { minLength: 1, maxLength: 25 }), fc.double({ min: 0.01, max: 0.99, noNaN: true }), (waits, p) => {
        const censoring = survivalQuantile(kaplanMeier(waits), p);
        const ended = survivalQuantile(
          kaplanMeier(waits.map((item) => ({ time: item.time }))),
          p,
        );
        // With all waits as ends, the curve always gets to 0, so `ended` has a value.
        expect(ended).toBeDefined();
        if (censoring !== undefined && ended !== undefined) expect(censoring).toBeGreaterThanOrEqual(ended);
      }),
      { numRuns: 200, seed: 20261221 },
    );
  });
});
