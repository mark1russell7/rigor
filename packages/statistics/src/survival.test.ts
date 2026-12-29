import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Z95 } from "./tests.ts";
import {
  type GreenwoodRead,
  greenwoodRead,
  kaplanMeier,
  survivalAt,
  survivalBand,
  survivalCombination,
  survivalDifference,
  survivalDifferenceOf,
  survivalQuantile,
  type SurvivalCurve,
  type TimeToEvent,
} from "./survival.ts";

// The remission times in weeks of the 6-MP group of Freireich and others (1963). A `+` time is censored.
const SIX_MP = "6 6 6 6+ 7 9+ 10 10+ 11+ 13 16 17+ 19+ 20+ 22 23 25+ 32+ 32+ 34+ 35+";
const observations: TimeToEvent[] = SIX_MP.split(" ").map((item) => ({ time: Number.parseFloat(item), censored: item.endsWith("+") }));

describe("kaplanMeier", () => {
  it("gives the textbook estimate and the Greenwood errors of the 6-MP group", () => {
    const curve = kaplanMeier(observations);
    expect(curve.steps.map((step) => [step.time, step.atRisk, step.events])).toEqual([
      [6, 21, 3],
      [7, 17, 1],
      [10, 15, 1],
      [13, 12, 1],
      [16, 11, 1],
      [22, 7, 1],
      [23, 6, 1],
    ]);
    const chances = [0.8571, 0.8067, 0.7529, 0.6902, 0.6275, 0.5378, 0.4482];
    const errors = [0.0764, 0.0869, 0.0963, 0.1068, 0.1141, 0.1282, 0.1346];
    curve.steps.forEach((step, index) => {
      expect(step.chance).toBeCloseTo(chances[index] ?? Number.NaN, 4);
      expect(step.se).toBeCloseTo(errors[index] ?? Number.NaN, 4);
    });
    expect([curve.count, curve.events, curve.censored, curve.last]).toEqual([21, 9, 12, 35]);
  });

  it("gives the same curve for grouped times", () => {
    const groups = new Map<string, TimeToEvent & { count: number }>();
    for (const observation of observations) {
      const key = `${String(observation.time)}${observation.censored === true ? "+" : ""}`;
      const group = groups.get(key) ?? { ...observation, count: 0 };
      groups.set(key, { ...group, count: group.count + 1 });
    }
    expect(kaplanMeier([...groups.values()].reverse())).toEqual(kaplanMeier(observations));
  });

  it("gives the share of the times above each time when no time is censored", () => {
    const curve = kaplanMeier([3, 1, 2, 2].map((time) => ({ time })));
    expect(curve.steps.map((step) => [step.time, step.chance])).toEqual([
      [1, 0.75],
      [2, 0.25],
      [3, 0],
    ]);
    expect(curve.steps[2]?.se).toBe(0);
  });

  it("refuses an empty list, a negative time, a time that is not finite and a wrong count", () => {
    expect(() => kaplanMeier([])).toThrow(RangeError);
    expect(() => kaplanMeier([{ time: -1 }])).toThrow(RangeError);
    expect(() => kaplanMeier([{ time: Number.POSITIVE_INFINITY }])).toThrow(RangeError);
    expect(() => kaplanMeier([{ time: 1, count: 1.5 }])).toThrow(RangeError);
    expect(() => kaplanMeier([{ time: 1, count: 0 }])).toThrow(RangeError);
  });
});

describe("survivalAt and survivalQuantile", () => {
  const curve = kaplanMeier(observations);

  it("gives the chance of the step function, and no read after a last censored time", () => {
    expect(survivalAt(curve, 0)).toBe(1);
    expect(survivalAt(curve, 5.9)).toBe(1);
    expect(survivalAt(curve, 6)).toBeCloseTo(0.8571, 4);
    expect(survivalAt(curve, 34)).toBeCloseTo(0.4482, 4);
    expect(survivalAt(curve, 35)).toBeCloseTo(0.4482, 4);
    expect(survivalAt(curve, 36)).toBeUndefined();
    expect(survivalAt(kaplanMeier([{ time: 1 }, { time: 2 }]), 9)).toBe(0);
    expect(() => survivalAt(curve, -1)).toThrow(RangeError);
  });

  it("gives the median 23 of the 6-MP group, and no read for a chance that the curve does not get to", () => {
    expect(survivalQuantile(curve, 0.5)).toBe(23);
    expect(survivalQuantile(curve, 0.9)).toBe(6);
    expect(survivalQuantile(curve, 0.4)).toBeUndefined();
    expect(survivalQuantile(kaplanMeier([1, 2, 3, 4].map((time) => ({ time }))), 0.5)).toBe(2);
    expect(() => survivalQuantile(curve, 1)).toThrow(RangeError);
  });
});

describe("survivalBand", () => {
  const curve = kaplanMeier(observations);

  it("gives the log-log interval of the 6-MP group", () => {
    // The 95% log-log intervals of the 6-MP group (Freireich and others, 1963), as R survival gives them with conf.type "log-log".
    const expected: [number, number, number][] = [
      [6, 0.62, 0.952],
      [10, 0.503, 0.889],
      [23, 0.188, 0.68],
    ];
    for (const [time, low, high] of expected) {
      const band = survivalBand(curve, time);
      expect(band?.low).toBeCloseTo(low, 2);
      expect(band?.high).toBeCloseTo(high, 2);
      expect(band?.chance).toBe(survivalAt(curve, time));
    }
  });

  it("holds the chance in the interval, and the interval in the range 0 to 1", () => {
    for (let time = 0; time <= curve.last; time += 0.5) {
      const band = survivalBand(curve, time);
      if (band === undefined) throw new Error(`no read at ${time}`);
      expect(band.low).toBeGreaterThanOrEqual(0);
      expect(band.low).toBeLessThanOrEqual(band.chance);
      expect(band.chance).toBeLessThanOrEqual(band.high);
      expect(band.high).toBeLessThanOrEqual(1);
    }
  });

  it("gives a narrower interval with more observations of the same form, and no width at z 0", () => {
    const many = kaplanMeier(observations.map((item) => ({ ...item, count: 100 })));
    const few = survivalBand(curve, 16);
    const more = survivalBand(many, 16);
    expect(more?.chance).toBeCloseTo(few?.chance ?? 0, 12);
    expect((more?.high ?? 1) - (more?.low ?? 0)).toBeLessThan(((few?.high ?? 1) - (few?.low ?? 0)) / 5);
    expect(survivalBand(curve, 16, 0)).toEqual({ low: few?.chance, chance: few?.chance, high: few?.chance });
  });

  it("gives 1 to 1 before the first step, 0 to 0 at a chance of 0, and no read after an open end", () => {
    expect(survivalBand(curve, 1)).toEqual({ low: 1, chance: 1, high: 1 });
    expect(survivalBand(curve, curve.last + 1)).toBeUndefined();
    const closed = kaplanMeier([{ time: 1 }, { time: 2 }]);
    expect(survivalBand(closed, 3)).toEqual({ low: 0, chance: 0, high: 0 });
  });

  it("refuses a bad z and a bad time", () => {
    expect(() => survivalBand(curve, 6, -1)).toThrow(RangeError);
    expect(() => survivalBand(curve, 6, Number.NaN)).toThrow(RangeError);
    expect(() => survivalBand(curve, -1)).toThrow(RangeError);
  });
});

describe("survivalDifference", () => {
  // A made-up sample of 6 times: 1, 2, 2, 3+, 4, 5+. A `+` time is censored.
  //   time 1: atRisk 6, events 1. S = 5/6.             V = 1/(6*5)        = 1/30.
  //   time 2: atRisk 5, events 2. S = 5/6 * 3/5 = 1/2. V = 1/30 + 2/(5*3) = 1/6.
  //   time 3: one censored time. Then 2 times are at risk.
  //   time 4: atRisk 2, events 1. S = 1/2 * 1/2 = 1/4. V = 1/6 + 1/(2*1)  = 2/3.
  //   last = 5, and S(5) = 1/4 > 0, so a time after 5 has no read.
  // From 1.5 to 4: S(a) = 5/6, V(a) = 1/30, S(b) = 1/4, V(b) = 2/3.
  //   difference = 5/6 - 1/4 = 7/12.
  //   variance = S(a)^2 V(a) + S(b)^2 V(b) - 2 S(a) S(b) V(a) = 25/1080 + 45/1080 - 15/1080 = 11/216.
  //   se = sqrt(11/216) = 0.2256677. 7/12 + Z95 * se = 1.0256 > 1, so high is clamped to 1. low = 0.1410327.
  // From 0.5 to 2: S(a) = 1, V(a) = 0, S(b) = 1/2, V(b) = 1/6.
  //   difference = 1/2. variance = 1/4 * 1/6 = 1/24. se = 0.2041241. The interval is 0.0999240 to 0.9000760.
  const sample: TimeToEvent[] = [{ time: 1 }, { time: 2, count: 2 }, { time: 3, censored: true }, { time: 4 }, { time: 5, censored: true }];
  const curve = kaplanMeier(sample);

  it("gives the hand-computed difference, its Greenwood error with the covariance, and the clamped Wald interval", () => {
    const result = survivalDifference(curve, 1.5, 4);
    expect(result?.from).toBe(1.5);
    expect(result?.to).toBe(4);
    expect(result?.difference).toBeCloseTo(7 / 12, 12);
    expect(result?.se).toBeCloseTo(Math.sqrt(11 / 216), 12);
    expect(result?.se).toBeCloseTo(0.2256677, 6);
    expect(result?.low).toBeCloseTo(7 / 12 - Z95 * Math.sqrt(11 / 216), 12);
    expect(result?.low).toBeCloseTo(0.1410327, 6);
    expect(result?.high).toBe(1);
  });

  it("gives S = 1 and V = 0 before the first event", () => {
    const result = survivalDifference(curve, 0.5, 2);
    expect(result?.difference).toBeCloseTo(0.5, 12);
    expect(result?.se).toBeCloseTo(Math.sqrt(1 / 24), 12);
    expect(result?.low).toBeCloseTo(0.099924, 6);
    expect(result?.high).toBeCloseTo(0.900076, 6);
    expect(survivalDifference(curve, 0, 0.9)).toEqual({ from: 0, to: 0.9, difference: 0, se: 0, low: 0, high: 0 });
  });

  it("flips the sign for a swap of the times, with the same se and a range of -1 to 0", () => {
    const forward = survivalDifference(curve, 1.5, 4);
    const back = survivalDifference(curve, 4, 1.5);
    expect(back?.difference).toBeCloseTo(-(7 / 12), 12);
    expect(back?.se).toBe(forward?.se);
    expect(back?.low).toBe(-1);
    expect(back?.high).toBeCloseTo(-(forward?.low ?? Number.NaN), 12);
  });

  it("gives 0 with an se of 0 for equal times and for two times with no event between them", () => {
    expect(survivalDifference(curve, 4, 4)).toEqual({ from: 4, to: 4, difference: 0, se: 0, low: 0, high: 0 });
    expect(survivalDifference(curve, 2, 3.5)).toEqual({ from: 2, to: 3.5, difference: 0, se: 0, low: 0, high: 0 });
  });

  it("gives no read where survivalBand gives no read, and a difference to 0 on a closed curve", () => {
    expect(survivalBand(curve, 6)).toBeUndefined();
    expect(survivalDifference(curve, 1, 6)).toBeUndefined();
    expect(survivalDifference(curve, 6, 1)).toBeUndefined();
    expect(survivalDifference(curve, 1, 5)?.difference).toBeCloseTo(5 / 6 - 1 / 4, 12);
    // Times 1 and 2 with no censored time: S(1) = 1/2 and V(1) = 1/2. The step at 2 has no survivor, so it adds no term.
    const closed = kaplanMeier([{ time: 1 }, { time: 2 }]);
    const result = survivalDifference(closed, 1, 3);
    expect(result?.difference).toBe(0.5);
    expect(result?.se).toBeCloseTo(Math.sqrt(0.25 * 0.5), 12);
  });

  it("gives the Greenwood error of the 6-MP group from time 0", () => {
    const sixMp = kaplanMeier(observations);
    const result = survivalDifference(sixMp, 0, 23);
    expect(result?.difference).toBeCloseTo(1 - 0.4482, 4);
    expect(result?.se).toBeCloseTo(0.1346, 4);
  });

  it("refuses a bad z and a bad time", () => {
    expect(() => survivalDifference(curve, 1, 2, -1)).toThrow(RangeError);
    expect(() => survivalDifference(curve, 1, 2, Number.NaN)).toThrow(RangeError);
    expect(() => survivalDifference(curve, -1, 2)).toThrow(RangeError);
    expect(() => survivalDifference(curve, 1, Number.NaN)).toThrow(RangeError);
  });

  it("gives a variance of 0 or more, 0 at equal times, and the step se from time 0, on random samples", async () => {
    // Each time is 1 or more, so S(0) = 1 and V(0) = 0. Then the se from time 0 is the se of the step.
    const item = fc.record({ time: fc.integer({ min: 1, max: 8 }), censored: fc.boolean(), count: fc.integer({ min: 1, max: 3 }) });
    const time = fc.integer({ min: 0, max: 20 }).map((value) => value / 2);
    await fc.assert(
      fc.property(fc.array(item, { minLength: 1, maxLength: 10 }), time, time, (items, from, to) => {
        const sampled = kaplanMeier(items);
        const result = survivalDifference(sampled, from, to);
        const startChance = survivalAt(sampled, from);
        const endChance = survivalAt(sampled, to);
        if (startChance === undefined || endChance === undefined) {
          expect(result).toBeUndefined();
          return;
        }
        if (result === undefined) throw new Error("no read inside the curve");
        expect(Number.isFinite(result.se)).toBe(true);
        expect(result.se).toBeGreaterThanOrEqual(0);
        expect(result.difference).toBeCloseTo(startChance - endChance, 12);
        expect(result.low).toBeLessThanOrEqual(result.difference);
        expect(result.difference).toBeLessThanOrEqual(result.high);
        expect(survivalDifference(sampled, from, from)).toEqual({ from, to: from, difference: 0, se: 0, low: 0, high: 0 });
        const fromZero = survivalDifference(sampled, 0, to);
        expect(fromZero?.se).toBeCloseTo(stepSe(sampled, to), 12);
      }),
      { numRuns: 100 },
    );
  });
});

describe("greenwoodRead, survivalDifferenceOf and survivalCombination", () => {
  // The made-up sample of the survivalDifference tests: 1, 2, 2, 3+, 4, 5+. A `+` time is censored.
  //   S(1.5) = 5/6 and V(1.5) = 1/30. S(4) = 1/4 and V(4) = 2/3.
  const curve = kaplanMeier([{ time: 1 }, { time: 2, count: 2 }, { time: 3, censored: true }, { time: 4 }, { time: 5, censored: true }]);
  const sixMp = kaplanMeier(observations);
  const pairs: [SurvivalCurve, number, number][] = [
    [curve, 1.5, 4],
    [curve, 4, 1.5],
    [curve, 0.5, 2],
    [curve, 0, 0.9],
    [curve, 4, 4],
    [curve, 2, 3.5],
    [curve, 1, 5],
    [sixMp, 0, 23],
    [sixMp, 16, 7],
    [sixMp, 10, 10],
    [sixMp, 6.5, 34],
  ];

  function read(source: SurvivalCurve, time: number): GreenwoodRead {
    const result = greenwoodRead(source, time);
    if (result === undefined) throw new Error(`no read at ${time}`);
    return result;
  }

  it("gives the hand-computed chance and Greenwood sum, and no read where survivalAt gives no read", () => {
    const early = read(curve, 1.5);
    expect(early.time).toBe(1.5);
    expect(early.chance).toBeCloseTo(5 / 6, 12);
    expect(early.sum).toBeCloseTo(1 / 30, 12);
    const late = read(curve, 4);
    expect(late.chance).toBeCloseTo(1 / 4, 12);
    expect(late.sum).toBeCloseTo(2 / 3, 12);
    expect(greenwoodRead(curve, 0.5)).toEqual({ time: 0.5, chance: 1, sum: 0 });
    expect(greenwoodRead(curve, 6)).toBeUndefined();
    expect(() => greenwoodRead(curve, -1)).toThrow(RangeError);
  });

  it("gives with survivalDifferenceOf the same result as survivalDifference", () => {
    for (const [source, from, to] of pairs) {
      expect(survivalDifferenceOf(read(source, from), read(source, to))).toEqual(survivalDifference(source, from, to));
      expect(survivalDifferenceOf(read(source, from), read(source, to), 1)).toEqual(survivalDifference(source, from, to, 1));
    }
  });

  it("gives with the weights 1 and -1 the value and the se of survivalDifference", () => {
    for (const [source, from, to] of pairs) {
      const difference = survivalDifference(source, from, to);
      const combination = survivalCombination([
        { read: read(source, from), weight: 1 },
        { read: read(source, to), weight: -1 },
      ]);
      expect(combination.value).toBeCloseTo(difference?.difference ?? Number.NaN, 12);
      expect(combination.se).toBeCloseTo(difference?.se ?? Number.NaN, 12);
      expect(combination.low).toBeCloseTo(combination.value - Z95 * combination.se, 12);
      expect(combination.high).toBeCloseTo(combination.value + Z95 * combination.se, 12);
    }
  });

  it("gives the variance of the full covariance matrix for 4 reads with interpolation weights", () => {
    // The value is S at 30% of the way from 6.5 to 10.5, minus S at 75% of the way from 15 to 25.
    const times = [6.5, 10.5, 15, 25];
    const weights = [0.7, 0.3, -0.25, -0.75];
    const reads = times.map((time) => read(sixMp, time));
    // The brute check: the 4x4 matrix C[i][j] = S_i * S_j * V(min(t_i, t_j)), and the variance w' C w.
    let variance = 0;
    let value = 0;
    reads.forEach((left, i) => {
      value += (weights[i] ?? 0) * left.chance;
      reads.forEach((right, j) => {
        const shared = left.time <= right.time ? left.sum : right.sum;
        variance += (weights[i] ?? 0) * (weights[j] ?? 0) * left.chance * right.chance * shared;
      });
    });
    const terms = reads.map((item, index) => ({ read: item, weight: weights[index] ?? 0 }));
    const result = survivalCombination(terms);
    expect(result.value).toBeCloseTo(value, 12);
    expect(result.se).toBeCloseTo(Math.sqrt(variance), 12);
    expect(result.se).toBeGreaterThan(0);
    expect(survivalCombination([...terms].reverse())).toEqual(result);
    expect(survivalCombination(terms, 0)).toEqual({ value: result.value, se: result.se, low: result.value, high: result.value });
  });

  it("scales the value by k and the se by |k| when all the weights scale by k", () => {
    const weights = [0.7, 0.3, -0.25, -0.75];
    const terms = [6.5, 10.5, 15, 25].map((time, index) => ({ read: read(sixMp, time), weight: weights[index] ?? 0 }));
    const base = survivalCombination(terms);
    for (const k of [2, -3, 0.5, 0]) {
      const scaled = survivalCombination(terms.map((term) => ({ read: term.read, weight: k * term.weight })));
      expect(scaled.value).toBeCloseTo(k * base.value, 12);
      expect(scaled.se).toBeCloseTo(Math.abs(k) * base.se, 12);
    }
  });

  it("gives 0 with an se of 0 for an empty list, and does not clamp the interval", () => {
    expect(survivalCombination([])).toEqual({ value: 0, se: 0, low: 0, high: 0 });
    // 3 * S(4) = 3/4. With z = 10, the interval goes below 0 and above 1.
    const wide = survivalCombination([{ read: read(curve, 4), weight: 3 }], 10);
    expect(wide.value).toBeCloseTo(3 / 4, 12);
    expect(wide.low).toBeLessThan(0);
    expect(wide.high).toBeGreaterThan(1);
  });

  it("refuses a bad z, a bad weight and a bad read", () => {
    const good = read(curve, 1.5);
    expect(() => survivalCombination([{ read: good, weight: 1 }], -1)).toThrow(RangeError);
    expect(() => survivalCombination([], Number.NaN)).toThrow(RangeError);
    expect(() => survivalCombination([{ read: good, weight: Number.NaN }])).toThrow(RangeError);
    expect(() => survivalCombination([{ read: good, weight: Number.POSITIVE_INFINITY }])).toThrow(RangeError);
    const bad: GreenwoodRead[] = [
      { time: -1, chance: 0.5, sum: 0.1 },
      { time: Number.NaN, chance: 0.5, sum: 0.1 },
      { time: Number.POSITIVE_INFINITY, chance: 0.5, sum: 0.1 },
      { time: 1, chance: 1.5, sum: 0.1 },
      { time: 1, chance: -0.1, sum: 0.1 },
      { time: 1, chance: Number.NaN, sum: 0.1 },
      { time: 1, chance: 0.5, sum: -0.1 },
      { time: 1, chance: 0.5, sum: Number.NaN },
      { time: 1, chance: 0.5, sum: Number.POSITIVE_INFINITY },
    ];
    for (const item of bad) {
      expect(() => survivalCombination([{ read: item, weight: 1 }])).toThrow(RangeError);
      expect(() => survivalDifferenceOf(good, item)).toThrow(RangeError);
      expect(() => survivalDifferenceOf(item, good)).toThrow(RangeError);
    }
    expect(() => survivalDifferenceOf(good, good, -1)).toThrow(RangeError);
  });

  it("gives the brute variance and the step se from the reads of random samples", async () => {
    const item = fc.record({ time: fc.integer({ min: 1, max: 8 }), censored: fc.boolean(), count: fc.integer({ min: 1, max: 3 }) });
    const pick = fc.record({
      time: fc.integer({ min: 0, max: 20 }).map((value) => value / 2),
      weight: fc.integer({ min: -8, max: 8 }).map((value) => value / 4),
    });
    await fc.assert(
      fc.property(fc.array(item, { minLength: 1, maxLength: 10 }), fc.array(pick, { minLength: 1, maxLength: 6 }), (items, picks) => {
        const sampled = kaplanMeier(items);
        const terms: { read: GreenwoodRead; weight: number }[] = [];
        for (const { time, weight } of picks) {
          const found = greenwoodRead(sampled, time);
          expect(found === undefined).toBe(survivalAt(sampled, time) === undefined);
          if (found === undefined) continue;
          expect(found.chance).toBe(survivalAt(sampled, time));
          expect(found.chance * Math.sqrt(found.sum)).toBeCloseTo(stepSe(sampled, time), 12);
          terms.push({ read: found, weight });
        }
        let variance = 0;
        for (const left of terms) {
          for (const right of terms) {
            const shared = left.read.time <= right.read.time ? left.read.sum : right.read.sum;
            variance += left.weight * right.weight * left.read.chance * right.read.chance * shared;
          }
        }
        const result = survivalCombination(terms);
        expect(result.value).toBeCloseTo(terms.reduce((total, next) => total + next.weight * next.read.chance, 0), 12);
        expect(result.se).toBeGreaterThanOrEqual(0);
        // Compare the variances, not the errors. When the weights at one time sum to 0, the variance is 0, but the brute sum
        // keeps a rounding rest near 1e-17, and its square root (near 4e-9) is larger than a tolerance of the errors.
        expect(result.se ** 2).toBeCloseTo(Math.max(0, variance), 12);
      }),
      { numRuns: 100 },
    );
  });
});

/** The `se` of the last step of a curve at or before `time`, or 0 before the first step. */
function stepSe(curve: SurvivalCurve, time: number): number {
  let se = 0;
  for (const step of curve.steps) {
    if (step.time > time) break;
    se = step.se;
  }
  return se;
}
