import { describe, expect, it } from "vitest";
import { coveringRows, tupleCoverage } from "./covering.ts";
import { familyLevels, familyMap, familyPoints, latinHypercube, mixColumn, oneAtATimePoints, randomDesign, saltelliDesign, saltelliOutputs, stratifiedDesign, type InputFamily, type LevelsDimension, type PointOf } from "./designs.ts";
import { canonicalHash } from "./hash.ts";
import { distributionOf } from "./quantiles.ts";
import { random } from "./random.ts";

const variance = (xs: readonly number[]): number => {
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1);
};

describe("the unit designs", () => {
  it("gives a Latin hypercube with one point in each stratum of each column", () => {
    for (const n of [1, 7, 100]) {
      for (const d of [1, 5]) {
        const rows = latinHypercube(n, d, random(`lhs-${n}-${d}`));
        expect(rows).toHaveLength(n);
        for (let j = 0; j < d; j++) {
          const strata = rows.map((row) => Math.floor(row[j]! * n)).sort((a, b) => a - b);
          expect(strata).toEqual(Array.from({ length: n }, (_, k) => k));
        }
      }
    }
  });

  it("gives a stratified grid with one point in each cell", () => {
    const rows = stratifiedDesign(4, 3, random("grid"));
    expect(rows).toHaveLength(64);
    const cells = rows.map((row) => row.reduce((cell, x, j) => cell + Math.floor(x * 4) * 4 ** j, 0));
    expect(cells).toEqual(Array.from({ length: 64 }, (_, k) => k));
    expect(() => stratifiedDesign(10, 7, random(1))).toThrow(RangeError);
  });

  it("gives the Saltelli matrices: ab[i] is a with the column i of b", () => {
    for (const base of ["random", "latin"] as const) {
      const { a, b, ab } = saltelliDesign(20, 4, random("saltelli"), base);
      expect(ab).toHaveLength(4);
      ab.forEach((m, i) =>
        m.forEach((row, k) => row.forEach((x, j) => expect(x).toBe(j === i ? b[k]![j] : a[k]![j]))),
      );
      expect(a).not.toEqual(b);
    }
  });

  it("keeps each coordinate in [0, 1) and refuses an empty design", () => {
    const all = [randomDesign(50, 3, random(2)), latinHypercube(50, 3, random(2)), stratifiedDesign(5, 2, random(2))].flat(2);
    expect(all.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(() => latinHypercube(0, 2, random(1))).toThrow(RangeError);
    expect(() => randomDesign(3, 1.5, random(1))).toThrow(RangeError);
  });

  // For an additive function, the variance of the Latin hypercube mean falls as 1/n^3, and the random mean as 1/n.
  // On 2026-11-09 the ratio was 0.00042, near 1/n^2. The bound 1/1000 holds this gain.
  it("gives a mean of x1 + x2 + x3 with less than 1/1000 of the variance of the random design", () => {
    const meanOf = (rows: number[][]) => rows.reduce((s, row) => s + row[0]! + row[1]! + row[2]!, 0) / rows.length;
    const seeds = Array.from({ length: 200 }, (_, s) => s);
    const lhs = variance(seeds.map((s) => meanOf(latinHypercube(50, 3, random(`v-${s}`)))));
    const plain = variance(seeds.map((s) => meanOf(randomDesign(50, 3, random(`v-${s}`)))));
    expect(lhs).toBeLessThan(plain / 1000);
  });
});

describe("the map to a family", () => {
  const family: InputFamily = {
    name: "boxes",
    dimensions: [
      { name: "count", min: 1, max: 6, integer: true },
      { name: "width", min: 10, max: 1000, scale: "log" },
      { name: "gap", min: 0, max: 2 },
      { name: "area", min: 1, max: 50, distribution: { family: "lognormal", mu: 2, sigma: [0.5, 1] } },
    ],
  };

  it("gives values in the range of each dimension", () => {
    const points = familyPoints(family, latinHypercube(500, 4, random("ranges")), random("map"));
    for (const p of points) {
      expect(Number.isInteger(p["count"])).toBe(true);
      expect(p["count"]).toBeGreaterThanOrEqual(1);
      expect(p["count"]).toBeLessThanOrEqual(6);
      expect(p["width"]).toBeGreaterThanOrEqual(10);
      expect(p["width"]).toBeLessThanOrEqual(1000);
      expect(p["gap"]).toBeGreaterThanOrEqual(0);
      expect(p["gap"]).toBeLessThan(2);
      expect(p["area"]).toBeGreaterThanOrEqual(1);
      expect(p["area"]).toBeLessThanOrEqual(50);
    }
    // With a Latin hypercube, each of the 6 counts gets 500 / 6 points, plus or minus 1.
    const counts = [1, 2, 3, 4, 5, 6].map((c) => points.filter((p) => p["count"] === c).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  it("gives the uniform ends: min at 0, and max for an integer dimension near 1", () => {
    const map = familyMap(family, random("ends"));
    const low = map([0, 0, 0, 0]);
    expect([low["count"], low["width"], low["gap"]]).toEqual([1, 10, 0]);
    const high = map([0.999999, 0.999999, 0.999999, 0.999999]);
    expect(high["count"]).toBe(6);
    expect(high["width"]).toBeCloseTo(1000, 1);
  });

  it("cuts a distribution to the range (the Kolmogorov distance to the cut cdf)", () => {
    const spec = { family: "lognormal", mu: 1, sigma: 1 } as const;
    const cut: InputFamily = { name: "cut", dimensions: [{ name: "x", min: 1, max: 8, distribution: spec }] };
    const n = 20_000;
    const xs = familyPoints(cut, randomDesign(n, 1, random("ks")), random("cut"))
      .map((p) => p["x"]!)
      .sort((a, b) => a - b);
    const d = distributionOf(spec, random("cut"));
    const low = d.cdf(1);
    const high = d.cdf(8);
    let distance = 0;
    xs.forEach((x, i) => {
      const f = (d.cdf(x) - low) / (high - low);
      distance = Math.max(distance, Math.abs(f - i / n), Math.abs(f - (i + 1) / n));
    });
    // The 0.001 critical value of the distance for 20 000 draws is 1.95 / sqrt(20 000) = 0.0138.
    expect(distance).toBeLessThan(0.0138);
    expect(xs[0]).toBeGreaterThanOrEqual(1);
    expect(xs[n - 1]).toBeLessThanOrEqual(8);
  });

  it("cuts a discrete distribution to its values in the range, in proportion", () => {
    const zipf: InputFamily = { name: "z", dimensions: [{ name: "rank", min: 3, max: 5, distribution: { family: "zipf", n: 10, exponent: 1 } }] };
    const points = familyPoints(zipf, stratifiedDesign(600, 1, random("zipf")), random(1)).map((p) => p["rank"]!);
    expect(new Set(points)).toEqual(new Set([3, 4, 5]));
    // The weights 1/3, 1/4 and 1/5 give the shares 20/47, 15/47 and 12/47 of the 600 strata.
    const shares = [3, 4, 5].map((k) => points.filter((x) => x === k).length);
    expect(shares.map((s, i) => Math.abs(s - (600 * [20, 15, 12][i]!) / 47))).toSatisfy((e: number[]) => e.every((x) => x <= 1));
    expect(familyMap(zipf, random(1))([0])["rank"]).toBe(3);
  });

  it("gives the same points for the same seed, and a new dimension does not change the others", () => {
    const unit = latinHypercube(30, 4, random("same"));
    const once = familyPoints(family, unit, random("seed"));
    expect(familyPoints(family, unit, random("seed"))).toEqual(once);
    const wider: InputFamily = { ...family, dimensions: [...family.dimensions, { name: "extra", min: 0, max: 1 }] };
    const more = familyPoints(wider, unit.map((row) => [...row, 0.5]), random("seed"));
    expect(more.map(({ extra: _, ...rest }) => rest)).toEqual(once);
  });

  it("gives the same uniform points on each platform (no libm in the path)", () => {
    const uniform: InputFamily = { name: "u", dimensions: [{ name: "a", min: -3, max: 3 }, { name: "k", min: 0, max: 9, integer: true }] };
    const points = familyPoints(uniform, latinHypercube(16, 2, random("hash")), random(0));
    expect(canonicalHash(points)).toMatchInlineSnapshot(`"19d48644723afdfc4ed84c6b20d1de855132267635397e6a43403b5663952b6b"`);
  });

  it("refuses a bad dimension", () => {
    const bad = (dimension: InputFamily["dimensions"][number]) => () => familyMap({ name: "bad", dimensions: [dimension] }, random(1));
    expect(bad({ name: "x", min: 2, max: 1 })).toThrow(/finite range/);
    expect(bad({ name: "x", min: 0, max: 1, scale: "log" })).toThrow(/above 0/);
    expect(bad({ name: "x", min: 0.5, max: 3, integer: true })).toThrow(/integer ends/);
    expect(bad({ name: "x", min: 1, max: 2, scale: "log", distribution: { family: "beta", a: 2, b: 2 } })).toThrow(/no scale/);
    expect(bad({ name: "x", min: 2, max: 3, distribution: { family: "beta", a: 2, b: 2 } })).toThrow(/no probability/);
    expect(() => familyMap({ name: "bad", dimensions: [] }, random(1))).toThrow(RangeError);
    expect(() => familyMap({ name: "bad", dimensions: [{ name: "x", min: 0, max: 1 }, { name: "x", min: 0, max: 1 }] }, random(1))).toThrow(/not unique/);
    const map = familyMap(family, random(1));
    expect(() => map([0, 0, 0])).toThrow(/4 coordinates/);
    expect(() => map([0, 0, 1, 0])).toThrow(/below 1/);
  });
});

describe("the design of one dimension at a time", () => {
  const family: InputFamily = {
    name: "load",
    dimensions: [
      { name: "rate", min: 0, max: 1 },
      { name: "bytes", min: 0, max: 65_536, integer: true },
      { name: "wait", min: 1, max: 1000, scale: "log" },
    ],
  };
  const base = { rate: 0.5, bytes: 0, wait: 1 };

  it("gives one block for each dimension: the dimension moves, and each other dimension keeps its base value", () => {
    const points = oneAtATimePoints(family, 8, base, random("oat"));
    expect(points).toHaveLength(24);
    family.dimensions.forEach((dim, i) => {
      const block = points.slice(i * 8, i * 8 + 8);
      for (const point of block) {
        expect(Object.keys(point)).toEqual(["rate", "bytes", "wait"]);
        for (const other of family.dimensions) if (other !== dim) expect(point[other.name]).toBe(base[other.name as keyof typeof base]);
        expect(point[dim.name]).toBeGreaterThanOrEqual(dim.min);
        expect(point[dim.name]).toBeLessThanOrEqual(dim.max);
      }
    });
    expect(points.slice(8, 16).every((point) => Number.isInteger(point["bytes"]))).toBe(true);
  });

  it("puts one value of each block in each of the n strata of the dimension", () => {
    const points = oneAtATimePoints(family, 10, base, random("strata"));
    const rates = points.slice(0, 10).map((point) => Math.floor(point["rate"]! * 10)).sort((a, b) => a - b);
    expect(rates).toEqual(Array.from({ length: 10 }, (_, k) => k));
    const waits = points.slice(20, 30).map((point) => Math.floor(Math.log(point["wait"]!) / Math.log(1000) * 10)).sort((a, b) => a - b);
    expect(waits).toEqual(Array.from({ length: 10 }, (_, k) => k));
  });

  it("gives the same points for the same seed, and a new dimension does not change the blocks of the others", () => {
    const points = oneAtATimePoints(family, 6, base, random("same"));
    expect(canonicalHash(oneAtATimePoints(family, 6, base, random("same")))).toBe(canonicalHash(points));
    expect(oneAtATimePoints(family, 6, base, random("other"))).not.toEqual(points);
    const wider: InputFamily = { name: "load", dimensions: [...family.dimensions, { name: "age", min: 0, max: 3600 }] };
    const more = oneAtATimePoints(wider, 6, { ...base, age: 0 }, random("same"));
    expect(more.slice(0, 18).map(({ age, ...rest }) => (expect(age).toBe(0), rest))).toEqual(points);
  });

  it("refuses a base with a missing value, a value that is not finite, a fraction of an integer dimension or an unknown name", () => {
    const r = random(1);
    expect(() => oneAtATimePoints(family, 4, { rate: 0.5, bytes: 0 }, r)).toThrow(/wait: the base value undefined/);
    expect(() => oneAtATimePoints(family, 4, { ...base, rate: Number.NaN }, r)).toThrow(RangeError);
    // A held value can be out of the range: 0 holds a log dimension at none.
    expect(oneAtATimePoints(family, 4, { ...base, wait: 0 }, r).slice(0, 8).every((point) => point["wait"] === 0)).toBe(true);
    expect(() => oneAtATimePoints(family, 4, { ...base, bytes: 1.5 }, r)).toThrow(RangeError);
    expect(() => oneAtATimePoints(family, 4, { ...base, size: 1 }, r)).toThrow(/no dimension with this name/);
    expect(() => oneAtATimePoints(family, 0, base, r)).toThrow(RangeError);
  });
});

describe("a dimension of levels", () => {
  const colour = { name: "colour", levels: ["red", "green", 3] } as const;
  const size = { name: "size", min: 1, max: 8, integer: true } as const;
  const family = { name: "mixed", dimensions: [colour, size] } as const;

  it("divides the unit range into equal parts, one for each level in the order of the list", () => {
    const map = familyMap({ name: "one", dimensions: [colour] }, random(1));
    expect([0, 0.3333, 0.3334, 0.6666, 0.6667, 1 - 2 ** -53].map((u) => map([u])["colour"])).toEqual(["red", "red", "green", "green", 3, 3]);
    const long: LevelsDimension<number> = { name: "n", levels: Array.from({ length: 2 ** 20 + 1 }, (_, i) => i) };
    expect(familyMap({ name: "long", dimensions: [long] }, random(1))([1 - 2 ** -53])).toEqual({ n: 2 ** 20 });
  });

  it("gives points of the type of its levels, and keeps the values of the numbers", () => {
    const unit = latinHypercube(30, 2, random("unit"));
    const points: PointOf<typeof colour | typeof size>[] = familyPoints(family, unit, random("family"));
    for (const level of colour.levels) expect(points.filter((p) => p["colour"] === level)).toHaveLength(10);
    const alone = familyPoints({ name: "mixed", dimensions: [size] }, unit.map((row) => [row[1]!]), random("family"));
    expect(points.map((p) => p["size"])).toEqual(alone.map((p) => p["size"]));
  });

  it("moves one at a time from a base level, and refuses a base value that is not a level", () => {
    const points = oneAtATimePoints(family, 3, { colour: "green", size: 4 }, random("one"));
    expect(points.slice(0, 3).map((p) => p["colour"])).toEqual(expect.arrayContaining(["red", "green", 3]));
    expect(points.slice(0, 3).every((p) => p["size"] === 4)).toBe(true);
    expect(points.slice(3).every((p) => p["colour"] === "green")).toBe(true);
    expect(() => oneAtATimePoints(family, 3, { colour: "blue" as "red", size: 4 }, random("one"))).toThrow(/colour.*blue/u);
  });

  it("refuses a list with no level", () => {
    expect(() => familyMap({ name: "none", dimensions: [{ name: "x", levels: [] }] }, random(1))).toThrow(/none\.x: the list of the levels is empty/u);
  });

  it("gives one space to a design and to a covering array", () => {
    const levels = familyLevels(family, 4, random("family"));
    expect(levels).toEqual({ colour: ["red", "green", 3], size: [2, 4, 6, 8] });
    const rows = coveringRows(levels, random("rows"));
    expect(tupleCoverage(rows, levels, 2)).toMatchObject({ tuples: 12, covered: 12 });
    // An integer dimension with fewer values than strata has each value one time.
    expect(familyLevels({ name: "few", dimensions: [{ name: "n", min: 1, max: 2, integer: true }] }, 10, random(1))).toEqual({ n: [1, 2] });
    expect(() => familyLevels(family, 0, random(1))).toThrow(RangeError);
  });
});

describe("the parts of a Saltelli design", () => {
  it("mixes one column of a matrix with values of each type, and keeps the two matrices", () => {
    const a = [["p", 1], ["q", 2]];
    const b = [["r", 3], ["s", 4]];
    expect(mixColumn(a, b, 0)).toEqual([["r", 1], ["s", 2]]);
    expect(mixColumn(a, b, 1)).toEqual([["p", 3], ["q", 4]]);
    expect(a).toEqual([["p", 1], ["q", 2]]);
    expect(() => mixColumn(a, b, 2)).toThrow(/no column 2/u);
    expect(() => mixColumn(a, b.slice(1), 0)).toThrow(/2 rows, and b has 1/u);
  });

  it("gives one row of outputs for each row of the design", () => {
    const design = saltelliDesign(5, 3, random("outputs"));
    const model = (x: readonly number[]): number => x[0]! + 10 * x[1]! + 100 * x[2]!;
    const rows = saltelliOutputs(design, model);
    expect(rows).toHaveLength(5);
    rows.forEach((row, k) => {
      expect(row).toEqual({ a: model(design.a[k]!), b: model(design.b[k]!), ab: [0, 1, 2].map((i) => model(design.ab[i]![k]!)) });
    });
  });
});
