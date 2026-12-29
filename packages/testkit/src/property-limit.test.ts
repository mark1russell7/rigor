import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyPropertyTimeLimit,
  DEFAULT_PROPERTY_TIME_LIMIT_MS,
  PROPERTY_TIME_LIMIT_ENV,
  propertyTimeLimitMs,
} from "./property-limit.ts";

afterEach(() => {
  fc.resetConfigureGlobal();
});

/** This function blocks the thread for a number of milliseconds, as a slow property does. */
function busy(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // A property of the old Elo test did its work in the thread, so a timer could not stop it.
  }
}

const STEP_MS = 5;
/** This fixture fails on a long array, and it takes `STEP_MS` for each call, so its shrink makes many calls. */
function shrinkFixture(): { calls: () => number; run: () => Promise<void> } {
  let calls = 0;
  const property = fc.property(fc.array(fc.integer(), { maxLength: 3000 }), (values) => {
    calls += 1;
    busy(STEP_MS);
    return values.reduce((sum, value) => sum + Math.abs(value), 0) < 3e9;
  });
  return { calls: () => calls, run: async () => fc.assert(property, { numRuns: 200, seed: 42 }) };
}

describe("propertyTimeLimitMs", () => {
  it("gives the default when nothing is set", () => {
    expect(propertyTimeLimitMs({ env: {} })).toBe(DEFAULT_PROPERTY_TIME_LIMIT_MS);
  });

  it("reads the environment variable, and the option wins", () => {
    expect(propertyTimeLimitMs({ env: { [PROPERTY_TIME_LIMIT_ENV]: "250" } })).toBe(250);
    expect(propertyTimeLimitMs({ env: { [PROPERTY_TIME_LIMIT_ENV]: "250" }, limitMs: 40 })).toBe(40);
  });

  it("refuses a value that is not a positive integer", () => {
    for (const bad of ["0", "-5", "1.5", "abc", "1e400"]) {
      expect(() => propertyTimeLimitMs({ env: { [PROPERTY_TIME_LIMIT_ENV]: bad } })).toThrow(RangeError);
    }
    expect(() => propertyTimeLimitMs({ limitMs: 0 })).toThrow(RangeError);
  });

  it("is a positive integer for each integer option (property)", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000 }), (limitMs) => propertyTimeLimitMs({ limitMs, env: {} }) === limitMs),
    );
  });
});

describe("applyPropertyTimeLimit", () => {
  it("sets the limit and the failure mark, and it keeps the other global parameters", () => {
    fc.configureGlobal({ numRuns: 7 });
    expect(applyPropertyTimeLimit({ limitMs: 123, env: {} })).toBe(123);
    expect(fc.readConfigureGlobal()).toMatchObject({ numRuns: 7, interruptAfterTimeLimit: 123, markInterruptAsFailure: true });
  });

  it("fails a slow property that passes, and it stops at the limit", async () => {
    applyPropertyTimeLimit({ limitMs: 60, env: {} });
    let calls = 0;
    const property = fc.property(fc.integer(), () => {
      calls += 1;
      busy(STEP_MS);
      return true;
    });
    await expect(async () => fc.assert(property, { numRuns: 1000 })).rejects.toThrow(/interrupted/);
    // Each call takes at least STEP_MS, so the calls of the limit are at most limit / STEP_MS and one more.
    expect(calls).toBeLessThanOrEqual(60 / STEP_MS + 1);
  });

  it("stops the shrink of a failing property (the fixture of the Elo case)", async () => {
    // Control: with no limit, the shrink makes many calls.
    const free = shrinkFixture();
    await expect(free.run).rejects.toThrow(/Property failed/);
    const freeCalls = free.calls();
    expect(freeCalls).toBeGreaterThan(40);

    applyPropertyTimeLimit({ limitMs: 100, env: {} });
    const limited = shrinkFixture();
    await expect(limited.run).rejects.toThrow(/Property (failed|interrupted)/);
    expect(limited.calls()).toBeLessThanOrEqual(100 / STEP_MS + 1);
    expect(limited.calls()).toBeLessThan(freeCalls);
  });

  it("leaves a call with its own limit alone", async () => {
    applyPropertyTimeLimit({ limitMs: 20, env: {} });
    let calls = 0;
    const property = fc.property(fc.integer(), () => {
      calls += 1;
      busy(STEP_MS);
      return true;
    });
    // Version 4 reads the parameter, and version 5 reads the plugin.
    const own = { numRuns: 12, interruptAfterTimeLimit: 10_000, noGlobalPlugins: true, plugins: [fc.interruptAfterTimeLimit(10_000)] };
    await fc.assert(property, own);
    expect(calls).toBe(12);
  });

  it("replaces an earlier limit, and a reset of the global configuration takes the limit away", async () => {
    let calls = 0;
    const slow = fc.property(fc.integer(), () => {
      calls += 1;
      busy(STEP_MS);
    });
    applyPropertyTimeLimit({ limitMs: 20, env: {} });
    applyPropertyTimeLimit({ limitMs: 10_000, env: {} });
    await fc.assert(slow, { numRuns: 12 });
    expect(calls).toBe(12);
    applyPropertyTimeLimit({ limitMs: 20, env: {} });
    await expect(async () => fc.assert(slow, { numRuns: 1000 })).rejects.toThrow(/interrupted/);
    calls = 0;
    fc.resetConfigureGlobal();
    await fc.assert(slow, { numRuns: 12 });
    expect(calls).toBe(12);
  });
});

describe("the setup file", () => {
  it("applies the limit of the environment variable when vitest loads it", async () => {
    vi.stubEnv(PROPERTY_TIME_LIMIT_ENV, "321");
    vi.resetModules();
    try {
      await import("./property-limit-setup.ts");
      expect(fc.readConfigureGlobal()).toMatchObject({ interruptAfterTimeLimit: 321, markInterruptAsFailure: true });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
