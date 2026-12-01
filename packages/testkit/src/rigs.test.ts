import { breaksRule, productRows, tupleCoverage } from "@mark1russell7/rigor-generators";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RIG_MAP_FORMAT, rigCoverage, rigMatrix, rigProblems, traitRules, type RigMap } from "./rigs.ts";

/** A small map: three environments, three faults, two loads. The fault loss needs a kernel, and crash needs a clock. */
const map: RigMap = {
  format: RIG_MAP_FORMAT,
  dimensions: { env: ["process", "container", "vm"], fault: ["delay", "loss", "crash"], load: ["idle", "peak"] },
  traits: {
    env: { container: { gives: ["kernel"] }, vm: { gives: ["kernel", "clock"] } },
    fault: { loss: { needs: ["kernel"] }, crash: { needs: ["clock"] } },
  },
  rigs: [
    { id: "proxy", state: "built", gated: true, cells: [{ env: ["process", "container"], fault: ["delay"], load: ["idle", "peak"] }] },
    { id: "lab", state: "built", gated: false, cells: [{ env: ["container"], fault: ["loss"], load: ["idle"] }] },
    { id: "vm-tier", state: "planned", gated: true, cells: [{ env: ["vm"], fault: ["crash"], load: ["peak"] }] },
  ],
};

describe("traitRules", () => {
  it("forbids a row exactly when no value of the row gives a trait that a value of the row needs", () => {
    const words = ["a", "b", "c"];
    const space = fc
      .record({
        levels: fc.array(fc.integer({ min: 1, max: 3 }), { minLength: 1, maxLength: 4 }),
        marks: fc.array(fc.tuple(fc.nat(), fc.nat(), fc.boolean(), fc.constantFrom(...words)), { maxLength: 10 }),
      })
      .map(({ levels, marks }) => {
        const dimensions = Object.fromEntries(levels.map((size, d) => [`d${d}`, [...Array(size).keys()].map((v) => `v${v}`)]));
        const traits: Record<string, Record<string, { gives: string[]; needs: string[] }>> = {};
        for (const [d, v, give, word] of marks) {
          const name = `d${d % levels.length}`;
          const value = `v${v % levels[d % levels.length]!}`;
          const own = ((traits[name] ??= {})[value] ??= { gives: [], needs: [] });
          (give ? own.gives : own.needs).push(word);
        }
        return { dimensions, traits };
      });
    fc.assert(
      fc.property(space, ({ dimensions, traits }) => {
        const rules = traitRules(dimensions, traits);
        for (const row of productRows(dimensions)) {
          const values = Object.entries(row).map(([name, value]) => traits[name]?.[value]);
          const given = new Set(values.flatMap((own) => own?.gives ?? []));
          const short = values.some((own) => (own?.needs ?? []).some((trait) => !given.has(trait)));
          expect(breaksRule(row, rules)).toBe(short);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("rigCoverage", () => {
  it("gives the state of each feasible pair, and leaves out the pairs that the traits forbid", () => {
    const coverage = rigCoverage(map);
    expect(coverage.problems).toEqual([]);
    // The pairs: env x fault 9, env x load 6, fault x load 6. loss and crash in process, and crash in container, cannot exist.
    expect([coverage.tuples, coverage.infeasible]).toEqual([18, 3]);
    expect(coverage.counts).toEqual({ gated: 8, ungated: 2, planned: 3, gap: 5 });
    const state = (key: string): string | undefined => coverage.cells.find((cell) => cell.key === key)?.state;
    expect(state("env=process&fault=delay")).toBe("gated");
    expect(state("env=container&fault=loss")).toBe("ungated");
    expect(state("env=vm&fault=crash")).toBe("planned");
    expect(state("env=vm&fault=delay")).toBe("gap");
    expect(state("env=process&fault=loss")).toBeUndefined();
    expect(coverage.gaps.map((cell) => cell.key)).toEqual(["env=vm&fault=delay", "env=vm&fault=loss", "env=vm&load=idle", "fault=loss&load=peak", "fault=crash&load=idle"]);
    expect(coverage.cells.find((cell) => cell.key === "fault=delay&load=idle")?.rigs).toEqual(["proxy"]);
    expect(coverage.single).toContain("env=process&fault=delay");
  });

  it("agrees with tupleCoverage of the rows of the built rigs with a gate", () => {
    const coverage = rigCoverage(map, { strength: 3 });
    const gatedRows = map.rigs.filter((rig) => rig.state === "built" && rig.gated).flatMap((rig) => rig.cells.flatMap((cells) => productRows(cells)));
    const direct = tupleCoverage(gatedRows, map.dimensions, 3, { forbid: traitRules(map.dimensions, map.traits!) });
    expect(coverage.cells.filter((cell) => cell.state !== "gated").map((cell) => cell.key)).toEqual(direct.missing);
    expect(coverage.tuples).toBe(direct.tuples);
  });

  it("gives the problems of a map, and a cell that cannot exist holds nothing", () => {
    const bad: RigMap = {
      ...map,
      rigs: [
        ...map.rigs,
        { id: "proxy", state: "built", gated: true, cells: [] },
        { id: "half", state: "built", gated: true, cells: [{ env: ["process"], fault: ["delay"] }] },
        { id: "typo", state: "built", gated: true, cells: [{ env: ["proces"], fault: ["delay"], load: ["idle"] }] },
        { id: "impossible", state: "built", gated: true, cells: [{ env: ["process"], fault: ["loss"], load: ["idle"] }] },
      ],
    };
    const problems = rigProblems(bad);
    expect(problems).toEqual([
      'Two rigs have the id "proxy".',
      'Cell set 0 of the rig "half" does not name "load".',
      'Cell set 0 of the rig "typo" names the value "proces" of "env", which the space does not have.',
      'Cell set 0 of the rig "impossible" has 1 cells that cannot exist, for example env=process&fault=loss&load=idle.',
    ]);
    const coverage = rigCoverage(bad);
    expect(coverage.problems).toEqual(problems);
    expect(coverage.counts).toEqual(rigCoverage(map).counts);
  });

  it("gives no combination for a map with a wrong format, space or traits", () => {
    const wrong = rigCoverage({ ...map, format: "x" as typeof RIG_MAP_FORMAT, traits: { env: { cloud: { gives: ["kernel"] } } } });
    expect(wrong.problems).toEqual(['The format is "x", not "rigor-rigs/1".', 'The traits name the value "cloud" of "env", which the space does not have.']);
    expect(wrong.cells).toEqual([]);
    expect(rigProblems({ ...map, dimensions: { ...map.dimensions, "a=b": ["x&y"], none: [] } }).slice(0, 3)).toEqual([
      'The dimension "a=b" has "&" or "=" in its name.',
      'The value "x&y" of "a=b" has "&" or "=".',
      'The dimension "none" has no value.',
    ]);
    expect(() => rigCoverage(map, { strength: 0 })).toThrow(RangeError);
  });
});

describe("rigMatrix", () => {
  it("gives the state of each pair of two dimensions, with infeasible pairs", () => {
    const matrix = rigMatrix(map, "fault", "env");
    expect(matrix.map((row) => row.map((square) => square.state))).toEqual([
      ["gated", "gated", "gap"],
      ["infeasible", "ungated", "gap"],
      ["infeasible", "infeasible", "planned"],
    ]);
    expect(matrix[2]![2]!.rigs).toEqual(["vm-tier"]);
    expect(() => rigMatrix(map, "env", "env")).toThrow(RangeError);
  });
});
