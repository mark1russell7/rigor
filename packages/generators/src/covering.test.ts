import { spawnSync } from "node:child_process";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { COVERING_LIMIT, MATRIX_FULL_LIMIT, breaksRule, combinations, coveringArray, coveringRows, coveringSubset, matrixRows, productRows, tupleCoverage } from "./covering.ts";
import { canonicalHash } from "./hash.ts";
import { random, seedOf } from "./random.ts";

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
      { seed: seedOf("covering array laws"), numRuns: 150 },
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

  it("keeps each row permitted, covers each combination that a permitted row holds, and the same seed gives the same rows", async () => {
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
      { seed: seedOf("covering array rules"), numRuns: 150 },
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
      { seed: seedOf("covering subset laws"), numRuns: 200 },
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

describe("levels with the same text", () => {
  const cfg = [{ retries: 0 }, { retries: 3 }, { retries: 9 }] as const;
  const dims = { cfg, mode: ["a", "b", "c"] };
  const forbid = [{ cfg: [cfg[1]], mode: ["a"] }];
  /** The indices of a row: the place of its level in each dimension. */
  const at = (row: { cfg: unknown; mode: unknown }): string => `${cfg.indexOf(row.cfg as (typeof cfg)[number])}${String(row.mode)}`;

  it("forbids only the level that the rule names, not each level with its text", () => {
    const permitted = ["0a", "0b", "0c", "1b", "1c", "2a", "2b", "2c"];
    expect(coveringRows(dims, random(1), { forbid }).map(at).sort()).toEqual(permitted);
    expect(matrixRows(dims, random(1), { forbid }).map(at).sort()).toEqual(permitted);
    expect(breaksRule({ cfg: cfg[0], mode: "a" }, forbid)).toBe(false);
    expect(breaksRule({ cfg: cfg[1], mode: "a" }, forbid)).toBe(true);
    const all = productRows(dims);
    expect(coveringSubset(all, dims, 2, { forbid }).map((i) => at(all[i]!)).sort()).toEqual(permitted);
  });

  it("covers a combination only with a row that has its level, and names each missing combination apart", () => {
    const rows = ["a", "b", "c"].map((mode) => ({ cfg: cfg[0], mode }));
    const coverage = tupleCoverage(rows, dims);
    expect([coverage.tuples, coverage.covered]).toEqual([9, 3]);
    expect(coverage.missing).toContain("cfg=[object Object]#1&mode=a");
    expect(new Set(coverage.missing).size).toBe(6);
    // The picked rows hold each level of the candidates.
    expect(coveringSubset(productRows(dims), dims, 1)).toHaveLength(3);
  });

  it("keeps 1 and '1', null and 'null', and two functions apart", () => {
    for (const levels of [[1, "1"], [null, "null"], [(x: number) => x, (x: number) => x], [Object.create(null) as object, Object.create(null) as object]]) {
      expect(tupleCoverage([{ x: levels[0] }], { x: levels }, 1)).toMatchObject({ tuples: 2, covered: 1 });
      expect(coveringRows({ x: levels, y: [0] }, random(3), { forbid: [{ x: [levels[1]] }] }).map((row) => row["x"] === levels[0])).toEqual([true]);
      expect(breaksRule({ x: levels[0] }, [{ x: [levels[1]] }], { x: levels })).toBe(false);
      expect(breaksRule({ x: levels[1] }, [{ x: [levels[1]] }], { x: levels })).toBe(true);
    }
  });

  it("still finds a level by its text when one level has this text, and refuses a text of two levels", () => {
    expect(tupleCoverage([{ n: "2" }], { n: [1, 2] }, 1).missing).toEqual(["n=1"]);
    expect(coveringRows({ n: [1, 2] }, random(1), { forbid: [{ n: ["2"] }] })).toEqual([{ n: 1 }]);
    expect(breaksRule({ n: 2 }, [{ n: ["2"] }])).toBe(true);
    const twice = { n: [1n, "1", 2] };
    expect(() => tupleCoverage([{ n: 1 }], twice, 1)).toThrow(/the text of 2 levels/);
    expect(() => coveringRows(twice, random(1), { forbid: [{ n: [1] }] })).toThrow(/the text of 2 levels/);
    expect(() => coveringSubset([{ n: 1 }], twice, 1)).toThrow(/the text of 2 levels/);
    // A copy of an object is not the level: the function compares objects by identity.
    expect(tupleCoverage([{ cfg: { retries: 0 } }], { cfg }, 1).covered).toBe(0);
  });

  it("reads one level that a dimension lists two times as one level", () => {
    const double = { x: ["p", "p", "q"] };
    expect(tupleCoverage([{ x: "p" }], double, 1).missing).toEqual(["x=q"]);
    expect(coveringRows(double, random(1), { strength: 1, forbid: [{ x: ["p"] }] })).toEqual([{ x: "q" }]);
  });

  it("gives each combination its own key, also when a value holds the marks of the key", () => {
    const marks = { a: ["x&b=1", "x"], b: ["2", "1&b=2"] };
    const coverage = tupleCoverage([{ a: "x&b=1", b: "2" }], marks);
    expect([coverage.tuples, coverage.covered]).toEqual([4, 1]);
    expect(coverage.missing).toEqual(['a="x&b=1"&b="1&b=2"', "a=x&b=2", 'a=x&b="1&b=2"']);
    expect(tupleCoverage([], { "a=b": ["c"], a: ["b=c"] }, 1).missing).toEqual(['"a=b"=c', "a=b=c"]);
    // A level with the text that the second level of the text x gets, has a mark too.
    expect(new Set(tupleCoverage([], { a: [["x"], "x", "x#1", "x#0"] }, 1).missing).size).toBe(4);
  });

  it("covers no combination of a dimension that a row does not name", () => {
    const coverage = tupleCoverage([{ b: 1 }], { a: [undefined, "x"], b: [1, 2] }, 1);
    expect(coverage.missing).toEqual(["a=undefined", "a=x", "b=2"]);
    expect(tupleCoverage([{ a: undefined, b: 1 }], { a: [undefined, "x"], b: [1, 2] }).covered).toBe(1);
  });
});

describe("the work of a search", () => {
  it("keeps the rows, the coverage and the picks from before the search by level", () => {
    // The hash comes from the functions of version 0.2.14, for 200 spaces of text levels with 0 to 3 rules.
    const g = random(77);
    const out: unknown[] = [];
    for (let i = 0; i < 200; i++) {
      const dims = Object.fromEntries(Array.from({ length: g.int(1, 5) }, (_, d) => [`d${d}`, Array.from({ length: g.int(1, 4) }, (_, v) => `v${v}`)]));
      const rule = (): Record<string, string[]> => Object.fromEntries([0, 1].map(() => g.pick(Object.entries(dims))).map(([name, levels]) => [name, [g.pick(levels)]]));
      const forbid = Array.from({ length: g.int(0, 3) }, rule);
      const strength = g.int(1, 3);
      if (productRows(dims).every((row) => breaksRule(row, forbid))) continue;
      const some = productRows(dims).filter(() => g.next() < 0.5);
      out.push(coveringRows(dims, random(i), { strength, forbid, candidates: 5 }), tupleCoverage(some, dims, strength, { forbid }), coveringSubset(some, dims, strength, { forbid }));
    }
    expect(canonicalHash(out)).toBe("7a4d57996441528561b32d06b638e14402f6f082cea81ad673bff7bc41febff7");
  });

  it("does not search the dimensions that no rule names", () => {
    // Before, each free dimension between b and c made the search 4 times longer: 48 seconds with 12 of them.
    let reads = 0;
    const free = 40;
    const levels = [2, 2, ...Array<number>(free).fill(4), 2];
    const rule = (d: number, v: number): (number[] | undefined)[] => {
      const out: (number[] | undefined)[] = levels.map(() => undefined);
      out[d] = [0];
      out[free + 2] = [v];
      return out;
    };
    const counted = new Proxy(levels, { get: (target, key, self) => (reads++, Reflect.get(target, key, self) as unknown) });
    const rows = coveringArray(counted, random(1), { forbid: [rule(0, 0), rule(1, 1)], candidates: 1 });
    expect(rows.some((row) => row[0] === 0 && row[1] === 0)).toBe(false);
    expect(reads).toBeLessThan(3_000_000);
  });

  it("agrees with a full search for spaces with many tight rules", async () => {
    const space = fc.array(fc.integer({ min: 2, max: 3 }), { minLength: 4, maxLength: 5 }).chain((levels) =>
      fc.record({
        levels: fc.constant(levels),
        rules: fc.array(fc.tuple(...levels.map((n) => fc.option(fc.subarray([...Array(n).keys()], { minLength: 1 }), { nil: undefined, freq: 2 }))).filter((rule) => rule.some((list) => list !== undefined)), { minLength: 3, maxLength: 10 }),
      }),
    );
    await fc.assert(
      fc.property(space, ({ levels, rules }) => {
        const { dims } = named(levels, []);
        const forbid = rules.map((rule) => Object.fromEntries(rule.flatMap((list, d) => (list === undefined ? [] : [[`d${d}`, list]]))));
        const all = productRows(dims).filter((row) => !breaksRule(row, forbid));
        const coverage = tupleCoverage(all, dims, 2, { forbid });
        expect(coverage.missing).toEqual([]);
        // The search of the rules agrees with the full list of the permitted rows on each pair that a row can hold.
        const pairs = new Set(all.flatMap((row) => levels.flatMap((_, i) => levels.slice(0, i).map((_, j) => `${j}=${row[`d${j}`]}&${i}=${row[`d${i}`]}`))));
        expect(coverage.tuples).toBe(pairs.size);
        if (all.length === 0) expect(() => coveringArray(levels, random(1), { forbid: rules, candidates: 2 })).toThrow(/permit no row/);
        else expect(tupleCoverage(coveringRows(dims, random(1), { forbid, candidates: 2 }), dims, 2, { forbid }).missing).toEqual([]);
      }),
      { seed: seedOf("covering tight rules"), numRuns: 200 },
    );
  });

  it("refuses a space above the limit before it lists the sets of dimensions", () => {
    // 60 dimensions with the strength 30 have 1.2e17 sets, so a list of them ends the process.
    const levels = Array<number>(60).fill(2);
    const { dims } = named(levels, []);
    expect(() => coveringArray(levels, random(1), { strength: 30 })).toThrow(/more than 10000000/);
    expect(() => tupleCoverage([], dims, 30)).toThrow(/more than 10000000/);
    expect(() => coveringSubset([Object.fromEntries(levels.map((_, d) => [`d${d}`, 0]))], dims, 30)).toThrow(/more than 10000000/);
    expect(coveringSubset([], dims, 30)).toEqual([]);
    // The message keeps the exact count: 3 pairs of dimensions with 4000 levels each.
    expect(() => coveringArray([4000, 4000, 4000], random(1))).toThrow("coveringArray: 48000000 combinations of values, more than 10000000.");
  });

  it("gives no rows at once for a product with an empty dimension, in each place", () => {
    const wide = Object.fromEntries(Array.from({ length: 400 }, (_, d) => [`d${d}`, [...Array(100).keys()]]));
    expect(productRows({ ...wide, none: [] })).toEqual([]);
    expect(matrixRows({ ...wide, none: [] }, random(1))).toEqual([]);
    expect(tupleCoverage([], { ...wide, none: [] }, 401)).toEqual({ tuples: 0, covered: 0, share: 1, missing: [] });
  });

  it("counts a value that a list has two times as one level", () => {
    expect(tupleCoverage([{ x: "q" }], { x: ["p", "p", "q"] }, 1)).toEqual({ tuples: 2, covered: 1, share: 0.5, missing: ["x=p"] });
    expect(tupleCoverage([], { x: ["p", "p", "q"], y: [1, 1] })).toMatchObject({ tuples: 2, missing: ["x=p&y=1", "x=q&y=1"] });
  });

  it("picks from a row with 3,838,380 combinations in a heap of 100 MB", () => {
    // One text for each combination needs more than this heap, thus the process then ends with a fault.
    const code = `import { coveringSubset } from ${JSON.stringify(new URL("./covering.ts", import.meta.url).href)};
      const names = Array.from({ length: 40 }, (_, d) => "d" + d);
      const of = (value) => Object.fromEntries(names.map((name) => [name, value]));
      console.log(JSON.stringify(coveringSubset([of(0)], of([0, 1]), 6)));`;
    const child = spawnSync(process.execPath, ["--max-old-space-size=100", "--input-type=module", "-e", code], { encoding: "utf8" });
    expect(child.stdout, child.stderr.slice(-500)).toBe("[0]\n");
  });

  it("picks one of two equal rows", () => {
    const dims = Object.fromEntries(Array.from({ length: 24 }, (_, d) => [`d${d}`, [0, 1]]));
    const row = (v: number): Record<string, number> => Object.fromEntries(Object.keys(dims).map((name) => [name, v]));
    expect(coveringSubset([row(0), row(0), row(1)], dims, 5)).toEqual([0, 2]);
  });
});

describe("the names and the options of the covering functions", () => {
  const space = { colour: ["red", "blue"], size: [1, 2, 3], shape: ["round", "flat"] };

  it("names the called function and the dimension in each error", () => {
    expect(() => coveringRows({ ...space, "no levels": [] }, random(1))).toThrow('coveringRows: the dimension "no levels" has 0 levels, not a whole number of 1 or more.');
    expect(() => coveringRows(space, random(1), { strength: 0 })).toThrow("coveringRows: the strength is a whole number of 1 or more, not 0.");
    expect(() => coveringRows(space, random(1), { candidates: 1.5 })).toThrow("coveringRows: candidates is a whole number of 1 or more, not 1.5.");
    expect(() => coveringRows(space, random(1), { forbid: [{ size: [] }] })).toThrow('coveringRows: rule 0 names the dimension "size" with no level, thus it forbids nothing.');
    expect(() => coveringRows({ x: [...Array(4000).keys()], y: [...Array(4000).keys()] }, random(1))).toThrow("coveringRows: 16000000 combinations of values, more than 10000000.");
    // An array of levels has no names, thus its errors give the number of the dimension.
    expect(() => coveringArray([2, 0], random(1))).toThrow("coveringArray: dimension 1 has 0 levels, not a whole number of 1 or more.");
  });

  it("does not read a name of each object as a field of a row", () => {
    const names = { toString: ["a", "b"], constructor: ["c", "d"] };
    const inherited = Object.prototype.toString as unknown;
    expect(breaksRule({}, [{ toString: [inherited] }])).toBe(false);
    expect(breaksRule({ toString: "a" }, [{ toString: ["a"] }])).toBe(true);
    expect(tupleCoverage([{}], { toString: [inherited] }, { strength: 1 }).covered).toBe(0);
    expect(() => coveringSubset([{ toString: "a" }], names)).toThrow('coveringSubset: candidate 0 has no value of "constructor".');
    expect(tupleCoverage(coveringRows(names, random(1)), names).missing).toEqual([]);
  });

  it("refuses a bad strength and a bad count of candidates in matrixRows for a small product too", () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => matrixRows(space, random(1), { strength: bad })).toThrow(`matrixRows: the strength is a whole number of 1 or more, not ${bad}.`);
      expect(() => matrixRows(space, random(1), { candidates: bad })).toThrow(`matrixRows: candidates is a whole number of 1 or more, not ${bad}.`);
    }
    expect(matrixRows(space, random(1), { strength: 3, candidates: 1 })).toHaveLength(12);
  });

  it("takes the strength in the options, with the result of the number before the options", () => {
    const rows = productRows(space).filter((_, i) => i % 3 !== 1);
    const forbid = [{ colour: ["red"], size: [2] }];
    for (const strength of [1, 2, 3]) {
      expect(tupleCoverage(rows, space, { strength, forbid })).toEqual(tupleCoverage(rows, space, strength, { forbid }));
      expect(coveringSubset(rows, space, { strength, forbid })).toEqual(coveringSubset(rows, space, strength, { forbid }));
    }
    expect(tupleCoverage(rows, space, { strength: 1 }).tuples).toBe(7);
    expect(tupleCoverage(rows, space, undefined, { forbid })).toEqual(tupleCoverage(rows, space, { forbid }));
    expect(() => tupleCoverage(rows, space, { strength: 0 })).toThrow("tupleCoverage: the strength is a whole number of 1 or more, not 0.");
  });

  it("gives the sets of t of k numbers in the lexical order", () => {
    expect(combinations(4, 2)).toEqual([[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]);
    expect(combinations(3, 0)).toEqual([[]]);
    expect(combinations(2, 3)).toEqual([]);
    expect(combinations(10, 4)).toHaveLength(210);
    expect(() => combinations(-1, 2)).toThrow("combinations: k is a whole number of 0 or more, not -1.");
    expect(() => combinations(3, 1.5)).toThrow("combinations: t is a whole number of 0 or more, not 1.5.");
  });

  it("refuses a subset above the size limit before it reads the combinations", () => {
    // 2000 candidates with 4,950 pairs of 100 dimensions hold 9,900,000 combinations, and 2100 candidates hold more than the limit.
    const dims = Object.fromEntries(Array.from({ length: 100 }, (_, d) => [`d${d}`, [0, 1]]));
    let reads = 0;
    const row = new Proxy(Object.fromEntries(Object.keys(dims).map((name) => [name, 0])), { get: (target, key) => (reads++, Reflect.get(target, key) as unknown) });
    expect(() => coveringSubset(Array<typeof row>(2100).fill(row), dims)).toThrow("coveringSubset: the candidates hold more than 10000000 combinations.");
    // It reads each value of each candidate a small number of times, and no value for each combination.
    expect(reads).toBeLessThan(2100 * 100 * 4);
  });
});
