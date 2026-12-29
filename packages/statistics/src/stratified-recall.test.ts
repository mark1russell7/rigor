import { random, seedOf } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { study } from "../test/study.ts";
import { type RecallStratum, bootstrapStrata, stratifiedRecall, wilson } from "./index.ts";

const seed = seedOf("statistics/stratified-recall");

/** A stratum with each count: the population, the sample, and the found and missed items of the sample. */
const stratumArb = fc
  .record({ sample: fc.integer({ min: 1, max: 60 }), rest: fc.nat({ max: 2000 }), found: fc.nat({ max: 60 }), missed: fc.nat({ max: 60 }) })
  .map(({ sample, rest, found, missed }) => {
    const some = Math.min(found, sample);
    return { population: sample + rest, sample, found: some, missed: Math.min(missed, sample - some) };
  });
const strataArb = fc.array(stratumArb, { minLength: 1, maxLength: 5 });
const swapped = ({ population, sample, found, missed }: RecallStratum): RecallStratum => ({ population, sample, found: missed, missed: found });

describe("stratifiedRecall", () => {
  it("weighs each label by the rate of its stratum", () => {
    const strata = [
      { population: 400, sample: 100, found: 75 },
      { population: 5000, sample: 400, missed: 4 },
    ];
    const read = stratifiedRecall(strata);
    expect(read).toMatchObject({ found: 300, missed: 50, recall: 300 / 350 });
    // The pooled counts give 75 / 79, which is wrong: a label of the second stratum stands for 12.5 items
    expect(wilson(75, 79).low).toBeGreaterThan(read.recall as number);
  });

  it("is the ratio of Donner and Zou for one stratum of found items and one stratum of missed items", async () => {
    const partArb = fc.integer({ min: 1, max: 80 }).chain((sample) => fc.record({ sample: fc.constant(sample), rest: fc.nat({ max: 3000 }), hits: fc.integer({ min: 1, max: sample }) }));
    await fc.assert(
      fc.property(partArb, partArb, (a, b) => {
        const read = stratifiedRecall([
          { population: a.sample + a.rest, sample: a.sample, found: a.hits },
          { population: b.sample + b.rest, sample: b.sample, missed: b.hits },
        ]);
        // The limits of the two counts, with the finite population correction
        const limits = ({ sample, rest, hits }: typeof a): readonly [number, number, number] => {
          const n = sample + rest;
          const p = hits / sample;
          const { low, high } = wilson(hits, sample);
          const shrink = Math.sqrt(1 - sample / n);
          return [n * p, n * (p - shrink * (p - low)), n * (p + shrink * (high - p))];
        };
        const [f, fLow, fHigh] = limits(a);
        const [m, mLow, mHigh] = limits(b);
        const root = (x: number, y: number): number => Math.sqrt(Math.max(0, (f * m) ** 2 - x * y));
        // The two ends of missed / found, from Donner and Zou (2012)
        const most = (f * m + root(mHigh * (2 * m - mHigh), fLow * (2 * f - fLow))) / (fLow * (2 * f - fLow));
        const least = (mLow * (2 * m - mLow)) / (f * m + root(mLow * (2 * m - mLow), fHigh * (2 * f - fHigh)));
        expect(read.low).toBeCloseTo(1 / (1 + most), 7);
        expect(read.high).toBeCloseTo(1 / (1 + least), 7);
      }),
      { seed },
    );
  });

  it("is the Wilson interval for one stratum where each item is positive", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 200 }), fc.nat({ max: 200 }), (sample, k) => {
        const found = Math.min(k, sample);
        // The population is so large that the correction is 1
        const read = stratifiedRecall([{ population: 1e15, sample, found, missed: sample - found }]);
        const expected = wilson(found, sample);
        expect(read.low).toBeCloseTo(expected.low, 7);
        expect(read.high).toBeCloseTo(expected.high, 7);
      }),
      { seed },
    );
  });

  it("holds its estimate, gets wider with z, and does not change with the order of the strata", async () => {
    await fc.assert(
      fc.property(strataArb, (strata) => {
        const read = stratifiedRecall(strata);
        expect(read.low).toBeGreaterThanOrEqual(0);
        expect(read.high).toBeLessThanOrEqual(1);
        const wide = stratifiedRecall(strata, 3);
        expect(wide.low).toBeLessThanOrEqual(read.low + 1e-12);
        expect(wide.high).toBeGreaterThanOrEqual(read.high - 1e-12);
        const back = stratifiedRecall([...strata].reverse());
        expect(back.low).toBeCloseTo(read.low, 7);
        expect(back.high).toBeCloseTo(read.high, 7);
        if (read.recall === undefined) {
          expect(read).toEqual({ recall: undefined, low: 0, high: 1, found: 0, missed: 0 });
          return;
        }
        expect(read.low).toBeLessThanOrEqual(read.recall + 1e-12);
        expect(read.high).toBeGreaterThanOrEqual(read.recall - 1e-12);
        // The share of the missed items is the other side of the same interval
        const other = stratifiedRecall(strata.map(swapped));
        expect(other.low).toBeCloseTo(1 - read.high, 12);
        expect(other.high).toBeCloseTo(1 - read.low, 12);
      }),
      { seed },
    );
  });

  it("is the estimate when each item has a label", () => {
    const read = stratifiedRecall([
      { population: 40, sample: 40, found: 20, missed: 4 },
      { population: 90, sample: 90, missed: 6 },
    ]);
    expect(read.recall).toBe(20 / 30);
    expect(read.low).toBeCloseTo(20 / 30, 12);
    expect(read.high).toBeCloseTo(20 / 30, 12);
  });

  it("gives a stratum with no missed item its limit, and a stratum that cannot have one no limit", () => {
    const flagged = { population: 400, sample: 100, found: 75 };
    const none = stratifiedRecall([flagged, { population: 5000, sample: 300, missed: 0 }]);
    expect(none).toMatchObject({ recall: 1, high: 1 });
    // Up to 1.3 % of 5000 items can be missed: 63 next to 300 found items
    expect(none.low).toBeGreaterThan(0.8);
    expect(none.low).toBeLessThan(0.85);
    expect(stratifiedRecall([flagged]).low).toBeCloseTo(1, 12);
    expect(stratifiedRecall([{ ...flagged, missed: 0 }]).low).toBeLessThan(0.99);
  });

  it("refuses a stratum that is not valid, and a z that is not valid", () => {
    const good = { population: 10, sample: 5, found: 2, missed: 1 };
    expect(() => stratifiedRecall([good, { ...good, sample: 0, found: 0, missed: 0 }])).toThrow(/stratum 1 has no labeled item/);
    expect(() => stratifiedRecall([{ ...good, sample: 11 }])).toThrow(/the sample 11 is more than the population 10/);
    expect(() => stratifiedRecall([{ ...good, found: 5 }])).toThrow(/found and missed are more than the sample 5/);
    expect(() => stratifiedRecall([{ population: 10, sample: 5 }])).toThrow(/needs found, missed or the two/);
    for (const found of [-1, 1.5, Number.NaN]) expect(() => stratifiedRecall([{ ...good, found }])).toThrow(/found is a whole number/);
    for (const z of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => stratifiedRecall([good], z)).toThrow(/z is a finite number more than 0/);
    expect(stratifiedRecall([])).toEqual({ recall: undefined, low: 0, high: 1, found: 0, missed: 0 });
  });
});

/** A stratum of a made-up population: `n` items with `f` found and `m` missed items, and a sample of `s`. */
interface Made {
  readonly n: number;
  readonly f: number;
  readonly m: number;
  readonly s: number;
  readonly only?: "found" | "missed";
}

describe("the coverage of stratifiedRecall", () => {
  const cases: readonly [name: string, made: readonly Made[], low: number, high: number][] = [
    ["one stratum of flagged items and one of the others", [{ n: 400, f: 300, m: 0, s: 100, only: "found" }, { n: 5000, f: 0, m: 60, s: 400, only: "missed" }], 0.93, 0.97],
    ["three bands of a score with found and missed items", [{ n: 300, f: 200, m: 40, s: 100 }, { n: 1000, f: 100, m: 100, s: 150 }, { n: 5000, f: 20, m: 60, s: 200 }], 0.95, 0.99],
    ["8 missed items in 5000, so most samples have none", [{ n: 400, f: 300, m: 0, s: 100, only: "found" }, { n: 5000, f: 0, m: 8, s: 300, only: "missed" }], 0.91, 0.97],
  ];

  study.each(cases)("holds the true recall near its level of 0.95: %s", (name, made, low, high) => {
    const items = made.map(({ n, f, m }) => Array.from({ length: n }, (_, i) => (i < f ? 1 : i < f + m ? 2 : 0)));
    const found = made.reduce((total, { f }) => total + f, 0);
    const truth = found / (found + made.reduce((total, { m }) => total + m, 0));
    const r = random(`coverage/${name}`);
    const samples = 1000;
    let hits = 0;
    for (let run = 0; run < samples; run += 1) {
      const strata = made.map(({ n, s, only }, i): RecallStratum => {
        const drawn = r.sample(items[i] as number[], s);
        const count = (kind: number): number => drawn.filter((item) => item === kind).length;
        return { population: n, sample: s, found: only === "missed" ? undefined : count(1), missed: only === "found" ? undefined : count(2) };
      });
      const read = stratifiedRecall(strata);
      if (read.low <= truth && truth <= read.high) hits += 1;
    }
    expect(hits / samples).toBeGreaterThanOrEqual(low);
    expect(hits / samples).toBeLessThanOrEqual(high);
  });

  it("does not collapse on a sample with no missed item, as a bootstrap does", () => {
    const found = Array.from({ length: 100 }, (_, i) => (i < 75 ? 1 : 0));
    const others = Array.from({ length: 300 }, () => 0);
    const boot = bootstrapStrata([found, others], ([a, b]) => {
      const caught = 4 * (a as number[]).reduce((total, v) => total + v, 0);
      const lost = (5000 / 300) * (b as number[]).reduce((total, v) => total + v, 0);
      return caught / (caught + lost);
    }, { runs: 200, seed: 1 });
    expect(boot.low).toBe(1);
    expect(stratifiedRecall([{ population: 400, sample: 100, found: 75 }, { population: 5000, sample: 300, missed: 0 }]).low).toBeLessThan(0.85);
  });
});
