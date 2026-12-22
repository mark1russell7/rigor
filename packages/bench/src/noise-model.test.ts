import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type NoiseRead, noiseModel, noiseModelCheck, startChoice } from "./index.ts";

const CAP = Math.log(1.06);
const CPUS = ["cpu a", "cpu b", "cpu c", "cpu d", "cpu e"];
const GATES = ["sections", "packing", "store", "layout"];

/** Seeded runs: each gate and each CPU model has an effect, and one pair is much noisier than its gate and its CPU model tell. */
function runs(seed: string, each: number): NoiseRead[] {
  const rng = random(seed);
  const z = (): number => rng.next() + rng.next() + rng.next() + rng.next() - 2;
  const cpu = CPUS.map(() => 0.6 * z());
  const gate = GATES.map(() => 0.6 * z());
  return GATES.flatMap((g, i) =>
    CPUS.flatMap((c, j) =>
      Array.from({ length: each }, (_, k): NoiseRead => {
        const rounds = k % 2 === 0 ? 10 : 20;
        return { gate: g, cpu: c, rounds, spread: (Math.exp(-1.8 + gate[i]! + cpu[j]! + (i === 0 && j === 0 ? 1.2 : 0) + 0.5 * z()) / Math.sqrt(rounds)) };
      }),
    ),
  );
}

describe("noiseModel", () => {
  it("keeps the noise of a pair apart from the noise of its CPU model", () => {
    const model = noiseModel(runs("noise/pair", 5));
    const loud = model.noise("sections", "cpu a", 10);
    expect(loud.runs).toBe(5);
    // The ratio of the two gates is larger on the CPU model of the loud pair than on another one.
    const ratio = (cpu: string): number => model.noise("sections", cpu, 10).spread / model.noise("packing", cpu, 10).spread;
    expect(ratio("cpu a")).toBeGreaterThan(1.4 * ratio("cpu b"));
    // The spread falls with the root of the rounds.
    expect(model.noise("sections", "cpu a", 40).high).toBeCloseTo(loud.high / 2, 12);
    expect(noiseModel(runs("noise/pair", 5), { roundsPower: 0 }).noise("store", "cpu b", 40).high).toBe(noiseModel(runs("noise/pair", 5), { roundsPower: 0 }).noise("store", "cpu b", 10).high);
  });

  it("starts a new gate and a new CPU model from the pooled estimate, with a wider interval", () => {
    const model = noiseModel(runs("noise/new", 4));
    const width = (e: { low: number; high: number }): number => Math.log(e.high / e.low);
    const known = model.noise("packing", "cpu b", 10);
    const half = model.noise("new gate", "cpu b", 10);
    const none = model.noise("new gate", "new cpu", 10);
    expect([half.runs, half.gateRuns, half.cpuRuns]).toEqual([0, 0, 16]);
    expect([none.runs, none.gateRuns, none.cpuRuns]).toEqual([0, 0, 0]);
    expect(width(known)).toBeLessThan(width(half));
    expect(width(half)).toBeLessThan(width(none));
  });

  it("covers held-out runs near the level, with a smaller error than one mean of all runs", () => {
    const check = noiseModelCheck(runs("noise/held-out", 3), { level: 0.8 });
    expect(check).toMatchObject({ runs: 60, level: 0.8, covers: true });
    expect(check.error).toBeLessThan(0.8 * check.pooledError);
  });

  it("fails the check when the power of the rounds is wrong", () => {
    // The runs have 10 or 400 rounds, and the wrong power 0 moves the two groups apart.
    const wrong = runs("noise/power", 4).map((r, i) => (i % 2 === 0 ? r : { ...r, rounds: 400, spread: r.spread * Math.sqrt(20 / 400) }));
    expect(noiseModelCheck(wrong, { roundsPower: 0 }).error).toBeGreaterThan(1.5 * noiseModelCheck(wrong).error);
  });

  it("refuses a run with no rounds, no spread or no name", () => {
    const good = runs("noise/bad", 1);
    for (const bad of [{ rounds: 0 }, { spread: 0 }, { gate: "" }, { cpu: "" }]) expect(() => noiseModel([...good, { ...good[0]!, ...bad }])).toThrow(/noiseModel/);
    expect(() => noiseModel(good, { roundsPower: -1 })).toThrow(/power/);
    expect(() => noiseModelCheck(good.slice(0, 3))).toThrow(/4 runs or more/);
  });
});

describe("startChoice", () => {
  const model = noiseModel(runs("noise/start", 5));

  it("takes the smallest count whose upper bound is at most the cap", () => {
    const quiet = startChoice(model, { gate: "packing", cpu: "cpu c", cap: 1, rounds: [20, 10] });
    expect(quiet).toMatchObject({ rounds: 10, enough: true });
    const bound = model.noise("sections", "cpu a", 10, 0.6).high;
    const more = startChoice(model, { gate: "sections", cpu: "cpu a", cap: 0.8 * bound, rounds: [10, 20, 40] });
    expect(more).toMatchObject({ rounds: 20, enough: true });
    expect(more.estimate.high).toBeCloseTo(bound / Math.sqrt(2), 12);
    const none = startChoice(model, { gate: "sections", cpu: "cpu a", cap: 0.01, rounds: [10, 20] });
    expect(none).toMatchObject({ rounds: 20, enough: false });
    expect(none.reason).toMatch(/^No count of rounds gives a quiet run at the chance 80 %/);
  });

  it("reads the upper bound and not the middle, so a new CPU model starts with more rounds", () => {
    const known = model.noise("packing", "cpu c", 10, 0.6);
    const fresh = model.noise("packing", "new cpu", 10, 0.6);
    const cap = Math.max(known.high, fresh.spread) * 1.01;
    expect(fresh.high).toBeGreaterThan(cap);
    expect(startChoice(model, { gate: "packing", cpu: "cpu c", cap, rounds: [10, 100] }).rounds).toBe(10);
    expect(startChoice(model, { gate: "packing", cpu: "new cpu", cap, rounds: [10, 100] }).rounds).toBe(100);
  });

  it("gives a quiet first run at the stated chance on held-out runs", () => {
    let quiet = 0;
    let starts = 0;
    for (let s = 0; s < 12; s++) {
      const all = runs(`noise/quiet/${s}`, 4);
      // The last run of each pair is held out. Its spread at the chosen rounds tells if the first run is quiet.
      const held = all.filter((_, i) => i % 4 === 3);
      const fit = noiseModel(all.filter((_, i) => i % 4 !== 3));
      for (const run of held) {
        const choice = startChoice(fit, { gate: run.gate, cpu: run.cpu, cap: CAP, rounds: Array.from({ length: 200 }, (_, k) => k + 1) });
        if (!choice.enough) continue;
        starts += 1;
        if (run.spread * Math.sqrt(run.rounds / choice.rounds) <= CAP) quiet += 1;
      }
    }
    expect(starts).toBeGreaterThan(150);
    // The nominal chance is 0.8. The whole count of rounds makes the real chance a little higher.
    expect(quiet / starts).toBeGreaterThan(0.72);
    expect(quiet / starts).toBeLessThan(0.92);
  });

  it("refuses a bad cap, chance or list of rounds", () => {
    const good = { gate: "a", cpu: "b", cap: CAP, rounds: [10] };
    expect(() => startChoice(model, { ...good, cap: 0 })).toThrow(/cap/);
    expect(() => startChoice(model, { ...good, quiet: 0.5 })).toThrow(/chance/);
    expect(() => startChoice(model, { ...good, rounds: [] })).toThrow(/empty/);
    expect(() => startChoice(model, { ...good, rounds: [1.5] })).toThrow(/rounds/);
  });
});
