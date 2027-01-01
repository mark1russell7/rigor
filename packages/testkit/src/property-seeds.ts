/**
 * New seeds for the property tests of fast-check. A property with a fixed seed draws the same values in each run, so it
 * cannot find a fault that other values show. One run seed, for example the id of a weekly CI run, gives each `fc.assert` a
 * new seed, also when the test fixes its seed. A failure prints the run seed and the seed of the property.
 */

import { deriveSeed, seedOf } from "@mark1russell7/rigor-generators";
import type * as fc from "fast-check";
import { catchFailure } from "./fast-check-versions.ts";

/** The name of the environment variable that has the run seed. */
export const PROPERTY_SEED_ENV = "RIGOR_PROPERTY_SEED";

/** This function gives the run seed from the environment, or `undefined` when the variable is not set or is empty. */
export function propertyRunSeed(env: Readonly<Record<string, string | undefined>> = process.env): string | undefined {
  const seed = env[PROPERTY_SEED_ENV]?.trim();
  return seed === "" ? undefined : seed;
}

/**
 * This function gives the seed of one property under a run seed. `own` is the seed that the test fixes. Two properties with
 * different own seeds have different seeds in the run, and the same two inputs always give the same seed.
 */
export function propertySeed(runSeed: string, own?: number): number {
  return deriveSeed(seedOf(runSeed), own === undefined ? "no seed" : String(own)) | 0;
}

/** The parts of the module `fast-check` that `withRunSeed` reads. */
export type SeededFastCheck = Pick<typeof fc, "assert" | "readConfigureGlobal">;

/**
 * This function gives the module `fast-check` with an `assert` that uses a new seed for each run seed.
 *
 * - The seed of a call, or of the global configuration, goes into the new seed (see `propertySeed`).
 * - A call with a `path` repeats one known failure, so it keeps its seed.
 * - The error of a failure is the same object. Its message has one more line, with the run seed that repeats the failure.
 * - `fc.sample` and `fc.check` keep their seeds: they report no failure that can print a seed.
 */
export function withRunSeed<M extends SeededFastCheck>(fastCheck: M, runSeed: string): M {
  const assert = ((property: Parameters<typeof fc.assert>[0], parameters: { seed?: number; path?: string } = {}) => {
    if (parameters.path) return fastCheck.assert(property, parameters);
    const own = parameters.seed ?? fastCheck.readConfigureGlobal().seed;
    const seed = propertySeed(runSeed, own);
    return catchFailure(
      () => fastCheck.assert(property, { ...parameters, seed }),
      (error) => {
        if (error instanceof Error) error.message += `\nThe seed ${seed} comes from ${PROPERTY_SEED_ENV}=${JSON.stringify(runSeed)}. Set that variable to repeat this run, or give the property this seed.`;
        throw error;
      },
    );
  }) as M["assert"];
  const seeded = { ...fastCheck, assert };
  // Version 4 has its namespace as the default export, so a default import also gets the new function.
  return "default" in fastCheck ? { ...seeded, default: { ...(fastCheck.default as object), assert } } : seeded;
}
