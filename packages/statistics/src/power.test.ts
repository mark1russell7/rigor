import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { normalQuantile } from "./probability.ts";
import { binomialTest } from "./discrete.ts";
import { binomialSampleSize, optionFloor, tQuantile } from "./power.ts";

// Values of a published table of the Student t law, to 5 places.
const TABLE: readonly (readonly [number, number, number])[] = [
  [0.975, 1, 12.7062],
  [0.975, 5, 2.57058],
  [0.975, 10, 2.22814],
  [0.975, 30, 2.04227],
  [0.995, 5, 4.03214],
  [0.995, 20, 2.84534],
  [0.9, 3, 1.63774],
  [0.8, 10, 0.87906],
];

describe("tQuantile", () => {
  it.each(TABLE)("gives the table value at p %s and df %s", (p, df, value) => {
    expect(tQuantile(p, df)).toBeCloseTo(value, 4);
  });

  it("is odd about p of 0.5, and goes to the normal law at a large df", () => {
    expect(tQuantile(0.5, 7)).toBeCloseTo(0, 10);
    expect(tQuantile(0.025, 10)).toBeCloseTo(-tQuantile(0.975, 10), 10);
    expect(tQuantile(0.975, 1e7)).toBeCloseTo(1.95996, 4);
  });

  it("rises with p and falls with df", async () => {
    await fc.assert(
      fc.property(fc.double({ min: 0.51, max: 0.98, noNaN: true }), fc.integer({ min: 1, max: 200 }), (p, df) => {
        expect(tQuantile(p + 0.01, df)).toBeGreaterThan(tQuantile(p, df));
        expect(tQuantile(p, df + 1)).toBeLessThan(tQuantile(p, df));
      }),
    );
  });

  /** The closed forms of the quantile at df 1 and 2. Each form uses `p - 0.5` or `1 - p`, which are exact, so the form keeps its digits. */
  const closed = (p: number, df: 1 | 2): number => {
    if (df === 2) return (p - 0.5) * Math.sqrt(2 / (p * (1 - p)));
    return p < 0.75 ? Math.tan(Math.PI * (p - 0.5)) : 1 / Math.tan(Math.PI * (1 - p));
  };
  const relative = (got: number, want: number): number => Math.abs(got / want - 1);
  const LEVELS = [0.5 + 1e-9, 0.5 + 1e-7, 0.5 + 1e-4, 0.6, 0.9, 0.975, 0.999, 1 - 1e-6, 1 - 1e-9, 1 - 1e-12];

  it("equals the closed forms at df 1 and 2, near p of 0.5 and in the far tail", () => {
    for (const df of [1, 2] as const) {
      for (const p of LEVELS) {
        expect(relative(tQuantile(p, df), closed(p, df))).toBeLessThan(1e-10);
        expect(tQuantile(1 - p, df)).toBe(-tQuantile(p, df));
      }
    }
  });

  it("gives the same quantile from the bisection and from the series at the switch to the series", () => {
    // Below 1e5 degrees of freedom the function bisects the shares of the law. From 1e5, it uses the Cornish-Fisher series.
    for (const p of LEVELS) expect(relative(tQuantile(p, 1e5 - 1e-4), tQuantile(p, 1e5))).toBeLessThan(1e-11);
  });

  it("goes to the normal quantile as 1 / df at a large df", () => {
    for (const p of [0.6, 0.975, 1 - 1e-9]) {
      const z = normalQuantile(p);
      expect(relative((tQuantile(p, 1e6) - z) * 1e6, (z ** 3 + z) / 4)).toBeLessThan(1e-5);
      for (const df of [1e6, 1e8, 1e10]) expect(tQuantile(p, df * 100)).toBeLessThan(tQuantile(p, df));
      expect(relative(tQuantile(p, 1e15), z)).toBeLessThan(1e-14);
    }
  });

  it("refuses a p out of the open interval and a bad df", () => {
    expect(() => tQuantile(0, 3)).toThrow(RangeError);
    expect(() => tQuantile(1, 3)).toThrow(RangeError);
    expect(() => tQuantile(0.9, 0)).toThrow(RangeError);
    expect(() => tQuantile(0.9, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

/** This function gives the share of seeded draws in which a pooled t test of two groups of `n` finds the shift. The level is that of a family of `tests`. */
function simulatedPower(n: number, tests: number, shift: number, seed: string, trials: number): number {
  const r = random(seed);
  const critical = tQuantile(1 - 0.05 / (2 * tests), 2 * n - 2);
  let found = 0;
  for (let t = 0; t < trials; t++) {
    const a = Array.from({ length: n }, () => r.normal(0, 1));
    const b = Array.from({ length: n }, () => r.normal(shift, 1));
    const ma = a.reduce((s, x) => s + x, 0) / n;
    const mb = b.reduce((s, x) => s + x, 0) / n;
    const pooled = (a.reduce((s, x) => s + (x - ma) ** 2, 0) + b.reduce((s, x) => s + (x - mb) ** 2, 0)) / (2 * n - 2);
    if (Math.abs(mb - ma) / Math.sqrt((2 * pooled) / n) > critical) found++;
  }
  return found / trials;
}

describe("optionFloor", () => {
  const SIGMA = 0.0243;
  const DELTA = 0.0389;

  it("gives the counts of the t form, above the counts of the normal form", () => {
    const floors = [1, 2, 3, 5, 6, 10, 18, 67].map((tests) => optionFloor({ sigma: SIGMA, delta: DELTA, tests }));
    expect(floors).toEqual([8, 9, 10, 11, 12, 13, 14, 17]);
  });

  it.each([1, 5, 67])("has a simulated power of 0.78 or more at the floor for %s tests, and less one count below", (tests) => {
    const n = optionFloor({ sigma: 1, delta: DELTA / SIGMA, tests });
    const at = simulatedPower(n, tests, DELTA / SIGMA, `rigor-statistics/optionFloor/at/${tests}`, 2000);
    const below = simulatedPower(n - 1, tests, DELTA / SIGMA, `rigor-statistics/optionFloor/below/${tests}`, 2000);
    expect(at).toBeGreaterThanOrEqual(0.78);
    expect(below).toBeLessThan(at);
  });

  it("gives the first count that meets its form, and depends only on the ratio of delta to sigma", async () => {
    // fc.double draws near log-uniformly over these ranges. A ratio and a scale are multiplicative, so this is the correct law.
    await fc.assert(
      fc.property(
        fc.double({ min: 0.3, max: 3, noNaN: true }),
        fc.integer({ min: 1, max: 100 }),
        fc.double({ min: 0.01, max: 10, noNaN: true }),
        (ratio, tests, scale) => {
          const n = optionFloor({ sigma: 1, delta: ratio, tests });
          const need = (count: number): number => {
            const df = 2 * count - 2;
            return 2 * ((tQuantile(1 - 0.05 / (2 * tests), df) + tQuantile(0.8, df)) / ratio) ** 2;
          };
          expect(n).toBeGreaterThanOrEqual(need(n));
          if (n > 2) expect(n - 1).toBeLessThan(need(n - 1));
          expect(optionFloor({ sigma: scale, delta: ratio * scale, tests })).toBe(n);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("does not fall when the family grows or the power rises", async () => {
    await fc.assert(
      fc.property(fc.double({ min: 0.3, max: 3, noNaN: true }), fc.integer({ min: 1, max: 100 }), (ratio, tests) => {
        const n = optionFloor({ sigma: 1, delta: ratio, tests });
        expect(optionFloor({ sigma: 1, delta: ratio, tests: tests + 1 })).toBeGreaterThanOrEqual(n);
        expect(optionFloor({ sigma: 1, delta: ratio, tests, power: 0.9 })).toBeGreaterThanOrEqual(n);
      }),
      { numRuns: 60 },
    );
  });

  it("refuses options out of their ranges", () => {
    expect(() => optionFloor({ sigma: 0, delta: 1, tests: 1 })).toThrow(RangeError);
    expect(() => optionFloor({ sigma: 1, delta: -1, tests: 1 })).toThrow(RangeError);
    expect(() => optionFloor({ sigma: 1, delta: 1, tests: 1.5 })).toThrow(RangeError);
    expect(() => optionFloor({ sigma: 1, delta: 1, tests: 1, alpha: 1 })).toThrow(RangeError);
    expect(() => optionFloor({ sigma: 1, delta: 1, tests: 1, power: 0.5 })).toThrow(RangeError);
  });
});

describe("binomialSampleSize", () => {
  // The published designs: the claim, the share, the two targets, and the count. Each comes from a source with its exact targets.
  it.each<readonly [string, number, number, number, number, number]>([
    // Ren and others (2012), British Journal of Cancer, doi:10.1038/bjc.2012.444, on the method of A'Hern (2001)
    ["Ren 2012", 0.1, 0.2, 0.05, 0.8, 78],
    // The statistical analysis plan of the trial NCT03654833 (MiST), from table 1 of A'Hern (2001), doi:10.1002/sim.721
    ["A'Hern 2001 in NCT03654833", 0.25, 0.5, 0.05, 0.8, 26],
    // The statistical analysis plan of the trial NCT00767819, arm I, computed with PASS 2002
    ["PASS 2002 in NCT00767819", 0.2, 0.4, 0.1, 0.9, 36],
  ])("gives the count of the published design %s", (_, claim, actual, alpha, power, count) => {
    expect(binomialSampleSize({ claim, actual, alpha, power }).count).toBe(count);
  });

  it("gives the published chances of the design with 78 cases", () => {
    const { reject, side, alpha, power } = binomialSampleSize({ claim: 0.1, actual: 0.2 });
    expect({ reject, side }).toEqual({ reject: 13, side: "greater" });
    // The exact sums of whole numbers
    expect(alpha).toBeCloseTo(0.045285742396, 11);
    expect(power).toBeCloseTo(0.80817916404, 11);
    // Ren and others (2012) print 4.53% and 80.81%. The exact power is 80.818%, so the two agree to one unit of the last printed digit
    expect(Math.abs(alpha - 0.0453)).toBeLessThan(1e-4);
    expect(Math.abs(power - 0.8081)).toBeLessThan(1e-4);
  });

  /** This function gives the most power of an exact test with `count` cases, from the definition: it tries each limit of the successes. */
  const bestPower = (count: number, claim: number, actual: number, alpha: number): number => {
    let best = 0;
    for (let k = 0; k <= count; k++) {
      const side = actual > claim ? "greater" : "less";
      if (binomialTest(k, count, claim, side) <= alpha * (1 + 1e-9)) best = Math.max(best, binomialTest(k, count, actual, side));
    }
    return best;
  };
  const designs = fc
    .record({ claim: fc.integer({ min: 0, max: 1000 }), actual: fc.integer({ min: 0, max: 1000 }), alpha: fc.constantFrom(0.01, 0.025, 0.05, 0.1, 0.2), power: fc.constantFrom(0.5, 0.8, 0.9, 0.95) })
    .filter(({ claim, actual }) => Math.abs(claim - actual) >= 150)
    .map((each) => ({ ...each, claim: each.claim / 1000, actual: each.actual / 1000 }));

  it("holds the two targets, and one case less misses the power", async () => {
    await fc.assert(
      fc.property(designs, (design) => {
        const { claim, actual, alpha, power } = design;
        const size = binomialSampleSize(design);
        const at = (share: number): number => binomialTest(size.reject, size.count, share, size.side);
        expect(size.alpha).toBeCloseTo(at(claim), 10);
        expect(size.power).toBeCloseTo(at(actual), 10);
        expect(size.alpha).toBeLessThanOrEqual(alpha * (1 + 1e-9));
        expect(size.power).toBeGreaterThanOrEqual(power * (1 - 1e-9));
        expect(bestPower(size.count - 1, claim, actual, alpha)).toBeLessThan(power);
      }),
      { numRuns: 200, seed: seedOf("rigor-statistics/binomialSampleSize") },
    );
  });

  it("gives the smallest count of all, not the count from which each larger count holds the power", () => {
    const size = binomialSampleSize({ claim: 0.1, actual: 0.2 });
    const misses = Array.from({ length: 200 }, (_, i) => i + 1).filter((count) => bestPower(count, 0.1, 0.2, 0.05) < 0.8);
    expect(misses.filter((count) => count < size.count)).toHaveLength(77);
    // The saw tooth: 88 cases are more than 78, and they miss the power
    expect(misses.at(-1)).toBe(88);
  });

  it("gives the same design for the failures of the opposite shares", () => {
    const more = binomialSampleSize({ claim: 0.25, actual: 0.5 });
    expect(binomialSampleSize({ claim: 0.75, actual: 0.5 })).toEqual({ ...more, reject: more.count - more.reject, side: "less" });
  });

  it("accepts a chance that is equal to a limit, and the shares 0 and 1", () => {
    // 5 successes in 5 cases have the chance 1/32 at a share of 1/2
    expect(binomialSampleSize({ claim: 0.5, actual: 1, alpha: 1 / 32 })).toEqual({ count: 5, reject: 5, side: "greater", alpha: expect.closeTo(1 / 32, 15) as number, power: 1 });
    // One success rejects a claim of 0, so the power is 1 - (1 - 1/2)^3
    expect(binomialSampleSize({ claim: 0, actual: 0.5, power: 0.875 })).toEqual({ count: 3, reject: 1, side: "greater", alpha: 0, power: expect.closeTo(0.875, 14) as number });
    expect(binomialSampleSize({ claim: 1, actual: 0 })).toEqual({ count: 1, reject: 0, side: "less", alpha: 0, power: 1 });
  });

  it.each([
    [{ claim: -0.1, actual: 0.5 }, "claim is from 0 to 1"],
    [{ claim: 0.1, actual: Number.NaN }, "actual is from 0 to 1"],
    [{ claim: 0.5, actual: 0.5 }, "two different shares"],
    [{ claim: 0.1, actual: 0.2, alpha: 0 }, "alpha is above 0"],
    [{ claim: 0.1, actual: 0.2, alpha: 0.3, power: 0.3 }, "power is above alpha"],
    [{ claim: 0.1, actual: 0.2, power: 1 }, "power is above alpha"],
    [{ claim: 0, actual: 1e-9 }, "no count up to 1000000"],
  ])("refuses %j", (options, message) => {
    expect(() => binomialSampleSize(options)).toThrow(message);
  });
});
