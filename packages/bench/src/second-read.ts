/**
 * The second read of a gate. One loud case gives a no read, and a person then starts the job again. This rule starts one
 * second read in the same job, with two times the rounds. It starts only after a no read, so a failure stays a failure.
 */
import type { GateOutcome } from "./gate.ts";

/** The factor of the rounds of a second read. */
export const SECOND_READ_FACTOR = 2;

/** The options of `readTwice`. */
export interface ReadTwiceOptions<Read> {
  /** The count of rounds of the first read, a whole number of 1 or more. */
  readonly rounds: number;
  /** This function gives the outcome of a read. */
  readonly outcomeOf: (read: Read) => GateOutcome;
  /**
   * This function tells if more rounds can decide a first read with no outcome. The default is yes.
   * For example, a case that the code does not have gives no time in a second read too.
   */
  readonly canDecide?: (first: Read) => boolean;
}

/** The result of `readTwice`. */
export interface TwiceRead<Read> {
  /** The read that decides: the second read when it exists, or else the first read. */
  readonly read: Read;
  /** The rounds of the read that decides. */
  readonly rounds: number;
  /** The first read, which had no outcome. Only a result with a second read has it. */
  readonly first?: Read;
}

/**
 * This function gives the rounds of the second read: two times the rounds after a no read, and undefined after a pass or a block.
 * A caller that cannot use `readTwice` uses this rule, for example a job that starts its second read as a new process.
 */
export function secondRounds(outcome: GateOutcome, rounds: number): number | undefined {
  if (!Number.isSafeInteger(rounds) || rounds < 1) throw new RangeError(`secondRounds: the rounds are a whole number of 1 or more, not ${rounds}.`);
  return outcome === "no read" ? rounds * SECOND_READ_FACTOR : undefined;
}

/**
 * This function starts a read, and one second read with two times the rounds when the first one is a no read.
 * - A pass or a block of the first read is final. Thus a second read does not turn a failure into a pass.
 * - The second read is final too. A second no read stays a no read, and a caller does not count it as a pass.
 * - An error of a read goes to the caller. It does not start a second read.
 *
 * The first read does not decide a case that the second read decides. But the case had two looks, so the chance of a false outcome
 * is at most two times the chance of one read.
 *
 * @param read - The read of the gate. The second call gets the rounds of the second read and the first read.
 */
export async function readTwice<Read>(read: (rounds: number, first: Read | undefined) => Read | Promise<Read>, options: ReadTwiceOptions<Read>): Promise<TwiceRead<Read>> {
  const { rounds, outcomeOf, canDecide } = options;
  secondRounds("pass", rounds);
  const first = await read(rounds, undefined);
  const more = secondRounds(outcomeOf(first), rounds);
  if (more === undefined || canDecide?.(first) === false) return { read: first, rounds };
  return { read: await read(more, first), rounds: more, first };
}
