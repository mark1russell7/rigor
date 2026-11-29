/**
 * The compute probe: the rate of int8 multiply-adds of a computer, at each count of threads.
 * Each lane is one worker with two small vectors that stay in the cache, so the probe measures the cores, not the memory.
 * The decode of a quantized language model is a dot product of int8 values.
 * Thus the speed of a small model on a CPU has two limits: this rate and the memory bandwidth of the entry `./bandwidth`.
 * The lanes are the lanes of `./bandwidth` with the kernel `COMPUTE_LANE_SOURCE`: `browserLanes(scope, COMPUTE_LANE_SOURCE)`
 * in a browser, and `nodeLanes(COMPUTE_LANE_SOURCE)` of `./bandwidth/node` in Node. This entry imports no Node module.
 */
import { bootstrapMedian } from "@mark1russell7/rigor-statistics";
import { laneRounds, roundRates, type LaneFactory } from "./bandwidth.ts";

/** The format of a compute record. */
export const COMPUTE_FORMAT = "compute/1";

/** The options of the probe. */
export interface ComputeOptions {
  /** The count of int8 values in each vector. The default is 16384, so the two vectors of a lane hold 32 KiB. */
  readonly length?: number;
  /** The counts of threads. The default is 1, 2 and 4. */
  readonly threads?: readonly number[];
  /** The rounds of each count of threads. The default is 10. */
  readonly repeats?: number;
  /** The dot products of each lane in one round. The default is 256, so a round is long against the resolution of the clock. */
  readonly passes?: number;
  /** The rounds before the measured rounds, which the record does not keep. The default is 2. */
  readonly warmup?: number;
  /** The level of the interval. The default is 0.95. */
  readonly level?: number;
  /** The seed of the bootstrap. The default is 1. */
  readonly seed?: number | string;
}

/** The rate at one count of threads. */
export interface ComputeLevel {
  readonly threads: number;
  /** The median of the rates of the rounds, in multiply-adds per second, for all the lanes together. */
  readonly opsPerSecond: number;
  /** The bootstrap interval of the median. */
  readonly low: number;
  readonly high: number;
  readonly level: number;
  /** The rate of each round, in multiply-adds per second, in the order of the rounds. */
  readonly rounds: readonly number[];
}

/** The record of one probe. */
export interface ComputeRecord {
  readonly format: typeof COMPUTE_FORMAT;
  /** The count of int8 values in each vector. */
  readonly length: number;
  readonly passes: number;
  readonly repeats: number;
  /** The level with the largest median. */
  readonly best: ComputeLevel;
  /** The levels, in the order of the counts of threads in the options. */
  readonly levels: readonly ComputeLevel[];
}

function positiveInteger(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`compute: ${name} must be a positive integer, not ${value}`);
  return value;
}

/**
 * This function gives the level of one count of threads from the times of its rounds.
 * Each item of `times` is one round: the time of each lane, in milliseconds. The slowest lane gives the time of the round.
 */
export function computeLevel(
  threads: number,
  length: number,
  passes: number,
  times: readonly (readonly number[])[],
  options: Pick<ComputeOptions, "level" | "seed"> = {},
): ComputeLevel {
  positiveInteger("threads", threads);
  positiveInteger("length", length);
  positiveInteger("passes", passes);
  if (times.length === 0) throw new RangeError("compute: a level needs one round or more");
  const rounds = roundRates("compute", length * passes * threads, threads, times);
  const level = options.level ?? 0.95;
  const interval = bootstrapMedian(rounds, { level, seed: options.seed ?? 1 });
  return { threads, opsPerSecond: interval.estimate, low: interval.low, high: interval.high, level, rounds };
}

/**
 * This function measures the rate of int8 multiply-adds at each count of threads of the options.
 * `makeLane` must run `COMPUTE_LANE_SOURCE`. The function closes each lane, also after an error.
 * In Node, give `nodeLanes(COMPUTE_LANE_SOURCE)` of `./bandwidth/node`.
 */
export async function measureCompute(makeLane: LaneFactory, options: ComputeOptions = {}): Promise<ComputeRecord> {
  const length = positiveInteger("length", options.length ?? 16_384);
  const repeats = positiveInteger("repeats", options.repeats ?? 10);
  const passes = positiveInteger("passes", options.passes ?? 256);
  const warmup = options.warmup ?? 2;
  if (!Number.isSafeInteger(warmup) || warmup < 0) throw new RangeError(`compute: warmup must be an integer of 0 or more, not ${warmup}`);
  const counts = options.threads ?? [1, 2, 4];
  if (counts.length === 0) throw new RangeError("compute: give one count of threads or more");
  const levels: ComputeLevel[] = [];
  for (const threads of counts) {
    positiveInteger("threads", threads);
    levels.push(computeLevel(threads, length, passes, await laneRounds(makeLane, length, passes, threads, warmup, repeats), options));
  }
  const best = levels.reduce((a, b) => (b.opsPerSecond > a.opsPerSecond ? b : a));
  return { format: COMPUTE_FORMAT, length, passes, repeats, best, levels };
}

/**
 * The code of a compute lane, for a worker. It has the messages of `LANE_SOURCE` of `./bandwidth`.
 * The message `{ bytes, passes }` gives the length of the two int8 vectors. The message `"go"` runs `passes` dot products.
 * The sum of each dot product goes into the next one, so an engine cannot skip the work.
 */
export const COMPUTE_LANE_SOURCE: string = `
let a, b, passes = 1, sum = 0;
const dot = () => {
  let s = sum;
  for (let i = 0; i < a.length; i++) s = (s + a[i] * b[i]) | 0;
  return s;
};
listen((message) => {
  if (message === "go") {
    const start = performance.now();
    for (let p = 0; p < passes; p++) sum = dot() & 0xff;
    post(performance.now() - start);
    return;
  }
  passes = message.passes;
  a = new Int8Array(message.bytes);
  b = new Int8Array(message.bytes);
  for (let i = 0; i < a.length; i++) { a[i] = (i * 37) % 255 - 127; b[i] = (i * 91) % 255 - 127; }
  sum = dot() & 0xff;
  post("ready");
});
`;

/** This function gives the unsigned LEB128 bytes of a count, the form of each size in a WebAssembly module. */
function leb(value: number): number[] {
  const bytes: number[] = [];
  do {
    const low = value & 0x7f;
    value >>>= 7;
    bytes.push(value === 0 ? low : low | 0x80);
  } while (value !== 0);
  return bytes;
}

/** This function gives one section of a WebAssembly module: its id, its size and its bytes. */
function section(id: number, body: readonly number[]): number[] {
  return [id, ...leb(body.length), ...body];
}

/** The SIMD instructions of the kernel: the prefix 0xfd and the opcode as LEB128. */
const SIMD = {
  load: [0xfd, 0x00],
  extractLane: [0xfd, 0x1b],
  extendLow: [0xfd, 0x87, 0x01],
  extendHigh: [0xfd, 0x88, 0x01],
  add: [0xfd, 0xae, 0x01],
  dot: [0xfd, 0xba, 0x01],
} as const;

/**
 * This function gives the bytes of the module of the SIMD lane. The module imports the memory `m.mem` and exports `dot(n, seed)`.
 * `dot` reads the int8 vectors at the offsets 0 and `n`. `n` is a multiple of 16 and 16 or more.
 * Each step widens 16 int8 values of each vector to int16 and adds two `i32x4.dot_i16x8_s` products.
 * The result is `seed` plus the dot product, modulo 2^32. The scalar kernel of `COMPUTE_LANE_SOURCE` gives the same value.
 */
function simdModule(): number[] {
  const [n, seed, i, acc, va, vb] = [0, 1, 2, 3, 4, 5];
  const get = (local: number) => [0x20, local];
  const set = (local: number) => [0x21, local];
  const load = [...SIMD.load, 0x04, 0x00];
  const body = [
    // The locals: one i32 (the index) and three v128 (the sum and the two vectors). WebAssembly sets each local to 0.
    0x02, 0x01, 0x7f, 0x03, 0x7b,
    0x03, 0x40, // loop
    ...get(i), ...load, ...set(va),
    ...get(i), ...get(n), 0x6a, ...load, ...set(vb),
    ...get(acc),
    ...get(va), ...SIMD.extendLow, ...get(vb), ...SIMD.extendLow, ...SIMD.dot, ...SIMD.add,
    ...get(va), ...SIMD.extendHigh, ...get(vb), ...SIMD.extendHigh, ...SIMD.dot, ...SIMD.add,
    ...set(acc),
    ...get(i), 0x41, 0x10, 0x6a, 0x22, i, // i += 16, and keep i on the stack
    ...get(n), 0x49, 0x0d, 0x00, // repeat while i < n
    0x0b, // end of the loop
    ...get(seed),
    ...[0, 1, 2, 3].flatMap((lane) => [...get(acc), ...SIMD.extractLane, lane, 0x6a]),
    0x0b, // end of the function
  ];
  return [
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, [0x01, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f]), // the type (i32, i32) -> i32
    ...section(2, [0x01, 0x01, 0x6d, 0x03, 0x6d, 0x65, 0x6d, 0x02, 0x00, 0x01]), // the import m.mem, a memory of 1 page or more
    ...section(3, [0x01, 0x00]),
    ...section(7, [0x01, 0x03, 0x64, 0x6f, 0x74, 0x00, 0x00]), // the export "dot"
    ...section(10, [0x01, ...leb(body.length), ...body]),
  ];
}

/**
 * The bytes of the WebAssembly module of `COMPUTE_SIMD_LANE_SOURCE`.
 * `WebAssembly.validate(new Uint8Array(COMPUTE_SIMD_WASM))` tells if an engine has WebAssembly SIMD.
 */
export const COMPUTE_SIMD_WASM: readonly number[] = Object.freeze(simdModule());

/**
 * The code of a compute lane that uses WebAssembly SIMD, with the messages of `COMPUTE_LANE_SOURCE`.
 * The kernel widens int8 to int16 and uses `i32x4.dot_i16x8_s`, as the WebAssembly builds of `llama.cpp` do.
 * Thus it measures the int8 rate of the code that runs a model in a browser. The length must be a multiple of 16.
 * A page needs `'wasm-unsafe-eval'` in its `script-src`.
 */
export const COMPUTE_SIMD_LANE_SOURCE: string = `
const wasm = new Uint8Array([${COMPUTE_SIMD_WASM.join(",")}]);
let dot, a, passes = 1, sum = 0;
listen((message) => {
  if (message === "go") {
    const start = performance.now();
    for (let p = 0; p < passes; p++) sum = dot(a.length, sum) & 0xff;
    post(performance.now() - start);
    return;
  }
  if (message.bytes < 16 || message.bytes % 16 !== 0) throw new RangeError("compute: the SIMD lane needs a length that is a multiple of 16");
  passes = message.passes;
  const memory = new WebAssembly.Memory({ initial: Math.ceil((2 * message.bytes) / 65536) });
  dot = new WebAssembly.Instance(new WebAssembly.Module(wasm), { m: { mem: memory } }).exports.dot;
  a = new Int8Array(memory.buffer, 0, message.bytes);
  const b = new Int8Array(memory.buffer, message.bytes, message.bytes);
  for (let i = 0; i < a.length; i++) { a[i] = (i * 37) % 255 - 127; b[i] = (i * 91) % 255 - 127; }
  sum = dot(a.length, sum) & 0xff;
  post("ready");
});
`;
