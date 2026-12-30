import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { WaitTimeoutError, type WaitClock, waitUntil } from "./wait-until.ts";

afterEach(() => {
  vi.useRealTimers();
});

/** This function gives a clock that moves only in `sleep`, and the list of its sleeps. */
const testClock = (): WaitClock & { readonly sleeps: number[] } => {
  let time = 1_000;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => time,
    sleep: (ms) => {
      sleeps.push(ms);
      time += ms;
    },
  };
};

const failure = async (waiting: Promise<unknown>): Promise<WaitTimeoutError> => {
  const error: unknown = await waiting.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(WaitTimeoutError);
  return error as WaitTimeoutError;
};

describe("waitUntil", () => {
  it("gives the first value that holds, with its type, and does not sleep after it", async () => {
    const clock = testClock();
    const values = [undefined, null, false, { id: 7 }] as const;
    let at = 0;
    const value = await waitUntil(() => values[at++], { clock, pollMs: 20 });
    expect(value).toEqual({ id: 7 });
    expectTypeOf(value).toEqualTypeOf<{ readonly id: 7 }>();
    expect(clock.sleeps).toEqual([20, 20, 20]);
  });

  it.each([0, "", Number.NaN])("holds for %j, which is a value", async (value) => {
    expect(await waitUntil(() => value, { clock: testClock() })).toBe(value);
  });

  it("names the condition, the time, the reads and the last value at the limit", async () => {
    const rows: string[] = [];
    let reads = 0;
    const error = await failure(
      waitUntil(
        () => {
          reads += 1;
          if (reads < 4) rows.push(`row ${reads}`);
          return rows;
        },
        { what: "the fourth row", timeoutMs: 50, clock: testClock(), accept: (seen) => seen.length === 4 },
      ),
    );
    expect(error.message).toBe('The test waited 50 ms for the fourth row, and read it 6 times. The last value was ["row 1","row 2","row 3"].');
    expect(error).toMatchObject({ what: "the fourth row", last: ["row 1", "row 2", "row 3"], reads: 6, waitedMs: 50 });
  });

  it("reads one time at the limit, so a late timer does not fail a condition that holds", async () => {
    let time = 0;
    // The computer is slow: a sleep of 10 ms takes 500 ms
    const slow: WaitClock = { now: () => time, sleep: () => void (time += 500) };
    expect(await waitUntil(() => time >= 500, { timeoutMs: 100, clock: slow })).toBe(true);
  });

  it("shortens the last sleep to the limit", async () => {
    const clock = testClock();
    await failure(waitUntil(() => false, { timeoutMs: 25, pollMs: 10, clock }));
    expect(clock.sleeps).toEqual([10, 10, 5]);
  });

  it("ends with the error of a read, and reads again only with retryErrors", async () => {
    let reads = 0;
    const read = (): boolean => {
      reads += 1;
      if (reads < 3) throw new Error(`no server at read ${reads}`);
      return true;
    };
    await expect(waitUntil(read, { clock: testClock() })).rejects.toThrow("no server at read 1");
    expect(await waitUntil(read, { clock: testClock(), retryErrors: true })).toBe(true);
    expect(reads).toBe(3);
  });

  it("has the last thrown error as its cause, with the fault below it in the message", async () => {
    const fault = new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") });
    const error = await failure(waitUntil(() => Promise.reject(fault), { timeoutMs: 10, clock: testClock(), retryErrors: true }));
    expect(error.cause).toBe(fault);
    expect(error.message).toContain("fetch failed");
    expect(error.message).toContain("connect ECONNREFUSED");
  });

  it("ends on the real clock, also for a read that gives no answer", async () => {
    const error = await failure(waitUntil(() => new Promise<boolean>(() => undefined), { timeoutMs: 20 }));
    expect(error.message).toContain("The last read gave no answer.");
    expect(error.reads).toBe(1);
  });

  it("goes on with the real time when the test fakes the timers", async () => {
    vi.useFakeTimers();
    let reads = 0;
    expect(await waitUntil(() => (reads += 1) === 3)).toBe(true);
  });

  it("throws for a clock that does not move, and does not hang", async () => {
    await expect(waitUntil(() => false, { clock: { now: () => 5, sleep: () => undefined } })).rejects.toThrow("the clock did not move");
  });

  it("shows a value with a cycle and a bigint, and cuts a long value", async () => {
    const cycle: { self?: unknown } = {};
    cycle.self = cycle;
    const last = async (value: unknown): Promise<string> => (await failure(waitUntil(() => value, { timeoutMs: 0, clock: testClock(), accept: () => false }))).message;
    expect(await last(cycle)).toContain("The last value was [object Object].");
    expect(await last(12n)).toContain("The last value was 12.");
    expect((await last("x".repeat(10_000))).length).toBeLessThan(2_200);
  });

  it.each([{ timeoutMs: -1 }, { timeoutMs: Number.NaN }, { pollMs: 0 }, { pollMs: Number.POSITIVE_INFINITY }])("throws for %o", async (options) => {
    await expect(waitUntil(() => true, options)).rejects.toThrow(RangeError);
  });
});
