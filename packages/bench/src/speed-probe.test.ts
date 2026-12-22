import { afterEach, describe, expect, it, vi } from "vitest";
import { benchEnv } from "./fresh.ts";
import { SPEED_PROBE_FORMAT, SPEED_PROBE_SUM, gateRecord, readGateRecord, speedProbe, speedProbeWork } from "./index.ts";

/** This function gives a clock that takes the next time of the list for each round. */
const clock = (times: readonly number[]): (() => number) => {
  let at = 0;
  let call = 0;
  return () => {
    if (call % 2 === 1) at += times[(call - 1) / 2] ?? 0;
    call += 1;
    return at;
  };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("speedProbe", () => {
  it("does the same work each time: a change of the work needs a new format", () => {
    expect(SPEED_PROBE_FORMAT).toBe("speed-probe/1");
    expect(SPEED_PROBE_SUM).toBe(254931991);
    expect([speedProbeWork(), speedProbeWork()]).toEqual([SPEED_PROBE_SUM, SPEED_PROBE_SUM]);
  });

  it("gives the median, the fastest round and each round, with no warmup round", () => {
    expect(speedProbe({ rounds: 3, warmup: 2, now: clock([90, 80, 5, 4, 9]) })).toEqual({ format: "speed-probe/1", ms: 5, fastest: 4, rounds: [5, 4, 9] });
  });

  it("splits two computers with one CPU name and a factor of 1.26 between them", () => {
    const [fast, slow] = [4, 4 * 1.26].map((ms) => speedProbe({ rounds: 5, warmup: 0, now: clock([ms, ms, ms, ms, ms]) }).ms) as [number, number];
    expect(slow / fast).toBeCloseTo(1.26, 9);
  });

  it("times the work with the clock of the process, and refuses a bad count", () => {
    const probe = speedProbe({ rounds: 2, warmup: 0 });
    expect(probe.rounds).toHaveLength(2);
    expect(probe.fastest).toBeGreaterThan(0);
    expect(() => speedProbe({ rounds: 0 })).toThrow(/rounds must be/);
    expect(() => speedProbe({ warmup: -1 })).toThrow(/warmup must be/);
  });
});

describe("the probe in the records", () => {
  const AT = "2026-12-22T10:00:00.000Z";

  it("is in benchEnv only when the caller asks for it", () => {
    expect("speed" in benchEnv()).toBe(false);
    expect(benchEnv({ speed: { rounds: 1, warmup: 0 } }).speed?.rounds).toHaveLength(1);
  });

  it("goes with the CPU facts into the gate record, and the record reads back", () => {
    const env = benchEnv({ speed: { rounds: 1, warmup: 0 } });
    const record = gateRecord({ gate: "g", at: AT, env, cases: [{ case: "c", outcome: "within" }] });
    expect(record.env?.speed?.format).toBe("speed-probe/1");
    expect(readGateRecord(JSON.parse(JSON.stringify(record)))).toEqual(record);
    expect("env" in gateRecord({ gate: "g", at: AT, cases: [] })).toBe(false);
  });

  it("refuses an env with no CPU name, a bad core count or a speed that is not a number", () => {
    const record = gateRecord({ gate: "g", at: AT, cases: [{ case: "c", outcome: "within" }] });
    const env = { cpu: "x", cores: 2, os: "linux", arch: "x64", node: "v26" };
    expect(readGateRecord({ ...record, env }).env).toEqual(env);
    expect(() => readGateRecord({ ...record, env: "x" })).toThrow(/env is not an object/);
    expect(() => readGateRecord({ ...record, env: { ...env, cpu: "" } })).toThrow(/env.cpu is not a text/);
    expect(() => readGateRecord({ ...record, env: { ...env, cores: 1.5 } })).toThrow(/env.cores is not a count/);
    expect(() => readGateRecord({ ...record, env: { ...env, speed: { format: "speed-probe/1", ms: "4" } } })).toThrow(/env.speed/);
  });
});
