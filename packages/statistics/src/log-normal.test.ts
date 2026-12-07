import { describe, expect, it } from "vitest";
import { random, type Random } from "@mark1russell7/rigor-generators";
import { fitLogNormal, ksCritical, ksDistance, logNormalCdf, logNormalQuantile, type LogNormalLaw } from "./log-normal.ts";

/** This function gives `n` draws of a log-normal law. */
const draws = (r: Random, n: number, meanLog: number, sdLog: number): number[] => Array.from({ length: n }, () => Math.exp(r.normal(meanLog, sdLog)));

/** This function gives the share of `runs` seeded samples whose distance is above the critical value at 5%. */
function refusedShare(runs: number, n: number, sample: (r: Random) => number[], distanceOf: (values: number[]) => number, fitted: boolean): number {
  const limit = ksCritical(n, 0.05, { fitted });
  let refused = 0;
  for (let run = 0; run < runs; run++) if (distanceOf(sample(random(`ks ${fitted} ${run}`))) > limit) refused++;
  return refused / runs;
}

describe("fitLogNormal", () => {
  it("recovers the parameters of a seeded sample", () => {
    const law = fitLogNormal(draws(random("recover"), 4000, 1.2, 0.6));
    expect(law.n).toBe(4000);
    expect(law.meanLog).toBeCloseTo(1.2, 1);
    expect(law.sdLog).toBeCloseTo(0.6, 1);
    expect(Math.abs(law.meanLog - 1.2)).toBeLessThan(0.04);
    expect(Math.abs(law.sdLog - 0.6)).toBeLessThan(0.03);
  });

  it("gives the mean and the sample SD of the logs", () => {
    const law = fitLogNormal([1, Math.E, Math.E ** 2]);
    expect(law.meanLog).toBeCloseTo(1, 12);
    expect(law.sdLog).toBeCloseTo(1, 12);
  });

  it("refuses too few values, values that are not positive, and equal values", () => {
    expect(() => fitLogNormal([2])).toThrow(RangeError);
    expect(() => fitLogNormal([1, 0])).toThrow(RangeError);
    expect(() => fitLogNormal([1, -2])).toThrow(RangeError);
    expect(() => fitLogNormal([1, Infinity])).toThrow(RangeError);
    expect(() => fitLogNormal([3, 3, 3])).toThrow(/equal/);
  });
});

describe("logNormalCdf and logNormalQuantile", () => {
  const law: LogNormalLaw = { meanLog: 0.5, sdLog: 0.8, n: 10 };

  it("gives the median at exp(meanLog), and each is the inverse of the other", () => {
    expect(logNormalQuantile(law, 0.5)).toBeCloseTo(Math.exp(0.5), 9);
    expect(logNormalCdf(law, Math.exp(0.5))).toBeCloseTo(0.5, 9);
    for (const p of [0.01, 0.1, 0.25, 0.75, 0.9, 0.99]) expect(logNormalCdf(law, logNormalQuantile(law, p))).toBeCloseTo(p, 6);
  });

  it("gives 0 at 0 and below, and 1 at infinity", () => {
    expect(logNormalCdf(law, 0)).toBe(0);
    expect(logNormalCdf(law, -1)).toBe(0);
    expect(logNormalCdf(law, Infinity)).toBe(1);
  });

  it("refuses a bad law, a bad x and a p outside (0, 1)", () => {
    expect(() => logNormalCdf({ meanLog: 0, sdLog: 0, n: 2 }, 1)).toThrow(RangeError);
    expect(() => logNormalCdf(law, Number.NaN)).toThrow(RangeError);
    expect(() => logNormalQuantile(law, 0)).toThrow(RangeError);
    expect(() => logNormalQuantile(law, 1)).toThrow(RangeError);
    expect(() => logNormalQuantile({ meanLog: Number.NaN, sdLog: 1, n: 2 }, 0.5)).toThrow(RangeError);
  });
});

describe("ksDistance", () => {
  const uniform = (x: number): number => Math.min(1, Math.max(0, x));

  it("gives the exact distance of small lists", () => {
    expect(ksDistance([0.5], uniform)).toBe(0.5);
    expect(ksDistance([0.25, 0.75], uniform)).toBe(0.25);
    expect(ksDistance([0.9, 0.1], uniform)).toBeCloseTo(0.4, 12);
  });

  it("refuses an empty list, a value that is not a number, and a bad cdf", () => {
    expect(() => ksDistance([], uniform)).toThrow(RangeError);
    expect(() => ksDistance([Number.NaN], uniform)).toThrow(RangeError);
    expect(() => ksDistance([0.5], () => 2)).toThrow(RangeError);
  });

  it("flags a bad fit and passes a good one", () => {
    const good = draws(random("good fit"), 300, 0, 0.7);
    const goodLaw = fitLogNormal(good);
    expect(ksDistance(good, (x) => logNormalCdf(goodLaw, x))).toBeLessThan(ksCritical(300, 0.05, { fitted: true }));
    const r = random("bad fit");
    const bad = Array.from({ length: 300 }, () => 1 + 9 * r.next());
    const badLaw = fitLogNormal(bad);
    expect(ksDistance(bad, (x) => logNormalCdf(badLaw, x))).toBeGreaterThan(ksCritical(300, 0.05, { fitted: true }));
  });
});

describe("ksCritical", () => {
  it("gives the asymptotic values for a large n", () => {
    expect(ksCritical(10000, 0.05) * 100).toBeCloseTo(1.358, 2);
    expect(ksCritical(10000, 0.05, { fitted: true }) * 100).toBeCloseTo(0.895, 2);
  });

  it("refuses a bad n and a level that is not in the table", () => {
    expect(() => ksCritical(0)).toThrow(RangeError);
    expect(() => ksCritical(2.5)).toThrow(RangeError);
    expect(() => ksCritical(10, 0.2 as 0.05)).toThrow(RangeError);
  });

  it("refuses about 5% of the samples of the right law, for a known and for a fitted law", () => {
    const known = refusedShare(400, 40, (r) => Array.from({ length: 40 }, () => r.next()), (v) => ksDistance(v, (x) => Math.min(1, Math.max(0, x))), false);
    const fitted = refusedShare(400, 40, (r) => draws(r, 40, 2, 1.1), (v) => { const law = fitLogNormal(v); return ksDistance(v, (x) => logNormalCdf(law, x)); }, true);
    for (const share of [known, fitted]) {
      expect(share).toBeGreaterThan(0.02);
      expect(share).toBeLessThan(0.09);
    }
  });
});
