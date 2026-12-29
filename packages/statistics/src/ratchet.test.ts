import { random } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { median } from "./describe.ts";
import { robustScale } from "./outlier.ts";
import { RATCHET_K, RATCHET_WINDOW, type Ratchet, ratchet } from "./ratchet.ts";

/** The noise of one reading by its definition: the robust standard deviation of the differences, over the square root of 2. */
const noiseOf = (values: readonly number[]): number => robustScale(values.slice(1).map((v, i) => v - values[i]!)) / Math.SQRT2;

describe("ratchet: the gain side", () => {
  it("moves the level up after a step up, and keeps it there", () => {
    // Five readings at 1, then three at 2. The window [1, 1, 2, 2, 2] has the median 2, so the level moves at reading 7.
    const record = [1, 1, 1, 1, 1, 2, 2, 2];
    const r = ratchet(record);
    expect(r.steps.map((step) => [step.at, step.level])).toEqual([
      [4, 1],
      [7, 2],
    ]);
    // The differences are 0 except one 1. The MAD is 0, so the noise is 1.253314 * (1 / 7) / sqrt(2).
    expect(r.noise).toBeCloseTo((1.253314 / 7) / Math.SQRT2, 12);
    expect(r.band).toBeCloseTo(RATCHET_K * r.noise!, 12);
    expect(r).toMatchObject({ n: 8, state: "hold", value: 2, level: 2 });
    expect(r.limit).toBeCloseTo(2 - r.band!, 12);
  });

  it("gives gain for one good reading, but moves the level only when the median of a window is better", () => {
    const r = ratchet([1, 1, 1, 1, 1, 2]);
    expect(r.state).toBe("gain");
    expect(r.level).toBe(1);
    expect(r.steps).toHaveLength(1);
  });

  it("does not follow the noise up: a reading in the band never moves the level", () => {
    const record = [10, 10.2, 9.9, 10.1, 10, 10.15, 10.2, 10.1, 10.18, 10.12];
    const r = ratchet(record);
    expect(r.steps).toHaveLength(1);
    expect(r.level).toBe(10);
    expect(r.state).toBe("hold");
  });
});

describe("ratchet: the loss side", () => {
  it("fails a drop past the band after a step up", () => {
    const r = ratchet([1, 1, 1, 1, 1, 2, 2, 2, 1]);
    expect(r.level).toBe(2);
    // The differences are 0 except 1 and -1. The MAD is 0, so the noise is 1.253314 * (2 / 8) / sqrt(2).
    expect(r.noise).toBeCloseTo((1.253314 * 0.25) / Math.SQRT2, 12);
    expect(r.state).toBe("loss");
    expect(r.value).toBe(1);
    expect(r.limit).toBeCloseTo(2 - 3 * r.noise!, 12);
  });

  it("fails one bad reading of a measure where lower is better, with no margin", () => {
    // The count of token shapes in the attributes: 0 each day, then 2.
    expect(ratchet([0, 0, 0, 0, 0, 0, 0], { better: "lower" })).toMatchObject({ state: "hold", level: 0, band: 0, limit: 0 });
    expect(ratchet([0, 0, 0, 0, 0, 0, 0, 2], { better: "lower" })).toMatchObject({ state: "loss", level: 0, value: 2 });
  });

  it("holds a share that falls, and fails the return of the old share", () => {
    // The share of spans whose parent is not in the store: 0.85, then the fix, then the old share again.
    const before = [0.85, 0.86, 0.84, 0.85, 0.85];
    const after = [0.05, 0.06, 0.05, 0.04, 0.05];
    const fixed = ratchet([...before, ...after], { better: "lower", margin: 0.01 });
    // The first window past the band is [0.85, 0.85, 0.05, 0.06, 0.05], with the median 0.06.
    expect(fixed.steps.map((step) => step.level)).toEqual([0.85, 0.06]);
    expect(fixed.state).toBe("hold");
    const back = ratchet([...before, ...after, 0.85], { better: "lower", margin: 0.01 });
    expect(back.state).toBe("loss");
    expect(back.level).toBe(0.06);
    expect(back.limit).toBeCloseTo(0.06 + back.band!, 12);
  });

  it("does not fail a change in the margin", () => {
    const r = ratchet([0.5, 0.5, 0.5, 0.5, 0.5, 0.495], { margin: 0.01 });
    expect(r).toMatchObject({ state: "hold", band: 0.01 });
    expect(ratchet([0.5, 0.5, 0.5, 0.5, 0.5, 0.485], { margin: 0.01 }).state).toBe("loss");
  });

  it("reads the median of the recent readings: with recent 3, one bad reading is not a loss", () => {
    const record = [1, 1, 1, 1, 1, 1, 1, 0];
    expect(ratchet(record).state).toBe("loss");
    expect(ratchet(record, { recent: 3 })).toMatchObject({ state: "hold", value: 1 });
    expect(ratchet([...record, 0], { recent: 3 })).toMatchObject({ state: "loss", value: 0 });
  });
});

describe("ratchet: a record with no level yet", () => {
  it("gives too-few under the window, with the median of the recent readings", () => {
    expect(ratchet([3, 1, 2, 5], { recent: 3 })).toEqual({ n: 4, state: "too-few", value: 2, level: null, noise: null, band: null, limit: null, steps: [] });
    expect(ratchet([7]).value).toBe(7);
    expect(ratchet([1, 2], { window: 3 }).state).toBe("too-few");
    // The differences are equal, so the noise is 0, and the value 3 is a gain on the level 2.
    expect(ratchet([1, 2, 3], { window: 3 })).toMatchObject({ state: "gain", level: 2, noise: 0 });
    expect(RATCHET_WINDOW).toBe(5);
  });

  it("refuses an empty record, a reading that is not finite and bad options", () => {
    expect(() => ratchet([])).toThrow(/the record is empty/);
    expect(() => ratchet([1, Number.NaN])).toThrow(/reading 1 is a finite number, not NaN/);
    expect(() => ratchet([1, Number.POSITIVE_INFINITY])).toThrow(RangeError);
    for (const window of [2, 3.5, 0, Number.NaN]) expect(() => ratchet([1], { window }), String(window)).toThrow(/window/);
    for (const recent of [0, 6, 1.5, Number.NaN]) expect(() => ratchet([1], { recent }), String(recent)).toThrow(/recent/);
    for (const k of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => ratchet([1], { k }), String(k)).toThrow(/k is/);
    for (const margin of [-0.1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => ratchet([1], { margin }), String(margin)).toThrow(/margin/);
    expect(() => ratchet([1], { better: "up" as "higher" })).toThrow(/better/);
  });
});

/** A record of small whole numbers, so that each sum and each median is exact. */
const records = fc.array(fc.integer({ min: -20, max: 20 }), { minLength: 1, maxLength: 40 });
const options = fc.record({
  better: fc.constantFrom("higher" as const, "lower" as const),
  window: fc.integer({ min: 3, max: 7 }),
  k: fc.constantFrom(1, 2, 3),
  margin: fc.constantFrom(0, 0.5, 2),
});

describe("ratchet: the laws", () => {
  it("moves the level only in the direction of a gain, and only beyond the band of its reading", async () => {
    await fc.assert(
      fc.property(records, options, (values, o) => {
        const sign = o.better === "higher" ? 1 : -1;
        const { steps } = ratchet(values, o);
        for (let j = 1; j < steps.length; j++) {
          const step = steps[j]!;
          expect(sign * (step.level - steps[j - 1]!.level)).toBeGreaterThan(step.band);
          expect(step.level).toBe(median(values.slice(step.at - o.window + 1, step.at + 1)));
          expect(step.band).toBeCloseTo(Math.max(o.k * noiseOf(values.slice(0, step.at + 1)), o.margin), 12);
        }
      }),
    );
  });

  it("gives the state of the value against the level and the band", async () => {
    await fc.assert(
      fc.property(records, options, (values, o) => {
        const r = ratchet(values, o);
        if (values.length < o.window) {
          expect(r.state).toBe("too-few");
          return;
        }
        const sign = o.better === "higher" ? 1 : -1;
        const change = sign * (r.value - r.level!);
        expect(r.state).toBe(change < -r.band! ? "loss" : change > r.band! ? "gain" : "hold");
        expect(r.band).toBeCloseTo(Math.max(o.k * noiseOf(values), o.margin), 12);
        expect(r.level).toBe(r.steps[r.steps.length - 1]!.level);
      }),
    );
  });

  it("never changes an earlier step when a reading comes", async () => {
    await fc.assert(
      fc.property(records, options, fc.nat(), (values, o, cut) => {
        const prefix = values.slice(0, 1 + (cut % values.length));
        const all = ratchet(values, o).steps;
        expect(ratchet(prefix, o).steps).toEqual(all.filter((step) => step.at < prefix.length));
      }),
    );
  });

  it("gives the mirror verdict for lower on the negated readings", async () => {
    await fc.assert(
      fc.property(records, options, (values, o) => {
        const up = ratchet(values, { ...o, better: "higher" });
        const down = ratchet(
          values.map((v) => -v),
          { ...o, better: "lower" },
        );
        expect(down.state).toBe(up.state);
        // "+ 0" makes -0 into 0.
        expect(down.steps.map((step) => [step.at, -step.level + 0])).toEqual(up.steps.map((step) => [step.at, step.level + 0]));
        if (up.limit !== null) expect(-down.limit!).toBeCloseTo(up.limit, 12);
      }),
    );
  });

  it("does not change its verdict when each reading moves by the same amount", async () => {
    await fc.assert(
      fc.property(records, options, fc.integer({ min: -1000, max: 1000 }), (values, o, shift) => {
        const a = ratchet(values, o);
        const b = ratchet(
          values.map((v) => v + shift),
          o,
        );
        expect(b.state).toBe(a.state);
        expect(b.steps.map((step) => [step.at, step.level - shift])).toEqual(a.steps.map((step) => [step.at, step.level]));
      }),
    );
  });
});

describe("ratchet: the noise of a steady measure", () => {
  /** The share of seeded records of steady normal readings that end in a loss or a gain. */
  const falseShare = (length: number, records: number, seed: number): { loss: number; gain: number } => {
    const r = random(seed);
    let [loss, gain] = [0, 0];
    for (let j = 0; j < records; j++) {
      const verdict: Ratchet = ratchet(Array.from({ length }, () => 100 + r.normal()));
      if (verdict.state === "loss") loss++;
      if (verdict.state === "gain") gain++;
    }
    return { loss: loss / records, gain: gain / records };
  };

  it("rarely fails a steady measure: the share of false losses is near the normal tail of k = 3", () => {
    // One reading against a level from medians: a tail of 3 noise SDs is 0.13% for a fixed level. The level and the
    // noise are estimates, so the share is larger. The bar 2% holds it near the tail.
    const share = falseShare(60, 2000, 7);
    expect(share.loss).toBeLessThan(0.02);
    expect(share.gain).toBeLessThan(0.02);
  });

  it("finds a real drop of 4 noise SDs in most records", () => {
    const r = random(11);
    let found = 0;
    for (let j = 0; j < 500; j++) {
      const record = Array.from({ length: 30 }, () => 100 + r.normal());
      record.push(96 + r.normal());
      if (ratchet(record).state === "loss") found++;
    }
    expect(found / 500).toBeGreaterThan(0.6);
  });
});
