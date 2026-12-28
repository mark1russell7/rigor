/**
 * Guards for the runs of a test program. Each guard stops one kind of harm that a test does with no failure of its own.
 *
 * - `refuseFetches` rejects a fetch that a test must not start, for example the download of a large model file.
 * - `countFlushes` counts the flushes to the disk. A flush waits for the disk, so a test with many flushes fails under load.
 * - `dropExportSettings` removes the export settings of OpenTelemetry, so a test run sends no telemetry to a live collector.
 * - `limitedTry` ends a try with no answer, names its last step and starts it again. `stepTimes` sums the time of each step.
 *
 * The module has no dependency and no import of a test runner.
 */
import fs from "node:fs";
import { open } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { TIMER, type TryClock } from "./try-clock.ts";

export type { TryClock } from "./try-clock.ts";

/** The error of a fetch that a gate refused. */
export class RefusedFetchError extends Error {
  /** The URL of the fetch, as the caller gave it. */
  readonly url: string;
  constructor(url: string, reason: string) {
    super(`The test run refused the fetch of ${url}: ${reason}`);
    this.name = "RefusedFetchError";
    this.url = url;
  }
}

/** An object with a `fetch`, for example `globalThis`. */
export interface FetchHost {
  fetch: (input: never, init?: never) => Promise<Response>;
}

/** The options of `refuseFetches`. */
export interface FetchGateOptions {
  /** This function gives the reason to refuse a URL, or undefined for a fetch that can go on. A relative URL has the host `relative.invalid`. */
  readonly refuse: (url: URL) => string | undefined;
  /** The object whose `fetch` the gate wraps. The default is `globalThis`. */
  readonly host?: FetchHost;
  /** The name of the gate on its object. A second gate of the same name gives the first one. The default is `fetch-gate`. */
  readonly name?: string;
}

/** A gate of the fetches of one object. */
export interface FetchGate {
  /** This method gives the refused URLs since the last call, and forgets them. A hook after each test fails on a list that is not empty. */
  take(): string[];
  /** This method ends the gate. Then each fetch goes on. */
  restore(): void;
}

const GATES = Symbol.for("@mark1russell7/rigor-testkit/fetch-gates");

/** This function gives the URL of the input of a fetch: a text, a URL or a request. */
function urlOf(input: unknown): string {
  if (typeof input === "string") return input;
  if (typeof input === "object" && input !== null && "url" in input && typeof input.url === "string") return input.url;
  return String(input);
}

/** This function gives the live gates of an object by their names. The list is on the object, so two copies of this module share it. */
function gatesOf(host: object): Map<string, FetchGate> {
  const holder = host as { [GATES]?: Map<string, FetchGate> };
  if (holder[GATES] === undefined) Object.defineProperty(host, GATES, { value: new Map<string, FetchGate>(), configurable: true, enumerable: false });
  return holder[GATES] as Map<string, FetchGate>;
}

/**
 * This function wraps the `fetch` of an object. A refused fetch does not go to the network. It rejects with `RefusedFetchError`, and
 * the gate keeps its URL, because the code under test can catch the error. An input that is not a URL goes to the first `fetch`.
 */
export function refuseFetches(options: FetchGateOptions): FetchGate {
  const { refuse, host = globalThis as unknown as FetchHost, name = "fetch-gate" } = options;
  const gates = gatesOf(host);
  const live = gates.get(name);
  if (live !== undefined) return live;
  const before = host.fetch as unknown as (input: unknown, init?: unknown) => Promise<Response>;
  let seen: string[] = [];
  let open = true;
  const gated = (input: unknown, init?: unknown): Promise<Response> => {
    const url = urlOf(input);
    const reason = open && URL.canParse(url, "http://relative.invalid/") ? refuse(new URL(url, "http://relative.invalid/")) : undefined;
    if (reason === undefined) return before.call(host, input, init);
    seen.push(url);
    return Promise.reject(new RefusedFetchError(url, reason));
  };
  const gate: FetchGate = {
    take() {
      const taken = seen;
      seen = [];
      return taken;
    },
    restore() {
      open = false;
      gates.delete(name);
      // A later wrap of the fetch stays, and the closed gate below it gives each fetch to the first one.
      if (host.fetch === (gated as unknown)) host.fetch = before as unknown as FetchHost["fetch"];
    },
  };
  host.fetch = gated as unknown as FetchHost["fetch"];
  gates.set(name, gate);
  return gate;
}

/** The counter of the flushes to the disk. */
export interface FlushCount {
  /** This method gives the count of the flushes since the start of the counter. */
  count(): number;
  /** This method puts the functions of Node.js back. */
  stop(): void;
}

type Method = (this: unknown, ...args: unknown[]) => unknown;

/**
 * This function counts each flush of this process to the disk. It counts `sync` and `datasync` of a file handle. It also counts
 * `fsync` and `fdatasync` of `node:fs` with their synchronous forms. The flush still occurs. A limit on the count is a gate that no load of the computer changes.
 */
export async function countFlushes(): Promise<FlushCount> {
  const handle = await open(process.execPath, "r");
  const proto = Object.getPrototypeOf(handle) as Record<string, Method>;
  await handle.close();
  let flushes = 0;
  const puts: (() => void)[] = [];
  const wrap = (target: Record<string, Method>, names: readonly string[]): void => {
    for (const name of names) {
      const real = target[name] as Method;
      target[name] = function counted(this: unknown, ...args: unknown[]): unknown {
        flushes += 1;
        return real.apply(this, args);
      };
      puts.push(() => void (target[name] = real));
    }
  };
  wrap(proto, ["sync", "datasync"]);
  wrap(fs as unknown as Record<string, Method>, ["fsync", "fsyncSync", "fdatasync", "fdatasyncSync"]);
  syncBuiltinESMExports();
  return {
    count: () => flushes,
    stop() {
      for (const put of puts) put();
      syncBuiltinESMExports();
    },
  };
}

/** The start of the name of each setting of OpenTelemetry in the environment. */
export const EXPORT_SETTING_PREFIX = "OTEL_";

// Windows does not read the case of a name, so this function does not either.
const isSetting = (name: string, prefix: string): boolean => name.toUpperCase().startsWith(prefix.toUpperCase());

/** This function gives a copy of an environment without the variables of a prefix. The default prefix is that of OpenTelemetry. */
export function withoutExportSettings(env: NodeJS.ProcessEnv, prefix: string = EXPORT_SETTING_PREFIX): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !isSetting(name, prefix)));
}

/** This function removes the variables of a prefix from an environment in place, and gives their names. A setup file of a test runner calls it. */
export function dropExportSettings(env: NodeJS.ProcessEnv = process.env, prefix: string = EXPORT_SETTING_PREFIX): string[] {
  const names = Object.keys(env).filter((name) => isSetting(name, prefix));
  for (const name of names) Reflect.deleteProperty(env, name);
  return names;
}

/** The time of each step over many tries. The log of a slow test file then tells which step takes its time. */
export interface StepTimes {
  /** This method starts the times of one try. `step` ends the step before and starts the next one. `end` ends the try, and a later step of it does not count. */
  start(): { readonly step: (name: string) => void; readonly end: () => void };
  /** This method gives the sum of each step in ms, the longest first. */
  sums(): readonly (readonly [name: string, ms: number])[];
  /** This method gives one line for a log: the count of the tries, and the seconds of each step, the longest first. */
  line(): string;
}

/**
 * This function starts the times of the steps, for example of one test file. Tries can run side by side, so the sum of the steps can
 * be larger than the time of the file.
 *
 * @param now - The clock in ms. The default is `performance.now`.
 */
export function stepTimes(now: () => number = () => performance.now()): StepTimes {
  const sums = new Map<string, number>();
  let tries = 0;
  const sorted = (): readonly (readonly [string, number])[] => [...sums].sort(([, a], [, b]) => b - a);
  return {
    start() {
      tries += 1;
      let open: { readonly name: string; readonly at: number } | undefined;
      let ended = false;
      const close = (): void => {
        if (open !== undefined) sums.set(open.name, (sums.get(open.name) ?? 0) + now() - open.at);
        open = undefined;
      };
      return {
        step(name) {
          close();
          // A dropped try can go on after its end. Its steps do not count.
          if (!ended) open = { name, at: now() };
        },
        end() {
          close();
          ended = true;
        },
      };
    },
    sums: sorted,
    line: () => `${String(tries)} tries, seconds of each step: ${sorted().map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)}`).join(", ")}`,
  };
}

/** The options of `limitedTry`. */
export interface LimitedTry<T> {
  /** The name of the work in the log and in the error. */
  readonly name: string;
  /** The limit of one try in ms. */
  readonly limitMs: number;
  /** One try. It calls `step` before each part of its work, so a try with no answer names its last step. */
  readonly run: (step: (name: string) => void) => Promise<T>;
  /** The cleanup after a try with no answer. It must not wait for the thing that gave no answer. */
  readonly drop: () => void;
  /** The writer of one line for each try with no answer. */
  readonly log: (line: string) => void;
  /** The count of the tries. The default is 2. */
  readonly tries?: number;
  /** The times of the steps, from `stepTimes`. Each try counts there, also a try with no answer. */
  readonly times?: StepTimes;
  /** The clock of the limit. The default is the timer of Node.js, and it does not hold the process. */
  readonly clock?: TryClock;
}

/**
 * This function runs work with a limit for each try, for work with no limit of its own, for example `page.evaluate` of Playwright.
 * A try with no answer writes a line and starts the next one. The last try with no answer throws that line. An error of a try is a
 * result of the work, so it throws at once and has no second try.
 */
export async function limitedTry<T>(options: LimitedTry<T>): Promise<T> {
  const { name, limitMs, run, drop, log, tries = 2, times, clock = TIMER } = options;
  if (!(Number.isSafeInteger(tries) && tries >= 1)) throw new RangeError(`limitedTry: tries is a whole number of 1 or more, not ${String(tries)}.`);
  for (let attempt = 1; ; attempt += 1) {
    let step = "the start";
    let stop = (): void => undefined;
    const timed = times?.start();
    // The async function also catches an error that `run` throws before it gives a promise, so the try always ends its times.
    const work = (async () => ({
      value: await run((next) => {
        step = next;
        timed?.step(next);
      }),
    }))();
    // A dropped try can fail later, because the cleanup took its resources away.
    work.catch(() => undefined);
    const limit = new Promise<undefined>((resolve) => {
      stop = clock.after(limitMs, () => resolve(undefined));
    });
    try {
      const outcome = await Promise.race([work, limit]);
      if (outcome !== undefined) return outcome.value;
    } finally {
      stop();
      timed?.end();
    }
    drop();
    const line = `${name}: no answer in ${String(limitMs)} ms at the step "${step}" (try ${String(attempt)} of ${String(tries)})`;
    log(line);
    if (attempt === tries) throw new Error(line);
  }
}
