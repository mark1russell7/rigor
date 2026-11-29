import { describe, expect, it } from "vitest";
import { nodeLanes } from "./bandwidth-node.ts";
import { COMPUTE_FORMAT, COMPUTE_LANE_SOURCE, COMPUTE_SIMD_LANE_SOURCE, COMPUTE_SIMD_WASM, computeLevel, measureCompute } from "./compute.ts";
import type { BandwidthLane } from "./bandwidth.ts";

/** This function runs the kernel text in this thread, with a channel that gives each answer of the kernel. */
function kernel(source: string = COMPUTE_LANE_SOURCE): { readonly send: (message: unknown) => void; readonly answers: unknown[]; readonly sum: () => number } {
  const answers: unknown[] = [];
  let handler: (message: unknown) => void = () => {};
  const run = new Function("post", "listen", `${source}\nreturn () => sum;`) as (
    post: (message: unknown) => void,
    listen: (fn: (message: unknown) => void) => void,
  ) => () => number;
  const sum = run(
    (message) => answers.push(message),
    (fn) => {
      handler = fn;
    },
  );
  return { send: (message) => handler(message), answers, sum };
}

describe("computeLevel", () => {
  it("divides the multiply-adds of all lanes by the time of the slowest lane", () => {
    const level = computeLevel(2, 1000, 10, [
      [1, 2],
      [2, 2],
    ]);
    expect(level.rounds).toEqual([(2 * 1000 * 10) / 0.002, (2 * 1000 * 10) / 0.002]);
    expect(level.opsPerSecond).toBe((2 * 1000 * 10) / 0.002);
  });

  it("refuses a round with the wrong count of lanes, a time that is not positive and no round", () => {
    expect(() => computeLevel(2, 10, 1, [[1]])).toThrow(/round 0 has 1 times, not 2/);
    expect(() => computeLevel(1, 10, 1, [[0]])).toThrow(/compute: round 0 has a time that is not a positive number/);
    expect(() => computeLevel(1, 10, 1, [])).toThrow(/one round or more/);
    expect(() => computeLevel(1, 0, 1, [[1]])).toThrow(/length must be a positive integer/);
  });
});

describe("measureCompute", () => {
  it("gives a record of each count of threads and closes each lane", async () => {
    const closed: number[] = [];
    let made = 0;
    const record = await measureCompute(
      async (length, passes): Promise<BandwidthLane> => {
        expect([length, passes]).toEqual([64, 8]);
        const id = made++;
        return { round: async () => 4, close: async () => void closed.push(id) };
      },
      { length: 64, passes: 8, repeats: 3, warmup: 1, threads: [1, 2] },
    );
    expect(record.format).toBe(COMPUTE_FORMAT);
    expect(record.levels.map((level) => level.threads)).toEqual([1, 2]);
    expect(record.levels.map((level) => level.rounds.length)).toEqual([3, 3]);
    expect(record.best.threads).toBe(2);
    expect(closed.sort()).toEqual([0, 1, 2]);
  });

  it("closes the lanes after an error of a round", async () => {
    let closed = 0;
    const failing = measureCompute(
      async () => ({
        round: async () => {
          throw new Error("lane failed");
        },
        close: async () => void closed++,
      }),
      { threads: [2] },
    );
    await expect(failing).rejects.toThrow("lane failed");
    expect(closed).toBe(2);
  });
});

describe("COMPUTE_LANE_SOURCE", () => {
  it("answers ready, then a time for each go, and carries the dot product into the next pass", () => {
    const lane = kernel();
    lane.send({ bytes: 4, passes: 1 });
    expect(lane.answers).toEqual(["ready"]);
    // The vectors of length 4: a = (-127, -90, -53, -16) and b = (-127, -36, 55, -109).
    const dot = (-127 * -127 + -90 * -36 + -53 * 55 + -16 * -109) | 0;
    expect(lane.sum()).toBe(dot & 0xff);
    lane.send("go");
    expect(typeof lane.answers[1]).toBe("number");
    expect(lane.sum()).toBe(((dot & 0xff) + dot) & 0xff);
  });
});

describe("COMPUTE_SIMD_LANE_SOURCE", () => {
  it("is a valid WebAssembly module", () => {
    // The types of the tests have no DOM library, so the test reads the global of the engine.
    const engine = (globalThis as unknown as { WebAssembly: { validate: (bytes: Uint8Array) => boolean } }).WebAssembly;
    expect(engine.validate(new Uint8Array(COMPUTE_SIMD_WASM))).toBe(true);
  });

  it("gives the sum of the scalar lane after each message, at each length", () => {
    for (const bytes of [16, 48, 4096, 65_536, 100_000]) {
      const scalar = kernel();
      const simd = kernel(COMPUTE_SIMD_LANE_SOURCE);
      for (const message of [{ bytes, passes: 3 }, "go", "go"]) {
        scalar.send(message);
        simd.send(message);
        expect(simd.sum()).toBe(scalar.sum());
      }
      expect(simd.answers[0]).toBe("ready");
      expect(simd.answers.slice(1).map((time) => typeof time)).toEqual(["number", "number"]);
    }
  });

  it("refuses a length that is not a multiple of 16", () => {
    expect(() => kernel(COMPUTE_SIMD_LANE_SOURCE).send({ bytes: 4, passes: 1 })).toThrow(/multiple of 16/);
    expect(() => kernel(COMPUTE_SIMD_LANE_SOURCE).send({ bytes: 40, passes: 1 })).toThrow(/multiple of 16/);
  });
});

describe("the compute probe in Node", () => {
  it("measures a rate in a sane range, with an interval that holds the median", async () => {
    // Shared runners are noisy: this test checks only the range and the interval. It is not a speed gate.
    const record = await measureCompute(nodeLanes(COMPUTE_LANE_SOURCE), { length: 4096, passes: 64, repeats: 5, warmup: 1, threads: [1, 2] });
    for (const level of record.levels) {
      expect(level.opsPerSecond).toBeGreaterThan(1e6);
      expect(level.opsPerSecond).toBeLessThan(1e12);
      expect(level.low).toBeLessThanOrEqual(level.opsPerSecond);
      expect(level.high).toBeGreaterThanOrEqual(level.opsPerSecond);
    }
  }, 30_000);

  it("measures the SIMD lane in workers", async () => {
    const record = await measureCompute(nodeLanes(COMPUTE_SIMD_LANE_SOURCE), { length: 4096, passes: 64, repeats: 5, warmup: 1, threads: [1, 2] });
    for (const level of record.levels) {
      expect(level.opsPerSecond).toBeGreaterThan(1e6);
      expect(level.opsPerSecond).toBeLessThan(1e13);
    }
  }, 30_000);
});
