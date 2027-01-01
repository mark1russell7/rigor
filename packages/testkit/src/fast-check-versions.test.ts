import { readdirSync, readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, inject, it } from "vitest";
import { catchFailure, inOrder } from "./fast-check-versions.ts";
import { checkRelations, permutationInvariant } from "./metamorphic.ts";
import { runModel, step } from "./model.ts";

declare module "vitest" {
  interface ProvidedContext {
    /** The major version of `fast-check` that this project of vitest.config.ts runs. */
    fastCheckMajor: number;
  }
}

const major = inject("fastCheckMajor");
/** This function waits for the next turn of the event loop. */
const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("the version of fast-check in this run", () => {
  it("is the version that the project of vitest names", () => {
    expect(fc.__version.split(".")[0]).toBe(String(major));
  });

  it("runs with both versions for each source file on fast-check", () => {
    const sources = readdirSync(import.meta.dirname).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
    const users = sources.filter((name) => /from "fast-check"/.test(readFileSync(`${import.meta.dirname}/${name}`, "utf8")));
    // A new file here also needs its tests in the project "fast-check 4" of vitest.config.ts and an entry in tsconfig.fast-check-4.json.
    expect(users).toEqual(["arbitrary.ts", "fast-check-versions.ts", "metamorphic.ts", "model.ts", "property-seeds.ts"]);
  });
});

describe("the result of a check with a sync predicate", () => {
  const passes = (): unknown => runModel({ create: () => ({ sut: null, model: null }), steps: fc.constant(step("none", () => {})), check: () => {}, numRuns: 3 });
  const relations = (): unknown => checkRelations((xs: readonly number[]) => xs.length, [permutationInvariant<number, number>()], fc.array(fc.nat()), { numRuns: 3 });
  const noRelations = (): unknown => checkRelations((xs: readonly number[]) => xs.length, [], fc.array(fc.nat()));

  it.runIf(major === 4)("is nothing with version 4, and a failure throws at once", () => {
    expect(passes()).toBeUndefined();
    expect(relations()).toBeUndefined();
    expect(noRelations()).toBeUndefined();
    const fails = (): unknown => checkRelations((xs: readonly number[]) => xs[0], [permutationInvariant()], fc.array(fc.nat()), { parameters: { seed: 7 } });
    expect(fails).toThrow(/^1 of 1 relations do not hold: permutation\./);
  });

  it.runIf(major === 5)("is a promise with version 5", async () => {
    for (const result of [passes(), relations(), noRelations()]) {
      expect(result).toBeInstanceOf(Promise);
      expect(await result).toBeUndefined();
    }
  });
});

describe("inOrder", () => {
  it("does each task before it returns when no task gives a promise", () => {
    const order: number[] = [];
    expect(inOrder([1, 2, 3].map((n) => () => void order.push(n)))).toBeUndefined();
    expect(order).toEqual([1, 2, 3]);
  });

  it("waits for a promise before the next task", async () => {
    const order: string[] = [];
    const result = inOrder([
      () => void order.push("sync"),
      async () => {
        await tick();
        order.push("async");
      },
      () => void order.push("after"),
    ]);
    expect(order).toEqual(["sync"]);
    await result;
    expect(order).toEqual(["sync", "async", "after"]);
  });
});

describe("catchFailure", () => {
  it("gives the error of a throw and of a promise that rejects, and nothing for a pass", async () => {
    const errors: unknown[] = [];
    const add = (error: unknown): void => void errors.push(error);
    expect(catchFailure(() => {}, add)).toBeUndefined();
    await catchFailure(async () => {}, add);
    catchFailure(() => {
      throw new Error("thrown");
    }, add);
    await catchFailure(async () => Promise.reject(new Error("rejected")), add);
    expect(errors).toEqual([new Error("thrown"), new Error("rejected")]);
  });
});
