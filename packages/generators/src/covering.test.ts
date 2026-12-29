import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { COVERING_LIMIT, MATRIX_FULL_LIMIT, breaksRule, coveringArray, coveringRows, coveringSubset, matrixRows, productRows, tupleCoverage } from "./covering.ts";
import { random } from "./random.ts";

/** The rows of named dimensions from the level indices of `coveringArray`. */
const named = (levels: readonly number[], rows: readonly number[][]): { dims: Record<string, number[]>; rows: Record<string, number>[] } => ({
  dims: Object.fromEntries(levels.map((size, d) => [`d${d}`, [...Array(size).keys()]])),
  rows: rows.map((row) => Object.fromEntries(row.map((v, d) => [`d${d}`, v]))),
});

const shapes = fc.record({
  levels: fc.array(fc.integer({ min: 1, max: 4 }), { minLength: 0, maxLength: 6 }),
  strength: fc.integer({ min: 1, max: 4 }),
  candidates: fc.integer({ min: 1, max: 6 }),
  seed: fc.integer({ min: 0, max: 2 ** 32 - 1 }),
});

describe("coveringArray", () => {
  it("covers each combination of each t dimensions, with levels in range, and the same seed gives the same rows", async () => {
    await fc.assert(
      fc.property(shapes, ({ levels, strength, candidates, seed }) => {
        const rows = coveringArray(levels, random(seed), { strength, candidates });
        expect(rows).toEqual(coveringArray(levels, random(seed), { strength, candidates }));
        for (const row of rows) {
          expect(row).toHaveLength(levels.length);
          row.forEach((v, d) => expect(v >= 0 && v < levels[d]!).toBe(true));
        }
        const { dims, rows: rowsByName } = named(levels, rows);
        expect(tupleCoverage(rowsByName, dims, strength).share).toBe(1);
        // A row holds one combination of each set of t dimensions, so the largest product of t levels is a lower bound.
        const t = Math.min(strength, levels.length);
        const largest = [...levels].sort((a, b) => b - a).slice(0, t).reduce((p, n) => p * n, 1);
        expect(rows.length).toBeGreaterThanOrEqual(largest);
      }),
      { numRuns: 150 },
    );
  });

  it("gives the full product when the strength is the count of dimensions or more", () => {
    const rows = coveringArray([2, 3, 2], random(4), { strength: 3 });
    expect(rows).toHaveLength(12);
    expect(new Set(rows.map((row) => row.join(""))).size).toBe(12);
    expect(coveringArray([3], random(1)).map((row) => row[0]).sort()).toEqual([0, 1, 2]);
    expect(coveringArray([], random(1))).toEqual([[]]);
  });

  it("closes the combinations with one candidate for each row, also when the greedy row misses each open combination", () => {
    for (let seed = 0; seed < 20; seed++) {
      const levels = [1, 2, 2, 3, 2];
      const { dims, rows } = named(levels, coveringArray(levels, random(seed), { strength: 4, candidates: 1 }));
      expect(tupleCoverage(rows, dims, 4).missing).toEqual([]);
    }
  });

  it("refuses a dimension with no level, bad options and too many combinations", () => {
    const r = random(1);
    expect(() => coveringArray([2, 0], r)).toThrow(RangeError);
    expect(() => coveringArray([2, 1.5], r)).toThrow(RangeError);
    expect(() => coveringArray([2, 2], r, { strength: 0 })).toThrow(RangeError);
    expect(() => coveringArray([2, 2], r, { strength: 1.5 })).toThrow(RangeError);
    expect(() => coveringArray([2, 2], r, { candidates: 0 })).toThrow(RangeError);
    expect(() => coveringArray([1000, 1000, 1000], r, { strength: 3 })).toThrow(/more than/);
    expect(COVERING_LIMIT).toBe(10_000_000);
  });
});

describe("coveringRows", () => {
  const dims = { size: ["s", "m", "l"], shape: ["rect", "circle", "polygon"], count: ["1", "10"], edges: ["none", "few", "many", "dense"] };

  it("keeps the rows of the pairwise copy in layout-contract, from the stream pairwise of the seed", () => {
    // The record comes from `pairwise(dims, 1)` of `packages/joint` in `layout-contract`.
    const record = ["l rect 10 few", "l polygon 1 many", "m circle 10 many", "s polygon 10 dense", "m rect 1 none", "s circle 1 few"];
    const more = ["l circle 1 dense", "l circle 10 none", "s rect 10 many", "m polygon 1 few", "s polygon 1 none", "m rect 10 dense"];
    const rows = coveringRows(dims, random(1).fork("pairwise"));
    expect(rows.map((row) => Object.values(row).join(" "))).toEqual([...record, ...more]);
    expect(Object.keys(rows[0]!)).toEqual(["size", "shape", "count", "edges"]);
  });

  it("gives the values of each dimension, with their type", () => {
    const rows = coveringRows({ on: [true, false], n: [1, 2, 3] }, random(2));
    expect(rows).toHaveLength(6);
    expect(tupleCoverage(rows, { on: [true, false], n: [1, 2, 3] }).share).toBe(1);
    expect(rows.every((row) => typeof row["on"] === "boolean" && typeof row["n"] === "number")).toBe(true);
  });
});

describe("productRows", () => {
  it("gives each combination once, with the last dimension changing first", () => {
    const rows = productRows({ on: [true, false], n: [1, 2, 3] });
    expect(rows).toEqual([
      { on: true, n: 1 },
      { on: true, n: 2 },
      { on: true, n: 3 },
      { on: false, n: 1 },
      { on: false, n: 2 },
      { on: false, n: 3 },
    ]);
    expect(tupleCoverage(rows, { on: [true, false], n: [1, 2, 3] }, 2).share).toBe(1);
  });

  it("gives one empty row for no dimensions, and no rows for a dimension with no level", () => {
    expect(productRows({})).toEqual([{}]);
    expect(productRows({ a: ["x"], b: [] })).toEqual([]);
  });

  it("refuses more than COVERING_LIMIT combinations", () => {
    const big = Array.from({ length: 1000 }, (_, i) => i);
    expect(() => productRows({ a: big, b: big, c: big })).toThrow(/more than/);
  });
});

describe("matrixRows", () => {
  it("gives the full product up to the limit, and a covering array above it", () => {
    const small = { a: ["x", "y"], b: [1, 2, 3] };
    expect(matrixRows(small, random(1))).toEqual(productRows(small));
    const wide = { a: [1, 2, 3, 4], b: [1, 2, 3, 4], c: [1, 2, 3, 4], d: [1, 2, 3, 4], e: [1, 2] };
    expect(MATRIX_FULL_LIMIT).toBe(256);
    // The product of wide has 512 combinations, more than the limit.
    const rows = matrixRows(wide, random(1));
    expect(rows).toEqual(coveringRows(wide, random(1)));
    expect(rows.length).toBeLessThan(512);
    expect(tupleCoverage(rows, wide).share).toBe(1);
    expect(matrixRows(small, random(1), { limit: 5 })).toEqual(coveringRows(small, random(1)));
  });

  it("refuses a limit that is not a whole number of 1 or more", () => {
    expect(() => matrixRows({ a: [1] }, random(1), { limit: 0 })).toThrow(RangeError);
    expect(() => matrixRows({ a: [1] }, random(1), { limit: 2.5 })).toThrow(RangeError);
  });
});

describe("tupleCoverage", () => {
  const dims = { a: ["x", "y"], b: [1, 2], c: ["p", "q"] };

  it("counts the pairs that the rows hold, and lists the others in the order of the dimensions", () => {
    const coverage = tupleCoverage([{ a: "x", b: 1, c: "p", extra: 9 }, { a: "y", b: "2", c: "q" }], dims);
    expect([coverage.tuples, coverage.covered, coverage.share]).toEqual([12, 6, 0.5]);
    expect(coverage.missing).toEqual(["a=x&b=2", "a=y&b=1", "a=x&c=q", "a=y&c=p", "b=1&c=q", "b=2&c=p"]);
  });

  it("counts the combinations of strength 3, and of all the dimensions when there are fewer", () => {
    expect(tupleCoverage([{ a: "x", b: 1, c: "p" }], dims, 3)).toEqual({ tuples: 8, covered: 1, share: 1 / 8, missing: expect.any(Array) });
    expect(tupleCoverage([{ a: "x" }], { a: ["x", "y"] }).missing).toEqual(["a=y"]);
    expect(tupleCoverage([], {})).toEqual({ tuples: 1, covered: 0, share: 0, missing: [""] });
    expect(tupleCoverage([{}], {}).share).toBe(1);
    expect(tupleCoverage([], { a: [], b: ["x"] })).toEqual({ tuples: 0, covered: 0, share: 1, missing: [] });
  });

  it("refuses a bad strength and too many combinations", () => {
    expect(() => tupleCoverage([], dims, 0)).toThrow(RangeError);
    const wide = { a: [...Array(4000).keys()], b: [...Array(4000).keys()] };
    expect(() => tupleCoverage([], wide)).toThrow(/more than/);
  });
});

describe("constrained spaces", () => {
  // Rules over the dimensions d0, d1, ...: each rule names one or two dimensions, with one or two levels each.
  const constrained = fc
    .record({
      levels: fc.array(fc.integer({ min: 1, max: 4 }), { minLength: 1, maxLength: 5 }),
      strength: fc.integer({ min: 1, max: 3 }),
      candidates: fc.integer({ min: 1, max: 6 }),
      seed: fc.integer({ min: 0, max: 2 ** 32 - 1 }),
      picks: fc.array(fc.array(fc.tuple(fc.nat(), fc.array(fc.nat(), { minLength: 1, maxLength: 2 })), { minLength: 1, maxLength: 2 }), { maxLength: 4 }),
    })
    .map(({ levels, picks, ...rest }) => ({
      ...rest,
      levels,
      forbid: picks.map((rule) => Object.fromEntries(rule.map(([d, vs]) => [`d${d % levels.length}`, vs.map((v) => v % levels[d % levels.length]!)]))),
    }));

  it("keeps each row permitted, covers each combination that an permitted row holds, and the same seed gives the same rows", async () => {
    await fc.assert(
      fc.property(constrained, ({ levels, strength, candidates, seed, forbid }) => {
        const { dims } = named(levels, []);
        const all = productRows(dims).filter((row) => !breaksRule(row, forbid));
        if (all.length === 0) {
          expect(() => coveringRows(dims, random(seed), { strength, candidates, forbid })).toThrow(/permit no row/);
          return;
        }
        const rows = coveringRows(dims, random(seed), { strength, candidates, forbid });
        expect(rows).toEqual(coveringRows(dims, random(seed), { strength, candidates, forbid }));
        expect(rows.some((row) => breaksRule(row, forbid))).toBe(false);
        const coverage = tupleCoverage(rows, dims, strength, { forbid });
        expect(coverage.missing).toEqual([]);
        // The feasible combinations are those of the permitted rows of the full product.
        const full = tupleCoverage(all, dims, strength, { forbid });
        expect([full.missing, full.tuples, full.infeasible]).toEqual([[], coverage.tuples, coverage.infeasible]);
        expect(rows.length).toBeLessThanOrEqual(all.length);
      }),
      { numRuns: 150 },
    );
  });

  it("counts only the feasible pairs, and a row that breaks a rule covers nothing", () => {
    const dims = { env: ["process", "container"], fault: ["loss", "crash"] };
    const forbid = [{ env: ["process"], fault: ["loss"] }];
    const coverage = tupleCoverage(
      [
        { env: "process", fault: "crash" },
        { env: "container", fault: "loss" },
        { env: "process", fault: "loss" },
      ],
      dims,
      2,
      { forbid },
    );
    expect(coverage).toEqual({ tuples: 3, covered: 2, share: 2 / 3, missing: ["env=container&fault=crash"], infeasible: 1, forbidden: 1 });
    expect(tupleCoverage([], dims).infeasible).toBeUndefined();
  });

  it("finds a combination that no rule names but that no permitted row holds", () => {
    // a=0 with c=0 is forbidden, and b=0 with c=1 is forbidden. Thus no permitted row has a=0 and b=0.
    const dims = { a: [0, 1], b: [0, 1], c: [0, 1] };
    const forbid = [
      { a: [0], c: [0] },
      { b: [0], c: [1] },
    ];
    const coverage = tupleCoverage([], dims, 2, { forbid });
    expect(coverage.infeasible).toBe(3);
    expect(coverage.missing).not.toContain("a=0&b=0");
    for (let seed = 0; seed < 20; seed++) {
      const rows = coveringRows(dims, random(seed), { forbid, candidates: 1 });
      expect(rows.some((row) => breaksRule(row, forbid))).toBe(false);
      expect(tupleCoverage(rows, dims, 2, { forbid }).missing).toEqual([]);
    }
  });

  it("keeps the permitted rows of a small full product in matrixRows", () => {
    const dims = { a: ["x", "y"], b: [1, 2, 3] };
    expect(matrixRows(dims, random(1), { forbid: [{ a: ["x"], b: [2, 3] }] })).toEqual([{ a: "x", b: 1 }, { a: "y", b: 1 }, { a: "y", b: 2 }, { a: "y", b: 3 }]);
    expect(() => matrixRows(dims, random(1), { forbid: [{ a: ["x", "y"] }] })).toThrow(/permit no row/);
  });

  it("refuses a rule with an unknown dimension or value, a rule that names nothing, and rules that permit no row", () => {
    const dims = { a: ["x", "y"], b: [1, 2] };
    const r = random(1);
    expect(() => tupleCoverage([], dims, 2, { forbid: [{ z: ["x"] }] })).toThrow(/does not have/);
    expect(() => coveringRows(dims, r, { forbid: [{ a: ["w"] }] })).toThrow(/not one of its levels/);
    expect(() => coveringRows(dims, r, { forbid: [{}] })).toThrow(/names no dimension/);
    expect(() => coveringRows(dims, r, { forbid: [{ a: [] }] })).toThrow(/with no level/);
    expect(() => coveringArray([2, 2], r, { forbid: [[[0, 1]]] })).toThrow(/permit no row/);
    expect(() => coveringArray([2, 2], r, { forbid: [[[2]]] })).toThrow(/has 2 levels/);
    expect(() => coveringArray([2], r, { forbid: [[undefined, [0]]] })).toThrow(/names dimension 1/);
  });

  it("tells if a row breaks a rule, only with a value for each dimension of the rule", () => {
    const forbid = [{ env: ["process"], fault: ["loss", "cut"] }];
    expect(breaksRule({ env: "process", fault: "cut" }, forbid)).toBe(true);
    expect(breaksRule({ env: "process" }, forbid)).toBe(false);
    expect(breaksRule({ env: "vm", fault: "cut" }, forbid)).toBe(false);
    expect(breaksRule({ env: "process", fault: "cut" }, [])).toBe(false);
  });
});

describe("coveringSubset", () => {
  /** Each combination of `t` values that the rows hold, as the keys of `tupleCoverage`. */
  const held = (rows: readonly Record<string, unknown>[], dims: Record<string, readonly unknown[]>, t: number): Set<string> => {
    const all = tupleCoverage([], dims, t).missing;
    const left = new Set(tupleCoverage(rows, dims, t).missing);
    return new Set(all.filter((key) => !left.has(key)));
  };

  it("picks rows that hold each combination that the permitted candidates hold, and never a forbidden candidate", async () => {
    const space = fc
      .record({ levels: fc.array(fc.integer({ min: 1, max: 4 }), { minLength: 1, maxLength: 4 }), strength: fc.integer({ min: 1, max: 3 }) })
      .chain(({ levels, strength }) => {
        const dims = Object.fromEntries(levels.map((size, d) => [`d${d}`, [...Array(size).keys()].map((v) => `v${v}`)]));
        const all = productRows(dims);
        return fc.record({
          dims: fc.constant(dims),
          strength: fc.constant(strength),
          candidates: fc.subarray(all, { minLength: 1 }),
          forbid: fc.option(fc.constantFrom(...all).map((row) => ({ d0: [row["d0"]] })), { nil: undefined }),
        });
      });
    await fc.assert(
      fc.property(space, ({ dims, strength, candidates, forbid }) => {
        const options = forbid === undefined ? {} : { forbid: [forbid] };
        const picked = coveringSubset(candidates, dims, strength, options);
        expect(new Set(picked).size).toBe(picked.length);
        const rows = picked.map((i) => candidates[i]!);
        for (const row of rows) expect(breaksRule(row, options.forbid ?? [])).toBe(false);
        const permitted = candidates.filter((row) => !breaksRule(row, options.forbid ?? []));
        expect(held(rows, dims, strength)).toEqual(held(permitted, dims, strength));
        expect(coveringSubset(candidates, dims, strength, options)).toEqual(picked);
      }),
      { numRuns: 200 },
    );
  });

  it("gives a small pairwise pick from a full product", () => {
    const dims = { a: [0, 1, 2], b: [0, 1, 2], c: [0, 1, 2], d: [0, 1, 2] };
    const picked = coveringSubset(productRows(dims), dims);
    // The best pairwise array of 4 dimensions of 3 values has 9 rows. The greedy pick stays near it, far from the 81 rows.
    expect(picked.length).toBeLessThanOrEqual(15);
    expect(tupleCoverage(picked.map((i) => productRows(dims)[i]!), dims).share).toBe(1);
  });

  it("takes the cheaper rows when a cost is given", () => {
    const dims = { env: ["process", "kind"], fault: ["delay", "cut"] };
    const candidates = [
      { env: "process", fault: "delay" },
      { env: "kind", fault: "cut" },
      { env: "process", fault: "cut" },
      { env: "kind", fault: "delay" },
    ];
    // Strength 1: each value once. With no cost, the first two rows hold the four values.
    expect(coveringSubset(candidates, dims, 1)).toEqual([0, 1]);
    // The first two rows cost 10 each, the other two cost 1 each: the pick costs 2, not 20.
    expect(coveringSubset(candidates, dims, 1, { cost: [10, 10, 1, 1] })).toEqual([2, 3]);
  });

  it("gives no row for no candidate, and throws for a bad candidate, cost or rule", () => {
    const dims = { a: ["x", "y"], b: ["x"] };
    expect(coveringSubset([], dims)).toEqual([]);
    expect(coveringSubset([{ a: "x", b: "x" }], dims, 2, { forbid: [{ a: ["x"] }] })).toEqual([]);
    expect(() => coveringSubset([{ a: "x" }], dims)).toThrow(/no value of "b"/);
    expect(() => coveringSubset([{ a: "z", b: "x" }], dims)).toThrow(/the value "z" of "a"/);
    expect(() => coveringSubset([{ a: "x", b: "x" }], dims, 2, { cost: [0] })).toThrow(RangeError);
    expect(() => coveringSubset([{ a: "x", b: "x" }], dims, 2, { cost: [] })).toThrow(/1 candidates/);
    expect(() => coveringSubset([{ a: "x", b: "x" }], dims, 2, { forbid: [{ c: ["x"] }] })).toThrow(/dimension "c"/);
    expect(() => coveringSubset([{ a: "x", b: "x" }], dims, 0)).toThrow(RangeError);
  });
});
