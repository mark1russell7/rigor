/**
 * The places where `fast-check` 4 and 5 differ and have no common form. The entries on `fast-check` use this file, so
 * no other file knows the version. Each part has its reason:
 *
 * - `assert` gives nothing for a property with a sync predicate in version 4, and it throws. In version 5 it gives a promise.
 * - The types of a property have other names in version 5.
 * - The time limit of a property is a global parameter in version 4. In version 5 it is only a plugin, and version 4 has
 *   that plugin only from 4.10.
 *
 * This file imports the namespace, because a named import of a function that 4.0 does not have stops the load of the module.
 */

import * as fc from "fast-check";

/** The property of a sync predicate, with the type that the installed version gives it. */
export type SyncProperty<Ts extends [unknown, ...unknown[]]> = ReturnType<typeof fc.property<Ts>>;

/** The property of an async predicate, with the type that the installed version gives it. */
export type AsyncProperty<Ts extends [unknown, ...unknown[]]> = ReturnType<typeof fc.asyncProperty<Ts>>;

/**
 * The result of `assert` for a property with a sync predicate. It is `void` with `fast-check` 4, and a failure throws. It is
 * `Promise<void>` with `fast-check` 5, and a failure rejects. The compiler reads it from the installed version.
 */
export type AssertResult = typeof fc.assert extends (property: SyncProperty<[unknown]>) => Promise<void> ? Promise<void> : void;

/** True for version 5: `assert` always gives a promise, and the runner reads no time limit from its parameters. */
const IS_VERSION_5 = Number.parseInt(fc.__version, 10) >= 5;

/** This function gives the result of a check the form of the result of `assert`, also for a check that did no `assert`. */
export function assertResult(result: Promise<void> | void): AssertResult {
  return (IS_VERSION_5 ? Promise.resolve(result) : result) as AssertResult;
}

/**
 * This function does the tasks in their order. With no promise, each task runs before the function returns. When a task gives
 * a promise, the next task waits for it, and the function gives a promise.
 */
export function inOrder(tasks: readonly (() => Promise<void> | void)[]): Promise<void> | void {
  for (const [index, task] of tasks.entries()) {
    const pending = task();
    if (pending !== undefined) return pending.then(() => inOrder(tasks.slice(index + 1)));
  }
}

/** This function runs `assert` and gives its error to `onError`, for an error that it throws and for a promise that rejects. */
export function catchFailure(run: () => Promise<void> | void, onError: (error: unknown) => void): Promise<void> | void {
  try {
    return run()?.catch(onError);
  } catch (error) {
    onError(error);
  }
}

/** The time limit in the global configuration. The types of version 5 do not have the two names, and its runner ignores them. */
interface TimeLimit {
  interruptAfterTimeLimit?: number;
  markInterruptAsFailure?: boolean;
}

/** This plugin of version 5 reads the time limit from the global configuration at the start of each property. */
const globalLimit: fc.UniversalPlugin = (index, store) => {
  const { interruptAfterTimeLimit, markInterruptAsFailure = false } = fc.readConfigureGlobal() as TimeLimit;
  if (interruptAfterTimeLimit === undefined) return {};
  return fc.interruptAfterTimeLimit(interruptAfterTimeLimit, { failOnInterrupt: markInterruptAsFailure })(index, store);
};

let installed = false;

/**
 * This function sets the time limit of each property in the global configuration of `fast-check`, and a stop is a failure.
 * The runner of version 4 reads it there. For version 5, one global plugin reads it there at the start of each property. So a
 * later limit replaces an earlier one, and `resetConfigureGlobal` takes the limit away in both versions.
 */
export function setGlobalTimeLimit(limitMs: number): void {
  const limit: TimeLimit = { interruptAfterTimeLimit: limitMs, markInterruptAsFailure: true };
  fc.configureGlobal({ ...fc.readConfigureGlobal(), ...limit });
  if (!IS_VERSION_5 || installed) return;
  installed = true;
  fc.installGlobalPlugin(globalLimit);
}
