import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { bootstrap, mean, minimumInterval, wilson } from "./index.ts";
import { study } from "../test/study.ts";

describe("minimumInterval", () => {
  it("gives the interval of a term that is the minimum alone", () => {
    expect(minimumInterval([{ low: 1, high: 2, wideHigh: 2.5 }, { low: 3, high: 4, wideHigh: 4.5 }])).toEqual({ low: 1, high: 2 });
  });

  it("gives the minimum of the wide high ends when the terms can tie", () => {
    expect(minimumInterval([{ low: 1, high: 2, wideHigh: 2.5 }, { low: 1.5, high: 3, wideHigh: 3.5 }])).toEqual({ low: 1, high: 2.5 });
    expect(minimumInterval([{ low: 0.2, high: 0.6, wideHigh: 0.7 }, { low: 1, high: 1, wideHigh: 1 }])).toEqual({ low: 0.2, high: 0.6 });
    expect(minimumInterval([{ low: 0.2, high: 1.1, wideHigh: 1.2 }, { low: 1, high: 1, wideHigh: 1 }])).toEqual({ low: 0.2, high: 1 });
  });

  it("refuses no term and bad ends", () => {
    expect(() => minimumInterval([])).toThrow(RangeError);
    expect(() => minimumInterval([{ low: 2, high: 1, wideHigh: 3 }])).toThrow(RangeError);
    expect(() => minimumInterval([{ low: 1, high: 2, wideHigh: 1.5 }])).toThrow(RangeError);
    expect(() => minimumInterval([{ low: Number.NaN, high: 2, wideHigh: 3 }])).toThrow(RangeError);
  });

  study("holds the smaller of two equal means near 95% of the time, where the percentile interval of the minimum is too low", { timeout: 120_000 }, () => {
    // Each sample: 40 pairs of two independent normal values with the mean 0, so the true minimum of the two means is 0.
    const samples = 200;
    const r = random("minimum interval coverage");
    let held = 0;
    let percentileHeld = 0;
    let percentileLow = 0;
    for (let sample = 0; sample < samples; sample++) {
      const pairs = Array.from({ length: 40 }, () => [r.normal(), r.normal()] as const);
      const options = { runs: 1000, seed: sample + 1 };
      const terms = [0, 1].map((k) => {
        const term = (rows: readonly (readonly [number, number])[]): number => mean(rows.map((row) => row[k] ?? 0));
        const regular = bootstrap(pairs, term, options);
        const wide = bootstrap(pairs, term, { ...options, ends: [0.025, 1 - 0.05 / 4] });
        return { low: regular.low, high: regular.high, wideHigh: wide.high };
      });
      const interval = minimumInterval(terms);
      if (interval.low <= 0 && 0 <= interval.high) held += 1;
      const plain = bootstrap(pairs, (rows) => Math.min(mean(rows.map((row) => row[0])), mean(rows.map((row) => row[1]))), options);
      if (plain.low <= 0 && 0 <= plain.high) percentileHeld += 1;
      else if (plain.high < 0) percentileLow += 1;
    }
    console.info(`minimumInterval: ${held} of ${samples}; the percentile interval of the minimum: ${percentileHeld}, too low in ${percentileLow}`);
    const band = wilson(held, samples);
    expect(band.high).toBeGreaterThanOrEqual(0.93);
    expect(band.low).toBeLessThanOrEqual(0.98);
    expect(wilson(percentileHeld, samples).high).toBeLessThan(0.95);
  });
});
