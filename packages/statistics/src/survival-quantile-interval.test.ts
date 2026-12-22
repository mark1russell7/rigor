// The interval of a quantile of a Kaplan-Meier curve (Brookmeyer and Crowley, 1982), on the log-log scale.
import { mulberry32, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { kaplanMeier, survivalQuantile, survivalQuantileInterval, type TimeToEvent } from "./survival.ts";

const parse = (text: string): TimeToEvent[] => text.split(" ").map((item) => ({ time: Number.parseFloat(item), censored: item.endsWith("+") }));

// The remission times in weeks of the maintained group of the AML study (Embury and others, 1977). A `+` time is censored.
const AML = kaplanMeier(parse("9 13 13+ 18 23 28+ 31 34 45+ 48 161+"));

describe("survivalQuantileInterval", () => {
  it("gives the hand-computed interval of the AML group", () => {
    // The chances are 0.909, 0.818, 0.716, 0.614, 0.491, 0.368 and 0.184 at the times 9, 13, 18, 23, 31, 34 and 48. Their
    // errors are 0.0867, 0.1163, 0.1397, 0.1526, 0.1642, 0.1627 and 0.1535.
    // The low ends are 0.508 at 9 and 0.447 at 13. The high end at 48 is 0.525, so the median has no upper end.
    expect(survivalQuantileInterval(AML, 0.5)).toEqual({ low: 13, quantile: 31, high: undefined });
    // The high ends are 0.753 at 31 and 0.657 at 34.
    expect(survivalQuantileInterval(AML, 0.75)).toEqual({ low: 9, quantile: 18, high: 34 });
  });

  it("gives no quantile and no upper end when the curve stays above the chance, and still a low end", () => {
    const curve = kaplanMeier([{ time: 5, count: 3 }, { time: 7 }, { time: 60, censored: true, count: 4 }]);
    expect(survivalQuantileInterval(curve, 0.2)).toEqual({ low: 7, quantile: undefined, high: undefined });
  });

  it("gives no end from a step with the chance 0", () => {
    expect(survivalQuantileInterval(kaplanMeier([{ time: 4 }]), 0.5)).toEqual({ low: undefined, quantile: 4, high: undefined });
    expect(survivalQuantileInterval(kaplanMeier([{ time: 4 }, { time: 8 }]), 0.5)).toEqual({ low: 4, quantile: 4, high: undefined });
  });

  it("holds the quantile for each curve and chance, and is not narrower at a larger z", () => {
    const random = mulberry32(seedOf("survivalQuantileInterval"));
    const from = (value: number | undefined): number => value ?? Number.POSITIVE_INFINITY;
    for (let round = 0; round < 300; round++) {
      const curve = kaplanMeier(Array.from({ length: 2 + Math.floor(random() * 40) }, () => ({ time: Math.ceil(random() * 50), censored: random() < 0.3 })));
      const p = 0.05 + random() * 0.9;
      const at = survivalQuantileInterval(curve, p);
      const wide = survivalQuantileInterval(curve, p, 3);
      expect(at.quantile).toBe(survivalQuantile(curve, p));
      if (at.low !== undefined) expect(at.low).toBeLessThanOrEqual(from(at.quantile));
      expect(from(at.high)).toBeGreaterThanOrEqual(from(at.quantile));
      if (at.low !== undefined) expect(from(wide.low)).toBeLessThanOrEqual(at.low);
      expect(from(wide.high)).toBeGreaterThanOrEqual(from(at.high));
    }
  });

  it("holds the true median in about 95% of the samples of a known law with censored times", () => {
    const random = mulberry32(seedOf("survivalQuantileInterval coverage"));
    const draw = (rate: number): number => -Math.log(1 - random()) / rate;
    const runs = 2000;
    let held = 0;
    for (let run = 0; run < runs; run++) {
      const curve = kaplanMeier(
        Array.from({ length: 60 }, () => {
          const event = draw(1);
          const end = draw(0.3);
          return { time: Math.min(event, end), censored: end < event };
        }),
      );
      const { low, high } = survivalQuantileInterval(curve, 0.5);
      if ((low ?? 0) <= Math.LN2 && Math.LN2 < (high ?? Number.POSITIVE_INFINITY)) held++;
    }
    // The Monte Carlo error of the share is 0.005 at 2000 runs.
    expect(held / runs).toBeGreaterThan(0.93);
    expect(held / runs).toBeLessThan(0.98);
  });

  it("refuses a chance or a z that has no meaning", () => {
    for (const p of [0, 1, -0.1, Number.NaN]) expect(() => survivalQuantileInterval(AML, p)).toThrow(RangeError);
    expect(() => survivalQuantileInterval(AML, 0.5, -1)).toThrow(RangeError);
  });
});
