import { describe, expect, it } from "vitest";
import {
  type BandwidthLane,
  BANDWIDTH_FORMAT,
  type BrowserScope,
  type BrowserWorker,
  bandwidthLevel,
  browserLanes,
  measureBandwidth,
  messageQueue,
  nodeLanes,
} from "./bandwidth-node.ts";

const MIB = 1024 * 1024;

describe("bandwidthLevel", () => {
  it("counts two times the bytes of each copy, and takes the slowest lane of each round", () => {
    // 2 lanes, 1 MiB, 2 passes: each round moves 2 × 1 MiB × 2 × 2 = 8 MiB. The slowest lane takes 4 ms or 8 ms.
    const level = bandwidthLevel(2, MIB, 2, [
      [1, 4],
      [8, 2],
      [4, 4],
    ]);
    expect(level.rounds).toEqual([(8 * MIB) / 0.004, (8 * MIB) / 0.008, (8 * MIB) / 0.004]);
    expect(level.bytesPerSecond).toBe((8 * MIB) / 0.004);
    expect(level.low).toBeLessThanOrEqual(level.bytesPerSecond);
    expect(level.high).toBeGreaterThanOrEqual(level.bytesPerSecond);
    expect(level.level).toBe(0.95);
  });

  it("refuses a round with the wrong count of times, a time of 0 and no round", () => {
    expect(() => bandwidthLevel(2, MIB, 1, [[1]])).toThrow(RangeError);
    expect(() => bandwidthLevel(1, MIB, 1, [[0]])).toThrow(RangeError);
    expect(() => bandwidthLevel(1, MIB, 1, [])).toThrow(RangeError);
    expect(() => bandwidthLevel(1, 0, 1, [[1]])).toThrow(RangeError);
  });
});

/** Fake lanes: the round of each lane takes `ms` milliseconds times the count of open lanes, as on a shared bus. */
function fakeLanes(ms: number, log: string[], failAt?: number) {
  let open = 0;
  let made = 0;
  return async (bytes: number, passes: number): Promise<BandwidthLane> => {
    made++;
    if (made === failAt) throw new Error("no lane");
    open++;
    log.push(`open ${bytes} ${passes}`);
    return {
      round: async () => ms * open,
      close: async () => {
        open--;
        log.push("close");
      },
    };
  };
}

describe("measureBandwidth", () => {
  it("gives a level for each count of threads, and the best level", async () => {
    const log: string[] = [];
    const record = await measureBandwidth(fakeLanes(1, log), { bytes: MIB, passes: 1, repeats: 3, warmup: 1, threads: [1, 2] });
    expect(record.format).toBe(BANDWIDTH_FORMAT);
    expect(record.levels.map((level) => level.threads)).toEqual([1, 2]);
    // One lane: 2 MiB in 1 ms. Two lanes: 4 MiB in 2 ms. The bus is full at one lane, so the two levels are equal.
    expect(record.levels.map((level) => level.bytesPerSecond)).toEqual([(2 * MIB) / 0.001, (2 * MIB) / 0.001]);
    expect(record.levels[0]?.rounds).toHaveLength(3);
    expect(record.best.threads).toBe(1);
    expect(log.filter((line) => line === "close")).toHaveLength(3);
  });

  it("closes the lanes that it made when a lane fails", async () => {
    const log: string[] = [];
    // The second lane fails, so the probe closes the first lane.
    await expect(measureBandwidth(fakeLanes(1, log, 2), { bytes: MIB, threads: [2], repeats: 1 })).rejects.toThrow("no lane");
    expect(log).toEqual([`open ${MIB} 4`, "close"]);
  });

  it("refuses bad options", async () => {
    const lanes = fakeLanes(1, []);
    await expect(measureBandwidth(lanes, { threads: [] })).rejects.toThrow(RangeError);
    await expect(measureBandwidth(lanes, { repeats: 0 })).rejects.toThrow(RangeError);
    await expect(measureBandwidth(lanes, { warmup: -1 })).rejects.toThrow(RangeError);
    await expect(measureBandwidth(lanes, { threads: [1.5] })).rejects.toThrow(RangeError);
  });
});

describe("messageQueue", () => {
  it("gives the messages in order, before and after a reader waits, and rejects after a failure", async () => {
    const queue = messageQueue();
    queue.push("a");
    expect(await queue.next()).toBe("a");
    const waiting = queue.next();
    queue.push("b");
    expect(await waiting).toBe("b");
    const failed = queue.next();
    queue.fail(new Error("stopped"));
    await expect(failed).rejects.toThrow("stopped");
    await expect(queue.next()).rejects.toThrow("stopped");
  });
});

describe("browserLanes", () => {
  it("runs the lane code in a Worker of a Blob URL, and releases the URL at the close", async () => {
    const log: string[] = [];
    class FakeWorker implements BrowserWorker {
      onmessage: ((event: { readonly data: unknown }) => void) | null = null;
      onerror: ((event: { readonly message: string }) => void) | null = null;
      constructor(url: string) {
        log.push(`worker ${url}`);
      }
      postMessage(message: unknown): void {
        const data = message === "go" ? 2 : "ready";
        queueMicrotask(() => this.onmessage?.({ data }));
      }
      terminate(): void {
        log.push("terminate");
      }
    }
    const scope: BrowserScope = {
      Worker: FakeWorker,
      Blob: class {
        constructor(parts: string[]) {
          log.push(`blob ${parts.join("").includes("self.postMessage") && parts.join("").includes("target.set(source)")}`);
        }
      },
      URL: { createObjectURL: () => "blob:1", revokeObjectURL: (url) => log.push(`revoke ${url}`) },
    };
    const record = await measureBandwidth(browserLanes(scope), { bytes: MIB, passes: 1, repeats: 2, warmup: 0, threads: [1] });
    expect(record.best.bytesPerSecond).toBe((2 * MIB) / 0.002);
    expect(log).toEqual(["blob true", "worker blob:1", "terminate", "revoke blob:1"]);
  });
});

describe("nodeLanes", () => {
  it("measures a bandwidth in a sane range, with an interval that holds the median", async () => {
    // Shared runners are noisy: this test checks only the range and the interval. It is not a speed gate.
    const record = await measureBandwidth(nodeLanes(), { bytes: 4 * MIB, passes: 2, repeats: 5, warmup: 1, threads: [1, 2] });
    for (const level of record.levels) {
      expect(level.bytesPerSecond).toBeGreaterThan(1e8);
      expect(level.bytesPerSecond).toBeLessThan(1e13);
      expect(level.low).toBeLessThanOrEqual(level.bytesPerSecond);
      expect(level.high).toBeGreaterThanOrEqual(level.bytesPerSecond);
    }
  }, 30_000);
});
