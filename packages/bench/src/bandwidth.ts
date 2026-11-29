/**
 * The memory bandwidth probe: the copy bandwidth of a computer, in bytes per second, at each count of threads.
 * Each lane is one worker with its own two buffers. All lanes copy at the same signal, and the slowest lane gives the time of the round.
 * A copy reads the buffer and writes the buffer, so it moves two times its size, as STREAM counts it.
 * This entry imports no Node module, so it also runs in a browser. The entry `./bandwidth/node` has the lanes of Node.
 */
import { bootstrapMedian } from "@mark1russell7/rigor-statistics";

/** The format of a bandwidth record. */
export const BANDWIDTH_FORMAT = "bandwidth/1";

/** One worker of the probe. It holds two buffers, and copies the first into the second `passes` times in each round. */
export interface BandwidthLane {
  /** This function copies the buffers one time for each pass, and gives the time of the copies in milliseconds. */
  readonly round: () => Promise<number>;
  readonly close: () => Promise<void>;
}

/** This function makes one lane with buffers of `bytes` bytes, and copies them one time before it gives the lane. */
export type LaneFactory = (bytes: number, passes: number) => Promise<BandwidthLane>;

/** The options of the probe. */
export interface BandwidthOptions {
  /**
   * The size of each buffer, in bytes. The default is 64 MiB, so each lane holds 128 MiB.
   * Give a buffer larger than the last cache level of the computer, or the probe measures the cache.
   */
  readonly bytes?: number;
  /** The counts of threads. The default is 1, 2 and 4. One thread often does not fill the memory bus. */
  readonly threads?: readonly number[];
  /** The rounds of each count of threads. The default is 10. */
  readonly repeats?: number;
  /** The copies of each lane in one round. The default is 4, so a round is long against the resolution of the clock. */
  readonly passes?: number;
  /** The rounds before the measured rounds, which the record does not keep. The default is 2. */
  readonly warmup?: number;
  /** The level of the interval. The default is 0.95. */
  readonly level?: number;
  /** The seed of the bootstrap. The default is 1. */
  readonly seed?: number | string;
}

/** The bandwidth at one count of threads. */
export interface BandwidthLevel {
  readonly threads: number;
  /** The median of the bandwidths of the rounds, in bytes per second. */
  readonly bytesPerSecond: number;
  /** The bootstrap interval of the median. */
  readonly low: number;
  readonly high: number;
  readonly level: number;
  /** The bandwidth of each round, in bytes per second, in the order of the rounds. */
  readonly rounds: readonly number[];
}

/** The record of one probe. */
export interface BandwidthRecord {
  readonly format: typeof BANDWIDTH_FORMAT;
  /** The size of each buffer, in bytes. */
  readonly bytes: number;
  readonly passes: number;
  readonly repeats: number;
  /** The level with the largest median. */
  readonly best: BandwidthLevel;
  /** The levels, in the order of the counts of threads in the options. */
  readonly levels: readonly BandwidthLevel[];
}

function positiveInteger(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`bandwidth: ${name} must be a positive integer, not ${value}`);
  return value;
}

/**
 * This function gives the level of one count of threads from the times of its rounds.
 * Each item of `times` is one round: the time of each lane, in milliseconds. The slowest lane gives the time of the round.
 */
export function bandwidthLevel(
  threads: number,
  bytes: number,
  passes: number,
  times: readonly (readonly number[])[],
  options: Pick<BandwidthOptions, "level" | "seed"> = {},
): BandwidthLevel {
  positiveInteger("threads", threads);
  positiveInteger("bytes", bytes);
  positiveInteger("passes", passes);
  if (times.length === 0) throw new RangeError("bandwidth: a level needs one round or more");
  const rounds = roundRates("bandwidth", 2 * bytes * passes * threads, threads, times);
  const level = options.level ?? 0.95;
  const interval = bootstrapMedian(rounds, { level, seed: options.seed ?? 1 });
  return { threads, bytesPerSecond: interval.estimate, low: interval.low, high: interval.high, level, rounds };
}

/**
 * This function gives the rate of each round, in units per second. The rate is the work of all the lanes divided by the time of the slowest lane.
 * The probes of this package use it. The work is the bytes of a round for `./bandwidth`, and the multiply-adds for `./compute`.
 *
 * @param probe - The name of the probe in the text of an error.
 */
export function roundRates(probe: string, work: number, threads: number, times: readonly (readonly number[])[]): number[] {
  return times.map((lanes, index) => {
    if (lanes.length !== threads) throw new RangeError(`${probe}: round ${index} has ${lanes.length} times, not ${threads}`);
    const slowest = Math.max(...lanes);
    if (!(slowest > 0) || !Number.isFinite(slowest)) throw new RangeError(`${probe}: round ${index} has a time that is not a positive number`);
    return work / (slowest / 1000);
  });
}

/**
 * This function runs the rounds of one count of threads: `warmup` rounds, then `repeats` rounds, on `threads` lanes.
 * It gives the time of each lane in each measured round, in milliseconds. It closes each lane, also after an error.
 */
export async function laneRounds(
  makeLane: LaneFactory,
  size: number,
  passes: number,
  threads: number,
  warmup: number,
  repeats: number,
): Promise<number[][]> {
  const lanes: BandwidthLane[] = [];
  try {
    for (let i = 0; i < threads; i++) lanes.push(await makeLane(size, passes));
    const times: number[][] = [];
    for (let r = 0; r < warmup + repeats; r++) {
      const round = await Promise.all(lanes.map((lane) => lane.round()));
      if (r >= warmup) times.push(round);
    }
    return times;
  } finally {
    await Promise.all(lanes.map((lane) => lane.close()));
  }
}

/**
 * This function measures the copy bandwidth at each count of threads of the options, with the lanes of `makeLane`.
 * It closes each lane, also after an error.
 */
export async function measureBandwidth(makeLane: LaneFactory, options: BandwidthOptions = {}): Promise<BandwidthRecord> {
  const bytes = positiveInteger("bytes", options.bytes ?? 64 * 1024 * 1024);
  const repeats = positiveInteger("repeats", options.repeats ?? 10);
  const passes = positiveInteger("passes", options.passes ?? 4);
  const warmup = options.warmup ?? 2;
  if (!Number.isSafeInteger(warmup) || warmup < 0) throw new RangeError(`bandwidth: warmup must be an integer of 0 or more, not ${warmup}`);
  const counts = options.threads ?? [1, 2, 4];
  if (counts.length === 0) throw new RangeError("bandwidth: give one count of threads or more");
  const levels: BandwidthLevel[] = [];
  for (const threads of counts) {
    positiveInteger("threads", threads);
    levels.push(bandwidthLevel(threads, bytes, passes, await laneRounds(makeLane, bytes, passes, threads, warmup, repeats), options));
  }
  const best = levels.reduce((a, b) => (b.bytesPerSecond > a.bytesPerSecond ? b : a));
  return { format: BANDWIDTH_FORMAT, bytes, passes, repeats, best, levels };
}

/**
 * The code of a lane, for a worker. The adapter gives `post` and `listen`, the two ends of the channel.
 * It is a text, not a function, because a tool of coverage or mutation changes the text of a function.
 * The messages are `{ bytes, passes }` (the answer is `"ready"`) and `"go"` (the answer is the time in milliseconds).
 */
export const LANE_SOURCE: string = `
let source, target, passes = 1;
listen((message) => {
  if (message === "go") {
    const start = performance.now();
    for (let i = 0; i < passes; i++) target.set(source);
    post(performance.now() - start);
    return;
  }
  passes = message.passes;
  source = new Uint8Array(message.bytes).fill(1);
  target = new Uint8Array(message.bytes);
  target.set(source);
  post("ready");
});
`;

/** The two ends of the channel of one worker, as an adapter gives them. */
export interface LaneChannel {
  readonly send: (message: unknown) => void;
  /** This function gives the next message of the worker. */
  readonly next: () => Promise<unknown>;
  readonly close: () => Promise<void>;
}

/** This function makes a lane over a channel to a worker that runs `LANE_SOURCE`. */
export async function laneOver(channel: LaneChannel, bytes: number, passes: number): Promise<BandwidthLane> {
  channel.send({ bytes, passes });
  const ready = await channel.next();
  if (ready !== "ready") {
    await channel.close();
    throw new Error(`bandwidth: the worker answered ${String(ready)}, not ready`);
  }
  return {
    round: async () => {
      channel.send("go");
      const ms = await channel.next();
      if (typeof ms !== "number") throw new Error(`bandwidth: the worker answered ${String(ms)}, not a time`);
      return ms;
    },
    close: channel.close,
  };
}

/** This function gives a queue of the messages of a worker: `push` takes each message, and `next` gives them in order. */
export function messageQueue(): { readonly push: (message: unknown) => void; readonly fail: (error: unknown) => void; readonly next: () => Promise<unknown> } {
  const waiting: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
  const held: unknown[] = [];
  let failure: { error: unknown } | undefined;
  return {
    push: (message) => {
      const reader = waiting.shift();
      if (reader === undefined) held.push(message);
      else reader.resolve(message);
    },
    fail: (error) => {
      failure = { error };
      for (const reader of waiting.splice(0)) reader.reject(error);
    },
    next: () => {
      if (held.length > 0) return Promise.resolve(held.shift());
      if (failure !== undefined) return Promise.reject(failure.error);
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
  };
}

/** The part of a browser `Worker` that the probe uses. */
export interface BrowserWorker {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: { readonly message: string }) => void) | null;
}

/** The classes of a page that the probe uses: `Worker`, `Blob` and `URL`. */
export interface BrowserScope {
  readonly Worker: new (url: string) => BrowserWorker;
  readonly Blob: new (parts: string[], options: { readonly type: string }) => unknown;
  readonly URL: { createObjectURL(blob: unknown): string; revokeObjectURL(url: string): void };
}

/**
 * The lanes of a browser: each lane is a `Worker` of a Blob URL that runs `LANE_SOURCE`.
 * The function takes the classes of the page, so a test can give other classes.
 * The kernel `source` is `LANE_SOURCE` by default. The compute probe gives `COMPUTE_LANE_SOURCE` of `./compute`.
 */
export function browserLanes(scope: BrowserScope = globalThis as unknown as BrowserScope, source: string = LANE_SOURCE): LaneFactory {
  const code = `const post = (m) => self.postMessage(m); const listen = (f) => { self.onmessage = (e) => f(e.data); };\n${source}`;
  return async (bytes, passes) => {
    const url = scope.URL.createObjectURL(new scope.Blob([code], { type: "text/javascript" }));
    const worker = new scope.Worker(url);
    const queue = messageQueue();
    worker.onmessage = (event) => queue.push(event.data);
    worker.onerror = (event) => queue.fail(new Error(`bandwidth: the worker failed: ${event.message}`));
    return laneOver(
      {
        send: (message) => worker.postMessage(message),
        next: queue.next,
        close: async () => {
          worker.terminate();
          scope.URL.revokeObjectURL(url);
        },
      },
      bytes,
      passes,
    );
  };
}
