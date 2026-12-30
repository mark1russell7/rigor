/**
 * A pseudo-random number generator with a seed, and the draws that tests and benchmarks make from it.
 *
 * The default generator is mulberry32. It is fast, it has 32 bits of state and it gives the same sequence for
 * the same seed on each platform. It is not for cryptography. Each repository that copied mulberry32
 * gets the same numbers from `random(seed).next`, so a move to this package keeps the records equal.
 */
import { checkWhole } from "./checks.ts";
import { bytesOf } from "./utf8.ts";

/** A source of uniform numbers from 0 (included) to 1 (not included). */
export type Source = () => number;

/** The generator mulberry32. The seed is read as a 32-bit unsigned integer. */
export function mulberry32(seed: number): Source {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The FNV-1a hash of 32 bits of a string. The option `input` selects the units that the hash reads:
 *
 * - `"utf8"` (the default): the UTF-8 bytes, equal to the bytes of `TextEncoder`. A lone surrogate becomes the bytes of U+FFFD.
 * - `"utf16"`: the UTF-16 code units of the string, one unit for each step, from `charCodeAt`.
 * - `"wtf8"`: the UTF-8 bytes of each code point. A lone surrogate becomes its own 3 bytes (WTF-8).
 *
 * For a string without a lone surrogate, `"utf8"` and `"wtf8"` give the same hash. The function uses no API of Node or
 * of the browser, so the hash is the same on each platform.
 */
export function fnv1a32(text: string, options?: { readonly input?: "utf8" | "utf16" | "wtf8" }): number {
  const input = options?.input ?? "utf8";
  let h = 0x811c9dc5;
  if (input === "utf16") {
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
  }
  if (input !== "utf8" && input !== "wtf8") throw new RangeError(`fnv1a32: input is "utf8", "utf16" or "wtf8", not ${String(input)}.`);
  let i = 0;
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x80) break;
    h = Math.imul(h ^ c, 0x01000193);
  }
  // The first character past ASCII starts the part that needs the encoder.
  if (i < text.length) {
    const bytes = bytesOf(text.slice(i), input === "wtf8");
    for (let j = 0; j < bytes.length; j++) h = Math.imul(h ^ bytes[j]!, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The 32-bit seed of a number (its low 32 bits, unsigned) or of a string (its FNV-1a hash).
 *
 * A number loses its fraction and its bits above 32. Thus 0, 0.5 and 2^32 have the seed 0, and -1 has the seed of 4294967295.
 * Give a whole number from 0 to 4294967295, or a string. Two such numbers have two seeds.
 */
export function seedOf(seed: number | string): number {
  if (typeof seed === "string") return fnv1a32(seed);
  if (!Number.isFinite(seed)) throw new RangeError(`seedOf: a seed is a finite number or a string, not ${seed}.`);
  return seed >>> 0;
}

/** The seed of the stream with the name `label` under `seed`: the hash of `"<seed>:<label>"`. `seed` is the 32-bit seed of a generator, its field `seed`. */
export function deriveSeed(seed: number, label: string): number {
  return fnv1a32(`${seed}:${label}`);
}

/**
 * One item of a list, chosen by highest random weight: each key has a weight from `seed`, and the largest weight wins.
 *
 * - The order of the list does not change the choice. The smaller key wins a tie of weights.
 * - When a list gains an item, only the draws that the new item wins change. For `n` items, the share of those draws is approximately `1 / (n + 1)`.
 * - When a list loses an item, only the draws of that item change.
 *
 * The function reads one hash for each item, so a choice costs O(n). The list is not empty, and each key occurs once.
 */
export function stablePick<T>(seed: number | string, items: readonly T[], keyOf: (item: T) => string = String): T {
  if (items.length === 0) throw new RangeError("stablePick: the list is empty.");
  const start = seedOf(seed);
  const seen = new Set<string>();
  let best: { item: T; key: string; weight: number } | undefined;
  for (const item of items) {
    const key = keyOf(item);
    if (seen.has(key)) throw new RangeError(`stablePick: the key ${JSON.stringify(key)} occurs twice.`);
    seen.add(key);
    const weight = mulberry32(deriveSeed(start, key))();
    if (best === undefined || weight > best.weight || (weight === best.weight && key < best.key)) best = { item, key, weight };
  }
  return (best as { item: T }).item;
}

/**
 * A random order of a list with the Plackett-Luce law of the weights (the Gumbel-max method). Each item gets the sum of
 * its log-weight and a Gumbel draw. The order goes from the largest sum to the smallest.
 *
 * - The first item is item `i` with the probability `w_i / sum(w)`. Each next item has the same law over the items that remain.
 * - The draw of an item comes from the stream `random(seed).fork(key)`. Thus a new item or a lost item does not change the order of the other items.
 * - Items with equal sums keep the order of the list. Thus the items with the log-weight `-Infinity` come last, in the order of the list.
 *
 * The function reads one draw for each item, and it does not change its inputs. Each key occurs once. A log-weight is
 * finite or `-Infinity`. The draws use `Math.log`, whose last digit can change between JavaScript engines. Thus two sums that are
 * almost equal can have another order on another engine.
 */
export function plackettLuceOrder<T>(seed: number | string, items: readonly T[], logWeightOf: (item: T) => number, keyOf: (item: T) => string = String): T[] {
  const root = random(seed);
  const seen = new Set<string>();
  const sums = items.map((item) => {
    const key = keyOf(item);
    if (seen.has(key)) throw new RangeError(`plackettLuceOrder: the key ${JSON.stringify(key)} occurs twice.`);
    seen.add(key);
    const logWeight = logWeightOf(item);
    if (Number.isNaN(logWeight) || logWeight === Number.POSITIVE_INFINITY) {
      throw new RangeError(`plackettLuceOrder: the log-weight of the key ${JSON.stringify(key)} is ${logWeight}, and a log-weight is finite or -Infinity.`);
    }
    return logWeight + root.fork(key).gumbel();
  });
  // Two sums of -Infinity give NaN, which is false, so the order of the list decides.
  const order = items.map((_, index) => index).sort((x, y) => (sums[y] as number) - (sums[x] as number) || x - y);
  return order.map((index) => items[index] as T);
}

/**
 * A generator with the draws that tests and benchmarks make.
 *
 * With the default source, each draw reads numbers of 32 bits, so `next` gives one of 2^32 numbers. The README has the limits of
 * this source: its cycle, its resolution and the tail of its normal samples. `wideRandom` gives the same draws with 128 bits of state.
 */
export interface Random {
  /** The 32-bit seed that the generator started with. Write it in each failure message, so a run can replay. */
  readonly seed: number;
  /** A uniform number from 0 (included) to 1 (not included). */
  next(): number;
  /** A uniform integer from `min` to `max`, both included. The count of the integers has the rules of `below`. */
  int(min: number, max: number): number;
  /**
   * A uniform integer from 0 (included) to `n` (not included), for each safe integer `n` of 1 or more.
   *
   * Up to 2^20, it takes one draw, and two integers differ in probability by a share of 1/4096 at most. Up to 2^32, it rejects the
   * uneven rest and draws again. Above 2^32, it takes two draws for each try. Thus the integers have the same probability there.
   */
  below(n: number): number;
  /**
   * A uniform number from `min` (included) to `max`. The result is `min + next() * (max - min)`. In a range with few doubles, this sum
   * can round up to `max`. A range with `min` above `max` goes down from `min`. The two ends and their difference are finite.
   */
  range(min: number, max: number): number;
  /** `true` with the probability `p`. A `p` of 0 or less gives `false`, and a `p` of 1 or more gives `true`. `NaN` is a `RangeError`. */
  chance(p: number): boolean;
  /** One item of a list that is not empty, each with the same probability. */
  pick<T>(items: readonly T[]): T;
  /** The index of a weight, with a probability in proportion to the weight. One draw. The sum of the weights is finite and above 0. */
  weighted(weights: readonly number[]): number;
  /**
   * A new list with the items in a random order (Fisher–Yates, from the end). A stream of the default source starts at one of
   * 2^32 seeds. Thus the first shuffle of a stream cannot reach each order of 13 items or more, because 13! is above 2^32.
   */
  shuffle<T>(items: readonly T[]): T[];
  /** `k` different items of a list, in the order of the draw (a partial Fisher–Yates). For a small `k`, it reads only the items that it needs. */
  sample<T>(items: readonly T[], k: number): T[];
  /**
   * A normal sample (Box–Muller, two draws). With the default source, almost each sample is within 6.7 standard deviations of the mean.
   * `mean` and `sd` are finite. A negative `sd` has the law of its absolute value.
   *
   * It uses `Math.log` and `Math.cos`. The last digit of these functions can change between JavaScript engines, and so can the sample.
   */
  normal(mean?: number, sd?: number): number;
  /**
   * A Gumbel sample with the mode `location` and the scale `scale` (the inverse of the CDF, one draw).
   * The mean is `location + 0.5772 * scale`.
   * Add a Gumbel draw with the scale 1 to the log of each weight, and sort by the sums.
   * The order then has the Plackett-Luce law of the weights (the Gumbel-max method).
   *
   * It uses `Math.log`. The last digit of this function can change between JavaScript engines, and so can the sample.
   */
  gumbel(location?: number, scale?: number): number;
  /**
   * A generator for the part of the work with the name `label`. The same labels give the same streams, and the draws of one stream
   * do not change another stream.
   *
   * With the default source, each stream is a window of one cycle of 2^32 numbers, and the label gives the start of the window.
   * Thus two long streams can share numbers, and two labels can give the same stream. Of 1,000 streams with 1,000,000 draws each,
   * approximately 233 pairs share numbers. Use `wideRandom` when the work needs many streams or long streams that share nothing.
   */
  fork(label: string): Random;
}

/** Up to this count of integers, `below` and `int` take one draw. The records of the callers depend on these draws. */
const ONE_DRAW = 2 ** 20;

/** The largest count of rejected draws. Each try fails with a probability below 1/2, so a good source does not come near this count. */
const MAX_REJECTS = 64;

/** A sample of less than one item in this many of a list makes no copy of the list. */
const SPARSE = 16;

/** This function gives a uniform integer below `n`, for a whole `n` from 1 to 2^32. */
function belowOf(next: Source, n: number): number {
  if (n <= ONE_DRAW) return Math.floor(next() * n);
  // The method of Lemire: `k * n` has the integer in its high 32 bits. A low part below 2^32 mod `n` is the uneven rest.
  const rest = 4294967296 % n;
  for (let i = 0; ; i++) {
    const k = Math.floor(next() * 4294967296);
    const low = Math.imul(k, n) >>> 0;
    // The product has up to 64 bits, and a double rounds it by 2^10 at most. Thus the round gives the exact high part.
    if (low >= rest || i === MAX_REJECTS) return Math.round((k * n - low) / 4294967296);
  }
}

/** This function gives a uniform integer below `n`, for a whole `n` above 2^32. Each try takes two draws, the high bits first. */
function belowWide(next: Source, n: bigint): bigint {
  const rest = 0x1_0000_0000_0000_0000n % n;
  for (let i = 0; ; i++) {
    const high = BigInt(Math.floor(next() * 4294967296));
    const product = ((high << 32n) | BigInt(Math.floor(next() * 4294967296))) * n;
    if ((product & 0xffff_ffff_ffff_ffffn) >= rest || i === MAX_REJECTS) return product >> 64n;
  }
}

/** A generator with draws, from a seed. The default source is mulberry32. */
export function random(seed: number | string, source: (seed: number) => Source = mulberry32): Random {
  const start = seedOf(seed);
  return randomOf(source(start), start, source);
}

/**
 * A generator with draws, from a source that you give. `fork` uses `source` for the new streams.
 *
 * `seed` is the name of the stream, and `fork` reads it as it is. Give the result of `seedOf`, a whole number from 0 to 4294967295.
 * With another number, the forks are not those of `random` for the same number.
 */
export function randomOf(next: Source, seed: number, source: (seed: number) => Source = mulberry32): Random {
  return drawsOf(next, seed, (label) => {
    const child = deriveSeed(seed, label);
    return randomOf(source(child), child, source);
  });
}

/** This function gives the draws over a source. `fork` makes the generator of a label. */
export function drawsOf(next: Source, seed: number, fork: (label: string) => Random): Random {
  const below = (n: number): number => {
    checkWhole("below", "n", n, 1);
    return n <= 4294967296 ? belowOf(next, n) : Number(belowWide(next, BigInt(n)));
  };
  return {
    seed,
    next,
    int(min, max) {
      for (const end of [min, max]) if (!Number.isSafeInteger(end)) throw new RangeError(`int: ${end} is not a safe integer.`);
      if (min > max) throw new RangeError(`int: min ${min} is more than max ${max}.`);
      const count = max - min + 1;
      if (count <= 4294967296) return min + belowOf(next, count);
      // The count of the integers can be above 2^53, thus the sum is a bigint.
      return Number(BigInt(min) + belowWide(next, BigInt(max) - BigInt(min) + 1n));
    },
    below,
    range(min, max) {
      const width = max - min;
      if (!Number.isFinite(width)) throw new RangeError(`range: the width from ${min} to ${max} is not finite.`);
      return min + next() * width;
    },
    chance(p) {
      if (Number.isNaN(p)) throw new RangeError("chance: the probability is NaN.");
      return next() < p;
    },
    pick(items) {
      if (items.length === 0) throw new RangeError("pick: the list is empty.");
      return items[below(items.length)] as (typeof items)[number];
    },
    weighted(weights) {
      let total = 0;
      for (const w of weights) {
        if (!(Number.isFinite(w) && w >= 0)) throw new RangeError(`weighted: each weight is finite and 0 or more, not ${w}.`);
        total += w;
      }
      if (!(total > 0 && total < Number.POSITIVE_INFINITY)) throw new RangeError(`weighted: the sum of the weights is finite and more than 0, not ${total}.`);
      let left = next() * total;
      for (let i = 0; i < weights.length; i++) {
        left -= weights[i] as number;
        if (left < 0) return i;
      }
      // Rounding can leave a small remainder: give the last index with a weight.
      for (let i = weights.length - 1; ; i--) if ((weights[i] as number) > 0) return i;
    },
    shuffle(items) {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = below(i + 1);
        [out[i], out[j]] = [out[j] as (typeof out)[number], out[i] as (typeof out)[number]];
      }
      return out;
    },
    sample(items, k) {
      const n = items.length;
      if (!(Number.isSafeInteger(k) && k >= 0 && k <= n)) throw new RangeError(`sample: k is a whole number from 0 to ${n}, not ${k}.`);
      if (k * SPARSE > n) {
        const out = [...items];
        for (let i = 0; i < k; i++) {
          const j = i + below(n - i);
          [out[i], out[j]] = [out[j] as (typeof out)[number], out[i] as (typeof out)[number]];
        }
        return out.slice(0, k);
      }
      // The same draws and swaps with no copy of the list: the map holds only the places whose item changed.
      type T = (typeof items)[number];
      const moved = new Map<number, T>();
      const at = (i: number): T => (moved.has(i) ? moved.get(i) : items[i]) as T;
      const out: T[] = [];
      for (let i = 0; i < k; i++) {
        const j = i + below(n - i);
        out.push(at(j));
        moved.set(j, at(i));
      }
      return out;
    },
    normal(mean = 0, sd = 1) {
      if (!(Number.isFinite(mean) && Number.isFinite(sd))) throw new RangeError(`normal: ${mean} or ${sd} is not finite.`);
      const u1 = Math.max(next(), 1e-12);
      const u2 = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    },
    gumbel(location = 0, scale = 1) {
      if (!Number.isFinite(location)) throw new RangeError(`gumbel: the location ${location} is not finite.`);
      if (!(Number.isFinite(scale) && scale > 0)) throw new RangeError(`gumbel: the scale is finite and more than 0, not ${scale}.`);
      // The same floor as normal: a draw of 0 gives a finite value, not minus infinity.
      const u = Math.max(next(), 1e-12);
      return location - scale * Math.log(-Math.log(u));
    },
    fork,
  };
}

/** The largest count of seeds that one text gives. A longer list is an error, not a long run. */
const MAX_SEEDS = 1_000_000;

/**
 * The seeds of a run: the seeds in `given` (the text of an environment variable, for example
 * `process.env.SEED`), else the default seeds. An empty text gives the defaults.
 *
 * The text is one seed (`17`) or a list of seeds and ranges with commas (`1,3,9-11` gives 1, 3, 9, 10
 * and 11), in the order of the list. A range has two whole numbers, the low one first. An empty part, a
 * part that is not an integer and a range with the low end last are each a `RangeError`.
 *
 * The text gives 1,000,000 seeds at most. Two different seeds with the same low 32 bits give the same stream (`seedOf`), so they
 * are also a `RangeError`. A seed that the text has two times stays two times.
 */
export function seedsFrom(given: string | undefined, defaults: readonly number[]): number[] {
  if (given === undefined || given.trim() === "") return [...defaults];
  const seeds: number[] = [];
  for (const raw of given.split(",")) {
    const part = raw.trim();
    const range = /^(\d+)\s*-\s*(\d+)$/u.exec(part);
    let low = part === "" ? Number.NaN : Number(part);
    let high = low;
    if (range !== null) {
      [low, high] = [Number(range[1]), Number(range[2])];
      if (!Number.isSafeInteger(high) || high < low) throw new RangeError(`seedsFrom: the range ${part} is not low-high with two whole numbers.`);
    } else if (!Number.isSafeInteger(low)) throw new RangeError(`seedsFrom: a seed is an integer, not ${part === "" ? "an empty part" : part}.`);
    if (seeds.length + high - low >= MAX_SEEDS) throw new RangeError(`seedsFrom: the text gives more than ${MAX_SEEDS} seeds.`);
    for (let seed = low; seed <= high; seed++) seeds.push(seed);
  }
  const streams = new Map<number, number>();
  for (const seed of seeds) {
    const same = streams.get(seedOf(seed));
    if (same !== undefined && same !== seed) throw new RangeError(`seedsFrom: the seeds ${same} and ${seed} give the same stream, because their low 32 bits are the same.`);
    streams.set(seedOf(seed), seed);
  }
  return seeds;
}
