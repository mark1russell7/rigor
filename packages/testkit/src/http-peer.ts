/**
 * A scripted server of the entry `/http` in another process, for example in a container. A control server operates in
 * that process. The test sends the script of a case to the control server, and the control server starts a scripted
 * server for that case only. The test reads the records of the case through the same control server.
 *
 * Thus the client under test and its peer are the two ends of a real network, and each case still has its own script.
 */
import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedRequest, type ScriptedServer, type ScriptedServerOptions, checkScriptedServer, startScriptedServer } from "./http.ts";
import type { WebSocketConnection } from "./websocket.ts";

/** The script of a peer, as data. It is the options of a scripted server with no ledger, because a ledger is not data. */
export type PeerScript = Omit<ScriptedServerOptions, "ledger">;

/** The records of a peer at one time. */
export interface PeerRecords {
  /** The records of the requests, in the order that the peer read them whole. */
  readonly requests: readonly ScriptedRequest[];
  /** The records of the WebSocket connections, in the order of their upgrade requests. */
  readonly webSockets: readonly WebSocketConnection[];
}

/** The options of a control server. */
export interface PeerControlOptions {
  /** The address of the control server. The default is `127.0.0.1`, with a free port. */
  readonly listen?: { readonly host?: string; readonly port?: number };
  /** The address of each peer that gives no host in its script. The default is the host of the control server. */
  readonly peerHost?: string;
  /** The largest script in bytes. The default is 8 MiB. */
  readonly maxBytes?: number;
}

/** A control server that listens. */
export interface PeerControl {
  /** The URL of the control server, with no `/` at the end. */
  readonly url: string;
  readonly port: number;
  /** This method gives the count of the open peers. */
  peers(): number;
  /** This method stops each open peer and the control server. */
  close(): Promise<void>;
}

/** The options of `startRemotePeer`. */
export interface RemotePeerOptions {
  /** The host of the peer for the client under test. The default is the host of the URL of the control server. */
  readonly host?: string;
  /** The time limit of each call to the control server in ms. The default is 10000. */
  readonly limitMs?: number;
}

/** A scripted server in another process. */
export interface RemotePeer {
  /** The URL of the peer, with no `/` at the end. */
  readonly url: string;
  /** The URL of the peer for a WebSocket client, with no `/` at the end. */
  readonly webSocketUrl: string;
  readonly port: number;
  /** This method gives the records of the peer at this time. */
  records(): Promise<PeerRecords>;
  /** This method stops the peer, destroys each open connection and gives the last records. */
  close(): Promise<PeerRecords>;
}

const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_LIMIT_MS = 10_000;
/** JSON has no bytes, so an object with this key holds them in base64. */
const BYTES = "$bytes";
/** An object of the script that has the key `$bytes` is inside an object with this key. */
const OBJECT = "$object";

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);
const mapValues = (value: Readonly<Record<string, unknown>>, change: (value: unknown) => unknown): Record<string, unknown> => Object.fromEntries(Object.entries(value).map(([key, one]) => [key, change(one)]));

/** This function gives a value that JSON can hold, with each `Uint8Array` in base64. */
function toData(value: unknown): unknown {
  if (value instanceof Uint8Array) return { [BYTES]: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("base64") };
  if (Array.isArray(value)) return value.map(toData);
  if (!isObject(value)) return value;
  const out = mapValues(value, toData);
  return Object.hasOwn(value, BYTES) ? { [OBJECT]: out } : out;
}

/** This function gives the value of `toData` back. */
function fromData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fromData);
  if (!isObject(value)) return value;
  const bytes = value[BYTES];
  if (typeof bytes === "string") return new Uint8Array(Buffer.from(bytes, "base64"));
  const inner = value[OBJECT];
  return mapValues(isObject(inner) ? inner : value, fromData);
}

/** This function gives each problem of a script. A script comes from another process, so it can have each shape. */
function problemsOf(script: unknown): readonly string[] {
  if (!isObject(script)) return ["The script is an object."];
  if (script["ledger"] !== undefined) return ["The script has no ledger, because a ledger is not data."];
  try {
    return checkScriptedServer(script as unknown as ScriptedServerOptions);
  } catch (error) {
    return [`The script does not have the shape of the options of a scripted server: ${error instanceof Error ? error.message : String(error)}`];
  }
}

/** This function reads the body of a request. It gives undefined when the body is longer than `maxBytes`. */
async function bodyOf(request: IncomingMessage, maxBytes: number): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    // The loop reads the rest of a long body and keeps none of it. Thus the client gets the reply, not a reset.
    if (size <= maxBytes) chunks.push(chunk);
  }
  return size > maxBytes ? undefined : Buffer.concat(chunks).toString("utf8");
}

const authorityOf = (host: string, port: number): string => `${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}`;
const recordsOf = (server: ScriptedServer): PeerRecords => ({ requests: server.requests, webSockets: server.webSockets });

/**
 * This function starts a control server. `POST /peers` starts a peer from a script, `GET /peers/<id>` gives its records,
 * and `DELETE /peers/<id>` stops it. The control server has no access check, so give it an address that only the
 * test can reach.
 */
export async function startPeerControl(options: PeerControlOptions = {}): Promise<PeerControl> {
  const controlHost = options.listen?.host ?? "127.0.0.1";
  const peerHost = options.peerHost ?? controlHost;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const peers = new Map<string, ScriptedServer>();
  let next = 0;
  let stopped = false;

  const reply = (response: ServerResponse, status: number, value: unknown): void => {
    const body = JSON.stringify(toData(value));
    response.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
    response.end(body);
  };

  const open = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const text = await bodyOf(request, maxBytes);
    if (text === undefined) return reply(response, 413, { problems: [`The script is longer than ${maxBytes} bytes.`] });
    let script: unknown;
    try {
      script = fromData(JSON.parse(text));
    } catch {
      return reply(response, 400, { problems: ["The script is not JSON."] });
    }
    const problems = problemsOf(script);
    if (problems.length > 0) return reply(response, 400, { problems });
    const valid = script as PeerScript;
    const server = await startScriptedServer({ ...valid, listen: { host: valid.listen?.host ?? peerHost, port: valid.listen?.port ?? 0 } });
    // The control server can stop while the peer starts. Then no call can stop the peer after that.
    if (stopped) return server.close();
    const id = String(next);
    next += 1;
    peers.set(id, server);
    return reply(response, 201, { id, port: server.port });
  };

  const answer = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const path = (request.url ?? "/").split("?")[0] as string;
    if (path === "/peers" && request.method === "POST") return open(request, response);
    const id = /^\/peers\/(\d+)$/u.exec(path)?.[1];
    const server = id === undefined ? undefined : peers.get(id);
    if (id === undefined || server === undefined) return reply(response, 404, { problems: [`There is no peer at ${path}.`] });
    if (request.method === "GET") return reply(response, 200, recordsOf(server));
    if (request.method !== "DELETE") return reply(response, 405, { problems: [`A peer has no method ${String(request.method)}.`] });
    peers.delete(id);
    await server.close();
    return reply(response, 200, recordsOf(server));
  };

  const control = createServer((request, response) => {
    answer(request, response).catch((error: unknown) => {
      if (response.headersSent) response.destroy();
      else reply(response, 409, { problems: [error instanceof Error ? error.message : String(error)] });
    });
  });
  await new Promise<void>((resolve, reject) => {
    control.once("error", reject);
    control.listen(options.listen?.port ?? 0, controlHost, () => {
      control.off("error", reject);
      resolve();
    });
  });
  const { address, port } = control.address() as AddressInfo;
  return {
    url: `http://${authorityOf(address, port)}`,
    port,
    peers: () => peers.size,
    close: async () => {
      stopped = true;
      const ended = new Promise<void>((resolve) => control.close(() => resolve()));
      control.closeAllConnections();
      const open = [...peers.values()];
      peers.clear();
      await Promise.all([ended, ...open.map((server) => server.close())]);
    },
  };
}

/**
 * This function starts a peer for one case on the control server at `controlUrl`. It throws a `RangeError` for a script
 * with problems, before a call. It throws an `Error` with the text of the control server when the peer does not start.
 */
export async function startRemotePeer(controlUrl: string, script: PeerScript, options: RemotePeerOptions = {}): Promise<RemotePeer> {
  const problems = problemsOf(script);
  if (problems.length > 0) throw new RangeError(`startRemotePeer: ${problems.join(" ")}`);
  const base = controlUrl.replace(/\/$/u, "");
  const call = async (method: string, path: string, body?: string): Promise<unknown> => {
    const response = await fetch(`${base}${path}`, { method, signal: AbortSignal.timeout(options.limitMs ?? DEFAULT_LIMIT_MS), ...(body === undefined ? {} : { body }) });
    const text = await response.text();
    if (!response.ok) throw new Error(`startRemotePeer: ${method} ${path} gave ${response.status}: ${text}`);
    return fromData(JSON.parse(text));
  };
  const { id, port } = (await call("POST", "/peers", JSON.stringify(toData(script)))) as { readonly id: string; readonly port: number };
  const authority = authorityOf(options.host ?? new URL(base).hostname, port);
  let last: Promise<PeerRecords> | undefined;
  return {
    url: `http://${authority}`,
    webSocketUrl: `ws://${authority}`,
    port,
    records: () => last ?? (call("GET", `/peers/${id}`) as Promise<PeerRecords>),
    close: () => (last ??= call("DELETE", `/peers/${id}`) as Promise<PeerRecords>),
  };
}
