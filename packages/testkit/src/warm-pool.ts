/**
 * A pool of warm resources for the tests of one worker: browsers, servers and containers. The start of such a resource
 * can take longer than the test that uses it. The pool starts a resource at its first use and gives it to test after
 * test.
 *
 * - One resource has one user at a time. When each resource has a user, the next user waits. The first one to
 *   wait is the first one to go on.
 * - Before each new use, the pool checks the resource and resets it. A resource that fails gets a replacement.
 * - `stop` ends each resource that the pool started, also after an error. Vitest gives a test file no hook
 *   for the end of its worker, so the pool stops itself there.
 *
 * `warmBrowser`, `warmServer` and `warmContainer` give the parts of the three usual resources. The pool names no
 * browser package, and it starts no process of its own.
 */
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import type { Attributes } from "@opentelemetry/api";
import { type ChildServer, type ChildServerOptions, startChildServer } from "./child.ts";
import { type OtelApi, otelApiOf } from "./otel-api.ts";
import { within } from "./process.ts";

/** The facts of one start */
export interface WarmStart {
  /** The number of the place in the pool, from 0 to `size - 1`. Two live resources of one pool do not have the same place. */
  readonly slot: number;
  /** The signal aborts when the pool stops. */
  readonly signal: AbortSignal;
}

/** How the pool starts, checks, resets and stops one kind of resource */
export interface WarmResource<T> {
  /** This function starts one resource. Give it a time limit, because the pool has none. */
  start(facts: WarmStart): T | Promise<T>;
  /** This function tells if a used resource still works. With `false` or an error, the pool starts a new resource. */
  check?(value: T): boolean | Promise<boolean>;
  /** This function removes the traces of the last user. With an error, the pool starts a new resource. */
  reset?(value: T): void | Promise<void>;
  /** This function ends the resource. */
  stop?(value: T): unknown;
  /** This function ends the resource at the `exit` event of the process, when nothing called `stop`. It cannot wait. */
  kill?(value: T): void;
}

/** The options of a pool */
export interface WarmPoolOptions<T> extends WarmResource<T> {
  /** The name of the pool in its errors and its telemetry, for example `chromium`. */
  readonly name: string;
  /** The most resources that live at the same time. The default is 1. */
  readonly size?: number;
  /** After this number of uses, the pool starts a new resource. With no number, a resource lives until `stop`. */
  readonly maxUses?: number;
}

/** The right of one user to one resource */
export interface WarmLease<T> {
  readonly value: T;
  readonly slot: number;
  /** This function gives the resource back. A second call does nothing. */
  release(): void;
  /** This function ends the resource, for example after a test that broke it. The next user gets a new one. */
  drop(): Promise<void>;
}

/** A pool of warm resources */
export interface WarmPool<T> {
  readonly name: string;
  /** This function runs `run` with a resource, and then gives the resource back, also after an error. */
  use<R>(run: (value: T, lease: WarmLease<T>) => R | Promise<R>): Promise<R>;
  /** This function gives a resource. The user must call `release` or `drop`. */
  lease(): Promise<WarmLease<T>>;
  /**
   * This function ends each resource, also one that still has a user. Each user that waits gets a `WarmPoolStoppedError`.
   * Each call gives the same promise. It rejects with an `AggregateError` when the end of a resource failed.
   */
  stop(): Promise<void>;
}

/** The error of a user that asks a stopped pool for a resource */
export class WarmPoolStoppedError extends Error {
  constructor(name: string, options?: ErrorOptions) {
    super(`The warm pool ${name} stopped.`, options);
    this.name = "WarmPoolStoppedError";
  }
}

const SCOPE = "@mark1russell7/rigor-testkit/warm-pool";

/** Why the pool ended a resource */
type EndReason = "check" | "reset" | "max_uses" | "drop" | "stop";

interface Held<T> {
  readonly value: T;
  uses: number;
}

interface Slot<T> {
  readonly index: number;
  held: Held<T> | undefined;
}

interface Waiter<T> {
  resolve(slot: Slot<T>): void;
  reject(error: Error): void;
}

/**
 * This function makes a pool. It starts nothing before the first use.
 *
 * @throws RangeError when `size` or `maxUses` is not a whole number of 1 or more
 */
export function warmPool<T>(options: WarmPoolOptions<T>): WarmPool<T> {
  const { name, size = 1, maxUses } = options;
  for (const [field, value] of Object.entries({ size, maxUses })) {
    if (value !== undefined && !(Number.isSafeInteger(value) && value >= 1)) {
      throw new RangeError(`warmPool: ${field} must be a whole number of 1 or more, not ${String(value)}.`);
    }
  }
  const telemetry = poolTelemetry(name);
  const slots = Array.from({ length: size }, (_, index): Slot<T> => ({ index, held: undefined }));
  const free = [...slots];
  const waiters: Waiter<T>[] = [];
  /** The work that `stop` must wait for: each start, check, reset and drop that did not end. */
  const work = new Set<Promise<unknown>>();
  const stopErrors: unknown[] = [];
  const stopping = new AbortController();
  let stopped: Promise<void> | undefined;

  const track = <R>(promise: Promise<R>): Promise<R> => {
    work.add(promise);
    const done = (): void => void work.delete(promise);
    promise.then(done, done);
    return promise;
  };

  const assertLive = (): void => {
    if (stopping.signal.aborted) throw new WarmPoolStoppedError(name);
  };

  /** A warm place goes first, so a pool starts no second resource while the first one is free. */
  const take = (): Slot<T> | undefined => {
    const warm = free.findLastIndex((slot) => slot.held !== undefined);
    return free.splice(Math.max(warm, 0), 1)[0];
  };

  const giveBack = (slot: Slot<T>): void => {
    const next = waiters.shift();
    if (next) next.resolve(slot);
    else free.push(slot);
  };

  const end = async (slot: Slot<T>, reason: EndReason): Promise<void> => {
    const held = slot.held;
    if (held === undefined) return;
    slot.held = undefined;
    try {
      await telemetry.span("rigor.warm_pool.stop", { "rigor.warm_pool.slot": slot.index, "rigor.warm_pool.reason": reason }, async () => options.stop?.(held.value));
      killers.delete(held);
    } catch (error) {
      // The resource can still live, so `kill` keeps its turn at the exit. `stop` reports the error
      stopErrors.push(error);
      telemetry.log("ERROR", "The stop of a warm resource failed", slot.index, reason, error);
    }
  };

  /** Why a used resource cannot serve the next user, or `undefined` when it can. */
  const unfit = async (slot: Slot<T>, held: Held<T>): Promise<EndReason | undefined> => {
    if (maxUses !== undefined && held.uses >= maxUses) return "max_uses";
    let step: EndReason = "check";
    try {
      if (options.check && !(await options.check(held.value))) {
        telemetry.log("WARN", "A warm resource does not work", slot.index, step);
        return step;
      }
      step = "reset";
      await options.reset?.(held.value);
      return undefined;
    } catch (error) {
      telemetry.log("WARN", "A warm resource does not work", slot.index, step, error);
      return step;
    }
  };

  const begin = async (slot: Slot<T>): Promise<Held<T>> => {
    try {
      const value = await telemetry.start(slot.index, async () => options.start({ slot: slot.index, signal: stopping.signal }));
      const held = { value, uses: 0 };
      if (options.kill) onExit(held, () => options.kill?.(value));
      return held;
    } catch (error) {
      if (stopping.signal.aborted) throw new WarmPoolStoppedError(name, { cause: error });
      telemetry.log("ERROR", "The start of a warm resource failed", slot.index, "start", error);
      throw error;
    }
  };

  const prepare = async (slot: Slot<T>): Promise<WarmLease<T>> => {
    try {
      assertLive();
      if (slot.held) {
        const reason = await unfit(slot, slot.held);
        assertLive();
        if (reason) await end(slot, reason);
        assertLive();
      }
      const source = slot.held ? "reused" : "started";
      const held = (slot.held ??= await begin(slot));
      assertLive();
      held.uses += 1;
      telemetry.leased(source);
      return leaseOf(slot, held);
    } catch (error) {
      giveBack(slot);
      throw error;
    }
  };

  const leaseOf = (slot: Slot<T>, held: Held<T>): WarmLease<T> => {
    let open = true;
    return {
      value: held.value,
      slot: slot.index,
      release: () => {
        if (!open) return;
        open = false;
        giveBack(slot);
      },
      drop: async () => {
        if (!open) return;
        open = false;
        await track(end(slot, "drop"));
        giveBack(slot);
      },
    };
  };

  const lease = async (): Promise<WarmLease<T>> => {
    assertLive();
    const from = performance.now();
    const slot = take() ?? (await new Promise<Slot<T>>((resolve, reject) => waiters.push({ resolve, reject })));
    telemetry.waited((performance.now() - from) / 1000);
    return track(prepare(slot));
  };

  const stopAll = async (): Promise<void> => {
    stopping.abort(new WarmPoolStoppedError(name));
    for (const waiter of waiters.splice(0)) waiter.reject(new WarmPoolStoppedError(name));
    await Promise.allSettled(work);
    await Promise.all(slots.map((slot) => end(slot, "stop")));
    if (stopErrors.length > 0) throw new AggregateError(stopErrors, `The warm pool ${name} did not stop each resource.`);
  };

  const pool: WarmPool<T> = {
    name,
    lease,
    use: async (run) => {
      const held = await lease();
      try {
        return await run(held.value, held);
      } finally {
        held.release();
      }
    },
    stop: () => {
      openPools.delete(pool);
      return (stopped ??= stopAll());
    },
  };
  openPools.add(pool);
  stopAtWorkerEnd();
  return pool;
}

type Stoppable = Pick<WarmPool<unknown>, "stop">;

/** The pools that nothing stopped, the first one that the program made first */
const openPools = new Set<Stoppable>();
let hooked = false;

/**
 * This function stops the open pools at the end of a worker of vitest. Vitest ends a worker with a signal and no `exit`
 * event, but it first waits for its cleanup listeners. An error of a listener makes the run red.
 */
function stopAtWorkerEnd(): void {
  const { __vitest_worker__: worker } = globalThis as { __vitest_worker__?: { onCleanup?(listener: () => Promise<void>): void } };
  if (hooked || worker?.onCleanup === undefined) return;
  hooked = true;
  worker.onCleanup(() => stopLastFirst([...openPools]));
}

/** This function stops each pool, the last one first. It goes on after an error, and it throws the errors at the end. */
async function stopLastFirst(pools: readonly Stoppable[]): Promise<void> {
  const errors: unknown[] = [];
  for (const pool of [...pools].reverse()) {
    try {
      await pool.stop();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, "Not each warm pool stopped.");
}

/** A set of pools that stop together */
export interface WarmPools {
  /** This function makes a pool and adds it to the set. */
  pool<T>(options: WarmPoolOptions<T>): WarmPool<T>;
  /**
   * This function stops each pool, the last one first. Thus a server stops before the database that it uses, when the
   * pool of the database came first. It rejects with an `AggregateError` when a pool did not stop, after it stopped the
   * other pools.
   */
  stopAll(): Promise<void>;
}

/** This function makes a set of pools. Give `stopAll` to the end of the worker or of the run. */
export function warmPools(): WarmPools {
  const pools: Stoppable[] = [];
  return {
    pool: <T>(options: WarmPoolOptions<T>): WarmPool<T> => {
      const pool = warmPool(options);
      pools.push(pool);
      return pool;
    },
    stopAll: () => stopLastFirst(pools.splice(0)),
  };
}

/**
 * This function gives the number of the worker that runs the test, from 0. It reads `TEST_PARALLEL_INDEX` of Playwright
 * and `VITEST_POOL_ID` of vitest, and it gives 0 with no runner. Use it for a name that two workers must not share, for
 * example the name of a database.
 */
export function workerIndex(env: Readonly<Record<string, string | undefined>> = process.env): number {
  const playwright = wholeNumber(env["TEST_PARALLEL_INDEX"]);
  if (playwright !== undefined) return playwright;
  // Vitest counts its workers from 1
  return Math.max((wholeNumber(env["VITEST_POOL_ID"]) ?? 1) - 1, 0);
}

function wholeNumber(text: string | undefined): number | undefined {
  return text !== undefined && /^\d+$/.test(text) ? Number(text) : undefined;
}

/** The parts of a browser that the pool needs. The `Browser` of Playwright and of Puppeteer has the two. */
export interface BrowserLike {
  isConnected?(): boolean;
  /** Puppeteer has this field in place of `isConnected`. */
  readonly connected?: boolean;
  close(): Promise<unknown>;
}

/** This function gives the parts of a browser, for example `warmBrowser(() => chromium.launch())`. */
export function warmBrowser<B extends BrowserLike>(launch: (facts: WarmStart) => Promise<B>): WarmResource<B> {
  return {
    start: launch,
    check: (browser) => browser.isConnected?.() ?? browser.connected ?? true,
    stop: (browser) => browser.close(),
  };
}

/** This function gives the parts of a server in a child process. The options can depend on the place in the pool. */
export function warmServer(options: ChildServerOptions | ((facts: WarmStart) => ChildServerOptions)): WarmResource<ChildServer> {
  return {
    start: (facts) => {
      const own = typeof options === "function" ? options(facts) : options;
      return startChildServer({ ...own, signal: own.signal ? AbortSignal.any([own.signal, facts.signal]) : facts.signal });
    },
    check: ({ child }) => child.exitCode === null && child.signalCode === null,
    stop: (server) => server.stop(),
    kill: ({ child }) => void child.kill("SIGKILL"),
  };
}

/** The options of a container */
export interface WarmContainerOptions {
  readonly image: string;
  /** The TCP port that the program listens on in the container. */
  readonly port: number;
  /**
   * This function tells if the program in the container answers. The pool calls it again after each `pollMs`. An error
   * counts as `false`. An open port is not a proof, because the proxy of Docker opens it before the program listens.
   */
  ready(container: WarmContainer): boolean | Promise<boolean>;
  /** The environment of the container. The values are in the arguments of a command, so give test values only. */
  readonly env?: Readonly<Record<string, string>>;
  /** More options of `docker run`, for example `["--tmpfs", "/data"]`. */
  readonly args?: readonly string[];
  /** The command in the container. The default is the command of the image. */
  readonly command?: readonly string[];
  /** The time in ms from the start of the container to its first answer. The default is 60 000. */
  readonly timeoutMs?: number;
  /** The time in ms between two calls of `ready`. The default is 100. */
  readonly pollMs?: number;
  /** The program and its first arguments. The default is `["docker"]`. */
  readonly docker?: readonly [string, ...string[]];
}

/** A container that runs, with its port on this computer */
export interface WarmContainer {
  readonly id: string;
  readonly host: "127.0.0.1";
  readonly port: number;
}

/**
 * This function gives the parts of a container. Docker picks a free port of this computer, and only this computer can
 * reach it. Each container has the label `rigor.warm-pool`, so you can find one that a process left.
 */
export function warmContainer(options: WarmContainerOptions): WarmResource<WarmContainer> {
  const { image, port, timeoutMs = 60_000, pollMs = 100 } = options;
  const [program, ...first] = options.docker ?? ["docker"];
  const docker = async (...args: string[]): Promise<{ stdout: string; stderr: string }> => promisify(execFile)(program, [...first, ...args], { windowsHide: true });
  const isRunning = async (id: string): Promise<boolean> => (await docker("inspect", "--format", "{{.State.Running}}", id)).stdout.trim() === "true";
  const remove = (id: string): string[] => ["rm", "--force", "--volumes", id];

  const answers = async (container: WarmContainer): Promise<boolean> => {
    try {
      return await options.ready(container);
    } catch {
      // A program that starts refuses its first connections
      return false;
    }
  };

  const waitUntilReady = async (container: WarmContainer, signal: AbortSignal): Promise<void> => {
    const deadline = performance.now() + timeoutMs;
    const fail = async (what: string): Promise<never> => {
      const { stdout, stderr } = await docker("logs", "--tail", "50", container.id);
      throw new Error(`The container of ${image} ${what}. Its last output:\n${stdout}${stderr}`);
    };
    for (;;) {
      signal.throwIfAborted();
      if (await within(answers(container), Math.max(deadline - performance.now(), 1))) return;
      if (!(await isRunning(container.id))) return fail("ended before it answered");
      if (performance.now() >= deadline) return fail(`did not answer in ${timeoutMs} ms`);
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  };

  return {
    start: async ({ signal }) => {
      const env = Object.entries(options.env ?? {}).flatMap(([key, value]) => ["--env", `${key}=${value}`]);
      const run = await docker("run", "--detach", "--label", "rigor.warm-pool", "--publish", `127.0.0.1::${port}`, ...env, ...(options.args ?? []), image, ...(options.command ?? []));
      const id = run.stdout.trim();
      try {
        const place = (await docker("port", id, `${port}/tcp`)).stdout;
        const hostPort = /:(\d+)\s*$/m.exec(place)?.[1];
        if (hostPort === undefined) throw new Error(`Docker gave no port for the container of ${image}: ${place}`);
        const container: WarmContainer = { id, host: "127.0.0.1", port: Number(hostPort) };
        await waitUntilReady(container, signal);
        return container;
      } catch (error) {
        await docker(...remove(id));
        throw error;
      }
    },
    check: ({ id }) => isRunning(id),
    stop: ({ id }) => docker(...remove(id)),
    kill: ({ id }) => void execFileSync(program, [...first, ...remove(id)], { stdio: "ignore", timeout: 10_000, windowsHide: true }),
  };
}

/** The resources that `kill` ends at the exit of the process. One listener serves all pools. */
const killers = new Map<object, () => void>();
let listens = false;

function onExit(key: object, kill: () => void): void {
  killers.set(key, kill);
  if (listens) return;
  listens = true;
  process.once("exit", () => {
    for (const end of killers.values()) {
      try {
        end();
      } catch {
        // The process ends now. The other resources still get their turn
      }
    }
  });
}

interface PoolTelemetry {
  span<R>(name: string, attributes: Attributes, run: () => Promise<R>): Promise<R>;
  /** This function runs a start in a span and records its time. */
  start<R>(slot: number, run: () => Promise<R>): Promise<R>;
  leased(source: "started" | "reused"): void;
  waited(seconds: number): void;
  log(severity: "WARN" | "ERROR", body: string, slot: number, step: string, error?: unknown): void;
}

function poolTelemetry(pool: string): PoolTelemetry {
  const api: OtelApi | null = otelApiOf();
  const named = { "rigor.warm_pool.name": pool };
  const span: PoolTelemetry["span"] = (name, attributes, run) => {
    if (api === null) return run();
    return api.trace.getTracer(SCOPE).startActiveSpan(name, { attributes: { ...named, ...attributes } }, async (current) => {
      try {
        return await run();
      } catch (error) {
        current.recordException(error instanceof Error ? error : String(error));
        current.setStatus({ code: api.SpanStatusCode.ERROR });
        current.setAttribute("error.type", errorType(error));
        throw error;
      } finally {
        current.end();
      }
    });
  };
  // The meter is read at each use, because the program can register its provider after it made the pool
  const seconds = (name: string, description: string, value: number, attributes: Attributes = {}): void =>
    api?.metrics.getMeter(SCOPE).createHistogram(name, { description, unit: "s" }).record(value, { ...named, ...attributes });
  return {
    span,
    start: async (slot, run) => {
      const from = performance.now();
      let failure: Attributes = {};
      try {
        return await span("rigor.warm_pool.start", { "rigor.warm_pool.slot": slot }, run);
      } catch (error) {
        failure = { "error.type": errorType(error) };
        throw error;
      } finally {
        seconds("rigor.warm_pool.start.duration", "The time of each start of a resource", (performance.now() - from) / 1000, failure);
      }
    },
    leased: (source) =>
      api?.metrics.getMeter(SCOPE).createCounter("rigor.warm_pool.leases", { description: "The uses of the resources", unit: "{lease}" }).add(1, { ...named, "rigor.warm_pool.source": source }),
    waited: (value) => seconds("rigor.warm_pool.wait.duration", "The time that a user waits for a free resource", value),
    log: (severityText, body, slot, step, error) =>
      api?.logs?.getLogger(SCOPE).emit({
        severityNumber: severityText === "ERROR" ? 17 : 13,
        severityText,
        body,
        attributes: {
          ...named,
          "rigor.warm_pool.slot": slot,
          "rigor.warm_pool.reason": step,
          ...(error === undefined ? {} : { "error.type": errorType(error), "exception.message": error instanceof Error ? error.message : String(error) }),
        },
      }),
  };
}

function errorType(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}
