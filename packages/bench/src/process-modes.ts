/**
 * The two modes of a case in `processVerdict`. Some cases give two groups of quiet reads, because the engine takes one of two
 * paths in each process. The median of such a case goes from one group to the other by chance. So one limit on the median
 * holds the distance of the two groups, and a real change below that distance goes through.
 *
 * With two modes, each group has its own limit on its own median, and the count of reads in the upper group has a limit.
 */
import { type TwoModesOptions, type TwoModesTest, median, twoModesTest } from "@mark1russell7/rigor-statistics";
import { type RunLimit, runLimit } from "./run-limit.ts";
import { type SlowCount, countLimit } from "./count-limit.ts";

/** The two modes in the limits of a case. The field `limit` of `ProcessLimits` is then the limit of the upper mode. */
export interface ModeLimits {
  /** The ratio between the two modes. A read above it is in the upper mode. */
  readonly cut: number;
  /** The largest median ratio of the reads in the lower mode. */
  readonly lower: number;
  /** The largest count of valid processes in the upper mode. */
  readonly maxUpper: number;
}

/** The reads of one mode in a verdict. */
export interface ModeReads {
  readonly limit: number;
  /** The count of the valid processes in the mode. */
  readonly count: number;
  /** The share of the valid processes in the mode, or 0 when there are none. */
  readonly share: number;
  /** The median ratio of the mode, or undefined when the mode has no read. */
  readonly median: number | undefined;
}

/** The two modes in the verdict of a case. */
export interface CaseModes {
  readonly cut: number;
  readonly maxUpper: number;
  readonly lower: ModeReads;
  readonly upper: ModeReads;
}

/** This function gives the two modes of the ratios of a case. */
export function caseModes(ratios: readonly number[], modes: ModeLimits, upperLimit: number): CaseModes {
  const reads = (own: readonly number[], limit: number): ModeReads => ({
    limit,
    count: own.length,
    share: ratios.length === 0 ? 0 : own.length / ratios.length,
    median: own.length === 0 ? undefined : median(own),
  });
  return {
    cut: modes.cut,
    maxUpper: modes.maxUpper,
    lower: reads(
      ratios.filter((r) => r <= modes.cut),
      modes.lower,
    ),
    upper: reads(
      ratios.filter((r) => r > modes.cut),
      upperLimit,
    ),
  };
}

/** This function examines the modes of the limits of one case. */
export function checkModes(modes: ModeLimits, upperLimit: number, name: string): void {
  const where = `of the case ${JSON.stringify(name)}`;
  if (!(Number.isFinite(modes.cut) && modes.cut > 0)) throw new RangeError(`processVerdict: the cut ${where} is a finite number above 0, not ${modes.cut}.`);
  if (!(Number.isFinite(modes.lower) && modes.lower > 0)) throw new RangeError(`processVerdict: the lower limit ${where} is a finite number above 0, not ${modes.lower}.`);
  if (!(upperLimit > modes.cut)) throw new RangeError(`processVerdict: the limit ${where} is the limit of its upper mode, so it is above the cut ${modes.cut}, not ${upperLimit}.`);
  if (!(Number.isInteger(modes.maxUpper) && modes.maxUpper >= 0)) throw new RangeError(`processVerdict: maxUpper ${where} is a whole number of 0 or more, not ${modes.maxUpper}.`);
}

/** The derivation of the two modes of a case from its jobs. */
export interface ModesFit {
  /** The held-out test of two modes over the logs of the ratios, with one group for each job. */
  readonly test: TwoModesTest;
  /** The modes and the limits, when the test shows two modes and each mode has enough jobs. */
  readonly found?: {
    readonly limits: ModeLimits;
    /** The limit of each mode from the medians of the jobs in the mode. */
    readonly lower: RunLimit;
    readonly upper: RunLimit;
    /** The count of the reads in the upper mode, with its limit. */
    readonly share: SlowCount;
  };
  /** The reason of the result, in one sentence. */
  readonly reason: string;
}

/**
 * This function tests the used ratios of each job for two modes, and gives the limits of the modes. The limit of a mode is
 * `runLimit` of the job medians in the mode. It gives no limits when a mode has reads in fewer than `minimum` jobs.
 */
export function modesFit(used: readonly (readonly number[])[], options: { readonly k: number; readonly minimum: number; readonly digits: number; readonly z: number; readonly risk: number; readonly test: TwoModesOptions }): ModesFit {
  const { k, minimum, digits, z, risk } = options;
  const test = twoModesTest(
    used.map((ratios) => ratios.map((r) => Math.log(r))),
    options.test,
  );
  if (!test.twoModes) return { test, reason: test.reason };
  const scale = 10 ** digits;
  const cut = Math.round(Math.exp(test.fit.cut) * scale) / scale;
  const medians = (keep: (ratio: number) => boolean): number[] =>
    used.flatMap((ratios) => {
      const own = ratios.filter(keep);
      return own.length === 0 ? [] : [median(own)];
    });
  const low = medians((r) => r <= cut);
  const high = medians((r) => r > cut);
  if (Math.min(low.length, high.length) < minimum) {
    return { test, reason: `The values have two modes, but the lower mode has reads in ${low.length} jobs and the upper mode in ${high.length}. Each mode needs ${minimum} jobs.` };
  }
  const lower = runLimit(low, { minimum, digits });
  const upper = runLimit(high, { minimum, digits });
  const all = used.flat();
  const share = countLimit(all.filter((r) => r > cut).length, all.length, { k, z, risk });
  return { test, found: { limits: { cut, lower: lower.limit, maxUpper: share.maxSlow }, lower, upper, share }, reason: test.reason };
}
