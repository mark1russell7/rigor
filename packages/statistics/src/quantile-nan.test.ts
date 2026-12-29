import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type NanPolicy, type QuantileMethod, quantile } from "./index.ts";

const POLICIES: readonly NanPolicy[] = ["raise", "propagate", "omit"];
const RUNS = { numRuns: 300, seed: 20261222 };
const numbers = fc.array(fc.double({ noNaN: true, noDefaultInfinity: true, min: -1e9, max: 1e9 }), { minLength: 1, maxLength: 20 });
const share = fc.double({ noNaN: true, min: 0, max: 1 });
const method = fc.constantFrom<QuantileMethod>("linear", "nearest-rank", "higher");
const places = fc.array(fc.nat(30), { minLength: 1, maxLength: 5 });
/** This function puts a NaN at each of the places in a copy of a list. */
const withNan = (values: readonly number[], at: readonly number[]): number[] => {
  const out = [...values];
  for (const place of at) out.splice(place % (out.length + 1), 0, Number.NaN);
  return out;
};

describe("the NaN policy of quantile", () => {
  it("throws for a NaN with no policy and with the policy raise", () => {
    const list = [1, Number.NaN, 3];
    expect(() => quantile(list, 0.5)).toThrow("quantile: the list has a NaN.");
    expect(() => quantile(list, 0.5, "linear", {})).toThrow("quantile: the list has a NaN.");
    expect(() => quantile(list, 0.5, "linear", { nan: "raise" })).toThrow("quantile: the list has a NaN.");
  });

  it("gives NaN with the policy propagate, at each place of the NaN", async () => {
    await fc.assert(
      fc.property(numbers, places, share, method, (values, at, p, m) => {
        expect(quantile(withNan(values, at), p, m, { nan: "propagate" })).toBeNaN();
      }),
      RUNS,
    );
  });

  it("gives the quantile of the other values with the policy omit, at each place of the NaN", async () => {
    await fc.assert(
      fc.property(numbers, places, share, method, (values, at, p, m) => {
        expect(quantile(withNan(values, at), p, m, { nan: "omit" })).toBe(quantile(values, p, m));
      }),
      RUNS,
    );
  });

  it("gives the same number with each policy for a list with no NaN, and does not change the list", async () => {
    await fc.assert(
      fc.property(numbers, share, method, (values, p, m) => {
        const copy = [...values];
        for (const nan of POLICIES) expect(quantile(values, p, m, { nan })).toBe(quantile(values, p, m));
        expect(values).toEqual(copy);
      }),
      RUNS,
    );
  });

  it("throws for an empty list and for a share outside 0 to 1 with each policy", () => {
    for (const nan of POLICIES) {
      expect(() => quantile([], 0.5, "linear", { nan })).toThrow("quantile: the list is empty.");
      expect(() => quantile([1, 2], 1.5, "linear", { nan })).toThrow("quantile: p is from 0 to 1, not 1.5.");
    }
    expect(() => quantile([1, Number.NaN], -1, "linear", { nan: "propagate" })).toThrow("quantile: p is from 0 to 1, not -1.");
  });

  it("does not give a number for a list with only NaN", () => {
    const list = [Number.NaN, Number.NaN];
    expect(() => quantile(list, 0.5, "linear", { nan: "omit" })).toThrow("quantile: each value of the list is NaN.");
    expect(quantile(list, 0.5, "linear", { nan: "propagate" })).toBeNaN();
  });
});
