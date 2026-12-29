/**
 * Model-based tests on `fast-check`. A test runs random sequences of steps against an implementation and a plain model.
 * It examines the two after each step. `runModel` runs steps that do not wait. `runModelAsync` runs steps that wait, for
 * example the calls of a network client.
 */

import { array, assert, asyncProperty, property, readConfigureGlobal } from "fast-check";
import type * as fc from "fast-check";
import type { AssertResult } from "./fast-check-versions.ts";

/** One operation of a sequence. It changes the implementation and the model in the same way. */
export interface Step<S, M> {
  readonly label: string;
  run(sut: S, model: M): void;
}

/** The options of `runModel`. */
export interface RunModelOptions<S, M> {
  /** This function makes a new implementation and a new model for each run. */
  create: () => { sut: S; model: M };
  /** This arbitrary gives one step. */
  steps: fc.Arbitrary<Step<S, M>>;
  /** This function compares the implementation with the model. It throws when they do not agree. */
  check: (sut: S, model: M) => void;
  /** The maximum number of steps in a sequence. The default is 120. */
  maxSteps?: number;
  /**
   * The number of runs. The default is the `numRuns` of `fc.configureGlobal`, or 200 when it has none.
   * A value in `parameters` replaces it.
   */
  numRuns?: number;
  /** This function releases the implementation after each run, for example its timers. It runs also when a check throws. */
  dispose?: (sut: S) => void;
  /**
   * This function runs before each run, the runs of a shrink included.
   * Use it to clear a spy, so that the spy keeps only the calls of one run.
   */
  clear?: () => void;
  /** More parameters of `fc.assert`, for example `seed`. */
  parameters?: fc.Parameters<[Step<S, M>[]]>;
}

/**
 * This function runs random sequences of steps against a new implementation and a new model.
 * It calls `check` before the first step and after each step. `fast-check` shrinks a failure to a short sequence.
 *
 * The result is the result of `fc.assert`. With `fast-check` 4, the function throws a failure and gives nothing. With
 * `fast-check` 5, it gives a promise that rejects with the failure, so the test must wait for it.
 */
export function runModel<S, M>(options: RunModelOptions<S, M>): AssertResult {
  return assert(
    property(sequences(options.steps, options.maxSteps), (steps) => {
      options.clear?.();
      const { sut, model } = options.create();
      try {
        options.check(sut, model);
        for (const step of steps) {
          step.run(sut, model);
          options.check(sut, model);
        }
      } finally {
        options.dispose?.(sut);
      }
    }),
    { numRuns: runsOf(options.numRuns), ...options.parameters },
  );
}

/** One operation of a sequence that can wait. It changes the implementation and the model in the same way. */
export interface AsyncStep<S, M> {
  readonly label: string;
  run(sut: S, model: M): Promise<void> | void;
}

/** The options of `runModelAsync`. Each function can give a promise, and the runner waits for it. */
export interface RunModelAsyncOptions<S, M> {
  /** This function makes a new implementation and a new model for each run. */
  create: () => Promise<{ sut: S; model: M }> | { sut: S; model: M };
  /** This arbitrary gives one step. A step of `step` is also an async step. */
  steps: fc.Arbitrary<AsyncStep<S, M>>;
  /** This function compares the implementation with the model. It throws or rejects when they do not agree. */
  check: (sut: S, model: M) => Promise<void> | void;
  /** The maximum number of steps in a sequence. The default is 120. */
  maxSteps?: number;
  /**
   * The number of runs. The default is the `numRuns` of `fc.configureGlobal`, or 200 when it has none.
   * A value in `parameters` replaces it.
   */
  numRuns?: number;
  /** This function releases the implementation after each run, for example its sockets. The runner starts it also when a check throws. */
  dispose?: (sut: S) => Promise<void> | void;
  /**
   * The runner starts this function before each run, the runs of a shrink included.
   * Use it to clear a spy, so that the spy keeps only the calls of one run.
   */
  clear?: () => void;
  /** More parameters of `fc.assert`, for example `seed`. The time limit of one run is `timeout` in `fast-check` 4, and a plugin in 5. */
  parameters?: fc.Parameters<[AsyncStep<S, M>[]]>;
}

/**
 * This function tries random sequences of steps that can wait, against a new implementation and a new model. It does one
 * step at a time, and it waits for each step and each check. It uses `check` before the first step and after each step.
 * `fast-check` shrinks a failure to a short sequence.
 */
export async function runModelAsync<S, M>(options: RunModelAsyncOptions<S, M>): Promise<void> {
  await assert(
    asyncProperty(sequences(options.steps, options.maxSteps), async (steps) => {
      options.clear?.();
      const { sut, model } = await options.create();
      try {
        await options.check(sut, model);
        for (const step of steps) {
          await step.run(sut, model);
          await options.check(sut, model);
        }
      } finally {
        await options.dispose?.(sut);
      }
    }),
    { numRuns: runsOf(options.numRuns), ...options.parameters },
  );
}

/** This function makes a step that can wait. The label shows in the counterexample of a failure. */
export function asyncStep<S, M>(label: string, run: (sut: S, model: M) => Promise<void> | void): AsyncStep<S, M> {
  return { label, run, toString: () => label } as AsyncStep<S, M>;
}

/**
 * This function gives the arbitrary of a sequence of steps. The default size of fast-check ("small") gives arrays of
 * approximately 10 elements, whatever maxLength is. The size "medium" gives sequences up to maxSteps long, so a failure that
 * needs many steps comes up.
 */
function sequences<T>(steps: fc.Arbitrary<T>, maxSteps: number | undefined): fc.Arbitrary<T[]> {
  return array(steps, { maxLength: maxSteps ?? 120, size: "medium" });
}

/** This function gives the number of runs: the option, else the global `numRuns` of fast-check, else 200. */
function runsOf(numRuns: number | undefined): number {
  return numRuns ?? readConfigureGlobal().numRuns ?? 200;
}

/** This function makes a step. The label shows in the counterexample of a failure. */
export function step<S, M>(label: string, run: (sut: S, model: M) => void): Step<S, M> {
  return { label, run, toString: () => label } as Step<S, M>;
}
