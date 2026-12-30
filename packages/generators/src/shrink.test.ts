import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Dimension, type DistributionSpec, type InputFamily, type Point, SHRINK_TOLERANCE, distributionOf, familyMap, random, seedOf, shrinkPoint, shrinkPointAsync, shrinkTarget } from "./index.ts";

const ints: InputFamily = {
  name: "ints",
  dimensions: [
    { name: "a", min: 0, max: 100, integer: true },
    { name: "b", min: 0, max: 100, integer: true },
  ],
};

describe("shrinkTarget", () => {
  it("gives the value of the range nearest to 0", () => {
    expect(shrinkTarget({ name: "x", min: 3, max: 9 })).toBe(3);
    expect(shrinkTarget({ name: "x", min: -9, max: -3 })).toBe(-3);
    expect(shrinkTarget({ name: "x", min: -9, max: 9 })).toBe(0);
    expect(shrinkTarget({ name: "x", min: 0, max: 9 })).toBe(0);
  });
});

describe("shrinkPoint", () => {
  it("moves each integer dimension to its target or to the edge of the failure", () => {
    const result = shrinkPoint(ints, { a: 50, b: 80 }, (p) => p["a"]! + p["b"]! >= 10);
    expect(result.point).toEqual({ a: 0, b: 10 });
    expect(result.steps).toEqual([
      { dimension: "a", from: 50, to: 0 },
      { dimension: "b", from: 80, to: 10 },
    ]);
    expect(result.exhausted).toBe(false);
  });

  it("counts each check, with the check of the first point", () => {
    let calls = 0;
    const result = shrinkPoint(ints, { a: 50, b: 80 }, (p) => {
      calls++;
      return p["a"]! + p["b"]! >= 10;
    });
    expect(result.checks).toBe(calls);
  });

  it("stops a bisection of a double within the tolerance of the edge", () => {
    const family: InputFamily = { name: "unit", dimensions: [{ name: "x", min: 0, max: 1 }] };
    const fails = (p: Point) => p["x"]! > 0.3;
    const result = shrinkPoint(family, { x: 0.9 }, fails);
    expect(fails(result.point)).toBe(true);
    expect(result.point["x"]! - 0.3).toBeLessThanOrEqual(SHRINK_TOLERANCE);
    // A second bisection moves the value by less than the tolerance, so the shrink ends before its budget.
    expect(result.exhausted).toBe(false);
    expect(result.checks).toBeLessThan(100);
  });

  it("halves a log dimension on the scale of its logarithm", () => {
    const family: InputFamily = { name: "log", dimensions: [{ name: "n", min: 1, max: 1e6, scale: "log" }] };
    const result = shrinkPoint(family, { n: 5e5 }, (p) => p["n"]! >= 1000);
    expect(result.point["n"]).toBeGreaterThanOrEqual(1000);
    expect(Math.log(result.point["n"]! / 1000)).toBeLessThanOrEqual(SHRINK_TOLERANCE * Math.log(1e6));
    expect(result.exhausted).toBe(false);
    // The checks after the first point and the target are the geometric means of the last good value and the last bad value.
    const seen: number[] = [];
    shrinkPoint(family, { n: 5e5 }, (p) => (seen.push(p["n"]!), p["n"]! >= 1000));
    expect(seen.slice(0, 2)).toEqual([5e5, 1]);
    let [good, bad] = [5e5, 1];
    for (const n of seen.slice(2, 12)) {
      expect(n / Math.sqrt(good * bad)).toBeCloseTo(1, 12);
      if (n >= 1000) good = n;
      else bad = n;
    }
  });

  it("finds the edge of a log range whose quotient or product is not a normal double", () => {
    for (const [min, max, from, edge] of [[1e-200, 1e200, 1e180, 1e-50], [1e180, 1e300, 1e299, 1e250], [1e-300, 1e-180, 1e-190, 1e-250]] as const) {
      const family: InputFamily = { name: "wide", dimensions: [{ name: "x", min, max, scale: "log" }] };
      const result = shrinkPoint(family, { x: from }, (p) => p["x"]! >= edge);
      const range = Math.log(max) - Math.log(min);
      expect(result.point["x"], `${min}`).toBeGreaterThanOrEqual(edge);
      expect(Math.log(result.point["x"]!) - Math.log(edge), `${min}`).toBeLessThanOrEqual(1.01 * SHRINK_TOLERANCE * range);
      expect(result.exhausted).toBe(false);
    }
  });

  it("moves a negative range toward its largest value, and a range across 0 toward 0", () => {
    const negative: InputFamily = { name: "neg", dimensions: [{ name: "x", min: -100, max: -1, integer: true }] };
    expect(shrinkPoint(negative, { x: -90 }, (p) => p["x"]! <= -20).point).toEqual({ x: -20 });
    const across: InputFamily = { name: "across", dimensions: [{ name: "x", min: -50, max: 50, integer: true }] };
    expect(shrinkPoint(across, { x: -40 }, (p) => Math.abs(p["x"]!) >= 7).point).toEqual({ x: -7 });
  });

  it("keeps the keys of the first point that are not dimensions", () => {
    const result = shrinkPoint(ints, { a: 5, b: 5, seed: 42 }, (p) => p["a"]! >= 1);
    expect(result.point).toEqual({ a: 1, b: 0, seed: 42 });
  });

  it("gives the same result for the same point and the same function", () => {
    const fails = (p: Point) => p["a"]! * p["b"]! >= 300;
    expect(shrinkPoint(ints, { a: 70, b: 90 }, fails)).toEqual(shrinkPoint(ints, { a: 70, b: 90 }, fails));
  });

  it("stops at the budget of checks with a point that fails", () => {
    const fails = (p: Point) => p["a"]! + p["b"]! >= 10;
    const result = shrinkPoint(ints, { a: 50, b: 80 }, fails, { maxChecks: 4 });
    expect(result.checks).toBe(4);
    expect(result.exhausted).toBe(true);
    expect(fails(result.point)).toBe(true);
    const one = shrinkPoint(ints, { a: 50, b: 80 }, fails, { maxChecks: 1 });
    expect(one).toMatchObject({ point: { a: 50, b: 80 }, checks: 1, exhausted: true, steps: [] });
  });

  it("stops at the budget in a second round, with the best point of that round", () => {
    // The dimension a can move only after b moves, so a moves in the second round.
    const fails = (p: Point): boolean => p["a"]! >= p["b"]! / 2;
    const whole = shrinkPoint(ints, { a: 40, b: 80 }, fails);
    expect(whole.point).toEqual({ a: 0, b: 0 });
    expect(whole.steps.map((step) => step.dimension)).toEqual(["b", "a"]);
    const cut = shrinkPoint(ints, { a: 40, b: 80 }, fails, { maxChecks: whole.checks - 1 });
    expect(cut).toEqual({ point: { a: 40, b: 0 }, steps: [{ dimension: "b", from: 80, to: 0 }], checks: whole.checks - 1, exhausted: true });
  });

  it("refuses a first point that does not fail, and bad values", () => {
    expect(() => shrinkPoint(ints, { a: 1, b: 1 }, () => false)).toThrow(/does not fail/);
    expect(() => shrinkPoint(ints, { a: 1 }, () => true)).toThrow(/not in the range/);
    expect(() => shrinkPoint(ints, { a: 1, b: 101 }, () => true)).toThrow(/not in the range/);
    expect(() => shrinkPoint(ints, { a: 1, b: 1.5 }, () => true)).toThrow(/not an integer/);
    expect(() => shrinkPoint(ints, { a: 1, b: 1 }, () => true, { maxChecks: 0 })).toThrow(RangeError);
    expect(() => shrinkPoint(ints, { a: 1, b: 1 }, () => true, { tolerance: 0 })).toThrow(RangeError);
    expect(() => shrinkPoint({ name: "none", dimensions: [] }, {}, () => true)).toThrow(/one dimension or more/);
  });
});

describe("shrinkPointAsync", () => {
  it("gives the result of shrinkPoint for a function that gives a promise", async () => {
    const fails = (p: Point) => p["a"]! * p["b"]! >= 300;
    const sync = shrinkPoint(ints, { a: 70, b: 90 }, fails);
    expect(await shrinkPointAsync(ints, { a: 70, b: 90 }, async (p) => fails(p))).toEqual(sync);
  });
});

describe("the shrink of a dimension with a distribution", () => {
  const one = (dimension: Omit<Dimension, "name">): InputFamily => ({ name: "law", dimensions: [{ name: "x", ...dimension }] });
  const table: DistributionSpec = { family: "recorded", values: [8, 1000, 5000, 233638] };

  it("gives a rank of a zipf law and a value of a recorded table, not a number between them", () => {
    const zipf = one({ min: 1, max: 1000, distribution: { family: "zipf", n: 1000, exponent: 1 } });
    expect(shrinkPoint(zipf, { x: 900 }, (p) => p["x"]! > 36.5).point).toEqual({ x: 37 });
    const recorded = one({ min: 8, max: 233638, distribution: table });
    expect(shrinkPoint(recorded, { x: 233638 }, (p) => p["x"]! > 3000).point).toEqual({ x: 5000 });
    // The range starts between two values, so the target is the first value in it.
    expect(shrinkPoint(one({ min: 500, max: 300000, distribution: table }), { x: 5000 }, () => true).point).toEqual({ x: 1000 });
  });

  it("gives only values that the family gives, and the smallest value that fails when the failure has one edge", async () => {
    const laws = fc.oneof(
      fc.array(fc.integer({ min: -30, max: 30 }), { minLength: 1, maxLength: 20 }).map((values): DistributionSpec => ({ family: "recorded", values })),
      fc.record({ family: fc.constant("zipf" as const), n: fc.integer({ min: 1, max: 30 }), exponent: fc.double({ min: 0, max: 2, noNaN: true }) }),
    );
    await fc.assert(
      fc.property(laws, fc.integer({ min: -31, max: 31 }), fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }), (distribution, edge, u) => {
        const family = one({ min: -30, max: 30, distribution });
        const first = familyMap(family, random(1))([u]);
        const support = distribution.family === "recorded" ? [...new Set(distribution.values)] : Array.from({ length: (distribution as { n: number }).n }, (_, i) => i + 1);
        const fails = (p: Point): boolean => p["x"]! >= edge;
        fc.pre(fails(first));
        const { point } = shrinkPoint(family, first, (p) => {
          expect(support).toContain(p["x"]);
          return fails(p);
        });
        // The search goes from the value nearest to 0 to the first value. A target below the edge gives the least value of the edge.
        const target = shrinkTarget(family.dimensions[0]!);
        expect(support).toContain(target);
        expect(Math.abs(target)).toBe(Math.min(...support.map(Math.abs)));
        const between = support.filter((x) => fails({ x }) && (x - target) * (x - first["x"]!) <= 0);
        expect(Math.abs(point["x"]! - target)).toBe(Math.min(...between.map((x) => Math.abs(x - target))));
      }),
      { seed: seedOf("shrink of a law"), numRuns: 300 },
    );
  });

  it("finds the edge of a continuous law on the scale of its probability, and starts at the support of the law", () => {
    const pareto = one({ min: 1, max: 1e9, distribution: { family: "pareto", scale: 5, shape: 1 } });
    // No value of the law is below its scale.
    expect(shrinkPoint(pareto, { x: 700 }, () => true).point["x"]).toBe(5);
    const { point, exhausted } = shrinkPoint(pareto, { x: 9e5 }, (p) => p["x"]! > 37);
    expect(point["x"]).toBeGreaterThan(37);
    expect(point["x"]).toBeLessThan(37.001);
    expect(exhausted).toBe(false);
    const whole = one({ min: 1, max: 1000, integer: true, distribution: { family: "lognormal", mu: 3, sigma: 1 } });
    expect(shrinkPoint(whole, { x: 400 }, (p) => p["x"]! > 36.5).point).toEqual({ x: 37 });
    // The end of the range is the target, without the rounding of the quantile.
    expect(shrinkTarget({ name: "x", min: 3, max: 90, distribution: { family: "lognormal", mu: 1, sigma: 1 } })).toBe(3);
  });

  it("needs the random source of the family when a parameter is a range, and then uses the same law", () => {
    const family = one({ min: 1, max: 100, distribution: { family: "mixture", parts: [{ weight: 1, part: { family: "zipf", n: 100, exponent: [0.5, 2] } }] } });
    expect(() => shrinkPoint(family, { x: 90 }, () => true)).toThrow(/the option random/);
    expect(() => shrinkTarget(family.dimensions[0]!)).toThrow(/the option random/);
    expect(shrinkPoint(family, { x: 90 }, (p) => p["x"]! > 36.5, { random: random(4) }).point).toEqual({ x: 37 });
    const low = one({ min: 0, max: 1e6, distribution: { family: "pareto", scale: [10, 20], shape: 1 } });
    const target = shrinkPoint(low, { x: 5000 }, () => true, { random: random(4) }).point["x"]!;
    expect(target).toBe(distributionOf({ family: "pareto", scale: [10, 20], shape: 1 }, random(4).fork("dimension:x")).quantile(0));
  });
});

describe("the shrink of a dimension of levels", () => {
  const family = { name: "mixed", dimensions: [{ name: "shape", levels: ["rect", "circle", "path"] }, { name: "n", min: 0, max: 100, integer: true }] };

  it("gives the first level that still fails", () => {
    const result = shrinkPoint(family, { shape: "path", n: 60 }, (p) => p["shape"] !== "rect" && Number(p["n"]) > 7);
    expect(result.point).toEqual({ shape: "circle", n: 8 });
    expect(result.steps).toEqual([
      { dimension: "shape", from: "path", to: "circle" },
      { dimension: "n", from: 60, to: 8 },
    ]);
    expect(shrinkTarget({ name: "shape", levels: ["rect", "circle"] })).toBe("rect");
  });

  it("refuses a value that is not a level", () => {
    expect(() => shrinkPoint(family, { shape: "star", n: 1 }, () => true)).toThrow(/not a level/);
  });
});
