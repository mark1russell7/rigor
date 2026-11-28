import { type Fault, faultPlanOf } from "@mark1russell7/rigor-chaos";
import { describe, expect, it } from "vitest";
import { type LinkClock, frameLinkOf } from "./frame-link.ts";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const words = (frames: readonly Uint8Array[]): string[] => frames.map((frame) => new TextDecoder().decode(frame));

/** A manual clock: the timers run only in `advance`, in the order of their times. */
const manualClock = (start: number): LinkClock & { advance(ms: number): void; timers(): number } => {
  let now = start;
  let order = 0;
  let timers: { at: number; order: number; run: () => void }[] = [];
  return {
    now: () => now,
    after(ms, run) {
      const timer = { at: now + ms, order: (order += 1), run };
      timers.push(timer);
      return () => {
        timers = timers.filter((item) => item !== timer);
      };
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at || a.order - b.order);
        const next = timers[0];
        if (next === undefined || next.at > end) break;
        timers.shift();
        now = next.at;
        next.run();
      }
      now = end;
    },
    timers: () => timers.length,
  };
};

/** A fault with no connection. The omit applies to each kind of the union. */
type Omitted<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
const on = (fault: Omitted<Fault, "connection">): Fault => ({ connection: 0, ...fault }) as Fault;

const linkOf = (...faults: Fault[]) => {
  const clock = manualClock(1_000);
  const out = { up: [] as Uint8Array[], down: [] as Uint8Array[] };
  const link = frameLinkOf({
    plan: faultPlanOf(faults),
    clock,
    deliver: { up: (frame) => out.up.push(frame), down: (frame) => out.down.push(frame) },
  });
  const send = (direction: "up" | "down", ...values: string[]) => values.map((value) => link.send(direction, text(value)));
  return { clock, out, link, send };
};

describe("a frame link", () => {
  it("gives each frame at once and in order when the plan has no fault", () => {
    const { out, link, send, clock } = linkOf();
    send("up", "a", "b");
    send("down", "c");
    expect(words(out.up)).toEqual(["a", "b"]);
    expect(words(out.down)).toEqual(["c"]);
    expect(link.records).toEqual([]);
    expect(clock.timers()).toBe(0);
  });

  it("drops the frames of a drop, and the link stays open", () => {
    const { out, link, send } = linkOf(on({ direction: "up", at: { frame: 1 }, kind: "drop", count: 2 }));
    expect(send("up", "a", "bb", "c", "d")).toEqual([true, true, true, true]);
    expect(words(out.up)).toEqual(["a", "d"]);
    expect(link.records).toMatchObject([{ kind: "drop", frame: 1, bytes: 3, at: 0 }]);
    expect(link.close).toBeUndefined();
    expect(link.pending()).toEqual([]);
  });

  it("gives a delayed frame at its time on the clock, from the start of the link", () => {
    const { out, link, send, clock } = linkOf(on({ direction: "down", at: { frame: 0 }, kind: "delay", ms: 100, forMs: 1_000 }));
    clock.advance(50);
    send("down", "late");
    expect(out.down).toEqual([]);
    clock.advance(99);
    expect(out.down).toEqual([]);
    clock.advance(1);
    expect(words(out.down)).toEqual(["late"]);
    expect(link.records).toMatchObject([{ kind: "delay", at: 50 }]);
  });

  it("reverses the frames of a reorder, and copies the frames of a duplicate", () => {
    const reorder = linkOf(on({ direction: "up", at: { frame: 0 }, kind: "reorder", count: 3, holdMs: 1_000 }));
    reorder.send("up", "a", "b", "c");
    expect(words(reorder.out.up)).toEqual(["c", "b", "a"]);
    const copies = linkOf(on({ direction: "down", at: { frame: 0 }, kind: "duplicate", copies: 1 }));
    copies.send("down", "x", "y");
    expect(words(copies.out.down)).toEqual(["x", "x", "y"]);
  });

  it("gives the frames that a reorder holds at the end of the hold time, and at the end of the direction", () => {
    const timed = linkOf(on({ direction: "up", at: { frame: 0 }, kind: "reorder", count: 5, holdMs: 1_000 }));
    timed.send("up", "a", "b");
    expect(timed.out.up).toEqual([]);
    timed.clock.advance(1_000);
    expect(words(timed.out.up).sort()).toEqual(["a", "b"]);
    const ended = linkOf(on({ direction: "up", at: { frame: 0 }, kind: "reorder", count: 5, holdMs: 60_000 }));
    ended.send("up", "a", "b");
    ended.link.end("up");
    expect(words(ended.out.up).sort()).toEqual(["a", "b"]);
    expect(ended.link.send("up", text("c"))).toBe(false);
  });

  it("holds the frames of a stall until its end, then reads them in order", () => {
    const { out, link, send, clock } = linkOf(on({ direction: "up", at: { frame: 1 }, kind: "stall", ms: 500 }));
    send("up", "a", "b", "c");
    expect(words(out.up)).not.toContain("c");
    clock.advance(499);
    expect(words(out.up)).not.toContain("c");
    clock.advance(1);
    expect(words(out.up)).toEqual(["a", "b", "c"]);
    expect(link.records).toMatchObject([{ kind: "stall", frame: 1 }]);
  });

  it("ends the link at a cut: the frames before it go out, and send takes no frame after it", () => {
    const { out, link, send } = linkOf(on({ direction: "up", at: { frame: 1 }, kind: "cut" }));
    expect(send("up", "a", "b")).toEqual([true, true]);
    expect(words(out.up)).toEqual(["a"]);
    expect(link.close).toMatchObject({ kind: "cut", direction: "up" });
    expect(send("up", "c")).toEqual([false]);
    expect(send("down", "d")).toEqual([false]);
    expect(link.records.map((record) => record.kind)).toEqual(["cut"]);
  });

  it("applies only the faults of its connection, and gives the other faults as pending", () => {
    const other: Fault = { connection: 1, direction: "up", at: { frame: 0 }, kind: "reset" };
    const { out, link, send } = linkOf(other);
    send("up", "a");
    expect(words(out.up)).toEqual(["a"]);
    expect(link.pending()).toEqual([]);
    const own = linkOf(on({ direction: "down", at: { frame: 3 }, kind: "reset" }));
    expect(own.link.pending()).toHaveLength(1);
  });

  it("gives no frame after a stop", () => {
    const { out, link, send, clock } = linkOf(on({ direction: "up", at: { frame: 0 }, kind: "delay", ms: 100, forMs: 1_000 }));
    send("up", "a");
    link.stop();
    clock.advance(1_000);
    expect(out.up).toEqual([]);
    expect(clock.timers()).toBe(0);
    expect(send("up", "b")).toEqual([false]);
  });
});
