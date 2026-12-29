import { random } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { chiSquareFit, chiSquareP, cusumAlarm, cusumPlan, equalShares, gammaCdf, gammaTail, geometricFit, negativeBinomialCdf, negativeBinomialInterval, negativeBinomialQuantile } from "./index.ts";

/** One seeded count of successes before a failure, with the chance `share` of a failure at each try. */
const geometric = (next: () => number, share: number): number => Math.floor(Math.log(1 - next()) / Math.log(1 - share));

describe("gammaTail", () => {
  it("is 1 minus the distribution function, and keeps the digits of a small tail", () => {
    for (const x of [0, 0.5, 3, 12]) expect(gammaTail(x, 2.5, 1.5) + gammaCdf(x, 2.5, 1.5)).toBeCloseTo(1, 14);
    // The upper tail of the exponential law with the shape 1 is e^-x. 1 - gammaCdf is 0 there.
    expect(gammaTail(100, 1, 1) / Math.exp(-100)).toBeCloseTo(1, 10);
    expect(1 - gammaCdf(100, 1, 1)).toBe(0);
    expect(gammaTail(-1, 2, 1)).toBe(1);
    expect(gammaTail(Number.POSITIVE_INFINITY, 2, 1)).toBe(0);
    expect(() => gammaTail(Number.NaN, 2, 1)).toThrow(/gammaTail: x is NaN/);
    expect(() => gammaTail(1, 0, 1)).toThrow(/gammaTail: the shape/);
  });
});

describe("chiSquareP", () => {
  it("gives the known levels, and keeps the digits of a small p", () => {
    expect(chiSquareP(3.841458820694124, 1)).toBeCloseTo(0.05, 12);
    expect(chiSquareP(9.487729036781154, 4)).toBeCloseTo(0.05, 12);
    expect(chiSquareP(0, 3)).toBe(1);
    // With 1 degree of freedom, the p of 200 is erfc(10).
    expect(chiSquareP(200, 1) / 2.088487583762545e-45).toBeCloseTo(1, 9);
  });

  it("refuses a wrong count of degrees and a wrong statistic", () => {
    for (const df of [0, -1, 1.5, Number.NaN]) expect(() => chiSquareP(1, df)).toThrow(RangeError);
    for (const statistic of [-1, Number.NaN]) expect(() => chiSquareP(statistic, 1)).toThrow(RangeError);
  });
});

describe("chiSquareFit", () => {
  it("gives 0 and the p 1 for a perfect fit, and removes a degree for each fitted parameter", () => {
    expect(chiSquareFit([10, 20, 30], [10, 20, 30])).toEqual({ statistic: 0, df: 2, p: 1 });
    expect(chiSquareFit([12, 18, 30], [10, 20, 30], 1)).toMatchObject({ df: 1, statistic: 0.4 + 0.2 });
  });

  it("does not read the order of the bins", async () => {
    await fc.assert(
      fc.property(fc.array(fc.record({ o: fc.integer({ min: 0, max: 200 }), e: fc.integer({ min: 1, max: 200 }) }), { minLength: 2, maxLength: 12 }), (bins) => {
        const one = chiSquareFit(bins.map((b) => b.o), bins.map((b) => b.e));
        const back = bins.toReversed();
        const two = chiSquareFit(back.map((b) => b.o), back.map((b) => b.e));
        expect(two.df).toBe(one.df);
        expect(Math.abs(two.statistic - one.statistic)).toBeLessThanOrEqual(1e-12 * (1 + one.statistic));
        expect(one.p >= 0 && one.p <= 1).toBe(true);
      }),
    );
  });

  it("refuses lists that do not agree, wrong counts, and bins with no degree of freedom", () => {
    expect(() => chiSquareFit([1, 2], [1])).toThrow(/2 observed counts and 1 expected/);
    expect(() => chiSquareFit([1, 2], [1, 2], 1)).toThrow(/no degree of freedom/);
    expect(() => chiSquareFit([1, 2, 3], [1, 2, 3], 0.5)).toThrow(/fitted parameters is 0.5/);
    expect(() => chiSquareFit([1, 2], [1, 0])).toThrow(/expected count 1 is 0/);
    expect(() => chiSquareFit([1, -2], [1, 2])).toThrow(/observed count 1 is -2/);
  });
});

describe("equalShares", () => {
  it("gives the statistic of a table with 2 groups, and does not count a group with no tries", () => {
    const groups = [{ failures: 10, tries: 100 }, { failures: 30, tries: 100 }];
    const test = equalShares(groups);
    expect(test.statistic).toBeCloseTo(12.5, 12);
    expect(test.df).toBe(1);
    expect(test.p).toBeCloseTo(0.000406952, 9);
    expect(equalShares([...groups, { failures: 0, tries: 0 }])).toEqual(test);
    expect(equalShares([{ failures: 5, tries: 50 }, { failures: 10, tries: 100 }]).p).toBe(1);
  });

  it("refuses data that shows no difference, and wrong counts", () => {
    expect(() => equalShares([{ failures: 1, tries: 2 }])).toThrow(/2 groups or more/);
    expect(() => equalShares([{ failures: 0, tries: 2 }, { failures: 0, tries: 3 }])).toThrow(/same result/);
    expect(() => equalShares([{ failures: 2, tries: 2 }, { failures: 3, tries: 3 }])).toThrow(/same result/);
    expect(() => equalShares([{ failures: 3, tries: 2 }, { failures: 1, tries: 3 }])).toThrow(/3 failures in 2 tries/);
    expect(() => equalShares([{ failures: 0.5, tries: 2 }, { failures: 1, tries: 3 }])).toThrow(/whole number/);
  });
});

describe("geometricFit", () => {
  it("keeps its level on draws of the law, and rejects a mix of two shares", () => {
    let rejects = 0;
    for (let seed = 0; seed < 40; seed += 1) {
      const r = random(seed);
      if (geometricFit(Array.from({ length: 1000 }, () => geometric(() => r.next(), 0.3))).p < 0.01) rejects += 1;
    }
    expect(rejects).toBeLessThan(4);
    const r = random(7);
    const mix = Array.from({ length: 1000 }, (_, i) => geometric(() => r.next(), i % 2 === 0 ? 0.1 : 0.6));
    expect(geometricFit(mix).p).toBeLessThan(1e-6);
  });

  it("gives bins that hold each run one time, with expected counts of the smallest count or more", () => {
    const r = random(3);
    const runs = Array.from({ length: 300 }, () => geometric(() => r.next(), 0.4));
    const fit = geometricFit(runs);
    expect(fit.share).toBeCloseTo(300 / (300 + runs.reduce((a, b) => a + b, 0)), 14);
    expect(fit.bins.reduce((sum, bin) => sum + bin.observed, 0)).toBe(300);
    expect(fit.bins.reduce((sum, bin) => sum + bin.expected, 0)).toBeCloseTo(300, 9);
    for (const bin of fit.bins) expect(bin.expected).toBeGreaterThanOrEqual(5);
    expect(fit.bins.at(-1)?.label).toBe(`${fit.bins.length - 1}+`);
    expect(fit.df).toBe(fit.bins.length - 2);
    expect(geometricFit(runs, { share: 0.4 }).df).toBe(geometricFit(runs, { share: 0.4 }).bins.length - 1);
  });

  it("refuses small data and wrong options", () => {
    expect(() => geometricFit([])).toThrow(/0 runs/);
    expect(() => geometricFit([0, 0, 0])).toThrow(/the share is 1/);
    expect(() => geometricFit([1, 2, 3])).toThrow(/fewer than 3 bins/);
    expect(() => geometricFit([1.5, 2])).toThrow(/the run 0 is 1.5/);
    expect(() => geometricFit([1, 2], { minExpected: 0 })).toThrow(/smallest expected count/);
  });
});

describe("the negative binomial quantile", () => {
  it("gives the smallest count that holds the level", () => {
    expect(negativeBinomialQuantile(0.95, 1, 0.5)).toBe(4);
    expect(negativeBinomialCdf(4, 1, 0.5)).toBeCloseTo(1 - 1 / 32, 14);
    for (const [events, chance] of [[3, 0.23], [3, 0.54], [5, 0.05], [1, 0.9]] as const) {
      const k = negativeBinomialQuantile(0.95, events, chance);
      expect(k).toBe(negativeBinomialInterval(events, chance, 0.9).high);
      expect(negativeBinomialCdf(k, events, chance)).toBeGreaterThanOrEqual(0.95);
      expect(negativeBinomialCdf(k - 1, events, chance)).toBeLessThan(0.95);
    }
  });

  it("holds when the chance of the count 0 is below the range of a double", () => {
    expect(0.5 ** 2000).toBe(0);
    const k = negativeBinomialQuantile(0.5, 2000, 0.5);
    // The median is near the mean of 2000.
    expect(Math.abs(k - 2000)).toBeLessThan(3);
    expect(negativeBinomialCdf(k, 2000, 0.5)).toBeGreaterThanOrEqual(0.5);
  });

  it("ends at the edges", () => {
    expect(negativeBinomialQuantile(0, 3, 0.5)).toBe(0);
    expect(negativeBinomialQuantile(0.9, 3, 1)).toBe(0);
    expect(Number.isSafeInteger(negativeBinomialQuantile(1 - 2 ** -53, 3, 0.5))).toBe(true);
    expect(negativeBinomialCdf(-1, 3, 0.5)).toBe(0);
    expect(negativeBinomialCdf(2.9, 3, 0.5)).toBe(negativeBinomialCdf(2, 3, 0.5));
    expect(negativeBinomialCdf(Number.POSITIVE_INFINITY, 3, 0.5)).toBeCloseTo(1, 12);
    expect(() => negativeBinomialQuantile(1, 3, 0.5)).toThrow(RangeError);
    expect(() => negativeBinomialQuantile(0.5, 0, 0.5)).toThrow(RangeError);
    expect(() => negativeBinomialQuantile(0.5, 1, 0)).toThrow(RangeError);
    expect(() => negativeBinomialCdf(Number.NaN, 1, 0.5)).toThrow(RangeError);
  });
});

describe("cusumPlan", () => {
  it("gives the steps, the threshold and the counts of the plan", () => {
    const plan = cusumPlan(1e-5, 0.05, 1e9);
    expect(plan.failureStep).toBeCloseTo(Math.log(5000), 12);
    expect(plan.threshold).toBeCloseTo(Math.log(1e9), 12);
    expect([plan.failures, plan.successes]).toEqual([3, 94]);
    // The counts are true for the detector: 3 failures with 94 successes between them give the alarm, and 95 do not.
    const tries = (successes: number): boolean[] => [true, ...Array<boolean>(successes).fill(false), true, true];
    expect(cusumAlarm(tries(94), plan)).toBe(96);
    expect(cusumAlarm(tries(95), plan)).toBe(-1);
  });

  it("has a mean of more than the run length between false alarms on healthy draws", () => {
    const plan = cusumPlan(0.01, 0.3, 1000);
    let total = 0;
    for (let seed = 0; seed < 200; seed += 1) {
      const r = random(seed);
      function* healthy(): Generator<boolean> {
        for (;;) yield r.next() < 0.01;
      }
      total += cusumAlarm(healthy(), plan) + 1;
    }
    expect(total / 200).toBeGreaterThan(1000);
  });

  it("refuses chances with no change and a wrong run length", () => {
    expect(() => cusumPlan(0.1, 0.1, 100)).toThrow(/0 < healthy < faulty < 1/);
    expect(() => cusumPlan(0, 0.1, 100)).toThrow(RangeError);
    expect(() => cusumPlan(0.1, 1, 100)).toThrow(RangeError);
    for (const runLength of [1, Number.POSITIVE_INFINITY, Number.NaN]) expect(() => cusumPlan(0.1, 0.2, runLength)).toThrow(/run length/);
  });
});
