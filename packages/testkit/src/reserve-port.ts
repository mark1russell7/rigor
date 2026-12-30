import { randomInt } from "node:crypto";
import { readFile } from "node:fs/promises";
import { type Server, createServer } from "node:net";

/**
 * A port for a program that needs its port before its start and does not accept the port 0. A free port of the system is
 * not safe there: after its close, the system can give it to another program.
 *
 * `reservePort` takes a port below the ports that the system gives by itself. It also holds a guard: a listener on the
 * port before it. Each other call of `reservePort` on the computer sees the guard and takes another pair.
 */

/** The options of a reserved port. */
export interface ReservePortOptions {
  /**
   * The address of the listeners. The default is `127.0.0.1`. The guard is on this address, so two calls see each other only with the
   * same address.
   */
  readonly host?: string;
  /** The first port of the range. The default is 10 240. */
  readonly from?: number;
  /** The last port of the range. The default is the port before the ports that the system gives by itself, and 32 767 at most. When the system gives all these ports, it is 32 767. */
  readonly to?: number;
}

/** A port that no other call of `reservePort` gets until `release`. */
export interface ReservedPort {
  readonly port: number;
  /** This function closes the guard. Call it after the end of the program that uses the port. A second call does nothing. */
  release(): Promise<void>;
}

const FIRST_PORT = 10_240;
const LAST_PORT = 32_767;
/** Linux keeps the first and the last port that it gives by itself in this file. The other systems start at 49 152. */
const SYSTEM_PORTS = "/proc/sys/net/ipv4/ip_local_port_range";

/**
 * This function reserves a port for a program that needs its port before its start. Use `startChildServer` and the port 0
 * for each program that accepts it.
 *
 * The promise rejects with a `RangeError` for a range with no pair of ports, and with an `Error` when each pair has a user.
 */
export async function reservePort(options: ReservePortOptions = {}): Promise<ReservedPort> {
  const host = options.host ?? "127.0.0.1";
  const from = options.from ?? FIRST_PORT;
  const to = options.to ?? lastPort(await systemPorts(), from);
  // The guard of a pair is an even port. Thus the pairs of two ranges do not cross.
  const first = Math.ceil(from / 2);
  const pairs = Math.floor((to - 1) / 2) - first + 1;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > 65_535 || pairs < 1) {
    throw new RangeError(`reservePort: the ports from ${from} to ${to} hold no pair of an even port and the port after it.`);
  }
  // Each call starts at another pair, so that two calls do not try the same ports one after the other
  const start = randomInt(pairs);
  for (let step = 0; step < pairs; step += 1) {
    const even = (first + ((start + step) % pairs)) * 2;
    const guard = await listen(even, host);
    if (guard === undefined) continue;
    // The guard keeps the other calls away from the port, so this listener only looks for a user of another kind
    const look = await listen(even + 1, host);
    if (look === undefined) {
      await close(guard);
      continue;
    }
    await close(look);
    let released: Promise<void> | undefined;
    return { port: even + 1, release: () => (released ??= close(guard)) };
  }
  throw new Error(`reservePort: each pair of ports from ${from} to ${to} has a user.`);
}

/**
 * This function gives the default end of the range from the text of the system file. It is `LAST_PORT` for no file, for a
 * text with no number, and when no pair of ports is below the ports of the system.
 */
export function lastPort(text: string, from: number): number {
  const first = Number(/^\s*(\d+)\s/.exec(text)?.[1] ?? Number.NaN);
  return first - 1 >= from + 2 ? Math.min(LAST_PORT, first - 1) : LAST_PORT;
}

/** This function gives the text of the system file, or an empty text when the system has no such file. */
async function systemPorts(): Promise<string> {
  try {
    return await readFile(SYSTEM_PORTS, "utf8");
  } catch {
    return "";
  }
}

/** This function gives a listener on a port, or `undefined` when the port has a user or the system keeps it. */
function listen(port: number, host: string): Promise<Server | undefined> {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => socket.destroy());
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE" || error.code === "EACCES") resolve(undefined);
      else reject(error);
    });
    // With `exclusive`, each worker of a cluster has its own listener. With `unref`, a guard does not keep the test process alive.
    server.listen({ port, host, exclusive: true }, () => resolve(server.unref()));
  });
}

/** This function closes a listener. */
function close(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}
