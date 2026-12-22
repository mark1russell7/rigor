/**
 * The ratchet of a measure over time. A gate holds a gain with it. The level of the measure moves only in the direction
 * of a gain. A reading that is worse than the level beyond the noise is a loss.
 *
 * - The level: the first level is the median of the first `window` readings. After that, the median of each `window`
 *   readings in a row can move the level. It moves the level only when it is better than the level beyond the band. So
 *   the level does not follow the noise up, and it does not move in the direction of a loss.
 * - The noise: the robust standard deviation of one reading. It comes from the differences of the readings in a row
 *   (`robustScale` of the differences, divided by the square root of 2). A step of the level is one large difference, so
 *   it does not make the band much wider. The MAD is from the median of the differences, so a steady trend is not noise.
 * - The band: `k` times the noise, and not less than the margin of practical effect.
 * - The value: the median of the `recent` newest readings. With the default 1, one bad reading is a loss at once.
 *
 * Each step of the level uses only the readings up to its own reading. Thus a new reading does not change an earlier step.
 * To accept a worse level, start a new record and state the reason of the new start.
 */
import { median } from "./describe.ts";
import { robustScale } from "./outlier.ts";

/** The default count of readings in a row whose median sets the level */
export const RATCHET_WINDOW = 5;

/** The default count of noise standard deviations in the band: 3, as the limits of a speed gate in rigor-bench */
export const RATCHET_K = 3;

/** The options of `ratchet` */
export interface RatchetOptions {
  /** "higher" (the default): a larger value is a gain. "lower": a smaller value is a gain, as for a time or a share of errors. */
  readonly better?: "higher" | "lower";
  /** The count of readings in a row whose median can set the level. It is a whole number of 3 or more. The default is 5. */
  readonly window?: number;
  /** The count of the newest readings whose median is the value of the verdict, from 1 to `window`. The default is 1. */
  readonly recent?: number;
  /** The count of noise standard deviations in the band. It is a finite number above 0. The default is 3. */
  readonly k?: number;
  /**
   * The margin of practical effect, in the units of the readings. The band is not narrower than the margin. Give the
   * reason of the margin from the problem of the user. The default is 0: no margin.
   */
  readonly margin?: number;
}

/**
 * The state of the value against the level. "gain": the value is better than the level beyond the band (the level moves
 * when the median of a window is better too). "loss": the value is worse than the level beyond the band. "hold": the
 * value is in the band. "too-few": the record has fewer readings than `window`, so it has no level yet.
 */
export type RatchetState = "gain" | "hold" | "loss" | "too-few";

/** The first level of a record, or a move of the level */
export interface RatchetStep {
  /** The index of the newest reading of the window that set the level */
  readonly at: number;
  /** The level from that reading. */
  readonly level: number;
  /** The band at that reading */
  readonly band: number;
}

/** The verdict of a ratchet on a record of readings */
export interface Ratchet {
  /** The count of readings */
  readonly n: number;
  /** The verdict on the newest readings. */
  readonly state: RatchetState;
  /** The median of the `recent` newest readings, or of each reading when the record has fewer */
  readonly value: number;
  /** The level, or null when the state is "too-few" */
  readonly level: number | null;
  /** The robust standard deviation of one reading, from each reading of the record, or null when the state is "too-few" */
  readonly noise: number | null;
  /** The larger of `k * noise` and the margin, or null when the state is "too-few" */
  readonly band: number | null;
  /** The level minus the band when higher is better, or plus the band when lower is better. A value past it is a loss. */
  readonly limit: number | null;
  /** The first level and each move of the level, from the oldest */
  readonly steps: readonly RatchetStep[];
}

interface Checked {
  /** 1 when higher is better, and -1 when lower is better */
  readonly sign: 1 | -1;
  readonly window: number;
  readonly recent: number;
  readonly k: number;
  readonly margin: number;
}

/** This function refuses an empty record, a reading that is not finite and a bad option. */
function checked(values: readonly number[], options: RatchetOptions): Checked {
  if (values.length === 0) throw new RangeError("ratchet: the record is empty.");
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) throw new RangeError(`ratchet: reading ${i} is a finite number, not ${v}.`);
  });
  const better = options.better ?? "higher";
  if (better !== "higher" && better !== "lower") throw new RangeError(`ratchet: better is "higher" or "lower", not ${String(better)}.`);
  const window = options.window ?? RATCHET_WINDOW;
  if (!(Number.isInteger(window) && window >= 3)) throw new RangeError(`ratchet: the window is a whole number of 3 or more, not ${window}.`);
  const recent = options.recent ?? 1;
  if (!(Number.isInteger(recent) && recent >= 1 && recent <= window)) throw new RangeError(`ratchet: recent is a whole number from 1 to the window ${window}, not ${recent}.`);
  const k = options.k ?? RATCHET_K;
  if (!(Number.isFinite(k) && k > 0)) throw new RangeError(`ratchet: k is a finite number above 0, not ${k}.`);
  const margin = options.margin ?? 0;
  if (!(Number.isFinite(margin) && margin >= 0)) throw new RangeError(`ratchet: the margin is a finite number of 0 or more, not ${margin}.`);
  return { sign: better === "higher" ? 1 : -1, window, recent, k, margin };
}

/** The robust standard deviation of one reading, from the differences of the readings 0 to `end`. `end` is 2 or more. */
function noiseTo(values: readonly number[], end: number): number {
  const differences: number[] = [];
  for (let j = 0; j < end; j++) differences.push(values[j + 1]! - values[j]!);
  return robustScale(differences) / Math.SQRT2;
}

/**
 * This function gives the ratchet of a record of readings of one measure, from the oldest reading. The comment of the
 * module tells the level, the noise, the band and the value. The time grows as `n` times `n log n` in the worst case,
 * because each candidate step reads the noise of its readings. It is approximately 0.15 s for 1,000 readings.
 */
export function ratchet(values: readonly number[], options: RatchetOptions = {}): Ratchet {
  const { sign, window, recent, k, margin } = checked(values, options);
  const n = values.length;
  const value = median(values.slice(Math.max(0, n - recent)));
  if (n < window) return { n, state: "too-few", value, level: null, noise: null, band: null, limit: null, steps: [] };
  const bandTo = (end: number): number => Math.max(k * noiseTo(values, end), margin);
  const steps: RatchetStep[] = [{ at: window - 1, level: median(values.slice(0, window)), band: bandTo(window - 1) }];
  for (let i = window; i < n; i++) {
    const level = steps[steps.length - 1]!.level;
    const middle = median(values.slice(i - window + 1, i + 1));
    const gain = sign * (middle - level);
    // The band is never less than the margin, so a gain of the margin or less is never a step.
    if (gain <= margin) continue;
    const band = bandTo(i);
    if (gain > band) steps.push({ at: i, level: middle, band });
  }
  const level = steps[steps.length - 1]!.level;
  const noise = noiseTo(values, n - 1);
  const band = Math.max(k * noise, margin);
  const change = sign * (value - level);
  const state: RatchetState = change < -band ? "loss" : change > band ? "gain" : "hold";
  return { n, state, value, level, noise, band, limit: level - sign * band, steps };
}
