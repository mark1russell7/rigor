import { type Random, random } from "@mark1russell7/rigor-generators";
import { type Result, isErr, isOk } from "@mark1russell7/optional";
import { describe, expect, it } from "vitest";
import { poissonBinomialTest } from "./discrete.ts";
import { type SetsReliability, type SetsReliabilityOverBudget, type SetsReliabilityRing, setsReliability } from "./sets-reliability.ts";

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

const NUMBERS: SetsReliabilityRing<number> = {
  zero: 0,
  one: 1,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  compare: (a, b) => (a < b ? -1 : a > b ? 1 : a === b ? 0 : Number.NaN),
};

const exact = <N>(result: Result<SetsReliability<N>, SetsReliabilityOverBudget<N>>): SetsReliability<N> => {
  if (!isOk(result)) throw new Error("The result is over its budget.");
  return result.value;
};

const overBudget = <N>(result: Result<SetsReliability<N>, SetsReliabilityOverBudget<N>>): SetsReliabilityOverBudget<N> => {
  if (!isErr(result)) throw new Error("The result is exact.");
  return result.error;
};

/** The value by a sum over each state of the parts. With chances in sixteenths, each sum is exact. */
function bruteForce(sets: readonly (readonly number[])[], chances: readonly number[], atLeast: number): number {
  let total = 0;
  for (let mask = 0; mask < 1 << chances.length; mask += 1) {
    if (sets.filter((set) => set.every((index) => (mask & (1 << index)) !== 0)).length < atLeast) continue;
    total += chances.reduce((chance, p, index) => chance * ((mask & (1 << index)) !== 0 ? p : 1 - p), 1);
  }
  return total;
}

function randomSets(r: Random, parts: number, most: number): { sets: number[][]; chances: number[] } {
  const chances = Array.from({ length: r.int(1, parts) }, () => r.int(0, 16) / 16);
  const sets = Array.from({ length: r.int(0, most) }, () => Array.from({ length: r.int(0, 4) }, () => r.int(0, chances.length - 1)));
  return { sets, chances };
}

describe("setsReliability", () => {
  it("counts a shared part one time", () => {
    // Two copies share the part 0. Each copy works with the chance 0.25. One or more: 0.5 * (1 - 0.5 * 0.5). Both: 0.5 ** 3.
    const sets = [[0, 1], [0, 2]];
    const chances = [0.5, 0.5, 0.5];
    expect(exact(setsReliability(sets, chances, NUMBERS))).toMatchObject({ value: 0.375, importance: [0.75, 0.25, 0.25] });
    expect(exact(setsReliability(sets, chances, NUMBERS, { atLeast: 2 }))).toMatchObject({ value: 0.125, importance: [0.25, 0.25, 0.25] });
  });

  it("gives 1 for a count of 0, and 0 for more sets than the list has", () => {
    expect(exact(setsReliability([[0]], [0.5], NUMBERS, { atLeast: 0 }))).toMatchObject({ value: 1, importance: [0] });
    expect(exact(setsReliability([[0]], [0.5], NUMBERS, { atLeast: 2 }))).toMatchObject({ value: 0, importance: [0] });
    expect(exact(setsReliability([], [0.5], NUMBERS))).toMatchObject({ value: 0, importance: [0] });
  });

  it("counts an empty set as a set that works, and two equal sets as two sets", () => {
    expect(exact(setsReliability([[], [0]], [0.5], NUMBERS)).value).toBe(1);
    expect(exact(setsReliability([[], [0]], [0.5], NUMBERS, { atLeast: 2 })).value).toBe(0.5);
    expect(exact(setsReliability([[0], [0]], [0.5], NUMBERS, { atLeast: 2 })).value).toBe(0.5);
    expect(exact(setsReliability([[0], [0], [1]], [0.5, 0.25], NUMBERS, { atLeast: 2 })).value).toBe(0.5);
  });

  it.each(SEEDS)("agrees with a brute force for each count of sets (seed %i)", (seed) => {
    const r = random(seed);
    for (let round = 0; round < 40; round += 1) {
      const { sets, chances } = randomSets(r, 8, 6);
      for (let atLeast = 0; atLeast <= sets.length + 1; atLeast += 1) {
        const label = `round ${round}: ${JSON.stringify({ sets, chances, atLeast })}`;
        const result = exact(setsReliability(sets, chances, NUMBERS, { atLeast }));
        expect(result.value, label).toBe(bruteForce(sets, chances, atLeast));
        for (const index of chances.keys()) {
          const withChance = (p: number): number => bruteForce(sets, chances.with(index, p), atLeast);
          expect(result.importance[index], `${label} part ${index}`).toBe(withChance(1) - withChance(0));
        }
      }
    }
  });

  it.each(SEEDS)("gives the tail of the Poisson binomial law for sets with no shared part (seed %i)", (seed) => {
    const r = random(seed);
    const chances = Array.from({ length: r.int(20, 60) }, () => r.next());
    const sets = chances.map((_, index) => [index]);
    for (const atLeast of [1, 2, 10, sets.length - 1, sets.length]) {
      const { value } = exact(setsReliability(sets, chances, NUMBERS, { atLeast }));
      expect(value).toBeCloseTo(poissonBinomialTest(atLeast, chances, "greater"), 12);
    }
  });

  it("factors a stack of copies, channels and sources in 10 steps", () => {
    // Each set is 2 base parts, one of 2 copies, one of 3 channels and one of 6 sources. Each of these is a chain of 3
    // parts of its own. A plain Shannon expansion took 1415387 steps for these 36 sets. This gate holds the factoring.
    let next = 0;
    const chains = (count: number): number[][] => Array.from({ length: count }, () => [next++, next++, next++]);
    const [copies, channels, sources] = [chains(2), chains(3), chains(6)];
    const base = [next++, next++];
    const sets = copies.flatMap((copy) => channels.flatMap((channel) => sources.map((source) => [...base, ...copy, ...channel, ...source])));
    const anyOf = (count: number): number => 1 - (1 - 0.9 ** 3) ** count;
    const result = exact(setsReliability(sets, Array.from({ length: next }, () => 0.9), NUMBERS));
    expect(result.value).toBeCloseTo(0.9 ** 2 * anyOf(2) * anyOf(3) * anyOf(6), 12);
    expect(result.steps).toBe(10);
  });

  it("adds the steps of the groups of sets with no shared part, for a count above 1", () => {
    // Each group has 3 sets in a ring of 3 shared parts. An order that mixes the groups multiplies their subproblems.
    const groups = 40;
    const sets = Array.from({ length: groups }, (_, g) => [[3 * g, 3 * g + 1], [3 * g + 1, 3 * g + 2], [3 * g + 2, 3 * g]]).flat();
    const chances = Array.from({ length: 3 * groups }, () => 0.5);
    const { value, steps } = exact(setsReliability(sets, chances, NUMBERS, { atLeast: 10 }));
    expect(steps).toBeLessThan(5_000);
    // A group has 3 working sets with the chance 1/8, one with 3/8, and none with 1/2.
    let law = [1];
    for (let g = 0; g < groups; g += 1) {
      const wider = Array.from({ length: law.length + 3 }, () => 0);
      for (const [count, p] of law.entries()) for (const [gain, q] of [[0, 1 / 2], [1, 3 / 8], [3, 1 / 8]] as const) wider[count + gain]! += p * q;
      law = wider;
    }
    expect(value).toBeCloseTo(law.slice(10).reduce((sum, p) => sum + p, 0), 12);
  });

  // The recorded results of `pathSetReliability` of `@mark1russell7/collections` 0.12.6, the function that this one takes in.
  it.each([
    { sets: [[0,5,5],[0,4],[0,2],[5,0],[1,4,2],[3,5,1]], chances: [0.45,0.43,0.51,0.36,0.2,0.43], value: 0.4064509596, importance: [0.6729255279999999,0.13255572000000004,0.24517796000000006,0.09132211,0.22762879800000002,0.25285572], steps: 12, over: { low: 0.38606219999999997, high: 0.4064509596, open: 1, steps: 9 } },
    { sets: [[3,1,5],[0,1],[3,5],[2,5],[4,1],[4,2,3]], chances: [0.63,0.15,0.75,0.39,0.34,0.02], value: 0.21124022850000004, importance: [0.09732194999999998,0.6455281900000001,0.12127268600000006,0.21684815,0.29821177499999996,0.666886425], steps: 16, over: { low: 0.19852337850000001, high: 0.2158864778025001, open: 2, steps: 9 } },
    { sets: [[2,5],[3,1,0],[4,2],[5,3,1],[2,5,3],[0,1,4]], chances: [0.33,0.96,0.3,0.09,0.52,0.12], value: 0.30665086464, importance: [0.382161408,0.138927984,0.40427514879999993,0.20061849599999998,0.458274432,0.18041587199999998], steps: 15, over: { low: 0.28998257664, high: 0.3163927578009601, open: 2, steps: 9 } },
    { sets: [[4,4,5],[0,5],[5,0,3],[4,0,3],[3,5],[1,4,4]], chances: [0.51,0.74,0.51,0.01,0.82,0.54], value: 0.7724764472, importance: [0.09720872000000004,0.37527627999999996,0,0.09764472000000002,0.60296396,0.30479468000000004], steps: 13, over: { low: 0.7720001672, high: 0.7727044783999999, open: 2, steps: 9 } },
  ])("gives the bits and the steps of pathSetReliability of collections (steps $steps)", ({ sets, chances, over, ...recorded }) => {
    expect(exact(setsReliability(sets, chances, NUMBERS))).toEqual(recorded);
    expect(overBudget(setsReliability(sets, chances, NUMBERS, { maxSteps: 9 }))).toEqual(over);
  });

  it("is exact in a ring of fractions", () => {
    // The fractions have the denominator 10 ** 30, and each product here divides without a rest.
    const D = 10n ** 30n;
    const ring: SetsReliabilityRing<bigint> = {
      zero: 0n,
      one: D,
      add: (a, b) => a + b,
      sub: (a, b) => a - b,
      mul: (a, b) => (a * b) / D,
      compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    };
    // Three sets over the chances 0.1, 0.2 and 0.3 with no shared part, two or more: 0.02 + 0.03 + 0.06 - 2 * 0.006.
    const { value } = exact(setsReliability([[0], [1], [2]], [D / 10n, D / 5n, (3n * D) / 10n], ring, { atLeast: 2 }));
    expect(value).toBe((98n * D) / 1000n);
  });

  it.each(SEEDS)("does not change with the order of the sets and of their parts (seed %i)", (seed) => {
    const r = random(seed);
    for (let round = 0; round < 100; round += 1) {
      const { sets, chances } = randomSets(r, 8, 6);
      const options = { atLeast: r.int(1, 4), maxSteps: r.chance(0.5) ? r.int(0, 8) : undefined };
      const shuffled = r.shuffle(sets).map((set) => r.shuffle(set));
      const label = `round ${round}: ${JSON.stringify({ sets, shuffled, options })}`;
      expect(setsReliability(shuffled, chances, NUMBERS, options), label).toEqual(setsReliability(sets, chances, NUMBERS, options));
    }
  });

  it("gives an interval when the factoring passes maxSteps", () => {
    const chances = [0.5, 0.5, 0.5];
    // The root is open. The low end is one set of two parts, and the high end counts the shared part 1 two times.
    expect(overBudget(setsReliability([[0, 1], [1, 2]], chances, NUMBERS, { maxSteps: 0 }))).toEqual({ low: 0.25, high: 0.4375, open: 1, steps: 0 });
    // Two sets must work. The low end is the chance of the parts of the two likeliest sets.
    expect(overBudget(setsReliability([[0, 1], [1, 2], [0, 1, 2]], chances, NUMBERS, { atLeast: 2, maxSteps: 0 }))).toMatchObject({ low: 0.125, open: 1 });
  });

  it.each(SEEDS)("holds the value in the interval for each budget (seed %i)", (seed) => {
    const r = random(seed);
    for (let round = 0; round < 60; round += 1) {
      const { sets, chances } = randomSets(r, 9, 7);
      const atLeast = r.int(1, 4);
      const { value, steps } = exact(setsReliability(sets, chances, NUMBERS, { atLeast }));
      for (let maxSteps = 0; maxSteps < steps; maxSteps += 1) {
        const result = setsReliability(sets, chances, NUMBERS, { atLeast, maxSteps });
        const [low, high] = isOk(result) ? [result.value.value, result.value.value] : [result.error.low, result.error.high];
        const label = `round ${round}: ${JSON.stringify({ sets, chances, atLeast, maxSteps })}`;
        expect(low, label).toBeLessThanOrEqual(value + 1e-12);
        expect(high, label).toBeGreaterThanOrEqual(value - 1e-12);
      }
      expect(isOk(setsReliability(sets, chances, NUMBERS, { atLeast, maxSteps: steps }))).toBe(true);
    }
  });

  it("refuses a bad index, a bad count and a chance out of range", () => {
    for (const index of [-1, 2, 0.5, Number.NaN]) expect(() => setsReliability([[index]], [0.5, 0.5], NUMBERS), String(index)).toThrow(RangeError);
    for (const count of [-1, 0.5, Number.NaN]) {
      expect(() => setsReliability([[0]], [0.5], NUMBERS, { atLeast: count }), String(count)).toThrow(RangeError);
      expect(() => setsReliability([[0]], [0.5], NUMBERS, { maxSteps: count }), String(count)).toThrow(RangeError);
    }
    for (const chance of [-0.1, 1.5, Number.NaN]) expect(() => setsReliability([[0]], [chance], NUMBERS), String(chance)).toThrow(RangeError);
  });
});
