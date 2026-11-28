import type { Direction, Fault, FaultPlan } from "@mark1russell7/rigor-chaos";
import type { FaultRecord, Send } from "./applier.ts";
import { type ConnectionClose, type ConnectionStep, connectionOf } from "./connection.ts";

/**
 * A frame link applies the faults of a plan to a link of frames with no socket. Examples are a radio link and a
 * simulated network. It uses the same rules and the same records as the stream proxies (`connectionOf`). The link adds the timers.
 *
 * - Each call of `send` gives one frame of a direction. The link gives each frame that goes out to `deliver` of that direction.
 * - Each time is in ms from the start of the link. The start is the time of the clock when `frameLinkOf` makes the link.
 * - A `stall` holds the frames of its direction until its end. Then the link reads them in order.
 * - A `split` gives each part as a frame. A `cut` or a `reset` ends the link: `send` then takes no frame.
 * - For the loss of datagrams, use the kind `drop` of `@mark1russell7/rigor-chaos`.
 */

/** A clock of a frame link: the time in ms, and a timer that gives its cancel. The clocks of `@mark1russell7/algebra/clock` fit it. */
export interface LinkClock {
  now(): number;
  after(ms: number, run: () => void): () => void;
}

/** The options of a frame link. */
export interface FrameLinkOptions {
  /** The plan of the faults. */
  readonly plan: FaultPlan;
  /** The clock of the timers. A test gives a test clock. */
  readonly clock: LinkClock;
  /** The function of each direction that gets each frame that goes out. */
  readonly deliver: Readonly<Record<Direction, (frame: Uint8Array) => void>>;
  /** The connection of the plan that the link applies. The default is 0. */
  readonly connection?: number;
  /** The start of the link in ms from the start of the plan, for the windows of the plan. The default is 0. */
  readonly opened?: number;
}

/** A link of frames with the faults of a plan. `frameLinkOf` makes one. */
export interface FrameLink {
  /** This method gives one frame of a direction to the link. It is false when the link takes no frame: after a close, an end or a stop. */
  send(direction: Direction, frame: Uint8Array): boolean;
  /** This method ends a direction. The frames that a `reorder` holds go out. */
  end(direction: Direction): void;
  /** This method stops each timer of the link. No frame goes out after it. */
  stop(): void;
  /** The records of the faults that occurred, in order. */
  readonly records: readonly FaultRecord[];
  /** The frames that a `reset` lost, and the frames that waited for the end of a stall at the close. */
  readonly lost: Readonly<Record<Direction, readonly Send[]>>;
  /** The close of the link, or `undefined` while the link is open. */
  readonly close: ConnectionClose | undefined;
  /** This method gives the faults of the plan that did not occur, in the order of the plan. */
  pending(): readonly { readonly index: number; readonly fault: Fault }[];
}

const DIRECTIONS = ["up", "down"] as const;

/** This function gives a frame link that applies the faults of one connection of a plan, on a clock. */
export function frameLinkOf(options: FrameLinkOptions): FrameLink {
  const { clock, deliver } = options;
  const model = connectionOf(options.plan, options.connection ?? 0, options.opened ?? 0);
  const start = clock.now();
  const records: FaultRecord[] = [];
  const lost: Record<Direction, Send[]> = { up: [], down: [] };
  /** The frames that a stall holds, in order. */
  const inbox: Record<Direction, Uint8Array[]> = { up: [], down: [] };
  /** The ends of the directions that wait for the frames that a stall holds. */
  const ending: Record<Direction, boolean> = { up: false, down: false };
  const ended: Record<Direction, boolean> = { up: false, down: false };
  const timers: Record<Direction, (() => void) | undefined> = { up: undefined, down: undefined };
  let stopped = false;

  const time = (): number => clock.now() - start;

  const take = (step: ConnectionStep): void => {
    records.push(...step.records);
    for (const direction of DIRECTIONS) lost[direction].push(...step.lost[direction]);
  };

  const read = (direction: Direction, now: number): void => {
    const frames = inbox[direction];
    while (frames.length > 0 && model.close === undefined && model.pausedUntil(direction) <= now) {
      take(model.read(direction, frames.shift() as Uint8Array, now));
    }
    if (model.close !== undefined) {
      // The frames that waited for the end of a stall do not go out after the close.
      for (const frame of frames.splice(0)) lost[direction].push({ bytes: frame, at: now });
    }
    if (ending[direction] && frames.length === 0) {
      ending[direction] = false;
      take(model.end(direction, now));
    }
  };

  const schedule = (direction: Direction, now: number): void => {
    timers[direction]?.();
    timers[direction] = undefined;
    const times = [model.next(direction), model.wake(direction)];
    if (inbox[direction].length > 0) times.push(model.pausedUntil(direction));
    const at = Math.min(...times.filter((value): value is number => value !== undefined));
    if (Number.isFinite(at)) timers[direction] = clock.after(Math.max(0, at - now), settle);
  };

  /** This function applies the faults that are due, reads the frames that a stall held, and gives the writes that are due. */
  function settle(): void {
    if (stopped) return;
    const now = time();
    for (const direction of DIRECTIONS) {
      const wake = model.wake(direction);
      if (wake !== undefined && wake <= now) take(model.tick(direction, now));
      read(direction, now);
    }
    // A step of one direction can add writes to the other direction: the response of an `answer`.
    for (const direction of DIRECTIONS) for (const send of model.due(direction, now)) deliver[direction](send.bytes);
    for (const direction of DIRECTIONS) schedule(direction, now);
  }

  return {
    send(direction, frame) {
      if (stopped || model.close !== undefined || ended[direction]) return false;
      inbox[direction].push(frame);
      settle();
      return true;
    },
    end(direction) {
      if (stopped || ended[direction]) return;
      ended[direction] = true;
      ending[direction] = true;
      settle();
    },
    stop() {
      stopped = true;
      for (const direction of DIRECTIONS) {
        timers[direction]?.();
        timers[direction] = undefined;
      }
    },
    records,
    lost,
    get close() {
      return model.close;
    },
    pending: () => model.pending(),
  };
}
