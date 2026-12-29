import { once } from "node:events";
import { connect } from "node:net";
import { join } from "node:path";
import { spawn } from "node:child_process";
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { type PeerControl, type PeerControlOptions, type PeerScript, startPeerControl, startRemotePeer } from "./http-peer.ts";
import { createConnectionLedger, messagesOf, startScriptedServer } from "./http.ts";

const controls: PeerControl[] = [];
afterEach(async () => {
  for (const control of controls.splice(0)) await control.close();
});

const start = async (options?: PeerControlOptions): Promise<PeerControl> => {
  const control = await startPeerControl(options);
  controls.push(control);
  return control;
};

const refused = async (port: number): Promise<string> => {
  const socket = connect({ port, host: "127.0.0.1" });
  const [error] = (await once(socket, "error")) as [NodeJS.ErrnoException];
  return String(error.code);
};

const post = (control: PeerControl, body: string): Promise<Response> => fetch(`${control.url}/peers`, { method: "POST", body });

describe("a remote peer", () => {
  it("gives the replies of its script, and its records are the records of a local server", async () => {
    const script: PeerScript = { routes: [{ path: "/a", replies: [{ body: "one", fields: { "x-n": "1" } }, { status: 503, body: ["a", "b"], framing: "chunked" }] }], unmatched: { status: 410 } };
    const control = await start();
    const remote = await startRemotePeer(control.url, script);
    const local = await startScriptedServer(script);
    const read = async (url: string): Promise<unknown[]> => {
      const out: unknown[] = [];
      for (const path of ["/a", "/a?q=1", "/none"]) {
        const response = await fetch(`${url}${path}`);
        out.push([response.status, response.headers.get("x-n"), await response.text()]);
      }
      return out;
    };
    try {
      expect(await read(remote.url)).toEqual([[200, "1", "one"], [503, null, "ab"], [410, null, ""]]);
      await read(local.url);
      const plain = (requests: readonly { readonly target: string; readonly route: number; readonly reply: number; readonly wire: unknown }[]): unknown => requests.map(({ target, route, reply, wire }) => ({ target, route, reply, wire }));
      expect(plain((await remote.records()).requests)).toEqual(plain(local.requests));
    } finally {
      await local.close();
    }
  });

  it("gives each case its own script, at the same time", async () => {
    const control = await start();
    const [one, two] = await Promise.all(["one", "two"].map((body) => startRemotePeer(control.url, { routes: [{ path: "/", replies: [{ body }] }] })));
    expect(control.peers()).toBe(2);
    expect(await (await fetch(one!.url)).text()).toBe("one");
    expect(await (await fetch(two!.url)).text()).toBe("two");
    expect((await one!.close()).requests).toHaveLength(1);
    expect(control.peers()).toBe(1);
    expect(await (await fetch(two!.url)).text()).toBe("two");
    expect((await two!.records()).requests).toHaveLength(2);
  });

  it("stops its peer at the close, and gives the last records each time after that", async () => {
    const control = await start();
    const peer = await startRemotePeer(control.url, { routes: [{ path: "/", replies: [{}] }] });
    await fetch(peer.url);
    const last = await peer.close();
    expect(last.requests).toHaveLength(1);
    expect(await peer.close()).toBe(last);
    expect(await peer.records()).toBe(last);
    expect(await refused(peer.port)).toBe("ECONNREFUSED");
  });

  it("sends any bytes of a body, and field names that look like the mark of the bytes", async () => {
    const control = await start();
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 64 }), fc.constantFrom("$bytes", "$object", "x-a"), async (bytes, name) => {
        const peer = await startRemotePeer(control.url, { routes: [{ path: "/", replies: [{ body: bytes.subarray(1), fields: { [name]: "AAAA" } }] }] });
        const response = await fetch(peer.url);
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(bytes.subarray(1)));
        expect(response.headers.get(name)).toBe("AAAA");
        await peer.close();
      }),
      { numRuns: 40, seed: 15 },
    );
  });

  it("operates WebSocket sessions, and gives the frames as bytes", async () => {
    const control = await start();
    const peer = await startRemotePeer(control.url, { routes: [], webSockets: [{ path: "/ws", sessions: [{ steps: [{ send: new Uint8Array([0, 255]) }, { receive: 1 }, { close: { code: 4000, reason: "bye" } }] }] }] });
    const socket = new WebSocket(`${peer.webSocketUrl}/ws`);
    socket.binaryType = "arraybuffer";
    const got = new Promise<readonly number[]>((resolve) => {
      socket.addEventListener("message", (event) => {
        resolve([...new Uint8Array(event.data as ArrayBuffer)]);
        socket.send("hello");
      });
    });
    const closed = new Promise<number>((resolve) => socket.addEventListener("close", (event) => resolve(event.code)));
    expect(await got).toEqual([0, 255]);
    expect(await closed).toBe(4000);
    const [connection] = (await peer.close()).webSockets;
    expect(messagesOf(connection!.frames)).toEqual(["hello"]);
    expect(connection!.frames[0]!.payload).toBeInstanceOf(Uint8Array);
  });

  it("uses the port of the script and the host of the options", async () => {
    const control = await start();
    const first = await startRemotePeer(control.url, { routes: [] });
    await first.close();
    const peer = await startRemotePeer(`${control.url}/`, { routes: [], listen: { port: first.port } }, { host: "peer.test" });
    expect([peer.url, peer.webSocketUrl]).toEqual([`http://peer.test:${first.port}`, `ws://peer.test:${first.port}`]);
    // The port has a peer now, so a second peer cannot start on it.
    await expect(startRemotePeer(control.url, { routes: [], listen: { port: first.port } })).rejects.toThrow(/409.*EADDRINUSE/u);
    expect(control.peers()).toBe(1);
  });

  it("throws a RangeError for a script with problems, and sends nothing", async () => {
    const nowhere = "http://127.0.0.1:1";
    await expect(startRemotePeer(nowhere, { routes: [{ path: "a", replies: [{}] }] })).rejects.toThrow(RangeError);
    await expect(startRemotePeer(nowhere, { routes: [], ledger: createConnectionLedger() } as PeerScript)).rejects.toThrow(/no ledger/u);
  });

  it("stops the call after its time limit", async () => {
    const silent = await startScriptedServer({ routes: [{ method: "POST", path: "/peers", replies: [{ delayMs: 60_000 }] }] });
    try {
      await expect(startRemotePeer(silent.url, { routes: [] }, { limitMs: 50 })).rejects.toThrow(/timeout/iu);
    } finally {
      await silent.close();
    }
  });
});

describe("a control server", () => {
  it("refuses a script that it cannot use, and starts no peer", async () => {
    const control = await start({ maxBytes: 200 });
    const cases: readonly (readonly [string, number])[] = [
      ["{", 400],
      ["null", 400],
      ["[]", 400],
      ['{"routes":[null]}', 400],
      ['{"routes":[{"path":"a","replies":[{}]}]}', 400],
      ['{"routes":[],"ledger":{}}', 400],
      [JSON.stringify({ routes: [], pad: "x".repeat(200) }), 413],
    ];
    for (const [body, status] of cases) {
      const response = await post(control, body);
      expect([body, response.status]).toEqual([body, status]);
      expect(((await response.json()) as { readonly problems: readonly string[] }).problems.length).toBeGreaterThan(0);
    }
    expect(control.peers()).toBe(0);
  });

  it("gives 404 for a peer that it does not have, and 405 for another method", async () => {
    const control = await start();
    const peer = await startRemotePeer(control.url, { routes: [] });
    const status = async (method: string, path: string): Promise<number> => (await fetch(`${control.url}${path}`, { method })).status;
    expect([await status("GET", "/"), await status("GET", "/peers/7"), await status("DELETE", "/peers/x"), await status("PUT", "/peers/0"), await status("GET", "/peers/0")]).toEqual([404, 404, 404, 405, 200]);
    await peer.close();
    expect(await status("DELETE", "/peers/0")).toBe(404);
  });

  it("stops each open peer at its close", async () => {
    const control = await startPeerControl();
    const peer = await startRemotePeer(control.url, { routes: [{ path: "/hang", replies: [{ body: ["a", "b"], stopAfter: 1 }] }] });
    const open = await fetch(`${peer.url}/hang`);
    await control.close();
    await expect(open.text()).rejects.toThrow();
    expect([await refused(peer.port), await refused(control.port)]).toEqual(["ECONNREFUSED", "ECONNREFUSED"]);
  });

  it("gives its peers the host peerHost", async () => {
    const control = await start({ peerHost: "0.0.0.0" });
    const peer = await startRemotePeer(control.url, { routes: [{ path: "/", replies: [{ body: "all" }] }] });
    expect(peer.url).toBe(`http://127.0.0.1:${peer.port}`);
    // 127.0.0.2 is a loopback address of Linux, and only a server on each address answers there.
    if (process.platform === "linux") expect(await (await fetch(`http://127.0.0.2:${peer.port}`)).text()).toBe("all");
  });
});

describe("the bin rigor-peer", () => {
  const bin = join(import.meta.dirname, "peer-cli.ts");

  it("operates a peer in another process, and SIGTERM stops it", async () => {
    const child = spawn(process.execPath, [bin, "--port", "0"], { stdio: ["ignore", "pipe", "ignore"] });
    try {
      const [line] = (await once(child.stdout.setEncoding("utf8"), "data")) as [string];
      const { control } = JSON.parse(line) as { readonly control: string };
      const peer = await startRemotePeer(control, { routes: [{ path: "/", replies: [{ body: "far" }] }] });
      expect(await (await fetch(peer.url)).text()).toBe("far");
      expect((await peer.records()).requests.map((request) => request.target)).toEqual(["/"]);
      const exit = once(child, "exit");
      child.kill("SIGTERM");
      // On Windows, a kill ends the process with no handler.
      if (process.platform !== "win32") expect(await exit).toEqual([0, null]);
      else await exit;
    } finally {
      child.kill("SIGKILL");
    }
  });

  it("gives exit code 1 for a port that is not a port", async () => {
    const child = spawn(process.execPath, [bin, "--port", "x"], { stdio: ["ignore", "ignore", "pipe"] });
    let text = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
    const [code] = (await once(child, "close")) as [number];
    expect([code, text]).toEqual([1, "rigor-peer: --port is a whole number from 0 to 65535, not x.\n"]);
  });
});
