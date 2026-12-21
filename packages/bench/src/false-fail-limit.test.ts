import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { falseFailLimit, falseFailLimits, falseFailReads } from "./false-fail-limit.ts";
import type { ModelRead } from "./model.ts";
import { runLimit } from "./run-limit.ts";

const draws = (seed: string, n: number, draw: (r: ReturnType<typeof random>) => number): number[] => {
  const r = random(seed);
  return Array.from({ length: n }, () => draw(r));
};

describe("falseFailReads", () => {
  it("gives the smallest n with (1 - rate)^n at 1 - level or less", () => {
    expect(falseFailReads()).toBe(59);
    expect(falseFailReads(0.1, 0.9)).toBe(22);
    expect(falseFailReads(0.01, 0.95)).toBe(299);
    for (const [rate, level] of [
      [0.05, 0.95],
      [0.1, 0.9],
      [0.01, 0.99],
      [0.2, 0.75],
    ] as const) {
      const n = falseFailReads(rate, level);
      expect((1 - rate) ** n).toBeLessThanOrEqual(1 - level);
      expect((1 - rate) ** (n - 1)).toBeGreaterThan(1 - level);
    }
  });

  it("refuses a rate or a level out of range", () => {
    expect(() => falseFailReads(0, 0.95)).toThrow(RangeError);
    expect(() => falseFailReads(0.05, 0.5)).toThrow(RangeError);
  });
});

describe("falseFailLimit", () => {
  it("gives the worst read and its real bound when the reads are too few: 5 jobs give a rate bound of 0.45, not 0.05", () => {
    const out = falseFailLimit([1.0312, 1.0421, 1.0281, 1.0505, 1.0377]);
    expect(out).toMatchObject({ status: "too-few", limit: 1.0505, rank: 5, fails: 0, needed: 59, rate: 0.05, level: 0.95 });
    expect(out.bound).toBeCloseTo(1 - 0.05 ** (1 / 5), 9);
  });

  it("holds at the worst read from 59 reads, with the bound 1 - 0.05^(1/59)", () => {
    const values = Array.from({ length: 59 }, (_, i) => 1 + (i + 1) / 1000);
    const out = falseFailLimit(values);
    expect(out).toMatchObject({ status: "holds", limit: 1.059, rank: 59, fails: 0 });
    expect(out.bound).toBeCloseTo(1 - 0.05 ** (1 / 59), 9);
    expect(out.bound).toBeLessThanOrEqual(0.05);
  });

  it("gives the smallest rank whose bound is the rate or less, so more reads give a lower rank", () => {
    const values = draws("ffl-rank", 400, (r) => r.normal());
    const out = falseFailLimit(values);
    expect(out.status).toBe("holds");
    expect(out.rank).toBeLessThan(400);
    expect(out.fails).toBe(400 - out.rank);
    expect(out.bound).toBeLessThanOrEqual(0.05 + 1e-12);
    // One rank less does not hold: its bound is above the rate.
    const less = falseFailLimit(values, { rate: out.bound + 1e-12 });
    expect(less.rank).toBeLessThanOrEqual(out.rank);
    const sorted = [...values].sort((a, b) => a - b);
    expect(out.limit).toBeGreaterThanOrEqual(sorted[out.rank - 1]!);
    expect(out.limit - sorted[out.rank - 1]!).toBeLessThan(1e-4);
  });

  it("mirrors the limit for a measure where higher is better", () => {
    const values = draws("ffl-mirror", 120, (r) => r.range(0.8, 0.9));
    const low = falseFailLimit(values, { better: "higher" });
    const high = falseFailLimit(
      values.map((v) => -v),
      { better: "lower" },
    );
    expect(low.rank).toBe(high.rank);
    expect(low.limit).toBeCloseTo(-high.limit, 9);
    expect(low.fails).toBe(values.filter((v) => v < low.limit).length);
  });

  it("converges on the (1 - rate) quantile as the reads grow, while worst plus spread grows away from it", () => {
    const values = draws("ffl-converge", 6400, (r) => r.normal());
    const q95 = 1.6449;
    const limits = [100, 400, 1600, 6400].map((n) => falseFailLimit(values.slice(0, n)).limit);
    expect(Math.abs(limits[3]! - q95)).toBeLessThan(0.15);
    expect(Math.abs(limits[3]! - q95)).toBeLessThan(Math.abs(limits[0]! - q95) + 0.05);
    const worstPlusSpread = runLimit(values.slice(0, 6400)).limit;
    expect(worstPlusSpread).toBeGreaterThan(q95 + 4);
  });

  it("keeps the stated false-fail rate: in 600 seeded runs of 100 uniform reads, the true rate passes 0.05 in at most 1 - level of the runs", () => {
    let over = 0;
    const runs = 600;
    for (let i = 0; i < runs; i++) {
      const out = falseFailLimit(
        draws(`ffl-cover-${i}`, 100, (r) => r.next()),
        { digits: 12 },
      );
      expect(out.status).toBe("holds");
      // The reads are uniform on 0 to 1, so the true share past the limit is 1 - limit.
      if (1 - out.limit > 0.05) over += 1;
    }
    // The bound gives at most 5 % of the runs. The slack is 3 standard errors of 600 runs.
    expect(over / runs).toBeLessThanOrEqual(0.05 + 3 * Math.sqrt((0.05 * 0.95) / runs));
  });

  it("keeps its invariants on seeded lists of each size", () => {
    const r = random("ffl-invariants");
    for (let i = 0; i < 200; i++) {
      const n = r.int(1, 300);
      const rate = r.range(0.01, 0.3);
      const level = r.range(0.6, 0.99);
      const better = r.chance(0.5) ? "lower" : "higher";
      const values = Array.from({ length: n }, () => Math.round(r.normal(10, 2) * 100) / 100);
      const out = falseFailLimit(values, { rate, level, better });
      expect(out.rank).toBeGreaterThanOrEqual(1);
      expect(out.rank).toBeLessThanOrEqual(n);
      expect(out.fails).toBeLessThanOrEqual(n - out.rank);
      expect(out.status === "holds").toBe(n >= falseFailReads(rate, level));
      if (out.status === "holds") expect(out.bound).toBeLessThanOrEqual(rate + 1e-9);
      else expect(out.bound).toBeGreaterThan(rate);
    }
  });

  it("refuses an empty list, a value that is not finite and bad options", () => {
    expect(() => falseFailLimit([])).toThrow(RangeError);
    expect(() => falseFailLimit([1, Number.NaN])).toThrow(RangeError);
    expect(() => falseFailLimit([1, Infinity])).toThrow(RangeError);
    expect(() => falseFailLimit([1], { rate: 1 })).toThrow(RangeError);
    expect(() => falseFailLimit([1], { level: 1 })).toThrow(RangeError);
    expect(() => falseFailLimit([1], { digits: 1.5 })).toThrow(RangeError);
    expect(() => falseFailLimit([1], { better: "up" as never })).toThrow(RangeError);
  });
});

describe("falseFailLimits", () => {
  /** Six models that read near 0.83, and one that reads near 0.80: a pool check passes, and the one model fails. */
  const reads = (odd: boolean): ModelRead[] => {
    const r = random("ffl-models");
    const out: ModelRead[] = [];
    for (const model of ["m1", "m2", "m3", "m4", "m5", "m6"]) for (let i = 0; i < 40; i++) out.push({ case: "avoid", model, value: r.normal(0.83, 0.01) });
    if (odd) for (let i = 0; i < 40; i++) out.push({ case: "avoid", model: "m7", value: r.normal(0.8, 0.01) });
    for (let i = 0; i < 5; i++) out.push({ case: "avoid", model: "unknown", value: r.normal(0.83, 0.01) });
    return out;
  };

  it("finds a model that the pool limit fails, and sets split", () => {
    const [row] = falseFailLimits(reads(true), { better: "higher" });
    expect(row!.case).toBe("avoid");
    expect(row!.pool.status).toBe("holds");
    expect(row!.models.map((m) => m.model)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6", "m7"]);
    const odd = row!.models.find((m) => m.model === "m7")!;
    expect(odd.status).toBe("over");
    expect(odd.share).toBeGreaterThan(0.1);
    expect(odd.adjusted).toBeLessThan(0.05);
    expect(row!.split).toBe(true);
    for (const m of row!.models.filter((m) => m.model !== "m7")) expect(m.status).not.toBe("over");
  });

  it("does not split when each model reads alike, and keeps reads with no model in the pool only", () => {
    const [row] = falseFailLimits(reads(false), { better: "higher" });
    expect(row!.split).toBe(false);
    expect(row!.pool.values).toHaveLength(245);
    expect(row!.models.some((m) => m.model === "unknown")).toBe(false);
    for (const m of row!.models) {
      expect(m.reads).toBe(40);
      expect(m.own.status).toBe("too-few");
    }
  });

  it("sorts the cases and refuses a read that is not finite", () => {
    const out = falseFailLimits([
      { case: "b", model: "x", value: 1 },
      { case: "a", model: "x", value: 2 },
    ]);
    expect(out.map((c) => c.case)).toEqual(["a", "b"]);
    expect(() => falseFailLimits([{ case: "a", model: "x", value: Number.NaN }])).toThrow(RangeError);
  });
});
