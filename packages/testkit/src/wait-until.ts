/**
 * A wait of a test until a condition holds, with a time limit. The error of a wait that ends at its limit names the
 * condition, the count of the reads and the last value. Thus the report of a failed CI run tells how far the program came.
 *
 * - A read holds when it gives a value that is not `false`, `null` or `undefined`. The values `0` and `""` hold.
 * - With `accept`, a read holds when `accept` gives true for its value. The error then has the last value that it refused.
 * - The wait reads one time more at the limit. Thus a slow computer that is late with a timer does not fail a condition
 *   that holds.
 *
 * The entry imports no `node:` module, so it also runs in a browser.
 */
import { errorChain } from "@mark1russell7/text/chain";
import { truncate } from "@mark1russell7/text/length";

/** The clock of a wait. */
export interface WaitClock {
  /** This function gives the time in ms. */
  now(): number;
  /** This function waits for `ms`. A test clock moves its time in this function. */
  sleep(ms: number): unknown;
}

/** The options of `waitUntil`. */
export interface WaitOptions {
  /** The name of the condition in the error, for example `the second row`. The default is `the condition`. */
  readonly what?: string;
  /** The limit in ms. The default is 5 000. */
  readonly timeoutMs?: number;
  /** The time in ms between two reads. The default is 10. */
  readonly pollMs?: number;
  /**
   * With `true`, a read that throws is a read that does not hold, and the wait reads again. The error at the limit then has
   * the last thrown value as its `cause`. With `false` (the default), a read that throws ends the wait with its error.
   */
  readonly retryErrors?: boolean;
  /**
   * The clock of the limit and of the time between two reads. The default is the real time, also when the test puts fake
   * timers in the global object after the import of this entry.
   */
  readonly clock?: WaitClock;
}

/** The options of `waitUntil` with a condition on the value. */
export interface AcceptOptions<T> extends WaitOptions {
  /** This function tells if the value of a read ends the wait. */
  readonly accept: (value: T) => boolean;
}

/** The value of a read that holds: `T` without `false`, `null` and `undefined`. */
export type Held<T> = Exclude<T, false | null | undefined>;

/** The error of a wait that came to its limit. */
export class WaitTimeoutError extends Error {
  /** The name of the condition. */
  readonly what: string;
  /** The value of the last read that ended with a value, or `undefined` when no read did. */
  readonly last: unknown;
  /** The count of the reads. */
  readonly reads: number;
  /** The time in ms of the wait. */
  readonly waitedMs: number;

  constructor(message: string, details: { what: string; last: unknown; reads: number; waitedMs: number }, options?: ErrorOptions) {
    super(message, options);
    this.name = "WaitTimeoutError";
    this.what = details.what;
    this.last = details.last;
    this.reads = details.reads;
    this.waitedMs = details.waitedMs;
  }
}

/** The message of an error holds this number of the characters of the last value. */
const MESSAGE_VALUE_LIMIT = 2_000;

/** A read has this time in ms, also when it starts near the limit of the wait. */
const READ_MS = 1_000;

/** The timers of the platform at the import. Fake timers of a test do not stop the wait. */
const startTimer = globalThis.setTimeout;
const stopTimer = globalThis.clearTimeout;
const monotonic = performance.now.bind(performance);

const REAL: WaitClock = {
  now: monotonic,
  sleep: (ms) => new Promise<void>((resolve) => void startTimer(resolve, ms)),
};

/** The result of one read. */
type Read<T> = { readonly value: T } | { readonly error: unknown } | "late";

/**
 * This function reads until the value holds, and gives that value. It rejects with a `WaitTimeoutError` at the limit.
 *
 * On the real clock, a read that gives no answer ends at the limit, and not before 1 s. With a clock of the caller, a read
 * has no limit of its own.
 */
export function waitUntil<T>(read: () => T | PromiseLike<T>, options: AcceptOptions<T>): Promise<T>;
export function waitUntil<T>(read: () => T | PromiseLike<T>, options?: WaitOptions): Promise<Held<T>>;
export async function waitUntil<T>(read: () => T | PromiseLike<T>, options: WaitOptions & { readonly accept?: (value: T) => boolean } = {}): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const pollMs = options.pollMs ?? 10;
  if (!(Number.isFinite(timeoutMs) && timeoutMs >= 0)) throw new RangeError(`waitUntil: timeoutMs must be a number of ms from 0, not ${String(timeoutMs)}.`);
  if (!(Number.isFinite(pollMs) && pollMs > 0)) throw new RangeError(`waitUntil: pollMs must be a positive number of ms, not ${String(pollMs)}.`);
  const what = options.what ?? "the condition";
  const clock = options.clock ?? REAL;
  const accept = options.accept ?? ((value: T): boolean => value !== undefined && value !== null && value !== false);

  const start = clock.now();
  let reads = 0;
  let slept = 0;
  let last: T | undefined;
  let result: Read<T>;
  for (;;) {
    const left = timeoutMs - (clock.now() - start);
    reads += 1;
    result = await one(read, options.clock === undefined ? Math.max(left, READ_MS) : undefined);
    if (result !== "late") {
      if ("value" in result) {
        last = result.value;
        if (accept(result.value)) return result.value;
      } else if (options.retryErrors !== true) throw result.error;
    }
    const waited = clock.now() - start;
    // The read that started at the limit or after it is the last one
    if (left <= 0 || result === "late") break;
    if (waited === 0 && slept >= timeoutMs) throw new RangeError(`waitUntil: the clock did not move in ${slept} ms of sleep.`);
    const step = Math.min(pollMs, Math.max(timeoutMs - waited, 0));
    slept += step;
    await clock.sleep(step);
  }

  const waitedMs = clock.now() - start;
  const end =
    result === "late" ? "The last read gave no answer." : "error" in result ? `The last read threw this error: ${truncate(errorChain(result.error), MESSAGE_VALUE_LIMIT)}` : `The last value was ${shown(result.value)}.`;
  throw new WaitTimeoutError(
    `The test waited ${Math.round(waitedMs)} ms for ${what}, and read it ${reads} times. ${end}`,
    { what, last, reads, waitedMs },
    result !== "late" && "error" in result ? { cause: result.error } : undefined,
  );
}

/** This function reads one time. With a limit, a read that gives no answer in `limitMs` is late. */
async function one<T>(read: () => T | PromiseLike<T>, limitMs: number | undefined): Promise<Read<T>> {
  const reading = (async (): Promise<Read<T>> => {
    try {
      return { value: await read() };
    } catch (error) {
      return { error };
    }
  })();
  if (limitMs === undefined) return reading;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = startTimer(() => resolve("late"), limitMs);
  });
  try {
    return await Promise.race([reading, late]);
  } finally {
    stopTimer(timer);
  }
}

/** This function gives a short text of a value for the message of an error. */
function shown(value: unknown): string {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    // A value with a cycle and a bigint have no JSON text
  }
  return truncate(text ?? String(value), MESSAGE_VALUE_LIMIT);
}
