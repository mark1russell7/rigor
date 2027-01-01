import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type GreenwoodRead, greenwoodRead, kaplanMeier, survivalCombination } from "./survival.ts";
import { survivalBootstrap, survivalBootstrapMany, survivalDraw } from "./survival-draws.ts";
import { normalCdf, normalQuantile } from "./probability.ts";
import { Z95, wilson } from "./tests.ts";
import { study } from "../test/study.ts";

const last = (chances: readonly number[]): number => chances[chances.length - 1] ?? Number.NaN;

describe("survivalDraw", () => {
  it("gives a survival curve: each chance in the range 0 to 1, with no increase, and 0 stays 0", () => {
    // A large sum makes the draws go above 1 and up between reads, so the clamp and the running minimum must work.
    const reads: GreenwoodRead[] = [
      { time: 1, chance: 0.98, sum: 0.4 },
      { time: 2, chance: 0.9, sum: 0.9 },
      { time: 3, chance: 0.5, sum: 1.5 },
      { time: 4, chance: 0, sum: 1.5 },
    ];
    const r = random("survival draw shape");
    let clamped = 0;
    for (let run = 0; run < 500; run++) {
      const draw = survivalDraw(reads, r);
      expect(draw).toHaveLength(4);
      if (draw[0] === 1) clamped++;
      draw.forEach((chance, k) => {
        expect(chance).toBeGreaterThanOrEqual(0);
        expect(chance).toBeLessThanOrEqual(1);
        if (k > 0) expect(chance).toBeLessThanOrEqual(draw[k - 1] ?? Number.NaN);
      });
      expect(draw[3]).toBe(0);
    }
    expect(clamped).toBeGreaterThan(0);
  });

  it("gives the chances of the reads when each sum is 0", () => {
    const reads: GreenwoodRead[] = [
      { time: 0, chance: 1, sum: 0 },
      { time: 5, chance: 0.7, sum: 0 },
    ];
    expect(survivalDraw(reads, random(3))).toEqual([1, 0.7]);
    expect(survivalDraw([], random(3))).toEqual([]);
  });

  it("gives the same draws for the same seed", () => {
    const reads: GreenwoodRead[] = [
      { time: 1, chance: 0.9, sum: 0.01 },
      { time: 2, chance: 0.8, sum: 0.03 },
    ];
    expect(survivalDraw(reads, random("same"))).toEqual(survivalDraw(reads, random("same")));
  });

  it("throws a RangeError for a bad read or a bad order", () => {
    const r = random(1);
    const good: GreenwoodRead = { time: 1, chance: 0.8, sum: 0.01 };
    expect(() => survivalDraw([{ ...good, time: -1 }], r)).toThrow(RangeError);
    expect(() => survivalDraw([{ ...good, chance: 1.2 }], r)).toThrow(RangeError);
    expect(() => survivalDraw([{ ...good, chance: Number.NaN }], r)).toThrow(RangeError);
    expect(() => survivalDraw([{ ...good, sum: Number.POSITIVE_INFINITY }], r)).toThrow(RangeError);
    expect(() => survivalDraw([good, { ...good }], r)).toThrow(/times do not increase/);
    expect(() => survivalDraw([good, { time: 2, chance: 0.9, sum: 0.02 }], r)).toThrow(/chance is more/);
    expect(() => survivalDraw([good, { time: 2, chance: 0.7, sum: 0.005 }], r)).toThrow(/sum is less/);
  });
});

describe("survivalBootstrap", () => {
  it("gives the point as the interval for one read with a sum of 0", () => {
    const interval = survivalBootstrap([[{ time: 2, chance: 0.7, sum: 0 }]], (curves) => curves[0]?.[0] ?? Number.NaN, { runs: 200 });
    expect(interval).toMatchObject({ estimate: 0.7, low: 0.7, high: 0.7, runs: 200, finite: 200 });
  });

  it("gives the same interval for the same seed, and an other interval for an other seed", () => {
    const curves: GreenwoodRead[][] = [
      [
        { time: 1, chance: 0.9, sum: 0.002 },
        { time: 2, chance: 0.7, sum: 0.008 },
      ],
      [{ time: 1.5, chance: 0.75, sum: 0.006 }],
    ];
    const statistic = (chances: readonly (readonly number[])[]): number => Math.max(last(chances[0] ?? []), last(chances[1] ?? []));
    const a = survivalBootstrap(curves, statistic, { runs: 2000, seed: "same" });
    expect(survivalBootstrap(curves, statistic, { runs: 2000, seed: "same" })).toEqual(a);
    expect(survivalBootstrap(curves, statistic, { runs: 2000, seed: "other" })).not.toEqual(a);
    expect(a.estimate).toBe(0.75);
    expect(a.low).toBeLessThan(0.75);
  });

  it("gives an interval near the log-scale interval of survivalCombination for one chance of one curve", () => {
    const reads: GreenwoodRead[] = [
      { time: 1, chance: 0.9, sum: 0.002 },
      { time: 2, chance: 0.75, sum: 0.006 },
      { time: 3, chance: 0.6, sum: 0.01 },
    ];
    const interval = survivalBootstrap([reads], (chances) => last(chances[0] ?? []), { runs: 20_000, seed: "one curve" });
    const { value, se } = survivalCombination([{ read: reads[2] as GreenwoodRead, weight: 1 }]);
    const width = (Z95 * se) / value;
    // The ends of the percentile interval of 20 000 runs have a standard error near 0.0015 here. The tolerance is 0.005.
    expect(Math.abs(interval.low - value * Math.exp(-width))).toBeLessThan(0.005);
    expect(Math.abs(interval.high - value * Math.exp(width))).toBeLessThan(0.005);
    expect(interval.estimate).toBe(0.6);
  });

  it("throws a RangeError for no curve and for a bad read", () => {
    expect(() => survivalBootstrap([], () => 0)).toThrow(RangeError);
    expect(() => survivalBootstrap([[{ time: 1, chance: 2, sum: 0 }]], () => 0)).toThrow(/survivalBootstrap/);
  });

  it("gives the bias-corrected interval of Efron from the share of the runs below the estimate (M2-interval-kink)", () => {
    const curves: GreenwoodRead[][] = [[{ time: 1, chance: 0.5, sum: 0.01 }], [{ time: 1, chance: 0.5, sum: 0.01 }]];
    const max = (c: readonly (readonly number[])[]): number => Math.max(last(c[0] ?? []), last(c[1] ?? []));
    const options = { runs: 4000, seed: "bias" };
    const plain = survivalBootstrap(curves, max, { ...options, against: 0.5 });
    const corrected = survivalBootstrap(curves, max, { ...options, biasCorrected: true });
    // The counts of the runs from the two p of the option against: (1 + count) / (n + 1).
    const n = plain.finite;
    const atOrBelow = (plain.pAbove ?? 1) * (n + 1) - 1;
    const atOrAbove = (plain.pBelow ?? 1) * (n + 1) - 1;
    const share = (n - atOrAbove + (atOrBelow + atOrAbove - n) / 2) / n;
    // The maximum of two equal chances is below the estimate in near 1/4 of the runs. Thus z0 is near -0.674.
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.3);
    const z0 = normalQuantile(share);
    const ends: [number, number] = [normalCdf(2 * z0 + normalQuantile(0.025)), normalCdf(2 * z0 + normalQuantile(0.975))];
    const explicit = survivalBootstrap(curves, max, { ...options, ends });
    expect(corrected.low).toBeCloseTo(explicit.low, 12);
    expect(corrected.high).toBeCloseTo(explicit.high, 12);
    // The correction moves the interval down, against the upward bias of the maximum. It keeps the level that you ask for.
    expect(corrected.low).toBeLessThan(plain.low);
    expect(corrected.high).toBeLessThan(plain.high);
    expect(corrected.level).toBe(0.95);
    expect(corrected.estimate).toBe(0.5);
  });

  it("gives the percentile interval with biasCorrected false, and a point for a statistic with no spread", () => {
    const reads: GreenwoodRead[] = [{ time: 1, chance: 0.6, sum: 0.004 }];
    const statistic = (c: readonly (readonly number[])[]): number => last(c[0] ?? []);
    expect(survivalBootstrap([reads], statistic, { runs: 500, seed: 3, biasCorrected: false })).toEqual(survivalBootstrap([reads], statistic, { runs: 500, seed: 3 }));
    // Each run is equal to the estimate, so each counts as one half below it. Then z0 is 0 and the ends do not move.
    expect(survivalBootstrap([reads], () => 0.25, { runs: 500, seed: 3, biasCorrected: true })).toMatchObject({ low: 0.25, high: 0.25 });
  });

  // The coverage gate. Each sample has 2 cuts of 150 subjects with exponential times and exponential censoring at the rate 0.3.
  // Each Kaplan-Meier curve gives its reads at each step before t = 1, and at t = 1. Each interval has 1000 runs.
  // The gate fails if the Wilson interval of the count of hits is all below 0.93 or all above 0.97.
  // The seeded samples give 286 hits of 300 for the maximum (Wilson 0.923 to 0.972) and 288 for the capped sum (0.931 to 0.977).
  // At the kink, the maximum of two equal chances gets 266 hits (Wilson 0.846 to 0.918). The two tests take 5 s and 2 s.
  const samples = 300;
  const subjects = 150;
  const t = 1;
  function readsOf(rate: number, r: ReturnType<typeof random>): GreenwoodRead[] {
    const observations = Array.from({ length: subjects }, () => {
      const event = -Math.log(1 - r.next()) / rate;
      const censor = -Math.log(1 - r.next()) / 0.3;
      return event <= censor ? { time: event } : { time: censor, censored: true };
    });
    const curve = kaplanMeier(observations);
    const reads = curve.steps.filter((step) => step.time < t).map((step) => greenwoodRead(curve, step.time));
    reads.push(greenwoodRead(curve, t));
    return reads.filter((read): read is GreenwoodRead => read !== undefined);
  }
  function coverage(rates: readonly [number, number], statistics: readonly ((s1: number, s2: number) => number)[], biasCorrected = false): number[] {
    const r = random(`survival coverage ${rates.join(" ")}`);
    const truth = statistics.map((f) => f(Math.exp(-rates[0] * t), Math.exp(-rates[1] * t)));
    const hits = statistics.map(() => 0);
    for (let sample = 0; sample < samples; sample++) {
      const curves = [readsOf(rates[0], r), readsOf(rates[1], r)];
      statistics.forEach((f, j) => {
        const interval = survivalBootstrap(curves, (c) => f(last(c[0] ?? []), last(c[1] ?? [])), { runs: 1000, seed: sample + 1, biasCorrected });
        if (interval.low <= (truth[j] ?? Number.NaN) && (truth[j] ?? Number.NaN) <= interval.high) hits[j] = (hits[j] ?? 0) + 1;
      });
    }
    return hits;
  }

  study("holds the true value near 95% of the time for a maximum and a capped sum of two curves", { timeout: 120_000 }, () => {
    // The true chances at t are 0.607 and 0.407. The maximum is 0.607, and min(1, (1 - S1) + (1 - S2)) is 0.987, near the cap.
    const hits = coverage([0.5, 0.9], [Math.max, (s1, s2) => Math.min(1, 1 - s1 + (1 - s2))]);
    for (const k of hits) {
      const band = wilson(k, samples);
      expect(band.high).toBeGreaterThanOrEqual(0.93);
      expect(band.low).toBeLessThanOrEqual(0.97);
    }
  });

  study("holds the maximum of two equal chances less than 95% of the time, as the doc comment tells", { timeout: 120_000 }, () => {
    // At the kink of the maximum, the percentile interval is too high. Thus its coverage is less than its level.
    const [k = 0] = coverage([0.4, 0.4], [Math.max]);
    expect(wilson(k, samples).high).toBeLessThan(0.95);
    expect(wilson(k, samples).low).toBeGreaterThan(0.8);
  });

  // The bias-corrected interval on the same samples (M2-interval-kink). On 2026-11-30, a study in CI gave these counts of 300:
  // the maximum of two equal chances 277 (percentile 266), of two different chances 285 (286), and the capped sum 287 (288).
  // The same study found that the basic and the rescaled intervals (the numerical delta method) fail at the cap: 150 to 164 of 300.
  study("holds the maximum of two equal chances closer to 95%, but less than 95%, with biasCorrected", { timeout: 120_000 }, () => {
    const [k = 0] = coverage([0.4, 0.4], [Math.max], true);
    const band = wilson(k, samples);
    console.info(`biasCorrected: the maximum of two equal chances is in ${k} of ${samples} intervals, Wilson ${band.low.toFixed(3)} to ${band.high.toFixed(3)}`);
    expect(band.high).toBeGreaterThanOrEqual(0.93);
    expect(band.low).toBeLessThanOrEqual(0.97);
  });

  study("holds a maximum and a capped sum of two different curves near 95% of the time with biasCorrected", { timeout: 120_000 }, () => {
    const hits = coverage([0.5, 0.9], [Math.max, (s1, s2) => Math.min(1, 1 - s1 + (1 - s2))], true);
    console.info(`biasCorrected: the maximum is in ${hits[0]} and the capped sum in ${hits[1]} of ${samples} intervals`);
    for (const k of hits) {
      const band = wilson(k, samples);
      expect(band.high).toBeGreaterThanOrEqual(0.93);
      expect(band.low).toBeLessThanOrEqual(0.97);
    }
  });
});

describe("survivalBootstrapMany", () => {
  const curves: GreenwoodRead[][] = [
    [
      { time: 1, chance: 0.9, sum: 0.002 },
      { time: 2, chance: 0.7, sum: 0.008 },
    ],
    [{ time: 1.5, chance: 0.75, sum: 0.006 }],
  ];
  const a = (c: readonly (readonly number[])[]): number => last(c[0] ?? []);
  const b = (c: readonly (readonly number[])[]): number => last(c[1] ?? []);
  const max = (c: readonly (readonly number[])[]): number => Math.max(a(c), b(c));
  const product = (c: readonly (readonly number[])[]): number => a(c) * b(c);

  it("gives the interval of survivalBootstrap for each statistic, from the same runs", () => {
    const options = { runs: 2000, seed: "many" };
    const many = survivalBootstrapMany(curves, (c) => [max(c), product(c), a(c)], options);
    expect(many).toHaveLength(3);
    expect(many[0]).toEqual(survivalBootstrap(curves, max, options));
    expect(many[1]).toEqual(survivalBootstrap(curves, product, options));
    expect(many[2]).toEqual(survivalBootstrap(curves, a, options));
    expect(many.map((interval) => interval.estimate)).toEqual([0.75, 0.7 * 0.75, 0.7]);
  });

  it("counts a value that is not finite only for its own statistic", () => {
    const many = survivalBootstrapMany(curves, (c) => [a(c), a(c) > 0.7 ? Number.NaN : a(c)], { runs: 1000, seed: "finite" });
    expect(many[0]?.finite).toBe(1000);
    expect(many[1]?.finite).toBeGreaterThan(0);
    expect(many[1]?.finite).toBeLessThan(1000);
  });

  it("throws a RangeError for no curve, a bad read, no statistic, and a run with an other count of statistics", () => {
    expect(() => survivalBootstrapMany([], () => [0])).toThrow(RangeError);
    expect(() => survivalBootstrapMany([[{ time: 1, chance: 2, sum: 0 }]], () => [0])).toThrow(/survivalBootstrapMany/);
    expect(() => survivalBootstrapMany(curves, () => [])).toThrow(/empty list/);
    let calls = 0;
    expect(() => survivalBootstrapMany(curves, () => (calls++ === 0 ? [1, 2] : [1]), { runs: 10 })).toThrow(/gives 1 statistics, not 2/);
  });
});
