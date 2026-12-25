/**
 * The wait for a quiet network in a test of a page. The state `networkidle` of Playwright counts each open request. A page that follows
 * a stream keeps that request open, so `networkidle` does not come, and the test waits its whole time limit.
 *
 * `watchNetwork` counts the open requests of a page and leaves out the streams that the caller names. When the network is not quiet at the
 * limit, the watch gives the addresses of the open requests. So a test tells what it waited for.
 *
 * The module has no dependency, and it does not load a browser library.
 */
import { TIMER, type TryClock } from "./try-clock.ts";

export type { TryClock } from "./try-clock.ts";

/** The time in ms with no open request after which a network is quiet. It is the time of `networkidle` in Playwright. */
export const NETWORK_QUIET_MS = 500;

/** The part of a request that the watch reads. A `Request` of Playwright fits it. */
export interface QuietRequest {
  /** This method gives the full address of the request. */
  url(): string;
}

/** The part of a page that the watch reads. A `Page` or a `BrowserContext` of Playwright fits it. */
export interface QuietPage {
  /** This method adds a listener for the start or the end of a request. */
  on(event: "request" | "requestfinished" | "requestfailed", listener: (request: QuietRequest) => void): unknown;
}

/** The options of `watchNetwork`. */
export interface WatchNetworkOptions {
  /** This function is true for a request that stays open, for example an event stream. The watch does not count it. */
  readonly ignore?: (url: URL) => boolean;
  /** The time in ms with no open request that makes the network quiet. The default is `NETWORK_QUIET_MS`. */
  readonly quietMs?: number;
  /** The clock of the wait. The default is the timer of Node.js, and it does not hold the process. */
  readonly clock?: TryClock;
}

/** The error of a network that was not quiet at the limit. */
export class NetworkBusyError extends Error {
  /** The addresses of the requests that were open at the limit. The list is empty when short requests followed one another. */
  readonly open: readonly string[];
  /** The limit of the wait in ms. */
  readonly limitMs: number;
  constructor(limitMs: number, open: readonly string[]) {
    super(`The network was not quiet in ${String(limitMs)} ms. ${open.length === 0 ? "No request was open at the limit, so short requests followed one another." : `Open requests: ${open.join(", ")}`}`);
    this.name = "NetworkBusyError";
    this.limitMs = limitMs;
    this.open = open;
  }
}

/** The watch of the network of one page. */
export interface NetworkWatch {
  /** This method gives the addresses of the open requests, in the order of their starts. It leaves out the ignored requests. */
  open(): string[];
  /** This method waits until the network is quiet. It gives false when `limitMs` ends first. */
  quiet(limitMs: number): Promise<boolean>;
  /** This method waits until the network is quiet. It rejects with `NetworkBusyError` when `limitMs` ends first. */
  expectQuiet(limitMs: number): Promise<void>;
}

/** This function starts to watch the requests of a page. Call it before the page loads, so that the watch sees each request. */
export function watchNetwork(page: QuietPage, options: WatchNetworkOptions = {}): NetworkWatch {
  const { ignore = () => false, quietMs = NETWORK_QUIET_MS, clock = TIMER } = options;
  if (!(Number.isFinite(quietMs) && quietMs >= 0)) throw new RangeError(`watchNetwork: quietMs is a finite number of 0 or more, not ${String(quietMs)}.`);
  // The set holds the request object and not its address, because a page can have two open requests of one address.
  const open = new Set<QuietRequest>();
  const looks = new Set<() => void>();
  const tell = (): void => {
    for (const look of [...looks]) look();
  };
  page.on("request", (request) => {
    if (ignore(new URL(request.url()))) return;
    open.add(request);
    tell();
  });
  const ended = (request: QuietRequest): void => {
    if (open.delete(request)) tell();
  };
  page.on("requestfinished", ended);
  page.on("requestfailed", ended);

  const urls = (): string[] => [...open].map((request) => request.url());
  const quiet = (limitMs: number): Promise<boolean> =>
    new Promise((resolve) => {
      let stopCalm = (): void => undefined;
      let stopLimit = (): void => undefined;
      const end = (value: boolean): void => {
        stopCalm();
        stopLimit();
        looks.delete(look);
        resolve(value);
      };
      const look = (): void => {
        stopCalm();
        stopCalm = open.size === 0 ? clock.after(quietMs, () => end(true)) : () => undefined;
      };
      stopLimit = clock.after(limitMs, () => end(false));
      looks.add(look);
      look();
    });
  return {
    open: urls,
    quiet,
    async expectQuiet(limitMs) {
      if (!(await quiet(limitMs))) throw new NetworkBusyError(limitMs, urls());
    },
  };
}
