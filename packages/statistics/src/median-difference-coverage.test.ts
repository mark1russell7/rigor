import { describe, expect, it } from "vitest";
import { random } from "@mark1russell7/rigor-generators";
import { bootstrap, bootstrapMedianDifference, bootstrapTwo, median, medianDifferenceShrink, wilson } from "./index.ts";

const difference = (a: readonly number[], b: readonly number[]): number => median(a) - median(b);

/** Two samples of `n` values from one normal law of spread 0.01, so the true difference of the medians is 0. */
function samples(n: number, r: ReturnType<typeof random>): [number[], number[]] {
  return [Array.from({ length: n }, () => r.normal(0, 0.01)), Array.from({ length: n }, () => r.normal(0, 0.01))];
}

describe("the option shrink", () => {
  const a = [1.02, 0.97, 1.01, 1.05, 0.99, 1.03, 0.96, 1.0, 1.04, 0.98, 1.01, 1.02];
  const b = [1.0, 1.01, 0.99, 1.02, 0.98, 1.03, 1.0, 0.97, 1.01, 1.0, 0.99, 1.04];
  const options = { runs: 400, seed: 3, against: 0 };

  it("keeps each result with the default and with the factor 1", () => {
    const plain = bootstrapTwo(a, b, difference, options);
    expect(bootstrapTwo(a, b, difference, { ...options, shrink: 1 })).toEqual(plain);
  });

  it("moves each end toward the estimate by the factor, and keeps the estimate and the draws", () => {
    const plain = bootstrapTwo(a, b, difference, options);
    const narrow = bootstrapTwo(a, b, difference, { ...options, shrink: 0.5 });
    expect(narrow.estimate).toBe(plain.estimate);
    expect(narrow.finite).toBe(plain.finite);
    expect(narrow.low).toBeCloseTo(plain.estimate + 0.5 * (plain.low - plain.estimate), 12);
    expect(narrow.high).toBeCloseTo(plain.estimate + 0.5 * (plain.high - plain.estimate), 12);
  });

  it("gives the p of the moved runs", () => {
    // The estimate is above 0, so a factor near 0 puts each run near the estimate, and the claim "above 0" has a small p.
    const plain = bootstrapTwo(a, b, difference, options);
    expect(plain.estimate).toBeGreaterThan(0);
    const narrow = bootstrapTwo(a, b, difference, { ...options, shrink: 0.01 });
    expect(narrow.pAbove).toBeLessThan(plain.pAbove as number);
    expect(narrow.pBelow).toBeGreaterThan(plain.pBelow as number);
  });

  it("refuses a factor that is not a finite number above 0", () => {
    for (const shrink of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => bootstrapTwo(a, b, difference, { ...options, shrink })).toThrow(RangeError);
    }
  });

  it("does nothing when the estimate is not finite", () => {
    // The estimate reads the data array itself, and each run reads a drawn sample, so only the estimate is infinite.
    const data = [1, 2, 3, 4, 5];
    const statistic = (sample: readonly number[]): number => (sample === data ? Number.POSITIVE_INFINITY : (sample[0] as number));
    const plain = bootstrap(data, statistic, { runs: 50 });
    expect(bootstrap(data, statistic, { runs: 50, shrink: 0.5 })).toEqual(plain);
  });
});

describe("bootstrapMedianDifference", () => {
  const a = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5, 8];
  const b = [2, 7, 1, 8, 2, 8, 1, 8, 2, 8, 4, 5];

  it("is bootstrapTwo of the difference of the medians with the factor medianDifferenceShrink", () => {
    const given = { runs: 300, seed: "d" };
    expect(bootstrapMedianDifference(a, b, given)).toEqual(bootstrapTwo(a, b, difference, { ...given, shrink: medianDifferenceShrink }));
  });

  it("lets your own factor replace the default, and 1 gives the plain interval", () => {
    const given = { runs: 300, seed: "d" };
    expect(bootstrapMedianDifference(a, b, { ...given, shrink: 1 })).toEqual(bootstrapTwo(a, b, difference, given));
    expect(bootstrapMedianDifference(a, b, { ...given, shrink: undefined as unknown as number })).toEqual(bootstrapMedianDifference(a, b, given));
  });
});

/**
 * The A/A coverage flip. The fixture has a known spread: two samples of 12 values from one normal law, so the true difference of the medians
 * is 0. The interval at the level 0.95 must hold 0 in a share of the samples that the Wilson interval of the count does not separate from 0.95.
 * The plain percentile interval holds 0 too often (0.96 here), so its Wilson interval is above 0.95.
 */
describe("A/A coverage of the interval of the difference of two medians of 12 values", () => {
  const trials = 6000;
  const covered = (shrink: number): number => {
    const r = random("median-difference-coverage");
    let hits = 0;
    for (let t = 0; t < trials; t++) {
      const [a, b] = samples(12, r);
      const d = bootstrapTwo(a, b, difference, { runs: 400, seed: t + 1, shrink });
      if (d.low <= 0 && 0 <= d.high) hits++;
    }
    return hits;
  };

  it("holds the true difference in a share that is not apart from 0.95 with medianDifferenceShrink, and in too many samples without it", () => {
    const plainHits = covered(1);
    const old = wilson(plainHits, trials);
    const fixed = wilson(covered(medianDifferenceShrink), trials);
    expect(old.low, `the plain interval holds 0 in ${String(plainHits)} of ${String(trials)}`).toBeGreaterThan(0.95);
    expect(fixed.low).toBeLessThanOrEqual(0.95);
    expect(fixed.high).toBeGreaterThanOrEqual(0.95);
  }, 120_000);
});
