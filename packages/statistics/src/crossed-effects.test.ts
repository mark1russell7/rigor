import { random } from "@mark1russell7/rigor-generators";
import { normalQuantile } from "./probability.ts";
import { describe, expect, it } from "vitest";
import { type CrossedValue, crossedEffects, meanInterval, tQuantile } from "./index.ts";
import { study } from "../test/study.ts";

interface World {
  readonly values: CrossedValue[];
  readonly next: (row: string, column: string) => number;
}

/** A seeded world with the four standard deviations. Each cell has 0 to `most` values. */
function world(seed: string, sd: { row: number; column: number; cell: number; value: number }, rows: number, columns: number, most: number): World {
  const rng = random(seed);
  const normal = (): number => normalQuantile(Math.min(Math.max(rng.next(), 1e-12), 1 - 1e-12));
  const effects = new Map<string, number>();
  const effect = (key: string, scale: number): number => {
    if (!effects.has(key)) effects.set(key, scale * normal());
    return effects.get(key)!;
  };
  const next = (row: string, column: string): number => -3 + effect(`r${row}`, sd.row) + effect(`c${column}`, sd.column) + effect(`${row}/${column}`, sd.cell) + sd.value * normal();
  const values: CrossedValue[] = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) for (let n = Math.floor(rng.next() * (most + 1)); n > 0; n--) values.push({ row: `${i}`, column: `${j}`, value: next(`${i}`, `${j}`) });
  return { values, next };
}

describe("crossedEffects", () => {
  it("agrees with the t interval of the mean when one cell has all values", () => {
    // One cell gives no fact on the ratios. The interval of its mean is then near the t interval, and it is a little narrower from the pooling.
    const values = [1, 1.2, 0.9, 1.4, 1.1, 1.05, 0.95, 1.3];
    const fit = crossedEffects(values.map((value) => ({ row: "a", column: "x", value })));
    const own = meanInterval(values);
    const read = fit.predict("a", "x", { of: "mean" });
    expect(read.estimate).toBeCloseTo(own.mean, 10);
    expect((read.high - read.low) / (2 * own.half)).toBeCloseTo(1, 2);
    const next = fit.predict("a", "x");
    expect(next.high - next.estimate).toBeCloseTo(tQuantile(0.975, 7) * own.half / own.t * Math.sqrt(9), 1);
  });

  it("reads a cell with few values between its own mean and the values of its row and column", () => {
    const row = (name: string, base: number): CrossedValue[] => ["x", "y", "z"].flatMap((column, c) => [0, 0.05, -0.05].map((d) => ({ row: name, column, value: base + c + d })));
    const values = [...row("a", 0), ...row("b", 3), ...row("c", 6), { row: "d", column: "x", value: 9 }];
    const fit = crossedEffects(values);
    // The row d has one value. Its cell z comes from its row and from the column z.
    const read = fit.predict("d", "z", { of: "mean" });
    expect(read.estimate).toBeGreaterThan(10);
    expect(read.estimate).toBeLessThan(11.2);
    expect(read).toMatchObject({ values: 0, rowValues: 1, columnValues: 9 });
    const none = fit.predict("new", "new", { of: "mean" });
    expect(none).toMatchObject({ values: 0, rowValues: 0, columnValues: 0 });
    // A new row and column has the widest interval, and a cell with values has the narrowest.
    const width = (p: { low: number; high: number }): number => p.high - p.low;
    expect(width(none)).toBeGreaterThan(width(read));
    expect(width(read)).toBeGreaterThan(width(fit.predict("a", "x", { of: "mean" })));
    expect(fit.sd.row).toBeGreaterThan(fit.sd.column);
    expect(fit.sd.value).toBeLessThan(0.2);
  });

  it("does not change with the order of the values, and shifts and scales with them", () => {
    const { values } = world("crossed/order", { row: 0.5, column: 0.4, cell: 0.2, value: 0.3 }, 4, 3, 3);
    const read = crossedEffects(values).predict("1", "2");
    expect(crossedEffects([...values].reverse()).predict("1", "2").high).toBeCloseTo(read.high, 9);
    const moved = crossedEffects(values.map((v) => ({ ...v, value: 5 + 10 * v.value }))).predict("1", "2");
    expect(moved.low).toBeCloseTo(5 + 10 * read.low, 6);
    expect(moved.high).toBeCloseTo(5 + 10 * read.high, 6);
  });

  study("covers the held-out next value near the level, in cells with values, in empty cells and for a new row", () => {
    const worlds = [
      { row: 0.5, column: 0.5, cell: 0.2, value: 0.4 },
      { row: 0.1, column: 0.7, cell: 0.4, value: 0.3 },
      { row: 0, column: 0, cell: 0, value: 0.5 },
    ];
    const hits = { cell: 0, empty: 0, row: 0 };
    const reads = { cell: 0, empty: 0, row: 0 };
    for (const [w, sd] of worlds.entries()) {
      for (let s = 0; s < 60; s++) {
        const { values, next } = world(`crossed/coverage/${w}/${s}`, sd, 5, 4, 3);
        const fit = crossedEffects(values, { steps: 5 });
        for (const [kind, row, column] of [["cell", values[0]!.row, values[0]!.column], ["row", "new", "1"], ["empty", "2", "3"]] as const) {
          const read = fit.predict(row, column, { level: 0.8 });
          if (kind === "empty" && read.values > 0) continue;
          const value = next(row, column);
          reads[kind] += 1;
          if (value >= read.low && value <= read.high) hits[kind] += 1;
        }
      }
    }
    // The nominal level is 0.8. At 180 reads, 3 standard errors are 0.09.
    for (const kind of ["cell", "row"] as const) {
      expect(hits[kind] / reads[kind], kind).toBeGreaterThan(0.71);
      expect(hits[kind] / reads[kind], kind).toBeLessThan(0.91);
    }
    expect(reads.empty).toBeGreaterThan(20);
    expect(hits.empty / reads.empty).toBeGreaterThan(0.6);
  });

  it("refuses values that give no fit", () => {
    const v = (value: number): CrossedValue => ({ row: "a", column: "x", value });
    expect(() => crossedEffects([v(1), v(2)])).toThrow(/3 values or more, not 2/);
    expect(() => crossedEffects([v(1), v(1), v(1)])).toThrow(/all values are equal/);
    expect(() => crossedEffects([v(1), v(2), v(Number.NaN)])).toThrow(/finite/);
    expect(() => crossedEffects([v(1), v(2), v(3)], { steps: 0 })).toThrow(/steps/);
    expect(() => crossedEffects([v(1), v(2), v(3)]).predict("a", "x", { level: 1 })).toThrow(/level/);
  });
});
