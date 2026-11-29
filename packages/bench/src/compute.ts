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
