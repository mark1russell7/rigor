import { once } from "node:events";
import { type AddressInfo, type Server, type Socket, connect, createServer } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetSocket } from "./reset-socket.ts";

/** The two ends of one connection on the loopback. Each test acts on `peer`, the end of the server. */
let server: Server;
let client: Socket;
let peer: Socket;
let events: string[];

beforeEach(async () => {
  server = createServer({ allowHalfOpen: true });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const accepted = once(server, "connection") as Promise<[Socket]>;
  client = connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", allowHalfOpen: true });
  client.on("error", () => undefined);
  [peer] = await accepted;
  events = [];
  peer.on("error", (error: NodeJS.ErrnoException) => events.push(`error ${String(error.code)}`));
  peer.on("finish", () => events.push("finish"));
  peer.on("close", () => events.push("close"));
});

afterEach(() => {
  client.destroy();
  peer.destroy();
  server.close();
});

const clientError = (): Promise<string | undefined> => new Promise((resolve) => client.once("error", (error: NodeJS.ErrnoException) => resolve(error.code)));

describe("resetSocket", { timeout: 3000 }, () => {
  it("resets an open socket at once", async () => {
    const failed = clientError();
    const closed = once(peer, "close");
    resetSocket(peer);
    expect(peer.destroyed).toBe(true);
    expect(await failed).toBe("ECONNRESET");
    await closed;
    expect(events).toEqual(["close"]);
  });

  it("waits for the end of a shutdown that runs, and then the socket gives its close", async () => {
    const closed = once(peer, "close");
    peer.end();
    resetSocket(peer);
    expect(peer.destroyed).toBe(false);
    await closed;
    expect(events).toEqual(["finish", "close"]);
  });

  it("resets a socket at once when bytes still wait, because its shutdown did not start", async () => {
    // The client does not read, so the socket keeps a part of these bytes.
    client.pause();
    const closed = once(peer, "close");
    peer.end(Buffer.alloc(64 * 1024 * 1024));
    expect(peer.writableLength).toBeGreaterThan(0);
    resetSocket(peer);
    expect(peer.destroyed).toBe(true);
    await closed;
    expect(events).toEqual(["close"]);
  });

  it("resets a socket after its shutdown is complete", async () => {
    const finished = once(peer, "finish");
    peer.end();
    await finished;
    const closed = once(peer, "close");
    resetSocket(peer);
    await closed;
    expect(events).toEqual(["finish", "close"]);
  });
});
