import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { context } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { seedOf } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { captureTelemetry } from "./otel.ts";
import { type BrowserLike, warmBrowser, warmContainer, type WarmLease, type WarmPool, warmPool, warmPools, WarmPoolStoppedError, warmServer, workerIndex } from "./warm-pool.ts";

/** A resource that counts its starts and its stops */
interface Thing {
  readonly id: number;
  works: boolean;
  notes: string[];
  stopped: number;
}

function things(): { made: Thing[]; start: () => Thing; stop: (thing: Thing) => void } {
  const made: Thing[] = [];
  return {
    made,
    start: () => {
      const thing = { id: made.length, works: true, notes: [], stopped: 0 };
      made.push(thing);
      return thing;
    },
    stop: (thing) => void (thing.stopped += 1),
  };
}

const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("warmPool", () => {
  it("starts nothing before the first use, and then gives one resource to use after use", async () => {
    const { made, start, stop } = things();
    const pool = warmPool({ name: "things", size: 3, start, stop });
    expect(made).toHaveLength(0);
    const seen: number[] = [];
    for (let use = 0; use < 3; use += 1) await pool.use((thing) => void seen.push(thing.id));
    expect(seen).toEqual([0, 0, 0]);
    await pool.stop();
    expect(made.map((thing) => thing.stopped)).toEqual([1]);
  });

  it("starts up to `size` resources, and the first user that waits goes on first", async () => {
    const { made, start, stop } = things();
    const pool = warmPool({ name: "things", size: 2, start, stop });
    const [a, b] = await Promise.all([pool.lease(), pool.lease()]);
    const order: string[] = [];
    const third = pool.use((thing, lease) => void order.push(`third:${thing.id}:${lease.slot}`));
    const fourth = pool.use((thing) => void order.push(`fourth:${thing.id}`));
    await turn();
    expect(order).toEqual([]);
    b.release();
    b.release();
    await Promise.all([third, fourth]);
    expect(order).toEqual(["third:1:1", "fourth:1"]);
    a.release();
    await pool.stop();
    expect(made.map((thing) => thing.stopped)).toEqual([1, 1]);
  });

  it("resets a used resource before the next use, and not a new one", async () => {
    const { start } = things();
    const pool = warmPool({ name: "things", start, reset: (thing) => void (thing.notes = []) });
    await pool.use((thing) => void thing.notes.push("cookie"));
    expect(await pool.use((thing) => thing.notes)).toEqual([]);
    await pool.stop();
  });

  it("replaces a resource that fails its check or its reset, and one that a user drops", async () => {
    const { made, start, stop } = things();
    const pool = warmPool({
      name: "things",
      start,
      stop,
      check: (thing) => thing.works,
      reset: (thing) => {
        if (thing.notes.includes("stuck")) throw new Error("The reset failed");
      },
    });
    await pool.use((thing) => void (thing.works = false));
    await pool.use((thing) => void thing.notes.push("stuck"));
    await pool.use((_, lease) => lease.drop());
    expect(await pool.use((thing) => thing.id)).toBe(3);
    expect(made.map((thing) => thing.stopped)).toEqual([1, 1, 1, 0]);
    await pool.stop();
    expect(made.map((thing) => thing.stopped)).toEqual([1, 1, 1, 1]);
  });

  it("starts a new resource after `maxUses` uses", async () => {
    const { start, stop } = things();
    const pool = warmPool({ name: "things", start, stop, maxUses: 2 });
    const seen: number[] = [];
    for (let use = 0; use < 5; use += 1) await pool.use((thing) => void seen.push(thing.id));
    expect(seen).toEqual([0, 0, 1, 1, 2]);
    await pool.stop();
  });

  it("gives the error of a start to its user only, and the next user gets a new start", async () => {
    const { start } = things();
    let starts = 0;
    const pool = warmPool({
      name: "things",
      start: () => {
        starts += 1;
        if (starts === 1) throw new Error("No memory");
        return start();
      },
    });
    const first = pool.lease();
    const second = pool.use((thing) => thing.id);
    await expect(first).rejects.toThrow("No memory");
    expect(await second).toBe(0);
    await pool.stop();
  });

  it("gives the resource back after an error of the test", async () => {
    const { start } = things();
    const pool = warmPool({ name: "things", start });
    await expect(pool.use(() => Promise.reject(new Error("The test failed")))).rejects.toThrow("The test failed");
    expect(await pool.use((thing) => thing.id)).toBe(0);
    await pool.stop();
  });

  it("stops a resource in use, one that starts, and each user that waits", async () => {
    const { made, start, stop } = things();
    let begin = (): void => undefined;
    const signals: AbortSignal[] = [];
    const pool = warmPool<Thing>({
      name: "things",
      size: 2,
      stop,
      start: ({ slot, signal }) => {
        signals.push(signal);
        return slot === 0 ? start() : new Promise((resolve) => (begin = () => resolve(start())));
      },
    });
    const used = await pool.lease();
    const starting = pool.lease();
    const waiting = pool.lease();
    const outcomes = Promise.allSettled([starting, waiting]);
    await turn();
    const stopped = pool.stop();
    expect(pool.stop()).toBe(stopped);
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
    begin();
    await stopped;
    expect((await outcomes).map((outcome) => outcome.status === "rejected" && outcome.reason instanceof WarmPoolStoppedError)).toEqual([true, true]);
    expect(made.map((thing) => thing.stopped)).toEqual([1, 1]);
    used.release();
    await used.drop();
    await expect(pool.lease()).rejects.toThrow("The warm pool things stopped.");
    expect(made.map((thing) => thing.stopped)).toEqual([1, 1]);
  });

  it("does not leave a user waiting when the pool stops while each resource has a user", async () => {
    const { start, stop } = things();
    const pool = warmPool({ name: "things", start, stop });
    await pool.lease();
    const waiting = expect(pool.lease()).rejects.toBeInstanceOf(WarmPoolStoppedError);
    await pool.stop();
    await waiting;
  });

  it("tells at `stop` that the end of a resource failed", async () => {
    const pool = warmPool({ name: "things", start: () => 1, stop: () => Promise.reject(new Error("It hangs")) });
    await pool.use(() => undefined);
    const error: unknown = await pool.stop().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toEqual([new Error("It hangs")]);
  });

  it("refuses a size and a number of uses that are not whole numbers from 1", () => {
    for (const wrong of [0, -1, 1.5, Number.NaN]) {
      expect(() => warmPool({ name: "things", start: () => 1, size: wrong })).toThrow(RangeError);
      expect(() => warmPool({ name: "things", start: () => 1, maxUses: wrong })).toThrow(RangeError);
    }
  });

  it("holds its laws in each order of the events", async () => {
    const user = fc.record({ end: fc.constantFrom("release", "drop", "throw"), breaks: fc.boolean() });
    await fc.assert(
      fc.asyncProperty(
        fc.scheduler(),
        fc.integer({ min: 1, max: 3 }),
        fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined }),
        fc.array(user, { minLength: 1, maxLength: 10 }),
        fc.uniqueArray(fc.integer({ min: 0, max: 9 }), { maxLength: 4 }),
        fc.boolean(),
        async (scheduler, size, maxUses, users, failedStarts, stopsEarly) => {
          let starts = 0;
          let live = 0;
          let mostLive = 0;
          const inUse = new Set<Thing>();
          const made: Thing[] = [];
          const pool: WarmPool<Thing> = warmPool<Thing>({
            name: "things",
            size,
            ...(maxUses === undefined ? {} : { maxUses }),
            start: async () => {
              const id = starts++;
              live += 1;
              mostLive = Math.max(mostLive, live);
              await scheduler.schedule(Promise.resolve(), "start");
              if (failedStarts.includes(id)) {
                live -= 1;
                throw new Error("start");
              }
              const thing: Thing = { id, works: true, notes: [], stopped: 0 };
              made.push(thing);
              return thing;
            },
            check: async (thing) => scheduler.schedule(Promise.resolve(thing.works), "check"),
            stop: async (thing) => {
              await scheduler.schedule(Promise.resolve(), "stop");
              thing.stopped += 1;
              live -= 1;
            },
          });
          const run = async ({ end, breaks }: { end: string; breaks: boolean }): Promise<void> => {
            await pool.use(async (thing, lease) => {
              expect(inUse.has(thing)).toBe(false);
              expect(thing.works).toBe(true);
              inUse.add(thing);
              await scheduler.schedule(Promise.resolve(), "use");
              inUse.delete(thing);
              if (breaks) thing.works = false;
              if (end === "drop") await lease.drop();
              if (end === "throw") throw new Error("test");
            });
          };
          const runs = users.map(run);
          const all = Promise.allSettled(runs);
          const stop = stopsEarly ? scheduler.schedule(Promise.resolve(), "stop the pool").then(() => pool.stop()) : all.then(() => pool.stop());
          await scheduler.waitFor(Promise.all([all, stop]));

          for (const [at, outcome] of (await all).entries()) {
            if (outcome.status === "fulfilled") expect(users[at]?.end).not.toBe("throw");
            else if (outcome.reason instanceof WarmPoolStoppedError) expect(stopsEarly).toBe(true);
            else expect(["start", "test"]).toContain((outcome.reason as Error).message);
          }
          expect(mostLive).toBeLessThanOrEqual(size);
          expect(live).toBe(0);
          expect(made.every((thing) => thing.stopped === 1)).toBe(true);
        },
      ),
      { seed: seedOf("warm pool laws"), numRuns: 300 },
    );
  });
});

describe("warmPools", () => {
  it("stops the last pool first, and each pool after an error", async () => {
    const order: string[] = [];
    const pools = warmPools();
    const stop = (name: string) => (): void => {
      order.push(name);
      if (name === "server") throw new Error("server");
    };
    const database = pools.pool({ name: "database", start: () => "db", stop: stop("database") });
    const server = pools.pool({ name: "server", start: () => database.lease(), stop: stop("server") });
    await server.use((lease: WarmLease<string>) => void expect(lease.value).toBe("db"));
    await expect(pools.stopAll()).rejects.toBeInstanceOf(AggregateError);
    expect(order).toEqual(["server", "database"]);
    await pools.stopAll();
  });
});

describe("workerIndex", () => {
  it("counts from 0 for each runner", () => {
    expect(workerIndex({ TEST_PARALLEL_INDEX: "3" })).toBe(3);
    expect(workerIndex({ VITEST_POOL_ID: "1" })).toBe(0);
    expect(workerIndex({ VITEST_POOL_ID: "4" })).toBe(3);
    expect(workerIndex({ VITEST_POOL_ID: "x" })).toBe(0);
    expect(workerIndex({})).toBe(0);
    expect(workerIndex()).toBe(Number(process.env["VITEST_POOL_ID"]) - 1);
  });
});

describe("warmBrowser", () => {
  it("starts a new browser after the old one lost its connection", async () => {
    let launches = 0;
    const pool = warmPool({
      name: "browser",
      ...warmBrowser(async () => {
        launches += 1;
        let open = true;
        return { isConnected: () => open, close: async () => void (open = false) };
      }),
    });
    const first = await pool.use((browser) => browser);
    expect(await pool.use((browser) => browser)).toBe(first);
    await first.close();
    expect(await pool.use((browser) => browser)).not.toBe(first);
    expect(launches).toBe(2);
    await pool.stop();
  });

  it("reads the field `connected` of Puppeteer", async () => {
    const { check } = warmBrowser<BrowserLike>(async () => ({ connected: true, close: async () => undefined }));
    expect(await check?.({ connected: false, close: async () => undefined })).toBe(false);
    expect(await check?.({ connected: true, close: async () => undefined })).toBe(true);
  });
});

const SERVER = `
const server = require("node:http").createServer((_, response) => response.end(String(process.pid)));
server.listen(0, "127.0.0.1", () => console.log(server.address().port));
`;

/** This function tells if a process lives. The signal 0 sends nothing. */
function lives(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("warmServer", () => {
  it("keeps one server for the tests, and starts a new one after the server ended", async () => {
    const pool = warmPool({ name: "server", ...warmServer(() => ({ command: process.execPath, args: ["-e", SERVER] })) });
    const ask = (): Promise<string> => pool.use(async ({ port }) => (await fetch(`http://127.0.0.1:${port}/`, { headers: { connection: "close" } })).text());
    const first = await ask();
    expect(await ask()).toBe(first);
    await pool.use(({ child }) => {
      const ended = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGKILL");
      return ended;
    });
    const second = await ask();
    expect(second).not.toBe(first);
    await pool.stop();
    expect(lives(Number(second))).toBe(false);
  });

  it("ends the server at the exit of a process that did not stop its pool", async () => {
    const program = `
      import { warmPool, warmServer } from ${JSON.stringify(new URL("./warm-pool.ts", import.meta.url).href)};
      const pool = warmPool({ name: "server", ...warmServer({ command: process.execPath, args: ["-e", ${JSON.stringify(SERVER)}] }) });
      const { value } = await pool.lease();
      console.log(value.child.pid);
      process.exit(0);
    `;
    const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", program]);
    const pid = Number(stdout);
    expect(pid).toBeGreaterThan(0);
    // The kernel ends the server a short time after the signal
    await expect.poll(() => lives(pid), { timeout: 5_000 }).toBe(false);
  });
});

describe("a pool in a real run of vitest", () => {
  const vitest = join(dirname(createRequire(import.meta.url).resolve("vitest/package.json")), "vitest.mjs");

  it.each(["forks", "threads"])("serves two test files in the pool %s, and ends its server with the worker", async (kind) => {
    const root = mkdtempSync(join(tmpdir(), "warm-pool-run-"));
    try {
      const out = join(root, "pids.txt");
      writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module" }));
      writeFileSync(
        join(root, "pool.js"),
        `import { warmPool, warmServer } from ${JSON.stringify(new URL("./warm-pool.ts", import.meta.url).pathname)};
        export const pool = warmPool({ name: "server", ...warmServer({ command: process.execPath, args: ["-e", ${JSON.stringify(SERVER)}] }) });`,
      );
      for (const file of ["a", "b"]) {
        writeFileSync(
          join(root, `${file}.test.js`),
          `import { appendFileSync } from "node:fs";
          import { pool } from "./pool.js";
          it("uses the server", () => pool.use(({ child }) => appendFileSync(${JSON.stringify(out)}, child.pid + " ")));`,
        );
      }
      await promisify(execFile)(process.execPath, [vitest, "run", "--root", root, "--globals", "--no-isolate", "--maxWorkers=1", `--pool=${kind}`]);
      const pids = readFileSync(out, "utf8").trim().split(" ").map(Number);
      expect(pids).toHaveLength(2);
      expect(new Set(pids).size).toBe(1);
      expect(pids.filter(lives)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true });
    }
  }, 60_000);
});

/** A stand-in for the program `docker`. It keeps its containers in a JSON file and writes down each call. */
const FAKE_DOCKER = `
const { readFileSync, writeFileSync } = require("node:fs");
const [file, command, ...args] = process.argv.slice(2);
const state = JSON.parse(readFileSync(file, "utf8"));
const id = args.at(-1);
state.calls.push([command, ...args]);
if (command === "run") { state.live["c" + state.calls.length] = state.runs; console.log("c" + state.calls.length); }
if (command === "port") console.log(state.noPort ? "" : "127.0.0.1:49153");
if (command === "inspect") console.log(state.live[id] === true);
if (command === "logs") { console.log("out of " + id); console.error("err of " + id); }
if (command === "rm") delete state.live[id];
writeFileSync(file, JSON.stringify(state));
`;

describe("warmContainer", () => {
  interface DockerState {
    calls: string[][];
    live: Record<string, boolean>;
    runs: boolean;
    noPort: boolean;
  }
  let folder = "";
  let file = "";
  let docker: [string, ...string[]];
  const read = (): DockerState => JSON.parse(readFileSync(file, "utf8")) as DockerState;
  const write = (change: Partial<DockerState>): void => writeFileSync(file, JSON.stringify({ ...read(), ...change }));

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "warm-pool-"));
    file = join(folder, "state.json");
    const program = join(folder, "docker.cjs");
    writeFileSync(program, FAKE_DOCKER);
    writeFileSync(file, JSON.stringify({ calls: [], live: {}, runs: true, noPort: false } satisfies DockerState));
    docker = [process.execPath, program, file];
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  it("starts a container on a free port, waits for its answer, and removes it", async () => {
    let asks = 0;
    const pool = warmPool({
      name: "database",
      ...warmContainer({
        image: "db:1",
        port: 5432,
        env: { MODE: "test" },
        args: ["--tmpfs", "/data"],
        command: ["serve"],
        pollMs: 1,
        docker,
        ready: () => {
          asks += 1;
          if (asks === 1) throw new Error("ECONNREFUSED");
          return asks >= 3;
        },
      }),
    });
    expect(await pool.use((container) => container)).toEqual({ id: "c1", host: "127.0.0.1", port: 49153 });
    expect(asks).toBe(3);
    expect(read().calls[0]).toEqual(["run", "--detach", "--label", "rigor.warm-pool", "--publish", "127.0.0.1::5432", "--env", "MODE=test", "--tmpfs", "/data", "db:1", "serve"]);

    write({ live: { c1: false } });
    const second = await pool.use((container) => container.id);
    expect(second).not.toBe("c1");
    expect(read().live).toEqual({ [second]: true });
    await pool.stop();
    expect(read().live).toEqual({});
  });

  it("removes a container that ended, that does not answer or that has no port, and shows its output", async () => {
    const start = (timeoutMs: number, ready: () => boolean | Promise<boolean>): Promise<unknown> =>
      warmPool({ name: "database", ...warmContainer({ image: "db:1", port: 5432, pollMs: 1, timeoutMs, docker, ready }) }).lease();
    await expect(start(1, () => new Promise(() => undefined))).rejects.toThrow(/did not answer in 1 ms\. Its last output:\nout of c\d+\nerr of c\d+/);
    write({ runs: false });
    await expect(start(60_000, () => false)).rejects.toThrow("ended before it answered");
    write({ noPort: true });
    await expect(start(60_000, () => true)).rejects.toThrow("Docker gave no port");
    expect(read().live).toEqual({});
  });
});

describe("the telemetry of a pool", () => {
  // The context manager of the program gives each log record the span of its call
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  });
  afterAll(() => {
    context.disable();
  });

  it("sends a span for each start and stop, the uses, the times and a record of each failure", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    try {
      let starts = 0;
      const pool = warmPool({
        name: "things",
        start: () => {
          starts += 1;
          if (starts === 1) throw new TypeError("No memory");
          return starts;
        },
        check: (value) => value !== 2,
      });
      await expect(pool.lease()).rejects.toThrow(TypeError);
      for (let use = 0; use < 3; use += 1) await pool.use(() => undefined);
      await pool.stop();

      const spans = await capture.spans();
      expect(spans.map((span) => [span.name, span.attributes["rigor.warm_pool.reason"] ?? span.attributes["error.type"]])).toEqual([
        ["rigor.warm_pool.start", "TypeError"],
        ["rigor.warm_pool.start", undefined],
        ["rigor.warm_pool.stop", "check"],
        ["rigor.warm_pool.start", undefined],
        ["rigor.warm_pool.stop", "stop"],
      ]);
      expect(spans[0]?.status.code).toBe(2);
      expect(spans[1]?.attributes).toEqual({ "rigor.warm_pool.name": "things", "rigor.warm_pool.slot": 0 });

      const records = await capture.logRecords();
      expect(records.map((record) => [record.severityText, record.body, record.attributes])).toEqual([
        ["ERROR", "The start of a warm resource failed", { "rigor.warm_pool.name": "things", "rigor.warm_pool.slot": 0, "rigor.warm_pool.reason": "start", "error.type": "TypeError", "exception.message": "No memory" }],
        ["WARN", "A warm resource does not work", { "rigor.warm_pool.name": "things", "rigor.warm_pool.slot": 0, "rigor.warm_pool.reason": "check" }],
      ]);

      const points = await capture.metricPoints();
      const seen = new Set(points.map((point) => `${point.name} ${String(point.attributes["rigor.warm_pool.source"] ?? point.attributes["error.type"] ?? "")}`.trim()));
      expect([...seen].sort()).toEqual([
        "rigor.warm_pool.leases reused",
        "rigor.warm_pool.leases started",
        "rigor.warm_pool.start.duration",
        "rigor.warm_pool.start.duration TypeError",
        "rigor.warm_pool.wait.duration",
      ]);
    } finally {
      unregister();
      await capture.shutdown();
    }
  });
});
