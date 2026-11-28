import { type Direction, type Fault, type FaultPlan, type WindowFault, triggerOf } from "@mark1russell7/rigor-chaos";
import { answerBytes } from "./answer.ts";

/**
 * An applier puts the faults of a plan into the frames of one direction of one connection. It is pure: it reads no
 * clock and writes no socket. Each time is in ms from the start of the connection. The proxy gives it each frame
 * with the time of the read, and it gives back the writes with their times.
 */

/** One write of bytes at a time. The time of each write of one direction is the same as, or more than, the time of the write before it. */
export interface Send {
  readonly bytes: Uint8Array;
  readonly at: number;
}

/** A record of one fault that the proxy applied. */
export interface FaultRecord {
  /** The position of the fault in the list `faults` of the plan, or in the list `windows` when `window` is true. */
  readonly index: number;
  /** This field is true for a fault of a window. */
  readonly window?: true;
  readonly connection: number;
  readonly direction: Direction;
  readonly kind: Fault["kind"];
  /** The time of the fault, in ms from the start of the connection. */
  readonly at: number;
  /** The bytes of the direction before the fault. */
  readonly byte: number;
  /** The frames of the direction before the fault. */
  readonly frame: number;
  /**
   * The bytes of the frames that a `split`, a `duplicate` or a `reorder` changed, or the bytes that a `drop` removed. For an
   * `answer`, it is the bytes of the response. It is 0 for the other kinds.
   */
  readonly bytes: number;
}

/** The result of one call to an applier. */
export interface Step {
  readonly sends: readonly Send[];
  readonly records: readonly FaultRecord[];
  /** The direction stops reading until this time. */
  readonly pauseUntil?: number;
  /** The connection closes. A `cut` closes after the writes before it, and a `reset` closes at once. */
  readonly close?: { readonly kind: "cut" | "reset"; readonly at: number };
  /** The response of an `answer`, for the client in both directions. After it, no byte goes to the client. A `cut` follows it. */
  readonly answer?: Send;
}

/** An applier of one direction of one connection. */
export interface Applier {
  /** This method takes one frame that the proxy read at the time `now`. */
  push(frame: Uint8Array, now: number): Step;
  /** This method applies the faults that are due at the time `now`. The proxy uses it at the time `wake`. */
  tick(now: number): Step;
  /** This method sends the frames that a `reorder` holds, at the end of the stream. */
  end(now: number): Step;
  /** The next time that `tick` has work to do, or `undefined`. */
  readonly wake: number | undefined;
  /** The faults of this direction that did not occur, with their positions in the plan. */
  pending(): readonly { readonly index: number; readonly fault: Fault }[];
}

interface Entry {
  readonly index: number;
  readonly fault: Fault | WindowFault;
  readonly value: number;
  /** The fault does not occur at this time or after it. It is infinite for a fault of a connection. */
  readonly until: number;
  readonly window: boolean;
}

/** A fault of a window with a point in bytes or frames. Its value is known only at the start of the window. */
interface Waiting {
  readonly index: number;
  readonly fault: WindowFault;
  readonly measure: "byte" | "frame";
  readonly offset: number;
  readonly from: number;
  readonly until: number;
}

interface Piece {
  readonly bytes: Uint8Array;
  readonly offset: number;
}

interface Unit {
  readonly pieces: readonly Piece[];
  readonly base: number;
}

/** A `drop` that operates: the frames that it removes from the stream. The applier records it at its end. */
interface Drop {
  readonly entry: Entry;
  left: number;
  bytes: number;
  readonly at: number;
  readonly byte: number;
  readonly frame: number;
}

interface Hold {
  readonly entry: Entry;
  readonly units: Unit[];
  left: number;
  readonly until: number;
  readonly at: number;
  readonly byte: number;
  readonly frame: number;
}

/** This function cuts bytes into `pieces` parts of near the same length. Each part has one byte or more. */
export function splitBytes(bytes: Uint8Array, pieces: number): Uint8Array[] {
  const count = Math.max(1, Math.min(pieces, bytes.length));
  const out: Uint8Array[] = [];
  for (let i = 0; i < count; i += 1) out.push(bytes.subarray(Math.floor((i * bytes.length) / count), Math.floor(((i + 1) * bytes.length) / count)));
  return out;
}

/**
 * This function gives the applier of one direction of one connection of a plan. `opened` is the start of the
 * connection, in ms from the start of the plan. The windows of the plan count from the start of the plan.
 */
export function applierOf(plan: FaultPlan, connection: number, direction: Direction, opened = 0): Applier {
  const lists: Record<"ms" | "byte" | "frame", Entry[]> = { ms: [], byte: [], frame: [] };
  plan.faults.forEach((fault, index) => {
    if (fault.connection !== connection || fault.direction !== direction) return;
    const trigger = triggerOf(fault.at);
    if (trigger !== undefined) lists[trigger.measure].push({ index, fault, value: trigger.value, until: Number.POSITIVE_INFINITY, window: false });
  });
  let waiting: Waiting[] = [];
  (plan.windows ?? []).forEach((fault, index) => {
    const trigger = triggerOf(fault.at);
    // The times of the window, in ms from the start of the connection.
    const from = Math.max(0, fault.window.from - opened);
    const until = fault.window.to - opened;
    if (fault.direction !== direction || trigger === undefined || until <= from) return;
    if (trigger.measure !== "ms") waiting.push({ index, fault, measure: trigger.measure, offset: trigger.value, from, until });
    else if (from + trigger.value < until) lists.ms.push({ index, fault, value: from + trigger.value, until, window: true });
  });
  for (const list of Object.values(lists)) list.sort((a, b) => a.value - b.value);

  const applied = new Set<number>();
  let byte = 0;
  let frame = 0;
  let last = 0;
  let closed = false;
  let delay: { readonly until: number; readonly ms: number } | undefined;
  let armed: Entry[] = [];
  let hold: Hold | undefined;
  let drop: Drop | undefined;

  let sends: Send[] = [];
  let records: FaultRecord[] = [];
  let pauseUntil: number | undefined;
  let close: Step["close"];
  let answer: Send | undefined;

  const record = (entry: Entry, at: number, bytes: number, where: { byte: number; frame: number } = { byte, frame }): void => {
    if (!entry.window) applied.add(entry.index);
    records.push({
      index: entry.index,
      ...(entry.window ? { window: true as const } : {}),
      connection,
      direction,
      kind: entry.fault.kind,
      at,
      byte: where.byte,
      frame: where.frame,
      bytes,
    });
  };

  /** This function removes each fault of a window that ended at or before `now`, thus it does not split a frame or set a wake. */
  const expire = (now: number): void => {
    if (drop !== undefined && drop.entry.until <= now) endDrop();
    for (const measure of ["ms", "byte", "frame"] as const) {
      if (lists[measure].some((entry) => entry.until <= now)) lists[measure] = lists[measure].filter((entry) => entry.until > now);
    }
    if (waiting.some((one) => one.until <= now)) waiting = waiting.filter((one) => one.until > now);
  };

  /** This function puts each fault of a window that started at or before `now` into its list. Its value comes from the counts at that time. */
  const activate = (now: number): void => {
    if (waiting.length === 0) return;
    const later: Waiting[] = [];
    for (const one of waiting) {
      if (one.from > now) {
        later.push(one);
        continue;
      }
      const list = lists[one.measure];
      const entry: Entry = { index: one.index, fault: one.fault, value: (one.measure === "byte" ? byte : frame) + one.offset, until: one.until, window: true };
      const at = list.findIndex((other) => other.value > entry.value);
      list.splice(at === -1 ? list.length : at, 0, entry);
    }
    waiting = later;
  };

  /** This function records the drop that operates, at the end of its frames, of its window or of the stream. */
  const endDrop = (): void => {
    if (drop === undefined) return;
    record(drop.entry, drop.at, drop.bytes, drop);
    drop = undefined;
  };

  const schedule = (unit: Unit, now: number): void => {
    const base = Math.max(now, unit.base);
    for (const piece of unit.pieces) {
      last = Math.max(last, base + piece.offset);
      sends.push({ bytes: piece.bytes, at: last });
    }
  };

  const release = (now: number): void => {
    if (hold === undefined) return;
    const held = hold;
    hold = undefined;
    const total = held.units.reduce((sum, unit) => sum + unit.pieces.reduce((s, piece) => s + piece.bytes.length, 0), 0);
    record(held.entry, held.at, total, held);
    for (const unit of [...held.units].reverse()) schedule(unit, now);
  };

  /** This function applies one fault at the time `now`. */
  const fire = (entry: Entry, now: number): void => {
    const fault = entry.fault;
    switch (fault.kind) {
      case "cut":
      case "reset":
        release(now);
        endDrop();
        record(entry, now, 0);
        closed = true;
        close = { kind: fault.kind, at: fault.kind === "cut" ? Math.max(now, last) : now };
        return;
      case "stall":
        record(entry, now, 0);
        pauseUntil = Math.max(pauseUntil ?? 0, now + fault.ms);
        last = Math.max(last, now + fault.ms);
        return;
      case "delay":
        record(entry, now, 0);
        delay = { until: now + fault.forMs, ms: Math.max(fault.ms, delay !== undefined && now < delay.until ? delay.ms : 0) };
        return;
      case "drop":
        // A second drop ends the first. The frames of the second count from its point.
        endDrop();
        drop = { entry, left: fault.count, bytes: 0, at: now, byte, frame };
        return;
      case "reorder":
        release(now);
        hold = { entry, units: [], left: fault.count, until: now + fault.holdMs, at: now, byte, frame };
        return;
      case "answer": {
        // The frames that a reorder holds came before the point, thus they go out before the answer.
        release(now);
        endDrop();
        const bytes = answerBytes(fault);
        record(entry, now, bytes.length);
        const at = direction === "down" ? Math.max(now, last) : now;
        answer = { bytes, at };
        closed = true;
        close = { kind: "cut", at };
        return;
      }
      default:
        armed.push(entry);
    }
  };

  const fireUntil = (list: Entry[], value: number, now: number): void => {
    while (!closed && list.length > 0 && (list[0] as Entry).value <= value) {
      const entry = list.shift() as Entry;
      // A fault of a window that is due after the end of its window does not occur.
      if (now < entry.until) fire(entry, now);
    }
  };

  const fireTimes = (now: number): void => {
    fireUntil(lists.ms, now, now);
    if (!closed && hold !== undefined && now >= hold.until) release(now);
  };

  /** This function sends one piece of a frame, with the faults that wait for a frame. */
  const emit = (bytes: Uint8Array, now: number): void => {
    if (delay !== undefined && now >= delay.until) delay = undefined;
    let pieces: Piece[] = [{ bytes, offset: 0 }];
    for (const entry of armed) {
      // A split or a duplicate of a window applies only to a frame in the window.
      if (now >= entry.until) continue;
      const fault = entry.fault;
      if (fault.kind === "split") {
        const parts = pieces.flatMap((piece) => splitBytes(piece.bytes, fault.pieces));
        pieces = parts.map((part, i) => ({ bytes: part, offset: i * fault.gapMs }));
      } else if (fault.kind === "duplicate") {
        const span = pieces.length === 0 ? 0 : (pieces[pieces.length - 1] as Piece).offset;
        pieces = Array.from({ length: fault.copies + 1 }, (_, copy) => pieces.map((piece) => ({ bytes: piece.bytes, offset: piece.offset + copy * span }))).flat();
      }
      record(entry, now, bytes.length);
    }
    armed = [];
    const unit: Unit = { pieces, base: now + (delay?.ms ?? 0) };
    if (hold === undefined) {
      schedule(unit, now);
      return;
    }
    hold.units.push(unit);
    hold.left -= 1;
    if (hold.left === 0) release(now);
  };

  const step = (): Step => {
    const out: Step = {
      sends,
      records,
      ...(pauseUntil === undefined ? {} : { pauseUntil }),
      ...(close === undefined ? {} : { close }),
      ...(answer === undefined ? {} : { answer }),
    };
    sends = [];
    records = [];
    pauseUntil = undefined;
    close = undefined;
    answer = undefined;
    return out;
  };

  return {
    push(bytes, now) {
      if (closed) return step();
      fireTimes(now);
      expire(now);
      activate(now);
      fireUntil(lists.frame, frame, now);
      let rest = bytes;
      let dropped = false;
      while (!closed && rest.length > 0) {
        fireUntil(lists.byte, byte, now);
        if (closed) break;
        const next = lists.byte[0]?.value;
        const take = next !== undefined && next < byte + rest.length ? next - byte : rest.length;
        if (drop !== undefined) {
          // The bytes of a dropped frame do not go out. The counts of the stream include them.
          drop.bytes += take;
          dropped = true;
        } else emit(rest.subarray(0, take), now);
        byte += take;
        rest = rest.subarray(take);
      }
      frame += 1;
      if (dropped && drop !== undefined) {
        drop.left -= 1;
        if (drop.left === 0) endDrop();
      }
      return step();
    },
    tick(now) {
      if (!closed) {
        fireTimes(now);
        expire(now);
      }
      return step();
    },
    end(now) {
      if (!closed) release(now);
      endDrop();
      closed = true;
      return step();
    },
    get wake() {
      if (closed) return undefined;
      const times = [lists.ms[0]?.value, hold?.until].filter((time): time is number => time !== undefined);
      return times.length === 0 ? undefined : Math.min(...times);
    },
    /** The faults of windows are not in this list. A fault of a window does not belong to one connection. */
    pending() {
      return plan.faults.flatMap((fault, index) => (fault.connection === connection && fault.direction === direction && !applied.has(index) ? [{ index, fault }] : []));
    },
  };
}
