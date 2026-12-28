import { closeSync, fsync, fsyncSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type FetchHost, type TryClock, RefusedFetchError, countFlushes, dropExportSettings, limitedTry, refuseFetches, stepTimes, withoutExportSettings } from "./run-guards.ts";

type Fetch = (input: unknown, init?: unknown) => Promise<unknown>;
function host(): { readonly object: FetchHost; readonly calls: unknown[][]; get: Fetch } {
  const calls: unknown[][] = [];
  const object = { fetch: (...args: unknown[]) => (calls.push(args), Promise.resolve("sent")) } as unknown as FetchHost;
  return { object, calls, get: (...args) => (object.fetch as unknown as Fetch)(...args) };
}
const refuse = (url: URL): string | undefined => (url.pathname.endsWith(".gguf") || url.hostname === "models.example" ? "it is a model file" : undefined);

describe("refuseFetches", () => {
  it("refuses a URL, a text, a request and a relative URL, and keeps each until the read", async () => {
    const { object, calls, get } = host();
    const gate = refuseFetches({ refuse, host: object });
    for (const input of ["https://a.example/m.gguf?x=1", new URL("https://models.example/a"), new Request("https://models.example/b"), "/m.gguf"]) {
      await expect(get(input)).rejects.toThrow(RefusedFetchError);
    }
    await expect(get("/m.gguf")).rejects.toThrow("The test run refused the fetch of /m.gguf: it is a model file");
    expect(calls).toEqual([]);
    expect(gate.take()).toEqual(["https://a.example/m.gguf?x=1", "https://models.example/a", "https://models.example/b", "/m.gguf", "/m.gguf"]);
    expect(gate.take()).toEqual([]);
  });

  it("gives each other fetch to the first fetch with its arguments", async () => {
    const { object, calls, get } = host();
    refuseFetches({ refuse, host: object });
    const init = { method: "POST" };
    expect(await get("https://a.example/data", init)).toBe("sent");
    expect(await get("http://[bad")).toBe("sent");
    expect(calls).toEqual([["https://a.example/data", init], ["http://[bad", undefined]]);
  });

  it("gives the first gate for a second call of the same name, and one gate for each other name", async () => {
    const { object, get } = host();
    const first = object.fetch;
    const one = refuseFetches({ refuse, host: object });
    expect(refuseFetches({ refuse: () => "all", host: object })).toBe(one);
    const two = refuseFetches({ refuse: () => "all", host: object, name: "all" });
    await expect(get("https://a.example/")).rejects.toThrow("all");
    // The lower gate ends first, so the upper wrap stays and the lower gate refuses nothing.
    one.restore();
    await expect(get("https://a.example/m.gguf")).rejects.toThrow("all");
    two.restore();
    expect(await get("https://a.example/m.gguf")).toBe("sent");
    expect([one.take(), two.take()]).toEqual([[], ["https://a.example/", "https://a.example/m.gguf"]]);
    expect(first).toBeTypeOf("function");
  });

  it("puts the first fetch back", () => {
    const { object } = host();
    const first = object.fetch;
    refuseFetches({ refuse, host: object }).restore();
    expect(object.fetch).toBe(first);
  });
});

describe("countFlushes", () => {
  it("counts each form of a flush, and stops", async () => {
    const folder = mkdtempSync(join(tmpdir(), "rigor-flushes-"));
    const flushes = await countFlushes();
    const file = openSync(join(folder, "a"), "w");
    fsyncSync(file);
    await new Promise<void>((done, fail) => fsync(file, (error) => (error === null ? done() : fail(error))));
    closeSync(file);
    const handle = await open(join(folder, "a"), "r+");
    await handle.write("a");
    expect(flushes.count()).toBe(2);
    await handle.sync();
    await handle.datasync();
    expect(flushes.count()).toBe(4);
    flushes.stop();
    await handle.sync();
    expect(flushes.count()).toBe(4);
    await handle.close();
    rmSync(folder, { recursive: true });
  });
});

describe("the export settings", () => {
  it("leaves out each setting of OpenTelemetry in each case, and keeps the others", () => {
    const env = { OTEL_EXPORTER_OTLP_ENDPOINT: "a", otel_service_name: "b", PATH: "c", MY_OTEL_X: "d" };
    expect(withoutExportSettings(env)).toEqual({ PATH: "c", MY_OTEL_X: "d" });
    expect(Object.keys(env)).toHaveLength(4);
    expect(dropExportSettings(env)).toEqual(["OTEL_EXPORTER_OTLP_ENDPOINT", "otel_service_name"]);
    expect(env).toEqual({ PATH: "c", MY_OTEL_X: "d" });
    expect(withoutExportSettings(env, "my_")).toEqual({ PATH: "c" });
  });
});

describe("limitedTry", () => {
  /** This clock runs a limit at once when `fire` says so. */
  const clock = (fires: readonly boolean[]): { readonly clock: TryClock; readonly stops: () => number } => {
    let at = 0;
    let stops = 0;
    return { clock: { after: (_ms, run) => (fires[at++] === true && queueMicrotask(run), () => void (stops += 1)) }, stops: () => stops };
  };
  const never = new Promise<string>(() => undefined);

  it("gives the value of the first try with an answer, and names the last step of the try before it", async () => {
    const lines: string[] = [];
    let drops = 0;
    let runs = 0;
    const fake = clock([true, false]);
    const value = await limitedTry({ name: "page a", limitMs: 50, clock: fake.clock, drop: () => (drops += 1), log: (line) => lines.push(line), run: (step) => (step("the load"), (runs += 1) === 1 ? never : Promise.resolve("ok")) });
    expect(value).toBe("ok");
    expect(lines).toEqual(['page a: no answer in 50 ms at the step "the load" (try 1 of 2)']);
    expect([drops, runs, fake.stops()]).toEqual([1, 2, 2]);
  });

  it("sums the time of each step over the tries, also of a try with no answer, and leaves out a step after the end of its try", async () => {
    let now = 0;
    const times = stepTimes(() => now);
    let late = (_name: string): void => undefined;
    let runs = 0;
    const value = await limitedTry({
      name: "page a",
      limitMs: 2000,
      clock: { after: (ms, run) => (runs === 1 && queueMicrotask(() => ((now += ms), run())), () => undefined) },
      times,
      drop: () => undefined,
      log: () => undefined,
      run: (step) => {
        runs += 1;
        step("the load");
        if (runs === 1) {
          late = step;
          return never;
        }
        now += 500;
        step("the fonts");
        late("the late step");
        now += 250;
        return Promise.resolve("ok");
      },
    });
    late("the last step");
    now += 1000;
    expect(value).toBe("ok");
    expect(times.sums()).toEqual([["the load", 2500], ["the fonts", 250]]);
    expect(times.line()).toBe("2 tries, seconds of each step: the load 2.5, the fonts 0.3");
  });

  it("reads the clock of the process, and ends the open step of an error", async () => {
    const times = stepTimes();
    const work = limitedTry({ name: "f", limitMs: 1000, times, drop: () => undefined, log: () => undefined, run: (step) => (step("the load"), Promise.reject(new Error("wrong"))) });
    await expect(work).rejects.toThrow("wrong");
    expect(times.sums()).toEqual([["the load", expect.any(Number)]]);
  });

  it("ends the open step of a try that throws before it gives a promise", async () => {
    const times = stepTimes();
    const run = (step: (name: string) => void): Promise<never> => {
      step("the load");
      throw new Error("no promise");
    };
    await expect(limitedTry({ name: "g", limitMs: 1000, times, drop: () => undefined, log: () => undefined, run })).rejects.toThrow("no promise");
    expect(times.sums()).toEqual([["the load", expect.any(Number)]]);
  });

  it("throws the line of the last try with no answer", async () => {
    const lines: string[] = [];
    await expect(limitedTry({ name: "b", limitMs: 5, tries: 3, clock: clock([true, true, true]).clock, drop: () => undefined, log: (line) => lines.push(line), run: () => never })).rejects.toThrow('b: no answer in 5 ms at the step "the start" (try 3 of 3)');
    expect(lines).toHaveLength(3);
  });

  it("throws an error of the work at once, with no second try", async () => {
    let runs = 0;
    const work = limitedTry({ name: "c", limitMs: 1000, drop: () => undefined, log: () => undefined, run: () => ((runs += 1), Promise.reject(new Error("wrong width"))) });
    await expect(work).rejects.toThrow("wrong width");
    expect(runs).toBe(1);
  });

  it("uses the timer of Node.js, does not fail on a late error of a dropped try, and refuses no try", async () => {
    let fail = (_error: Error): void => undefined;
    const work = limitedTry({ name: "d", limitMs: 20, tries: 1, drop: () => fail(new Error("closed")), log: () => undefined, run: () => new Promise<string>((_done, reject) => (fail = reject)) });
    await expect(work).rejects.toThrow("no answer in 20 ms");
    await expect(limitedTry({ name: "e", limitMs: 1, tries: 0, drop: () => undefined, log: () => undefined, run: () => never })).rejects.toThrow(RangeError);
  });
});
