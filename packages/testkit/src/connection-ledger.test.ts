import { once } from "node:events";
import { type AddressInfo, type Server, type Socket, connect, createServer } from "node:net";
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ConnectionLedger,
  type EndKind,
  type EndSide,
  type LedgerEnd,
  type LedgerEvent,
  type ScriptedServer,
  type ScriptedServerOptions,
  checkScriptedServer,
  connectionsOf,
  createConnectionLedger,
  nextEvent,
  quietWithin,
  startScriptedServer,
} from "./http.ts";

const servers: ScriptedServer[] = [];
const sockets: Socket[] = [];
const clients: WebSocket[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) client.close();
  for (const socket of sockets.splice(0)) socket.destroy();
  for (const server of servers.splice(0)) await server.close();
});

const start = async (options: ScriptedServerOptions): Promise<ScriptedServer> => {
  const server = await startScriptedServer(options);
  servers.push(server);
  return server;
};

/** This function opens a TCP connection to `port` and waits for the connect. A reset of the peer gives no throw. */
const dial = async (port: number): Promise<Socket> => {
  const socket = connect({ port, host: "127.0.0.1" });
  sockets.push(socket);
  socket.on("error", () => undefined);
  await once(socket, "connect");
  return socket;
};

/** This function waits for the end event of `connection`. */
const endOf = async (ledger: ConnectionLedger, connection: number): Promise<LedgerEnd> => {
  const event = await nextEvent(ledger.events(), (one) => one.kind === "end" && one.connection === connection, { limitMs: 5_000 });
  if (event?.kind !== "end") throw new Error(`The connection ${connection} did not end.`);
  return event;
};

/** This function waits for the open event of `connection`. */
const openOf = async (ledger: ConnectionLedger, connection: number): Promise<void> => {
  const event = await nextEvent(ledger.events(), (one) => one.kind === "open" && one.connection === connection, { limitMs: 5_000 });
  if (event === undefined) throw new Error(`The connection ${connection} did not open.`);
};

/** This function reads each event of a stream until its end. */
const drain = async (events: AsyncIterable<LedgerEvent>): Promise<LedgerEvent[]> => {
  const out: LedgerEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
};

describe("a ledger on a scripted server", () => {
  it("records an HTTP connection that the peer closes, with the bytes in each direction", async () => {
    const ledger = createConnectionLedger();
    const server = await start({ routes: [{ path: "/a", replies: [{ body: "one" }] }], ledger });
    const request = "GET /a HTTP/1.1\r\nhost: peer\r\nconnection: close\r\n\r\n";
    const socket = await dial(server.port);
    const chunks: Buffer[] = [];
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    socket.write(request);
    const end = await endOf(ledger, 0);
    await once(socket, "close");
    expect(end).toMatchObject({ connection: 0, by: "peer", how: "fin", error: null, bytesUp: Buffer.byteLength(request), bytesDown: Buffer.concat(chunks).length });
    expect(server.requests[0]?.connection).toBe(0);
    expect(ledger.openConnections()).toEqual([]);
  });

  it("records the end of a client, and a second connection gets the next number", async () => {
    const ledger = createConnectionLedger();
    const server = await start({ routes: [{ path: "/a", replies: [{ body: "one" }] }], ledger });
    const first = await dial(server.port);
    await openOf(ledger, 0);
    first.end("GET /a HTTP/1.1\r\n");
    expect(await endOf(ledger, 0)).toMatchObject({ by: "client", how: "fin" });
    const second = await dial(server.port);
    await openOf(ledger, 1);
    second.resetAndDestroy();
    expect(await endOf(ledger, 1)).toMatchObject({ by: "client", how: "reset" });
    expect(ledger.records().map((record) => [record.connection, record.by, record.how])).toEqual([
      [0, "client", "fin"],
      [1, "client", "reset"],
    ]);
  });

  it("ends a WebSocket connection by its number, and the WebSocket record has the same number", async () => {
    const ledger = createConnectionLedger();
    const server = await start({ routes: [], webSockets: [{ path: "/ws", sessions: [{}] }], ledger });
    const client = new WebSocket(`${server.webSocketUrl}/ws`);
    clients.push(client);
    await once(client, "open");
    const closed = once(client, "close") as Promise<[CloseEvent]>;
    expect(ledger.openConnections()).toEqual([0]);
    expect(ledger.end(0, "reset")).toBe(true);
    const [event] = await closed;
    expect(event.code).toBe(1006);
    expect(await endOf(ledger, 0)).toMatchObject({ by: "peer", how: "reset" });
    expect(server.webSockets[0]?.connection).toBe(0);
    expect(ledger.end(0)).toBe(false);
  });

  it("gives a stream that ends after finish and the end of each connection, and its records equal the records of the ledger", async () => {
    const ledger = createConnectionLedger();
    const server = await start({ routes: [{ path: "/a", replies: [{ body: "one" }] }], ledger });
    await dial(server.port);
    await dial(server.port);
    await openOf(ledger, 1);
    const stream = drain(ledger.events());
    ledger.finish();
    expect(ledger.finished).toBe(false);
    await server.close();
    const events = await stream;
    expect(ledger.finished).toBe(true);
    expect(events.map((event) => event.kind)).toEqual(["open", "open", "end", "end"]);
    expect(events.filter((event) => event.kind === "end").map((event) => [event.by, event.how])).toEqual([
      ["peer", "reset"],
      ["peer", "reset"],
    ]);
    expect(connectionsOf(events)).toEqual(ledger.records());
  });

  it("refuses a ledger that is not a ledger", () => {
    expect(checkScriptedServer({ routes: [], ledger: {} as ConnectionLedger })).toEqual(["The ledger is a ledger of createConnectionLedger."]);
  });
});

/** A raw TCP server for the tests of the ledger with no HTTP. Each socket reads, and a reset gives no throw. */
const rawServer = async (onSocket: (socket: Socket, index: number) => void = () => undefined): Promise<{ server: Server; port: number; close: () => Promise<void> }> => {
  let accepted = 0;
  const open = new Set<Socket>();
  const server = createServer((socket) => {
    open.add(socket);
    socket.on("close", () => open.delete(socket));
    socket.on("error", () => undefined);
    socket.on("data", () => undefined);
    onSocket(socket, accepted);
    accepted += 1;
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const close = (): Promise<void> =>
    new Promise((resolve) => {
      server.close(() => resolve());
      for (const socket of open) socket.destroy();
    });
  return { server, port: (server.address() as AddressInfo).port, close };
};

describe("a ledger on a raw TCP server", () => {
  it("uses its clock, gives a socket its number again, and gives false for a connection that it does not have", async () => {
    let tick = 0;
    const ledger = createConnectionLedger({ now: () => (tick += 1) });
    const { server, port, close } = await rawServer((socket) => expect(ledger.track(socket)).toBe(0));
    const detach = ledger.attach(server);
    try {
      const socket = await dial(port);
      await openOf(ledger, 0);
      expect(ledger.end(7)).toBe(false);
      socket.end();
      const end = await endOf(ledger, 0);
      const [record] = ledger.records();
      expect(record?.openedAt).toBe(1);
      expect(record?.endedAt).toBe(end.at);
      expect(end.at).toBeGreaterThan(1);
      expect(ledger.records()).toHaveLength(1);
    } finally {
      detach();
      await close();
    }
  });

  it("records the side, the kind and the bytes of each end", async () => {
    type Action = `${EndSide}-${EndKind}`;
    const ACK = Buffer.from([6]);
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({ action: fc.constantFrom<Action>("client-fin", "client-reset", "peer-fin", "peer-reset"), up: fc.nat({ max: 4_000 }), down: fc.nat({ max: 4_000 }) }),
          { minLength: 1, maxLength: 4 },
        ),
        async (plan) => {
          const ledger = createConnectionLedger();
          // The peer writes the bytes down at the open. It writes one more byte when it has each byte up.
          const { server, port, close } = await rawServer((socket, index) => {
            const { up, down } = plan[index] as (typeof plan)[number];
            if (down > 0) socket.write(Buffer.alloc(down, 2));
            let got = 0;
            socket.on("data", (chunk: Buffer) => {
              got += chunk.length;
              if (got === up) socket.write(ACK);
            });
          });
          const detach = ledger.attach(server);
          try {
            for (const [index, { action, up, down }] of plan.entries()) {
              const client = await dial(port);
              const want = down + (up > 0 ? 1 : 0);
              let read = 0;
              const all = new Promise<void>((resolve) => {
                if (want === 0) resolve();
                client.on("data", (chunk: Buffer) => {
                  read += chunk.length;
                  if (read >= want) resolve();
                });
              });
              if (up > 0) client.write(Buffer.alloc(up, 1));
              await all;
              await openOf(ledger, index);
              if (action === "client-fin") client.end();
              else if (action === "client-reset") client.resetAndDestroy();
              else expect(ledger.end(index, action === "peer-fin" ? "fin" : "reset")).toBe(true);
              const end = await endOf(ledger, index);
              expect(`${end.by}-${end.how}`).toBe(action);
              expect([end.bytesUp, end.bytesDown]).toEqual([up, want]);
            }
            const stream = drain(ledger.events());
            ledger.finish();
            const events = await stream;
            expect(connectionsOf(events)).toEqual(ledger.records());
            expect(events.filter((event) => event.kind === "open").map((event) => event.connection)).toEqual(plan.map((_, index) => index));
          } finally {
            detach();
            await close();
          }
        },
      ),
      { numRuns: 25 },
    );
  }, 60_000);
});

describe("the gates of a ledger", () => {
  it("quietWithin stops when the last connection ends, and gives its end", async () => {
    const ledger = createConnectionLedger();
    const { server, port, close } = await rawServer();
    ledger.attach(server);
    try {
      const socket = await dial(port);
      await openOf(ledger, 0);
      const after = ledger.now();
      setTimeout(() => socket.end(), 20);
      const report = await quietWithin(ledger.events(), { after, limitMs: 5_000 });
      expect(report.open).toEqual([]);
      expect(report.late).toEqual([]);
      expect(report.ends.map((end) => [end.connection, end.by, end.how])).toEqual([[0, "client", "fin"]]);
      expect(ledger.now() - after).toBeLessThan(5_000);
    } finally {
      await close();
    }
  });

  it("quietWithin gives a connection that stays open after the window", async () => {
    const ledger = createConnectionLedger();
    const { server, port, close } = await rawServer();
    ledger.attach(server);
    try {
      await dial(port);
      await openOf(ledger, 0);
      const report = await quietWithin(ledger.events(), { after: ledger.now(), limitMs: 50 });
      expect(report).toEqual({ open: [0], late: [], ends: [] });
    } finally {
      await close();
    }
  });

  it("quietWithin with hold gives a connection that opens late", async () => {
    const ledger = createConnectionLedger();
    const { server, port, close } = await rawServer();
    ledger.attach(server);
    try {
      const after = ledger.now();
      setTimeout(() => void dial(port), 20);
      const report = await quietWithin(ledger.events(), { after, limitMs: 1_000, hold: true });
      expect(report.late).toEqual([0]);
      expect(report.open).toEqual([0]);
    } finally {
      await close();
    }
  });

  it("quietWithin stops at once with no connection, and reads no event after the window", async () => {
    const ledger = createConnectionLedger();
    expect(await quietWithin(ledger.events(), { after: ledger.now(), limitMs: 60_000 })).toEqual({ open: [], late: [], ends: [] });
    const log: LedgerEvent[] = [
      { kind: "open", connection: 0, at: 5 },
      { kind: "open", connection: 1, at: 50 },
    ];
    const stream = async function* (): AsyncGenerator<LedgerEvent> {
      yield* log;
    };
    expect(await quietWithin(stream(), { after: 10, limitMs: 20, now: () => 100 })).toEqual({ open: [0], late: [], ends: [] });
  });

  it("nextEvent gives undefined at the limit and at the end of a stream", async () => {
    const ledger = createConnectionLedger();
    expect(await nextEvent(ledger.events(), () => true, { limitMs: 20 })).toBeUndefined();
    ledger.finish();
    expect(ledger.finished).toBe(true);
    expect(await nextEvent(ledger.events(), () => true, { limitMs: 60_000 })).toBeUndefined();
  });
});

describe("connectionsOf", () => {
  it("refuses a list that a ledger cannot give", () => {
    const open: LedgerEvent = { kind: "open", connection: 0, at: 1 };
    const end: LedgerEvent = { kind: "end", connection: 0, at: 2, by: "peer", how: "fin", error: null, bytesUp: 0, bytesDown: 0 };
    expect(() => connectionsOf([open, open])).toThrow(/opens two times/);
    expect(() => connectionsOf([end])).toThrow(/ends before it opens/);
    expect(() => connectionsOf([open, end, end])).toThrow(/ends two times/);
  });

  it("gives one record for each open, with the fields of its end", async () => {
    const connection = fc.record({
      openedAt: fc.nat({ max: 1_000 }),
      end: fc.option(
        fc.record({
          length: fc.nat({ max: 1_000 }),
          by: fc.constantFrom<EndSide>("peer", "client"),
          how: fc.constantFrom<EndKind>("fin", "reset"),
          error: fc.option(fc.constantFrom("ECONNRESET", "EPIPE"), { nil: null }),
          bytesUp: fc.nat(),
          bytesDown: fc.nat(),
        }),
        { nil: null },
      ),
    });
    await fc.assert(
      fc.property(fc.array(connection, { maxLength: 8 }), fc.iterator(fc.boolean(), { minLength: Number.POSITIVE_INFINITY }), (plan, coins) => {
        // The opens go in their order. Each end goes after its open, at a place that the coins choose.
        const log: LedgerEvent[] = [];
        const pending: LedgerEvent[] = [];
        const coin = coins[Symbol.iterator]();
        plan.forEach(({ openedAt, end }, index) => {
          log.push({ kind: "open", connection: index, at: openedAt });
          if (end !== null) {
            const { length, ...rest } = end;
            pending.push({ kind: "end", connection: index, at: openedAt + length, ...rest });
          }
          while (pending.length > 0 && coin.next().value === true) log.push(pending.shift() as LedgerEvent);
        });
        log.push(...pending);
        const records = connectionsOf(log);
        expect(records.map((record) => record.connection)).toEqual(plan.map((_, index) => index));
        plan.forEach(({ openedAt, end }, index) => {
          expect(records[index]).toEqual({
            connection: index,
            openedAt,
            endedAt: end === null ? null : openedAt + end.length,
            by: end?.by ?? null,
            how: end?.how ?? null,
            error: end?.error ?? null,
            bytesUp: end?.bytesUp ?? 0,
            bytesDown: end?.bytesDown ?? 0,
          });
        });
      }),
    );
  });
});
