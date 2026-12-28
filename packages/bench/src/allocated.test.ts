import { describe, expect, it } from "vitest";
import { median } from "@mark1russell7/rigor-statistics";
import { NoAllocatedCountError, allocatedBy, allocatedSkip, allocatedTotal } from "./allocated.ts";

const skip = allocatedSkip();
/** The work of the law: `n` objects that stay alive. */
const objects = (n: number): object[] => Array.from({ length: n }, (_, i) => ({ i, next: i + 1 }));

describe("allocatedTotal", () => {
  it("throws on a Node.js with no count, where a difference would be NaN", () => {
    expect(allocatedTotal(() => ({ total_allocated_bytes: 7 }))).toBe(7);
    const error = (() => {
      try {
        return allocatedTotal(() => ({}));
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(NoAllocatedCountError);
    expect(error).toMatchObject({ name: "NoAllocatedCountError", version: process.version });
  });

  it.skipIf(skip !== false)("only grows, also over work that a garbage collection clears", () => {
    let last = allocatedTotal();
    for (let round = 0; round < 50; round += 1) {
      objects(20_000);
      const next = allocatedTotal();
      expect(next).toBeGreaterThan(last);
      last = next;
    }
  });
});

describe("allocatedSkip", () => {
  it("skips only outside CI and only with no count, so a gate in CI fails and does not go away", () => {
    const none = () => ({});
    const some = () => ({ total_allocated_bytes: 1 });
    expect(allocatedSkip({}, none)).toBe(`Node.js ${process.version} gives no count of the allocated bytes, so only CI runs this test`);
    expect(allocatedSkip({ CI: "false" }, none)).not.toBe(false);
    expect(allocatedSkip({ CI: "" }, none)).not.toBe(false);
    expect(allocatedSkip({ CI: "true" }, none)).toBe(false);
    expect(allocatedSkip({ CI: "1" }, none)).toBe(false);
    expect(allocatedSkip({}, some)).toBe(false);
  });
});

describe.skipIf(skip !== false)("allocatedBy", () => {
  it("grows with the count of the objects, by a law of a constant cost for each object", () => {
    allocatedBy(() => objects(100_000));
    const small = allocatedBy(() => objects(100_000));
    const large = allocatedBy(() => objects(400_000));
    expect(small.value).toHaveLength(100_000);
    // An object of two small integers takes 20 bytes or more, and its slot in the list 4 or more
    expect(small.bytes / 100_000).toBeGreaterThan(20);
    expect(large.bytes / small.bytes).toBeGreaterThan(3.2);
    expect(large.bytes / small.bytes).toBeLessThan(4.8);
  });

  it("takes the cost of its own read off, so work with no objects is near 0", () => {
    // V8 counts whole pages of 256 KiB. Thus one read can go up by a page or two with no object of the work, and the median is the safe value.
    const reads = Array.from({ length: 9 }, () => allocatedBy(() => 1));
    expect(median(reads.map(({ readBytes }) => readBytes))).toBeGreaterThan(0);
    expect(median(reads.map(({ bytes }) => bytes))).toBeLessThan(400_000);
  });

  it("reads work that gives a promise at its result, and passes an error on", async () => {
    const read = await allocatedBy(async () => {
      await Promise.resolve();
      return objects(200_000);
    });
    expect(read.value).toHaveLength(200_000);
    expect(read.bytes).toBeGreaterThan(4_000_000);
    await expect(allocatedBy(async () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(() =>
      allocatedBy(() => {
        throw new Error("no");
      }),
    ).toThrow("no");
  });
});
