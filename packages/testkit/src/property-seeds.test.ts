import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROPERTY_SEED_ENV, propertyRunSeed, propertySeed, withRunSeed } from "./property-seeds.ts";

// In a run with a run seed, the setup file changes the import of fast-check. These tests need the module with no change.
const plain = await vi.importActual<typeof fc>("fast-check");
const config = plain.readConfigureGlobal();

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("fast-check");
  vi.resetModules();
  plain.configureGlobal(config);
});

/** This function gives the values that a property draws. */
async function drawn(module: Pick<typeof fc, "assert">, parameters?: { seed?: number; numRuns?: number }): Promise<number[]> {
  const values: number[] = [];
  await module.assert(
    plain.property(plain.integer(), (value) => {
      values.push(value);
    }),
    { numRuns: 20, ...parameters },
  );
  return values;
}

/** This function gives the message of the failure of a property, and the values of its failing runs. */
async function failure(module: Pick<typeof fc, "assert">, parameters: { seed?: number; path?: string }): Promise<{ message: string; first: number | undefined }> {
  let first: number | undefined;
  const property = plain.property(plain.integer(), (value) => {
    if (value % 2 === 0) return true;
    first ??= value;
    return false;
  });
  try {
    await module.assert(property, parameters);
  } catch (error) {
    return { message: (error as Error).message, first };
  }
  throw new Error("The property passed.");
}

describe("propertyRunSeed", () => {
  it("reads the variable, and gives undefined when it is not set or empty", () => {
    expect(propertyRunSeed({ [PROPERTY_SEED_ENV]: " 1234 " })).toBe("1234");
    for (const env of [{}, { [PROPERTY_SEED_ENV]: "" }, { [PROPERTY_SEED_ENV]: "  " }]) expect(propertyRunSeed(env)).toBeUndefined();
  });
});

describe("propertySeed", () => {
  it("is a 32-bit integer that depends on the run seed and on the own seed", async () => {
    await fc.assert(
      fc.property(fc.string(), fc.integer(), (run, own) => {
        const seed = propertySeed(run, own);
        expect(seed).toBe(seed | 0);
        expect(propertySeed(run, own)).toBe(seed);
      }),
    );
    const seeds = ["week 1", "week 2"].flatMap((run) => [undefined, 1, 2].map((own) => propertySeed(run, own)));
    expect(new Set(seeds).size).toBe(6);
  });
});

describe("withRunSeed", () => {
  it("gives new values to a property with a fixed seed, and the same values for the same run seed", async () => {
    const fixed = await drawn(plain, { seed: 42 });
    expect(await drawn(plain, { seed: 42 })).toEqual(fixed);
    const week = await drawn(withRunSeed(plain, "week 1"), { seed: 42 });
    expect(week).not.toEqual(fixed);
    expect(await drawn(withRunSeed(plain, "week 1"), { seed: 42 })).toEqual(week);
    expect(await drawn(withRunSeed(plain, "week 2"), { seed: 42 })).not.toEqual(week);
  });

  it("gives a seed to a property with no seed, and reads the seed of the global configuration", async () => {
    const none = await drawn(withRunSeed(plain, "week 1"));
    expect(await drawn(withRunSeed(plain, "week 1"))).toEqual(none);
    plain.configureGlobal({ seed: 42 });
    expect(await drawn(withRunSeed(plain, "week 1"))).toEqual(await drawn(withRunSeed(plain, "week 1"), { seed: 42 }));
  });

  it("prints the two seeds of a failure, and the printed seed repeats it with no run seed", async () => {
    const { message, first } = await failure(withRunSeed(plain, "week 1"), { seed: 42 });
    const seed = propertySeed("week 1", 42);
    expect(message).toContain(`seed: ${seed}`);
    expect(message).toContain(`The seed ${seed} comes from RIGOR_PROPERTY_SEED="week 1".`);
    expect((await failure(plain, { seed })).first).toBe(first);
  });

  it("keeps the seed of a call with a path", async () => {
    const path = /path: "([^"]+)"/.exec((await failure(plain, { seed: 42 })).message)?.[1];
    expect(path).toBeDefined();
    const again = await failure(withRunSeed(plain, "week 1"), { seed: 42, path: path! });
    expect(again.message).toContain("seed: 42");
    expect(again.message).not.toContain("RIGOR_PROPERTY_SEED");
  });
});

describe("the setup file", () => {
  it("gives the run seed to each import of fast-check, also to the default import", async () => {
    const fixed = await drawn(plain, { seed: 42 });
    vi.stubEnv(PROPERTY_SEED_ENV, "week 1");
    vi.resetModules();
    await import("./property-seeds-setup.ts");
    // Version 4 also has a default export, and version 5 has none.
    const module = (await import("fast-check")) as typeof fc & { default?: typeof fc };
    const week = await drawn(withRunSeed(plain, "week 1"), { seed: 42 });
    expect(week).not.toEqual(fixed);
    expect(await drawn(module, { seed: 42 })).toEqual(week);
    if ("default" in plain) expect(await drawn(module.default!, { seed: 42 })).toEqual(week);
  });

  it("changes nothing with no run seed", async () => {
    vi.stubEnv(PROPERTY_SEED_ENV, "");
    vi.resetModules();
    await import("./property-seeds-setup.ts");
    const module = await import("fast-check");
    expect(module.assert === plain.assert).toBe(true);
  });
});
