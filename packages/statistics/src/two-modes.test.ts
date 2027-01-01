import { random } from "@mark1russell7/rigor-generators";
import { normalQuantile } from "./probability.ts";
import { describe, expect, it } from "vitest";
import { twoModesTest, twoNormals } from "./two-modes.ts";
import { study } from "../test/study.ts";

type Draw = (r: { next(): number }) => number;
const normal: Draw = (r) => normalQuantile(r.next() * 0.999998 + 1e-6);

/** The laws with one mode. */
const ONE_MODE: Record<string, Draw> = {
  normal,
  "log-normal": (r) => Math.exp(0.5 * normal(r)),
  exponential: (r) => -Math.log(1 - r.next()),
  "Student t (3 degrees of freedom)": (r) => normal(r) / Math.sqrt((normal(r) ** 2 + normal(r) ** 2 + normal(r) ** 2) / 3),
  uniform: (r) => r.next(),
};

/** This function gives 5 groups of 11 draws, the shape of 5 jobs of a gate. */
const groupsOf = (draw: Draw, seed: string): number[][] => {
  const r = random(seed);
  return Array.from({ length: 5 }, () => Array.from({ length: 11 }, () => draw(r)));
};

/** This function gives the share of the seeded samples with two modes. */
const shareOf = (name: string, draw: Draw, samples = 40): number =>
  Array.from({ length: samples }, (_, s) => twoModesTest(groupsOf(draw, `two-modes/${name}/${s}`)).twoModes).filter(Boolean).length / samples;

/** The ratios of one case of a real gate: 5 jobs on one CPU model. One value, 1.562, belongs to no mode. */
const TWO_MODES = [
  [1.72, 1.74, 1.72, 1.84, 1.74, 1.75, 1.7, 1.75, 1.71, 1.84, 1.79],
  [1.8, 1.72, 1.56, 1.84, 1.72, 1.8, 1.71, 1.8, 1.82, 1.83, 1.79],
  [1.706, 1.71, 1.724, 1.793, 1.727, 1.86, 1.822, 1.818, 1.729, 1.696, 1.809],
  [1.835, 1.726, 1.815, 1.834, 1.857, 1.826, 1.759, 1.782, 1.718, 1.739, 1.737],
  [1.728, 1.794, 1.786, 1.79, 1.713, 1.712, 1.725, 1.828, 1.731, 1.82, 1.744],
];

/** The ratios of a second case of the same gate on a second CPU model. By eye, some jobs have two groups. */
const WIDE = [
  [1.63, 1.66, 1.6, 1.6, 1.46, 1.74, 1.53, 1.38, 1.48, 1.47, 1.66],
  [1.52, 1.61, 1.47, 1.57, 1.62, 2.12, 1.51, 1.84, 1.57, 1.59, 1.82],
  [1.754, 1.646, 1.743, 1.482, 1.848, 1.495, 1.506, 1.518, 1.451, 1.645, 1.51],
  [1.573, 1.685, 1.58, 1.555, 1.461, 1.497, 1.669, 1.566, 1.503, 1.419, 1.453],
  [1.733, 1.508, 1.283, 1.585, 1.729, 1.555, 1.481, 1.535, 1.51, 1.808, 1.278],
];

describe("twoNormals", () => {
  it("gives the two modes of a clear sample, with the cut between them", () => {
    const fit = twoNormals([1, 1.1, 0.9, 1, 1.05, 5, 5.1, 4.9, 5]);
    expect(fit.lower.mean).toBeCloseTo(1.01, 2);
    expect(fit.upper.mean).toBeCloseTo(5, 2);
    expect(fit.lower.share).toBeCloseTo(5 / 9, 2);
    expect(fit.lower.share + fit.upper.share).toBeCloseTo(1, 12);
    expect(fit.cut).toBeGreaterThan(1.1);
    expect(fit.cut).toBeLessThan(4.9);
  });

  it("keeps a stray value out of the modes with the background share", () => {
    const values = TWO_MODES.flat();
    const fit = twoNormals(values);
    expect(fit.lower.mean).toBeCloseTo(1.72, 1);
    expect(fit.upper.share).toBeGreaterThan(0.4);
    // Without the background, the stray value 1.562 decides the held-out score, and the test does not see the two modes.
    const groups = TWO_MODES.map((g) => g.map(Math.log));
    expect(twoModesTest(groups, { background: 0 }).twoModes).toBe(false);
    expect(twoModesTest(groups).twoModes).toBe(true);
  });

  it("does not change with the order, and follows a shift and a scale of the values", () => {
    const values = TWO_MODES.flat();
    const fit = twoNormals(values);
    expect(twoNormals([...values].reverse()).cut).toBeCloseTo(fit.cut, 9);
    const moved = twoNormals(values.map((v) => 3 * v + 7));
    expect(moved.cut).toBeCloseTo(3 * fit.cut + 7, 6);
    expect(moved.separation).toBeCloseTo(fit.separation, 5);
  });

  it("refuses a small sample, equal values, a value that is not finite and a bad option", () => {
    expect(() => twoNormals([1, 2, 3])).toThrow(/4 values or more/u);
    expect(() => twoNormals([1, 1, 1, 1])).toThrow(/all values are equal/u);
    expect(() => twoNormals([1, 2, 3, Number.NaN])).toThrow(/finite number, not NaN/u);
    expect(() => twoNormals([1, 2, 3, 4], { minSd: 0 })).toThrow(/smallest standard deviation/u);
    expect(() => twoNormals([1, 2, 3, 4], { background: 0.5 })).toThrow(/share of the background/u);
  });
});

describe("twoModesTest", () => {
  for (const [name, draw] of Object.entries(ONE_MODE)) {
    study(`finds two modes in at most 1 of 10 samples of one ${name} law`, { timeout: 60_000 }, () => {
      expect(shareOf(name, draw)).toBeLessThanOrEqual(0.1);
    });
  }

  it("finds two modes that are 5 standard deviations apart in most samples", { timeout: 60_000 }, () => {
    expect(shareOf("two modes", (r) => normal(r) + (r.next() < 0.5 ? 5 : 0))).toBeGreaterThanOrEqual(0.8);
  });

  it("finds the two modes of a real case, and none in a wide real case", () => {
    const two = twoModesTest(TWO_MODES.map((g) => g.map(Math.log)));
    expect(two.twoModes).toBe(true);
    expect(two.gain).toBeGreaterThan(Math.log(20));
    expect(two.reason).toMatch(/^The values have two modes/u);
    const wide = twoModesTest(WIDE.map((g) => g.map(Math.log)));
    expect(wide.twoModes).toBe(false);
    expect(wide.reason).toMatch(/held-out gain .* is below 3\.00/u);
  });

  it("names the share or the separation when the gain is enough but a limit is not", () => {
    const groups = TWO_MODES.map((g) => g.map(Math.log));
    expect(twoModesTest(groups, { minShare: 0.499 }).reason).toMatch(/smaller group has the share/u);
    expect(twoModesTest(groups, { minSeparation: 50 }).reason).toMatch(/separation .* is below 50/u);
  });

  it("refuses fewer than 3 groups and a bad share", () => {
    const group = [1, 2, 3, 4];
    expect(() => twoModesTest([group, group])).toThrow(/3 groups or more/u);
    expect(() => twoModesTest(TWO_MODES, { minShare: 0.5 })).toThrow(/smallest share/u);
  });
});
