import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./hash.ts";
import { deriveSeed, random, seedOf } from "./random.ts";
import { wideRandom } from "./wide.ts";

const M = 2n ** 32n;

/** sfc32 of PractRand on bigints, with the state from the SHA-256 hash of the seed and the labels, and 12 draws before the first number. */
function reference(seed: number, labels: readonly string[]): () => number {
  const hash = sha256Hex(`rigor-generators wide ${JSON.stringify([seed, ...labels])}`);
  let [a, b, c, counter] = [0, 1, 2, 3].map((i) => BigInt(`0x${hash.slice(8 * i, 8 * i + 8)}`)) as [bigint, bigint, bigint, bigint];
  const draw = (): bigint => {
    const t = (a + b + counter) % M;
    counter = (counter + 1n) % M;
    a = b ^ (b >> 9n);
    b = (c + (c << 3n)) % M;
    c = (((c << 21n) % M | (c >> 11n)) + t) % M;
    return t;
  };
  for (let i = 0; i < 12; i++) draw();
  return () => Number(((draw() << 21n) | (draw() >> 11n))) / 2 ** 53;
}

const draws = (f: () => number, n: number): number[] => Array.from({ length: n }, f);

/** Two labels whose forks of seed 1 have the same 32-bit seed. */
const PAIR = ["f424e0035a8e3009", "b1609cf39eac77c2"] as const;

describe("wideRandom", () => {
  it("gives the numbers of sfc32 from the hash of the seed and the labels", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), fc.array(fc.string(), { maxLength: 3 }), (seed, labels) => {
        const r = labels.reduce((parent, label) => parent.fork(label), wideRandom(seed));
        expect(draws(r.next, 20)).toEqual(draws(reference(seed, labels), 20));
      }),
      { seed: seedOf("wide source"), numRuns: 50 },
    );
  });

  it("keeps these first numbers", () => {
    expect(draws(wideRandom(1).next, 3)).toEqual([0.14484434922161615, 0.47664766701981665, 0.026195830223516903]);
    expect(wideRandom("night").seed).toBe(random("night").seed);
    expect(wideRandom(7).fork("a").seed).toBe(deriveSeed(7, "a"));
  });

  it("gives two labels with one 32-bit seed two streams, where the default source gives one stream", () => {
    const [a, b] = PAIR.map((label) => random(1).fork(label)) as [ReturnType<typeof random>, ReturnType<typeof random>];
    expect(a.seed).toBe(b.seed);
    expect(draws(a.next, 5)).toEqual(draws(b.next, 5));
    const [c, d] = PAIR.map((label) => wideRandom(1).fork(label)) as [ReturnType<typeof random>, ReturnType<typeof random>];
    expect(draws(c.next, 5)).not.toEqual(draws(d.next, 5));
    // A fork of a fork reads the full path, so the pair also stays apart one level below.
    expect(c.fork("x").next()).not.toBe(d.fork("x").next());
  });

  it("does not share the numbers of two streams, where two windows of the default cycle share them", () => {
    const late = random(1).fork("rep-641");
    for (let i = 0; i < 7379; i++) late.next();
    expect(draws(late.next, 20)).toEqual(draws(random(1).fork("rep-398").next, 20));
    const seen = new Set(draws(wideRandom(1).fork("rep-641").next, 20_000));
    expect(draws(wideRandom(1).fork("rep-398").next, 20_000).filter((x) => seen.has(x))).toEqual([]);
  });

  it("gives uniform numbers with 53 bits, and the draws of random", () => {
    const r = wideRandom(3);
    const xs = draws(r.next, 40_000);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    // Each of 16 cells has 2,500 numbers. The bound is about 5 standard errors.
    const cells = Array<number>(16).fill(0);
    for (const x of xs) cells[Math.floor(x * 16)]! += 1;
    for (const count of cells) expect(Math.abs(count - 2500)).toBeLessThan(245);
    // The low 21 bits are not 0, as they are in each number of the default source.
    expect(xs.filter((x) => (x * 2 ** 32) % 1 !== 0).length).toBeGreaterThan(39_900);
    expect(new Set(draws(() => r.int(1, 6), 1000))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    expect([...r.shuffle([1, 2, 3, 4])].sort()).toEqual([1, 2, 3, 4]);
    expect(draws(() => r.int(0, Number.MAX_SAFE_INTEGER) % 2, 100)).toContain(1);
  });
});
