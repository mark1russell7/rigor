/**
 * The speed probe: the time of one small fixed job on this computer. Two jobs of CI on one CPU model name can have two speeds.
 * The name and the fields of `/proc/cpuinfo` do not always tell the two apart, and this time does. A record keeps it beside the CPU facts.
 * The work is on one thread and stays in the cache, so it measures the core and not the memory. It imports no Node module.
 */
import { median } from "@mark1russell7/rigor-statistics";

/** The format of a probe. Another work gets another number, because the times of two works do not compare. */
export const SPEED_PROBE_FORMAT = "speed-probe/1";

/** The iterations of the work in one round. */
const STEPS = 1_000_000;

/** The length of the table of the work, a power of 2. The table holds 8 KiB, so it stays in the first cache. */
const TABLE = 1024;

/** The result of the work. Another value means that the work changed. */
export const SPEED_PROBE_SUM = 254_931_991;

/** The time of the fixed work on one computer. */
export interface SpeedProbe {
  readonly format: typeof SPEED_PROBE_FORMAT;
  /** The median time of a round, in milliseconds. A larger value is a slower computer, or a computer with other load. */
  readonly ms: number;
  /** The shortest time of a round, in milliseconds. Other load on the computer changes it less than the median. */
  readonly fastest: number;
  /** The time of each round, in milliseconds, in the order of the rounds. */
  readonly rounds: readonly number[];
}

/** The options of `speedProbe`. */
export interface SpeedProbeOptions {
  /** The rounds that the probe keeps. The default is 15. */
  readonly rounds?: number;
  /** The rounds before them, which the probe does not keep. The default is 5. */
  readonly warmup?: number;
  /** The clock, in milliseconds. The default is `performance.now`. */
  readonly now?: () => number;
}

/** This function does the fixed work of one round: integer steps, reads and writes of a small table, and float additions. */
export function speedProbeWork(): number {
  const table = new Float64Array(TABLE);
  let state = 0x9e3779b9 | 0;
  let sum = 0;
  for (let i = 0; i < STEPS; i += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const at = state & (TABLE - 1);
    const value = (table[at] as number) * 0.5 + (state >>> 24);
    table[at] = value;
    sum += value;
  }
  return Math.round(sum);
}

/**
 * This function times the fixed work on this computer. With the default options, it takes some tens of milliseconds.
 *
 * @throws RangeError when an option is not a valid count
 * @throws Error when the work does not give its fixed result
 */
export function speedProbe(options: SpeedProbeOptions = {}): SpeedProbe {
  const { rounds = 15, warmup = 5, now = () => performance.now() } = options;
  if (!Number.isSafeInteger(rounds) || rounds < 1) throw new RangeError(`speedProbe: rounds must be a positive integer, not ${rounds}`);
  if (!Number.isSafeInteger(warmup) || warmup < 0) throw new RangeError(`speedProbe: warmup must be 0 or a positive integer, not ${warmup}`);
  const times: number[] = [];
  for (let round = -warmup; round < rounds; round += 1) {
    const start = now();
    const sum = speedProbeWork();
    const ms = now() - start;
    // The check also uses the result, so the compiler cannot remove the work
    if (sum !== SPEED_PROBE_SUM) throw new Error(`speedProbe: the work gave ${sum}, not ${SPEED_PROBE_SUM}`);
    if (round >= 0) times.push(ms);
  }
  return { format: SPEED_PROBE_FORMAT, ms: median(times), fastest: Math.min(...times), rounds: times };
}
