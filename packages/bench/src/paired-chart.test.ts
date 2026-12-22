import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { PAIRED_CHART_SCHEMA, type PairedChartRow, type PairedTime, aaBand, caseIntervals, firstArm, pairedChart, timeVerdict, verdictMargin } from "./index.ts";

/** The records of `cases` cases. Arm b takes `factor` times arm a, with a seeded noise of about 2 %. */
function records(cases: number, factor: number, seed: number, rounds = 11): PairedTime[] {
  const r = random(seed);
  const time = (scale: number): number => 100 * scale * (1 + 0.02 * (r.next() - 0.5));
  return Array.from({ length: cases * rounds }, (_, i) => {
    const [c, round] = [Math.floor(i / rounds), i % rounds];
    return { case: `c${c}`, round, first: firstArm(round, c), a: time(1), b: time(factor) };
  });
}

const aa = records(6, 1, 1);

describe("pairedChart", () => {
  it("gives the verdict and the zone of the gate with the same options", () => {
    for (const [factor, outcome] of [[1.5, "slower"], [0.7, "faster"], [1, "same"]] as const) {
      const candidate = records(6, factor, 2);
      const verdict = timeVerdict(candidate, aa);
      const chart = pairedChart(candidate, aa);
      expect(chart.schema).toBe(PAIRED_CHART_SCHEMA);
      expect(chart.verdict).toEqual({ outcome, reason: verdict.reason, rule: "difference", interval: { ratio: verdict.interval!.estimate, low: verdict.interval!.low, high: verdict.interval!.high } });
      expect(chart.same).toEqual({ low: Math.exp(-verdictMargin()), high: Math.exp(verdictMargin()) });
    }
  });

  it("gives the options of the gate to the verdict: a noise cap decides, and the pool widens the zone", () => {
    const candidate = records(6, 1.5, 2);
    expect(pairedChart(candidate, aa, { noiseCap: 0.0001 }).verdict.outcome).toBe("cannot decide");
    const pool = { records: [], floor: 0.6 };
    const chart = pairedChart(candidate, aa, { pool });
    expect(chart.verdict.outcome).toBe("same");
    expect(chart.same!.high).toBeCloseTo(Math.exp(0.6), 12);
  });

  it("takes the A/A band as the zone of the rule band", () => {
    const band = aaBand(aa);
    const chart = pairedChart(records(6, 1.5, 2), aa, { rule: "band" });
    expect(chart.band).toEqual({ kind: "median", median: band.median, low: band.low, high: band.high });
    expect(chart.same).toEqual({ low: band.low, high: band.high });
  });

  it("gives one row for each case, with the interval, the medians and each round in its order", () => {
    const rounds: PairedTime[] = [
      { case: "read", round: 2, first: "a", a: 10, b: 30 },
      { case: "read", round: 0, first: "a", a: 10, b: 20 },
      { case: "read", round: 1, first: "b", a: 20, b: 20 },
    ];
    const [row] = pairedChart(rounds, aa).candidate;
    expect(row).toMatchObject({ case: "read", a: 10, b: 20, low: 1 });
    expect(row!.high).toBeCloseTo(3, 12);
    expect(row!.ratio).toBeCloseTo(2, 12);
    expect(row!.coverage).toBeLessThan(0.95);
    expect(row!.points).toEqual([{ round: 0, first: "a", ratio: 2 }, { round: 1, first: "b", ratio: 1 }, { round: 2, first: "a", ratio: 3 }]);
    const wide = records(3, 1.2, 4);
    expect(pairedChart(wide, aa, { caseLevel: 0.5 }).candidate.map((r) => [r.low, r.high])).toEqual(caseIntervals(wide, 0.5).map((c) => [c.low, c.high]));
  });

  it("holds each value in the domain, with 1 at its centre", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const r = random(seed);
      const limit = seed % 2 === 0 ? 0.2 + 5 * r.next() : undefined;
      const chart = pairedChart(records(1 + (seed % 7), 0.3 + 3 * r.next(), seed), aa, limit === undefined ? {} : { limit });
      const { low, high } = chart.domain;
      expect(low * high).toBeCloseTo(1, 12);
      const values = (row: PairedChartRow): number[] => [row.low, row.ratio, row.high, ...row.points.map((p) => p.ratio)];
      const all = [...[...chart.candidate, ...chart.aa].flatMap(values), chart.same!.low, chart.same!.high, chart.band!.low, chart.band!.high, chart.verdict.interval!.low, chart.verdict.interval!.high, ...(limit === undefined ? [] : [limit])];
      expect(Math.min(...all)).toBeGreaterThanOrEqual(low * (1 - 1e-12));
      expect(Math.max(...all)).toBeLessThanOrEqual(high * (1 + 1e-12));
      // The range is tight: one value is at an end.
      expect(Math.max(...all.map((v) => Math.abs(Math.log(v))))).toBeCloseTo(Math.log(high), 12);
    }
  });

  it("is plain JSON, and an absent fact has no field", () => {
    const chart = pairedChart(records(6, 1.5, 2), records(2, 1, 3), { limit: 2 });
    expect(chart.verdict.outcome).toBe("cannot decide");
    expect("band" in chart).toBe(false);
    expect(chart.limit).toBe(2);
    expect(JSON.parse(JSON.stringify(chart))).toStrictEqual(chart);
    const empty = pairedChart([], [], { rule: "band" });
    expect(empty).toMatchObject({ candidate: [], aa: [], domain: { low: 1, high: 1 } });
    for (const key of ["band", "same", "limit"]) expect(key in empty).toBe(false);
    expect("interval" in empty.verdict).toBe(false);
  });

  it("refuses a bad limit and the records that caseRatios refuses", () => {
    expect(() => pairedChart(aa, aa, { limit: 0 })).toThrow(/limit/);
    expect(() => pairedChart(aa, aa, { limit: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    const [first] = aa;
    expect(() => pairedChart([first!, first!], aa)).toThrow(/2 records of one round/);
  });
});
