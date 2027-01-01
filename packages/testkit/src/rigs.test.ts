import { breaksRule, productRows, tupleCoverage } from "@mark1russell7/rigor-generators/covering";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RIG_BASELINE_FORMAT, RIG_MAP_FORMAT, RIG_RECORDS_FORMAT, checkRigBaseline, checkRigSource, compareCoverage, joinRigs, readRigSources, rigCoverage, rigMatrix, rigPlan, rigBaseline, rigProblems, sharedWordProblems, traitRules, type Rig, type RigMap } from "./rigs.ts";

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
  it("forbids a row exactly when no value of the row gives a trait that a value of the row needs", async () => {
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
    await fc.assert(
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

  it("names the traits that an infeasible pair does not get, for each order of the two dimensions", () => {
    expect(rigMatrix(map, "fault", "env").map((row) => row.map((square) => square.missing))).toEqual([
      [[], [], []],
      [["kernel"], [], []],
      [["clock"], ["clock"], []],
    ]);
    expect(rigMatrix(map, "env", "fault")[0]!.map((square) => square.missing)).toEqual([[], ["kernel"], ["clock"]]);
  });

  it("names no trait when a value of a third dimension gives it, and none for a pair that a rule forbids", () => {
    // The load peak gives the clock, so crash can occur in each environment.
    const third: RigMap = { ...map, traits: { ...map.traits, load: { peak: { gives: ["clock"] } } }, forbid: [{ env: ["vm"], fault: ["delay"] }] };
    const matrix = rigMatrix(third, "fault", "env");
    expect(matrix.map((row) => row.map((square) => square.state === "infeasible"))).toEqual([
      [false, false, true],
      [true, false, false],
      [false, false, false],
    ]);
    expect(matrix.map((row) => row.map((square) => square.missing))).toEqual([
      [[], [], []],
      [["kernel"], [], []],
      [[], [], []],
    ]);
  });

  it("names a trait exactly when a pair is infeasible, for each map of two dimensions with traits only", async () => {
    const words = ["a", "b", "c"];
    const own = fc.record({ gives: fc.subarray(words), needs: fc.subarray(words) });
    await fc.assert(
      fc.property(fc.array(own, { minLength: 1, maxLength: 4 }), fc.array(own, { minLength: 1, maxLength: 4 }), (rows, columns) => {
        const levels = (all: readonly unknown[]): string[] => all.map((_, at) => `v${at}`);
        const traits = (all: readonly { gives: string[]; needs: string[] }[]): Record<string, { gives: string[]; needs: string[] }> => Object.fromEntries(all.map((each, at) => [`v${at}`, each]));
        const space: RigMap = { format: RIG_MAP_FORMAT, dimensions: { x: levels(rows), y: levels(columns) }, traits: { x: traits(rows), y: traits(columns) }, rigs: [] };
        rigMatrix(space, "x", "y").forEach((squares, x) => {
          squares.forEach((square, y) => {
            const given = [...rows[x]!.gives, ...columns[y]!.gives];
            const short = [...rows[x]!.needs, ...columns[y]!.needs].filter((trait) => !given.includes(trait));
            expect(square.missing.toSorted()).toEqual([...new Set(short)].toSorted());
            expect(square.state === "infeasible").toBe(square.missing.length > 0);
          });
        });
      }),
      { numRuns: 200, seed: 1222 },
    );
  });
});

describe("sharedWordProblems", () => {
  /** A second map with its own dimension `class`, and the words of `env` of the main map. */
  const second: RigMap = { format: RIG_MAP_FORMAT, dimensions: { class: ["C001", "C002"], env: ["process", "vm"] }, rigs: [] };

  it("gives no problem when each word of the dimension is a word of the other map", () => {
    expect(sharedWordProblems(second, map, "env")).toEqual([]);
    expect(sharedWordProblems(second, map, "load")).toEqual([]);
  });

  it("gives a problem for each word that the other map does not have, in the order of the map", () => {
    const odd: RigMap = { ...second, dimensions: { ...second.dimensions, env: ["cloud", "process", "phone"] } };
    expect(sharedWordProblems(odd, map, "env")).toEqual([
      'The value "cloud" of "env" is not a value of "env" in the other map.',
      'The value "phone" of "env" is not a value of "env" in the other map.',
    ]);
    expect(sharedWordProblems(second, map, "class")).toHaveLength(2);
  });
});

describe("rigPlan", () => {
  const held = (plan: ReturnType<typeof rigPlan>): number => tupleCoverage(plan.runs.map((run) => run.cell), map.dimensions, plan.strength).covered;

  it("gives few runs that hold each pair that the built rigs hold, each run on the first rig that holds its cell", () => {
    const plan = rigPlan(map);
    expect([plan.from, plan.strength, plan.cells, plan.tuples, plan.problems]).toEqual(["built", 2, 5, 10, []]);
    expect(plan.runs.map((run) => `${run.rig}:${run.key}`)).toEqual([
      "proxy:env=process&fault=delay&load=idle",
      "proxy:env=container&fault=delay&load=peak",
      "lab:env=container&fault=loss&load=idle",
      "proxy:env=process&fault=delay&load=peak",
    ]);
    expect(held(plan)).toBe(plan.tuples);
  });

  it("holds the gated, built or all pairs of rigCoverage, by its rigs", () => {
    const coverage = rigCoverage(map);
    const { gated, ungated, planned } = coverage.counts;
    const plans = { gated: rigPlan(map, { from: "gated" }), built: rigPlan(map, { from: "built" }), all: rigPlan(map, { from: "all" }) };
    expect([plans.gated.tuples, plans.built.tuples, plans.all.tuples]).toEqual([gated, gated + ungated, gated + ungated + planned]);
    for (const plan of Object.values(plans)) expect(held(plan)).toBe(plan.tuples);
    expect(plans.gated.runs.every((run) => run.rig === "proxy")).toBe(true);
    expect(plans.all.runs.map((run) => run.rig)).toContain("vm-tier");
  });

  it("takes the cheaper cells when a cost is given, and gives the same plan for the same map", () => {
    const cost = (cell: Readonly<Record<string, string>>): number => (cell["load"] === "peak" ? 10 : 1);
    const plan = rigPlan(map, { strength: 1, cost });
    // Strength 1: each value once. peak costs 10, so only one run has peak.
    expect(plan.runs.filter((run) => run.cell["load"] === "peak")).toHaveLength(1);
    expect(rigPlan(map, { strength: 1, cost })).toEqual(plan);
  });

  it("gives no run for a map with a broken space, and throws for a bad strength or cost", () => {
    const broken = { ...map, dimensions: { ...map.dimensions, load: [] } };
    expect(rigPlan(broken).runs).toEqual([]);
    expect(rigPlan(broken).problems.length).toBeGreaterThan(0);
    expect(() => rigPlan(map, { strength: 0 })).toThrow(RangeError);
    expect(() => rigPlan(map, { cost: () => Number.NaN })).toThrow(/cost of the cell/);
  });
});

describe("joinRigs", () => {
  const lab: Rig = { id: "lab", state: "built", gated: false, cells: [{ env: ["container"], fault: ["loss"], load: ["idle"] }] };
  const home: RigMap = { ...map, rigs: map.rigs.filter((rig) => rig.id !== "lab"), sources: [{ repo: "acme/lab", path: "rigs.json" }] };
  const file = (rigs: unknown[]): string => JSON.stringify({ format: RIG_RECORDS_FORMAT, rigs });

  it("adds the rigs of each source with the repository of the source, and gives the coverage of the full map", async () => {
    const reads = await readRigSources(home, async (source) => (source.repo === "acme/lab" ? file([lab]) : ""));
    const joined = joinRigs(home, reads);
    expect(joined.problems).toEqual([]);
    expect(joined.map.rigs.map((rig) => `${rig.id}:${rig.repo ?? ""}`)).toEqual(["proxy:", "vm-tier:", "lab:acme/lab"]);
    expect(rigCoverage(joined.map).counts).toEqual(rigCoverage(map).counts);
  });

  it("tells each source that gives no good records, and leaves out its rigs", async () => {
    const failed = await readRigSources(home, () => Promise.reject(new Error("404 Not Found")));
    expect(joinRigs(home, failed).problems).toEqual(["The source acme/lab/rigs.json gave no records: 404 Not Found."]);
    const cases: [string, RegExp][] = [
      ["{", /is not JSON/],
      [JSON.stringify({ format: "other", rigs: [] }), /is not a file of the format/],
      [file([{ id: "x", state: "done", gated: true, cells: [] }]), /Rig 0 of the source acme\/lab\/rigs.json has the state "done"/],
      [file([{ ...lab, repo: "acme/other" }]), /names the repository acme\/other/],
    ];
    for (const [text, problem] of cases) {
      const joined = joinRigs(home, [{ source: home.sources![0]!, text }]);
      expect(joined.problems).toEqual([expect.stringMatching(problem)]);
      expect(joined.map.rigs.map((rig) => rig.id)).toEqual(["proxy", "vm-tier"]);
    }
  });

  it("keeps one home for each rig, and one read for each source", () => {
    const twice = { ...home, rigs: [...home.rigs, { ...lab, repo: "acme/lab" }] };
    expect(joinRigs(twice, [{ source: home.sources![0]!, text: file([]) }]).problems).toEqual([expect.stringMatching(/The map has the rig "lab" of acme\/lab/)]);
    expect(joinRigs(home, []).problems).toEqual(["The source acme/lab/rigs.json has no read."]);
    const stray = { source: { repo: "acme/x", path: "rigs.json" }, text: file([]) };
    expect(joinRigs(home, [{ source: home.sources![0]!, text: file([]) }, stray]).problems).toEqual(["The read of acme/x/rigs.json is not a source of the map."]);
  });
});

describe("compareCoverage", () => {
  const base = rigBaseline(rigCoverage(map));
  const withRigs = (rigs: readonly Rig[], dimensions: RigMap["dimensions"] = map.dimensions): RigMap => ({ ...map, dimensions, rigs: [...rigs] });

  it("makes a baseline with each combination in code point order, and the same coverage holds it with no change", () => {
    const coverage = rigCoverage(map);
    expect(base).toMatchObject({ format: RIG_BASELINE_FORMAT, strength: 2 });
    expect(Object.keys(base.cells)).toEqual(coverage.cells.map((cell) => cell.key).sort());
    expect(Object.keys(base.cells)).toHaveLength(coverage.tuples);
    expect(checkRigBaseline(JSON.parse(JSON.stringify(base)))).toEqual([]);
    expect(compareCoverage(base, coverage)).toEqual({ worse: [], better: [], added: [], removed: [], problems: [], holds: true });
  });

  it("fails on a lost gate, and passes on a gain", () => {
    const lost = compareCoverage(base, rigCoverage(withRigs(map.rigs.filter((rig) => rig.id !== "proxy"))));
    expect(lost.holds).toBe(false);
    expect(lost.worse).toContainEqual({ key: "env=process&fault=delay", from: "gated", to: "gap" });
    expect(lost.worse.every((change) => change.from === "gated")).toBe(true);
    const gain = compareCoverage(base, rigCoverage(withRigs([...map.rigs, { id: "gate-lab", state: "built", gated: true, cells: [{ env: ["container"], fault: ["loss"], load: ["idle"] }] }])));
    expect(gain.holds).toBe(true);
    expect(gain.better).toContainEqual({ key: "env=container&fault=loss", from: "ungated", to: "gated" });
    expect(gain.worse).toEqual([]);
  });

  it("fails on a new gap from a new value, and on a lost cell from a removed value", () => {
    const wider = compareCoverage(base, rigCoverage(withRigs(map.rigs, { ...map.dimensions, load: ["idle", "peak", "burst"] })));
    expect(wider.holds).toBe(false);
    expect(wider.added.length).toBeGreaterThan(0);
    expect(wider.added.every((change) => change.key.includes("load=burst") && change.to === "gap")).toBe(true);
    const idle = map.rigs.filter((rig) => rig.id !== "vm-tier").map((rig) => ({ ...rig, cells: rig.cells.map((cell) => ({ ...cell, load: ["idle"] })) }));
    const narrow = compareCoverage(base, rigCoverage(withRigs(idle, { ...map.dimensions, load: ["idle"] })));
    expect(narrow.problems).toEqual([]);
    expect(narrow.holds).toBe(false);
    expect(narrow.removed.length).toBeGreaterThan(0);
    expect(narrow.removed.every((change) => change.key.includes("load=peak") && change.to === undefined)).toBe(true);
  });

  it("never finds a gain when rigs leave, and never finds a loss when rigs come back", async () => {
    await fc.assert(
      fc.property(fc.subarray(map.rigs as Rig[]), (kept) => {
        const fewer = rigCoverage(withRigs(kept));
        const down = compareCoverage(base, fewer);
        expect(down.better).toEqual([]);
        expect(down.added).toEqual([]);
        expect(down.removed).toEqual([]);
        expect(down.holds).toBe(down.worse.length === 0);
        const up = compareCoverage(rigBaseline(fewer), rigCoverage(map));
        expect(up.worse).toEqual([]);
        expect(up.holds).toBe(true);
        expect(up.better.map((change) => change.key)).toEqual(down.worse.map((change) => change.key));
      }),
    );
  });

  it("gives the problems of a bad baseline or of a strength that is not the same, and does not hold", () => {
    expect(checkRigBaseline(null)).toEqual(["The baseline is an object."]);
    expect(checkRigBaseline({ format: "x", strength: 0, cells: { a: "lost" } })).toHaveLength(3);
    const bad = compareCoverage({ ...base, cells: { ...base.cells, "env=vm&fault=crash": "held" as never } }, rigCoverage(map));
    expect(bad).toMatchObject({ holds: false, worse: [], problems: [expect.stringMatching(/env=vm&fault=crash/)] });
    expect(compareCoverage(base, rigCoverage(map, { strength: 3 })).problems).toEqual([expect.stringMatching(/^The strength of the baseline is 2/)]);
  });
});

describe("checkRigSource", () => {
  const lab: Rig = { id: "lab", state: "built", gated: false, cells: [{ env: ["container"], fault: ["loss"], load: ["idle"] }] };
  const labSource = { repo: "acme/lab", path: "docs/rigs.json" };
  const otherSource = { repo: "acme/other", path: "docs/rigs.json" };
  const home: RigMap = { ...map, rigs: map.rigs.filter((rig) => rig.id !== "lab"), sources: [labSource, otherSource] };
  const file = (rigs: unknown[]): string => JSON.stringify({ format: RIG_RECORDS_FORMAT, rigs });
  // The other source is broken on its main branch. Its problem is not a problem of the check of acme/lab.
  const reads = [
    { source: labSource, text: file([lab]) },
    { source: otherSource, text: file([{ id: "bad", state: "built", gated: true, cells: [{ env: ["mars"], fault: ["delay"], load: ["idle"] }] }]) },
  ];

  it("holds a file with no change, and a file that gains a gate", () => {
    const same = checkRigSource(home, reads, { source: labSource, text: file([lab]) });
    expect(same.problems).toEqual([]);
    expect(same.holds).toBe(true);
    expect(same.change?.better).toEqual([]);
    const gated = checkRigSource(home, reads, { source: labSource, text: file([{ ...lab, gated: true }]) });
    expect(gated.holds).toBe(true);
    expect(gated.change?.better.map((change) => `${change.key}:${change.from}>${change.to}`)).toContain("env=container&fault=loss:ungated>gated");
  });

  it("fails a file that loses a combination", () => {
    const lost = checkRigSource(home, reads, { source: labSource, text: file([]) });
    expect(lost.problems).toEqual([]);
    expect(lost.holds).toBe(false);
    expect(lost.change?.worse.map((change) => `${change.key}:${change.from}>${change.to}`)).toContain("env=container&fault=loss:ungated>gap");
  });

  it("takes a new file, and gives the problems of the local file only", () => {
    const fresh = checkRigSource(home, [reads[1]!, { source: labSource, error: "404 Not Found" }], { source: labSource, text: file([lab]) });
    expect(fresh.holds).toBe(true);
    const cases: [string, RegExp][] = [
      ["{", /The source acme\/lab\/docs\/rigs.json is not JSON/],
      [file([{ ...lab, cells: [{ env: ["container"], fault: ["loss"] }] }]), /^Cell set 0 of the rig "lab" does not name "load"\.$/],
      [file([{ ...lab, cells: [{ env: ["process"], fault: ["loss"], load: ["idle"] }] }]), /^Cell set 0 of the rig "lab" has 1 cells that cannot exist/],
      [file([lab, { ...lab, title: "again" }]), /^Two rigs have the id "lab"\.$/],
      [file([{ ...lab, id: "proxy" }]), /^Two rigs have the id "proxy"\.$/],
    ];
    for (const [text, problem] of cases) {
      const check = checkRigSource(home, reads, { source: labSource, text });
      expect(check.problems).toEqual([expect.stringMatching(problem)]);
      expect(check.holds).toBe(false);
      expect(check.change).toBeUndefined();
    }
  });

  it("refuses a file that is not a source, and a map with problems", () => {
    expect(checkRigSource(home, reads, { source: { repo: "acme/x", path: "docs/rigs.json" }, text: file([]) }).problems).toEqual([
      'The file acme/x/docs/rigs.json is not a source of the map. Add it to the field "sources" of the map.',
    ]);
    const broken = { ...home, dimensions: { ...home.dimensions, load: [] } };
    expect(checkRigSource(broken, reads, { source: labSource, text: file([lab]) }).problems).toEqual([expect.stringMatching(/^The map has problems, thus the check cannot run: The dimension "load" has no value\./)]);
  });
});
