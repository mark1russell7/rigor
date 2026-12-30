/**
 * A generator with 128 bits of state, for work with long streams or with many streams.
 *
 * The generator is sfc32, of the PractRand library. The state of each stream comes from the SHA-256 hash of the seed and of all the
 * labels of the stream. Thus the streams are not windows of one short cycle, as the streams of mulberry32 are.
 * It is not for cryptography.
 */
import { sha256Hex } from "./hash.ts";
import { deriveSeed, drawsOf, seedOf, type Random, type Source } from "./random.ts";

/** The first draws of a stream that no caller gets. They mix the state. */
const WARM_UP = 12;

/** This function gives the generator sfc32 from the 128 bits of its state, as a source of 32-bit integers. */
function sfc32(a: number, b: number, c: number, counter: number): () => number {
  return () => {
    const t = (((a + b) | 0) + counter) | 0;
    counter = (counter + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + t) | 0;
    return t >>> 0;
  };
}

/** This function gives the source of the stream at the path of `labels` under `seed`. Each number has 53 bits, from two draws. */
function wideSource(seed: number, labels: readonly string[]): Source {
  const hash = sha256Hex(`rigor-generators wide ${JSON.stringify([seed, ...labels])}`);
  const word = (i: number): number => Number.parseInt(hash.slice(8 * i, 8 * i + 8), 16) | 0;
  const draw = sfc32(word(0), word(1), word(2), word(3));
  for (let i = 0; i < WARM_UP; i++) draw();
  return () => {
    const high = draw();
    return (high * 2097152 + (draw() >>> 11)) / 9007199254740992;
  };
}

/**
 * This function gives a generator with the draws of `random`, from a source with 128 bits of state. Use it when the limits of the
 * default source matter: many streams, long streams, or numbers with 53 bits.
 *
 * - The numbers are not those of `random` for the same seed. A record of `random` does not stay equal after a move to this function.
 * - `next` gives a multiple of 2^-53. A stream repeats after 2^32 draws or more, and after approximately 2^127 draws on average.
 * - The state of a fork comes from the seed and from the full path of its labels. Its field `seed` is only a name of 32 bits.
 *   Thus two paths have different streams. To replay a fork, start at the seed of the root, and fork with the same labels.
 * - The root has a 32-bit seed, as in `random`. Thus there are 2^32 roots, and a text seed is read by its hash of 32 bits.
 */
export function wideRandom(seed: number | string): Random {
  const root = seedOf(seed);
  const stream = (own: number, labels: readonly string[]): Random => drawsOf(wideSource(root, labels), own, (label) => stream(deriveSeed(own, label), [...labels, label]));
  return stream(root, []);
}
