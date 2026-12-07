/**
 * The connection ledger of a test peer. The ledger records each TCP connection that a peer accepts. A record has the
 * open time, the end time, the side that ended it, how it ended, and the bytes in each direction. A step ends a
 * connection by its number. The ledger works for each server of `node:net`, thus for HTTP, WebSocket and raw TCP peers.
 *
 * The records are data. Each time is a value of one monotonic clock, `performance.now()` by default. A gate reads the
 * events of the ledger as a stream. Thus a gate can wait for an event, and it does not need a copy of each record.
 */
import type { Server, Socket } from "node:net";

/** The side that ended a connection. `peer` is the server of the test. `client` is the program under test. */
export type EndSide = "peer" | "client";

/** How a connection ended. `fin` is a normal close of TCP. `reset` is a reset, an error, or a destroy of the socket. */
export type EndKind = "fin" | "reset";

/** The event of a connection that opens. */
export interface LedgerOpen {
  readonly kind: "open";
  /** The number of the connection. The ledger numbers the connections from 0, in the order that it tracks them. */
  readonly connection: number;
  /** The time of the open on the clock of the ledger, in ms. */
  readonly at: number;
}

/** The event of a connection that ended. */
export interface LedgerEnd {
  readonly kind: "end";
  readonly connection: number;
  /** The time of the end on the clock of the ledger, in ms. */
  readonly at: number;
  readonly by: EndSide;
  readonly how: EndKind;
  /** The code of the socket error, for example `ECONNRESET`, or null. */
  readonly error: string | null;
  /** The bytes that the peer read from the client on the connection. */
  readonly bytesUp: number;
  /** The bytes that the peer wrote to the client on the connection. */
  readonly bytesDown: number;
}

/** One event of a ledger. */
export type LedgerEvent = LedgerOpen | LedgerEnd;

/** The record of one connection. The fields of an end are null while the connection is open. */
export interface ConnectionRecord {
  readonly connection: number;
  readonly openedAt: number;
  readonly endedAt: number | null;
  readonly by: EndSide | null;
  readonly how: EndKind | null;
  readonly error: string | null;
  /** The bytes from the client. For an open connection, `records` gives the count at the time of the call. */
  readonly bytesUp: number;
  /** The bytes to the client. For an open connection, `records` gives the count at the time of the call. */
  readonly bytesDown: number;
}

/** The options of a ledger. */
export interface ConnectionLedgerOptions {
  /** The monotonic clock of the ledger, in ms. The default is `performance.now()`. */
  readonly now?: () => number;
}

/**
 * A connection ledger. After the last server of a ledger closes, the maker of the ledger uses `finish`. Then the stream
 * of events ends after the end of each connection.
 */
export interface ConnectionLedger {
  /** This method gives the time on the clock of the ledger. */
  now(): number;
  /**
   * This method adds a socket to the ledger and gives its number. A socket that the ledger has gets its number again.
   * The ledger reads the end of a client only when the peer reads the socket.
   */
  track(socket: Socket): number;
  /** This method tracks each connection of `server`, and gives a function that stops it. */
  attach(server: Server): () => void;
  /**
   * This method ends the connection `connection` from the side of the peer. `fin` closes the TCP connection, and
   * `reset` resets it. The default is `fin`. The method gives false for a connection that the ledger does not have or
   * that ended.
   */
  end(connection: number, how?: EndKind): boolean;
  /** This method gives the record of each connection, in the order of the numbers. */
  records(): readonly ConnectionRecord[];
  /** This method gives the number of each open connection, in increasing order. */
  openConnections(): readonly number[];
  /**
   * This method gives the events of the ledger as a stream. Each stream starts at the first event, and then it waits for
   * the next events. A stream ends after `finish` and the end of each connection. Give each reader its own stream.
   */
  events(): AsyncIterable<LedgerEvent>;
  /** This method tells the ledger that no new connection comes. */
  finish(): void;
  /** This value is true after `finish` and the end of each connection. */
  readonly finished: boolean;
}

/** The state of one tracked socket. */
interface Entry {
  readonly socket: Socket;
  readonly openedAt: number;
  ended: LedgerEnd | undefined;
  cause: { readonly by: EndSide; readonly how: EndKind; readonly error: string | null } | undefined;
}

const codeOf = (error: unknown): string | null => {
  const code = (error as { readonly code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
};

/** This function gives the record of an open event, with the end of `end` when it is given. */
function connectionRecordOf(open: { readonly connection: number; readonly at: number }, end: LedgerEnd | undefined, bytesUp = 0, bytesDown = 0): ConnectionRecord {
  return Object.freeze({
    connection: open.connection,
    openedAt: open.at,
    endedAt: end?.at ?? null,
    by: end?.by ?? null,
    how: end?.how ?? null,
    error: end?.error ?? null,
    bytesUp: end?.bytesUp ?? bytesUp,
    bytesDown: end?.bytesDown ?? bytesDown,
  });
}

/** This function starts a connection ledger. */
export function createConnectionLedger(options: ConnectionLedgerOptions = {}): ConnectionLedger {
  const now = options.now ?? ((): number => performance.now());
  const entries: Entry[] = [];
  const numbers = new WeakMap<Socket, number>();
  const log: LedgerEvent[] = [];
  const wakers = new Set<() => void>();
  let closing = false;

  const isFinished = (): boolean => closing && entries.every((entry) => entry.ended !== undefined);
  const emit = (event: LedgerEvent): void => {
    log.push(Object.freeze(event));
    for (const waker of [...wakers]) waker();
  };

  const track = (socket: Socket): number => {
    const known = numbers.get(socket);
    if (known !== undefined) return known;
    const connection = entries.length;
    const entry: Entry = { socket, openedAt: now(), ended: undefined, cause: undefined };
    entries.push(entry);
    numbers.set(socket, connection);
    // The first sign decides the side. A close with no sign is a destroy of the socket by the peer.
    const decide = (by: EndSide, how: EndKind, error: string | null): void => {
      entry.cause ??= { by, how, error };
    };
    socket.on("end", () => decide("client", "fin", null));
    socket.on("finish", () => decide("peer", "fin", null));
    socket.on("error", (error: unknown) => decide("client", "reset", codeOf(error)));
    socket.once("close", () => {
      decide("peer", "reset", null);
      const cause = entry.cause as NonNullable<Entry["cause"]>;
      const end: LedgerEnd = { kind: "end", connection, at: now(), by: cause.by, how: cause.how, error: cause.error, bytesUp: socket.bytesRead, bytesDown: socket.bytesWritten };
      entry.ended = end;
      emit(end);
    });
    emit({ kind: "open", connection, at: entry.openedAt });
    return connection;
  };

  const events = (): AsyncIterable<LedgerEvent> => ({
    [Symbol.asyncIterator]: (): AsyncIterator<LedgerEvent, undefined> => {
      let place = 0;
      let stopped = false;
      let waker: (() => void) | undefined;
      const done: IteratorReturnResult<undefined> = { done: true, value: undefined };
      return {
        next: () =>
          new Promise<IteratorResult<LedgerEvent, undefined>>((resolve) => {
            const step = (): boolean => {
              if (stopped) resolve(done);
              else if (place < log.length) {
                resolve({ done: false, value: log[place] as LedgerEvent });
                place += 1;
              } else if (isFinished()) resolve(done);
              else return false;
              return true;
            };
            if (step()) return;
            const wake = (): void => {
              if (!step()) return;
              wakers.delete(wake);
              waker = undefined;
            };
            waker = wake;
            wakers.add(wake);
          }),
        return: () => {
          stopped = true;
          waker?.();
          return Promise.resolve(done);
        },
      };
    },
  });

  return {
    now,
    track,
    attach(server) {
      const listener = (socket: Socket): void => {
        track(socket);
      };
      server.on("connection", listener);
      return () => {
        server.off("connection", listener);
      };
    },
    end(connection, how = "fin") {
      const entry = entries[connection];
      if (entry === undefined || entry.ended !== undefined || entry.socket.destroyed) return false;
      entry.cause ??= { by: "peer", how, error: null };
      if (how === "fin") entry.socket.end();
      else entry.socket.resetAndDestroy();
      return true;
    },
    records: () =>
      entries.map((entry, connection) => connectionRecordOf({ connection, at: entry.openedAt }, entry.ended, entry.socket.bytesRead, entry.socket.bytesWritten)),
    openConnections: () => entries.flatMap((entry, connection) => (entry.ended === undefined ? [connection] : [])),
    events,
    finish() {
      closing = true;
      for (const waker of [...wakers]) waker();
    },
    get finished() {
      return isFinished();
    },
  };
}

/**
 * This function gives the record of each connection from a list of events, in the order of the numbers. An open
 * connection has the byte counts 0. The function throws a `RangeError` for a list that a ledger cannot give.
 */
export function connectionsOf(events: Iterable<LedgerEvent>): ConnectionRecord[] {
  const out = new Map<number, ConnectionRecord>();
  for (const event of events) {
    const known = out.get(event.connection);
    if (event.kind === "open") {
      if (known !== undefined) throw new RangeError(`connectionsOf: the connection ${event.connection} opens two times.`);
      out.set(event.connection, connectionRecordOf(event, undefined));
    } else {
      if (known === undefined) throw new RangeError(`connectionsOf: the connection ${event.connection} ends before it opens.`);
      if (known.endedAt !== null) throw new RangeError(`connectionsOf: the connection ${event.connection} ends two times.`);
      out.set(event.connection, connectionRecordOf({ connection: event.connection, at: known.openedAt }, event));
    }
  }
  return [...out.values()].sort((a, b) => a.connection - b.connection);
}

/** The options of `quietWithin`. */
export interface QuietOptions {
  /** The start of the window on the clock of the ledger, for example the time of a call of `close()`. */
  readonly after: number;
  /** The length of the window in ms. The window ends at `after + limitMs`. */
  readonly limitMs: number;
  /** The clock of the ledger. The default is `performance.now()`. */
  readonly now?: () => number;
  /**
   * With `true`, the gate reads until the end of the window, also after the end of each connection. Thus it sees each
   * connection that opens late. The default is `false`: the gate stops when no connection is open.
   */
  readonly hold?: boolean;
}

/** The result of `quietWithin`. */
export interface QuietReport {
  /** The connections that were open when the gate stopped, in increasing order. */
  readonly open: readonly number[];
  /** The connections that opened after `after`, in increasing order. */
  readonly late: readonly number[];
  /** The end events in the window, in their order. */
  readonly ends: readonly LedgerEnd[];
}

/** This function gives the next value of `iterator`, or `stop` when `wait` settles first. */
const nextOr = async <T>(iterator: AsyncIterator<T>, wait: Promise<"stop">): Promise<IteratorResult<T> | "stop"> => Promise.race([iterator.next(), wait]);

/** This function gives a promise that settles after the events that are ready at this time. */
const idle = (): Promise<"stop"> => new Promise((resolve) => setImmediate(() => resolve("stop")));

/**
 * This gate reads a stream of ledger events until each connection ended, or until the end of the window. It gives the
 * connections that stayed open and the connections that opened late. An event after the window stops the read.
 */
export async function quietWithin(events: AsyncIterable<LedgerEvent>, options: QuietOptions): Promise<QuietReport> {
  const now = options.now ?? ((): number => performance.now());
  const deadline = options.after + options.limitMs;
  const open = new Set<number>();
  const late: number[] = [];
  const ends: LedgerEnd[] = [];
  const iterator = events[Symbol.asyncIterator]();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<"stop">((resolve) => {
    timer = setTimeout(() => resolve("stop"), Math.max(0, deadline - now()));
  });
  try {
    for (;;) {
      // With no open connection, the gate reads only the events that are ready, unless it holds.
      const wait = open.size === 0 && options.hold !== true ? Promise.race([expired, idle()]) : expired;
      const next = await nextOr(iterator, wait);
      if (next === "stop" || next.done === true || next.value.at > deadline) break;
      const event = next.value;
      if (event.kind === "open") {
        open.add(event.connection);
        if (event.at > options.after) late.push(event.connection);
      } else {
        open.delete(event.connection);
        if (event.at >= options.after) ends.push(event);
      }
    }
  } finally {
    clearTimeout(timer);
    await iterator.return?.();
  }
  return { open: [...open].sort((a, b) => a - b), late: late.sort((a, b) => a - b), ends };
}

/** The options of `nextEvent`. */
export interface NextEventOptions {
  /** The time in ms that the gate waits. */
  readonly limitMs: number;
}

/**
 * This gate reads a stream of ledger events and gives the first event that `match` accepts. It gives `undefined` after
 * `limitMs`, or at the end of the stream.
 */
export async function nextEvent(events: AsyncIterable<LedgerEvent>, match: (event: LedgerEvent) => boolean, options: NextEventOptions): Promise<LedgerEvent | undefined> {
  const iterator = events[Symbol.asyncIterator]();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<"stop">((resolve) => {
    timer = setTimeout(() => resolve("stop"), Math.max(0, options.limitMs));
  });
  try {
    for (;;) {
      const next = await nextOr(iterator, expired);
      if (next === "stop" || next.done === true) return undefined;
      if (match(next.value)) return next.value;
    }
  } finally {
    clearTimeout(timer);
    await iterator.return?.();
  }
}
