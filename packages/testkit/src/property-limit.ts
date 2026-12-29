/**
 * A time limit for property tests of fast-check. A property that fails shrinks its failure in the same
 * thread, and a time-out of the test runner cannot stop that loop. The limit of fast-check stops it between two runs.
 * With `markInterruptAsFailure`, a property that hits the limit gives a failed test, not a pass and not a CI time-out.
 */

import { setGlobalTimeLimit } from "./fast-check-versions.ts";

/** The name of the environment variable that sets the limit in milliseconds. */
export const PROPERTY_TIME_LIMIT_ENV = "RIGOR_PROPERTY_TIME_LIMIT_MS";

/** The default limit of one property in milliseconds. It is twice the default time-out of one test in vitest. */
export const DEFAULT_PROPERTY_TIME_LIMIT_MS = 10_000;

/** The options of the time limit. */
export interface PropertyTimeLimitOptions {
  /** The limit of one `fc.assert` in milliseconds, a positive integer. The default is the environment variable, else 10000. */
  limitMs?: number;
  /** The environment to read. The default is `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
}

/** This function gives the limit in milliseconds. It throws a `RangeError` for a value that is not a positive integer. */
export function propertyTimeLimitMs(options: PropertyTimeLimitOptions = {}): number {
  const env = options.env ?? process.env;
  const text = env[PROPERTY_TIME_LIMIT_ENV];
  const value = options.limitMs ?? (text === undefined || text === "" ? DEFAULT_PROPERTY_TIME_LIMIT_MS : Number(text));
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`The time limit of a property is a positive integer of milliseconds, not ${String(options.limitMs ?? text)}.`);
  }
  return value;
}

/**
 * This function sets the time limit of each property in the global configuration of fast-check, and it gives the limit in
 * milliseconds. It keeps the other global parameters, for example `numRuns`. A stop at the limit is a failure.
 *
 * One `fc.assert` call can have its own limit:
 * - With fast-check 4, its parameter `interruptAfterTimeLimit` replaces the global value.
 * - With fast-check 5, give it `noGlobalPlugins: true` and the plugin `fc.interruptAfterTimeLimit`.
 */
export function applyPropertyTimeLimit(options: PropertyTimeLimitOptions = {}): number {
  const limit = propertyTimeLimitMs(options);
  setGlobalTimeLimit(limit);
  return limit;
}
