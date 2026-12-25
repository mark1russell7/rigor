import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { NETWORK_QUIET_MS, NetworkBusyError, type QuietPage, type QuietRequest, watchNetwork } from "./network-quiet.ts";
import type { TryClock } from "./try-clock.ts";

/** A clock that moves only with `pass`. */
function handClock(): TryClock & { pass(ms: number): void; waiting(): number } {
  let now = 0;
  let next = 0;
  const calls = new Map<number, { at: number; run: () => void }>();
  return {
    after(ms, run) {
      const id = next++;
      calls.set(id, { at: now + ms, run });
      return () => void calls.delete(id);
    },
    pass(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...calls].filter(([, call]) => call.at <= end).sort(([a, x], [b, y]) => x.at - y.at || a - b)[0];
        if (due === undefined) break;
        calls.delete(due[0]);
        now = due[1].at;
        due[1].run();
      }
      now = end;
    },
    waiting: () => calls.size,
  };
}

const requestOf = (url: string): QuietRequest => ({ url: () => url });

/** A page whose requests the test starts and ends. */
function fakePage(): { page: QuietPage; start(url: string): QuietRequest; end(request: QuietRequest, event?: "requestfinished" | "requestfailed"): void } {
  const events = new EventEmitter();
  return {
    page: { on: (event, listener) => events.on(event, listener) },
    start(url) {
      const request = requestOf(url);
      events.emit("request", request);
      return request;
    },
    end: (request, event = "requestfinished") => void events.emit(event, request),
  };
}

/** The value of a promise that has a result, or `waiting`. */
const stateOf = <T>(work: Promise<T>): Promise<T | "waiting"> => Promise.race([work, new Promise<"waiting">((resolve) => setImmediate(() => resolve("waiting")))]);

describe("watchNetwork", () => {
  it("is quiet only after the full quiet time with no open request", async () => {
    const clock = handClock();
    const { page, start, end } = fakePage();
    const watch = watchNetwork(page, { clock });
    const first = start("http://localhost/a.js");
    const quiet = watch.quiet(10_000);
    clock.pass(3000);
    expect(await stateOf(quiet)).toBe("waiting");
    end(first);
    clock.pass(NETWORK_QUIET_MS - 1);
    // A request in the quiet time starts the quiet time again
    const second = start("http://localhost/b.js");
    end(second, "requestfailed");
    clock.pass(NETWORK_QUIET_MS - 1);
    expect(await stateOf(quiet)).toBe("waiting");
    clock.pass(1);
    expect(await stateOf(quiet)).toBe(true);
    // The wait leaves no timer behind
    expect(clock.waiting()).toBe(0);
  });

  it("does not count the stream that the caller names, and it counts the same page without the option", async () => {
    const run = async (ignore?: (url: URL) => boolean): Promise<boolean> => {
      const clock = handClock();
      const { page, start } = fakePage();
      const watch = watchNetwork(page, { clock, ...(ignore === undefined ? {} : { ignore }) });
      start("http://localhost/api/follow?from=3");
      const quiet = watch.quiet(20_000);
      clock.pass(20_000);
      return quiet;
    };
    expect(await run((url) => url.pathname === "/api/follow")).toBe(true);
    expect(await run()).toBe(false);
  });

  it("names the open requests when the limit ends first", async () => {
    const clock = handClock();
    const { page, start } = fakePage();
    const watch = watchNetwork(page, { clock });
    start("http://localhost/slow");
    start("http://localhost/slow");
    expect(watch.open()).toEqual(["http://localhost/slow", "http://localhost/slow"]);
    const work = watch.expectQuiet(1000).catch((error: unknown) => error);
    clock.pass(1000);
    const error = await work;
    expect(error).toBeInstanceOf(NetworkBusyError);
    expect(error).toMatchObject({ limitMs: 1000, open: ["http://localhost/slow", "http://localhost/slow"] });
    expect((error as Error).message).toBe("The network was not quiet in 1000 ms. Open requests: http://localhost/slow, http://localhost/slow");
    expect(clock.waiting()).toBe(0);
  });

  it("tells that short requests followed one another when no request is open at the limit", async () => {
    const clock = handClock();
    const { page, start, end } = fakePage();
    const work = watchNetwork(page, { clock }).expectQuiet(1000).catch((error: unknown) => error);
    for (let i = 0; i < 4; i += 1) {
      clock.pass(250);
      end(start("http://localhost/poll"));
    }
    expect((await work) as Error).toMatchObject({ name: "NetworkBusyError", open: [] });
  });

  it("serves two waits at one time, each with its own limit", async () => {
    const clock = handClock();
    const { page, start, end } = fakePage();
    const watch = watchNetwork(page, { clock, quietMs: 100 });
    const request = start("http://localhost/a");
    const short = watch.quiet(50);
    const long = watch.quiet(5000);
    clock.pass(60);
    expect(await short).toBe(false);
    end(request);
    clock.pass(100);
    expect(await long).toBe(true);
  });

  it("works with the timer of Node.js, and refuses a quiet time that is not a number of 0 or more", async () => {
    const { page } = fakePage();
    expect(await watchNetwork(page, { quietMs: 1 }).quiet(5000)).toBe(true);
    for (const quietMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => watchNetwork(page, { quietMs })).toThrow(RangeError);
  });
});
