import { mulberry32, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { splitAtSteps } from "./clusters.ts";

describe("splitAtSteps", () => {
  it("splits the clock rates of one CPU model into its bands", () => {
    // The MHz values of real runs of three CPU models. A grid of 250 MHz or 400 MHz splits one of these bands.
    expect(splitAtSteps([3696, 2872, 3650, 2870, 3636, 2871], 0.1)).toEqual([
      [2870, 2871, 2872],
      [3636, 3650, 3696],
    ]);
    expect(splitAtSteps([3600, 2995, 3101, 3050], 0.1).map((cluster) => cluster.length)).toEqual([3, 1]);
    expect(splitAtSteps([3225, 3257, 3240], 0.1)).toHaveLength(1);
  });

  it("holds a step equal to the limit in the cluster, and splits at a larger step", () => {
    expect(splitAtSteps([100, 150], 0.5)).toEqual([[100, 150]]);
    expect(splitAtSteps([100, 151], 0.5)).toEqual([[100], [151]]);
    expect(splitAtSteps([5, 5, 6], 0)).toEqual([[5, 5], [6]]);
  });

  it("gives no cluster for no value, and does not change its input", () => {
    const values = [3, 1, 2];
    splitAtSteps(values, 0.1);
    expect(values).toEqual([3, 1, 2]);
    expect(splitAtSteps([], 0.1)).toEqual([]);
  });

  it("holds each value one time, with no step over the limit in a cluster and only larger steps between clusters", () => {
    const random = mulberry32(seedOf("splitAtSteps"));
    for (let round = 0; round < 200; round++) {
      const values = Array.from({ length: 1 + Math.floor(random() * 30) }, () => 1000 + random() * 3000);
      const clusters = splitAtSteps(values, 0.1);
      expect(clusters.flat()).toEqual([...values].sort((a, b) => a - b));
      clusters.forEach((cluster, index) => {
        for (let i = 1; i < cluster.length; i++) expect((cluster[i] as number) / (cluster[i - 1] as number)).toBeLessThanOrEqual(1.1 + 1e-12);
        const next = clusters[index + 1];
        if (next !== undefined) expect((next[0] as number) / (cluster.at(-1) as number)).toBeGreaterThan(1.1 - 1e-12);
      });
    }
  });

  it("refuses a value or a step that has no meaning", () => {
    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => splitAtSteps([value], 0.1)).toThrow(RangeError);
    for (const step of [-0.1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => splitAtSteps([1], step)).toThrow(RangeError);
  });
});
