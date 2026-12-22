import { describe, expect, it } from "vitest";
import { medianDifferenceShrink } from "@mark1russell7/rigor-statistics";
import { type PairedTime, timeVerdict } from "./index.ts";

/** One case for each round, as in `familyPower`: 12 rounds with a small spread of times. */
const rounds = (ratio: number, prefix: string): PairedTime[] =>
  Array.from({ length: 12 }, (_, i) => ({ case: `${prefix}${String(i)}`, round: 0, first: i % 2 === 0 ? ("a" as const) : ("b" as const), a: 10 + (i % 5) * 0.03, b: (10 + ((i * 3) % 7) * 0.02) * ratio }));

describe("the option calibrated of a time verdict", () => {
  const options = { bootstrap: { runs: 999, seed: 5 }, pValues: true };
  const plain = timeVerdict(rounds(1.01, "c"), rounds(1, "aa"), options);

  it("gives the same result with the option off", () => {
    expect(timeVerdict(rounds(1.01, "c"), rounds(1, "aa"), { ...options, calibrated: false })).toEqual(plain);
  });

  it("moves each end of the interval toward the estimate by medianDifferenceShrink on a log scale, and keeps the estimate", () => {
    const calibrated = timeVerdict(rounds(1.01, "c"), rounds(1, "aa"), { ...options, calibrated: true });
    const at = plain.interval!;
    const now = calibrated.interval!;
    expect(now.estimate).toBe(at.estimate);
    expect(Math.log(now.low)).toBeCloseTo(Math.log(at.estimate) + medianDifferenceShrink * (Math.log(at.low) - Math.log(at.estimate)), 12);
    expect(Math.log(now.high)).toBeCloseTo(Math.log(at.estimate) + medianDifferenceShrink * (Math.log(at.high) - Math.log(at.estimate)), 12);
    expect(now.high - now.low).toBeLessThan(at.high - at.low);
  });

  it("lets bootstrap.shrink replace the factor, and the factor 1 gives the plain verdict", () => {
    const one = timeVerdict(rounds(1.01, "c"), rounds(1, "aa"), { ...options, calibrated: true, bootstrap: { ...options.bootstrap, shrink: 1 } });
    expect(one).toEqual(plain);
  });

  it("reads the p of the moved runs: a slowdown above the estimate gets a smaller p of slower", () => {
    const slow = rounds(1.02, "c");
    const before = timeVerdict(slow, rounds(1, "aa"), options);
    const after = timeVerdict(slow, rounds(1, "aa"), { ...options, calibrated: true });
    expect(after.pSlower as number).toBeLessThanOrEqual(before.pSlower as number);
  });

  it("does not change the rule band", () => {
    const band = { ...options, rule: "band" as const };
    expect(timeVerdict(rounds(1.01, "c"), rounds(1, "aa"), { ...band, calibrated: true })).toEqual(timeVerdict(rounds(1.01, "c"), rounds(1, "aa"), band));
  });
});
