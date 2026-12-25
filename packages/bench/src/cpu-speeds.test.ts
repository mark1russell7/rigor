// The count of the speeds of each CPU model name: read figures as cases, and seeded properties of the rule.
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type SpeedRow, SPEED_DEFAULTS, SpeedRowError, cpuFactsOfLog, cpuModelLine, factsThatDiffer, modelSpeedsText, speedsOfModel, speedsOfModels } from "./index.ts";

const M = "AMD EPYC 9V74 80-Core Processor";
const row = (value: number, facts?: Record<string, string>, repo = "a"): SpeedRow => ({ model: M, value, repo, ...(facts === undefined ? {} : { facts }) });
const FAST = [30.66, 30.7, 31.1, 31.2, 30.9, 31.0];
const SLOW = [38.8, 39.4, 40.1, 39.0];

describe("speedsOfModel", () => {
  it("gives two speeds for a fast band and a slow band 1.27 apart, with the facts that tell them apart", () => {
    const rows = [...FAST.map((v) => row(v, { stepping: "1", microcode: "0xa101148" })), ...SLOW.map((v) => row(v, { stepping: "1", microcode: "0xa10113e" }, "b"))];
    const read = speedsOfModel(M, rows);
    expect(read).toMatchObject({ verdict: "two speeds", referenceHolds: false, factsDiffer: ["microcode"], repos: ["a", "b"] });
    expect(read.bands).toEqual([
      { runs: 6, median: 30.95, low: 30.66, high: 31.2 },
      { runs: 4, median: 39.2, low: 38.8, high: 40.1 },
    ]);
    expect(read.factor).toBeCloseTo(39.2 / 30.95, 12);
    expect(modelSpeedsText(read)).toBe(
      `${M}: two speeds, a factor of 1.267: fast 6 rows at a median of 30.9 (30.7 to 31.2), slow 4 rows at a median of 39.2 (38.8 to 40.1) in a, b, the facts microcode tell the bands apart. One reference for this model does not hold`,
    );
  });

  it("gives one speed for rows within 6 percent, and no read under the count of rows", () => {
    const read = speedsOfModel(M, FAST.map((v) => row(v)));
    expect(read).toMatchObject({ verdict: "one speed", referenceHolds: true, factsDiffer: [] });
    expect(modelSpeedsText(read)).toBe(`${M}: one speed, 6 rows at a median of 30.9 (30.7 to 31.2) in a`);
    const few = speedsOfModel(M, FAST.slice(0, 5).map((v) => row(v)));
    expect(few).toMatchObject({ verdict: "no read", referenceHolds: null, separation: null, factor: null, bands: [] });
    expect(modelSpeedsText(few)).toBe(`${M}: no read, 5 rows in a`);
  });

  it("gives one speed for one or two slow jobs, because a band needs 3 rows", () => {
    const verdict = (...more: number[]): string => speedsOfModel(M, [...FAST, ...more].map((v) => row(v))).verdict;
    expect([verdict(40.1), verdict(40.1, 39.5), verdict(40.1, 39.5, 39.9)]).toEqual(["one speed", "one speed", "two speeds"]);
  });

  it("gives one speed for a broad even spread, because no gap is wider than a band", () => {
    const read = speedsOfModel(M, Array.from({ length: 12 }, (_, i) => row(30 * 2 ** (i / 11))));
    expect(read.factor).toBeGreaterThan(SPEED_DEFAULTS.minFactor);
    expect(read.separation).toBeLessThan(1);
    expect(read.verdict).toBe("one speed");
  });

  it("gives one speed for two bands under the smallest factor", () => {
    const near = [...FAST, ...FAST.map((v) => v * 1.1)].map((v) => row(v));
    expect(speedsOfModel(M, near).verdict).toBe("one speed");
    expect(speedsOfModel(M, near, { minFactor: 1.05 }).verdict).toBe("two speeds");
  });

  it("reads two bands of equal values, and one band of equal values", () => {
    expect(speedsOfModel(M, [1, 1, 1, 3, 3, 3].map((v) => row(v)))).toMatchObject({ verdict: "two speeds", separation: Number.POSITIVE_INFINITY, factor: 3 });
    expect(speedsOfModel(M, [1, 1, 1, 1, 1, 1].map((v) => row(v)))).toMatchObject({ verdict: "one speed", separation: 0, factor: 1 });
  });

  it("refuses a rule that has no meaning", () => {
    for (const options of [{ minRuns: 0 }, { minRuns: 1.5 }, { minBandRuns: 0 }, { minFactor: 0.9 }, { minFactor: Number.NaN }]) expect(() => speedsOfModel(M, [], options)).toThrow(RangeError);
  });

  it("reads 200,000 rows", () => {
    const read = speedsOfModel(M, Array.from({ length: 200_000 }, (_, i) => row(i % 2 === 0 ? 1 : 2)));
    expect(read.bands.map((b) => [b.runs, b.low, b.high])).toEqual([[100_000, 1, 1], [100_000, 2, 2]]);
  });
});

describe("speedsOfModels", () => {
  it("groups the rows by the trimmed model name, the most rows first", () => {
    const rows: SpeedRow[] = [{ model: M, value: 3 }, ...[1, 1.01, 1.02, 0.99, 1, 1.01, 1.02].map((value) => ({ model: "AMD EPYC 7763 64-Core Processor ", value }))];
    expect(speedsOfModels(rows).map((m) => [m.model, m.runs, m.verdict])).toEqual([["AMD EPYC 7763 64-Core Processor", 7, "one speed"], [M, 1, "no read"]]);
  });

  it("gives the index and the reason of a bad row", () => {
    for (const [bad, why] of [[row(0), "not finite and more than 0"], [row(Number.NaN), "not finite and more than 0"], [{ model: " ", value: 1 }, "no model name"]] as const) {
      const read = (): unknown => speedsOfModels([row(1), bad]);
      expect(read).toThrow(SpeedRowError);
      expect(read).toThrow(expect.objectContaining({ index: 1, message: expect.stringContaining(why) as unknown }));
    }
  });
});

describe("factsThatDiffer", () => {
  it("counts a fact only when both groups have it and share no value", () => {
    const fast = [row(1, { stepping: "1", mhz: "2445", cache: "a" }), row(1, { stepping: "1" })];
    const slow = [row(2, { stepping: "1", mhz: "3700" }), row(2, { microcode: "0x1" })];
    expect(factsThatDiffer(fast, slow)).toEqual(["mhz"]);
  });
});

describe("the properties of the rule, with 300 seeded samples each", () => {
  const samples = Array.from({ length: 300 }, (_, i) => random(seedOf(`cpu-speeds/${i}`)));

  it("finds two tight bands 1.25 to 2 apart, with the right rows in each, at each scale and in each order", () => {
    for (const r of samples) {
      const factor = r.range(1.25, 2);
      const scale = r.range(0.1, 1e4);
      const band = (at: number): SpeedRow[] => Array.from({ length: r.int(3, 12) }, () => row(at * scale * r.range(0.97, 1.03)));
      const lo = band(1);
      const hi = band(factor);
      const read = speedsOfModel(M, [...hi, ...lo]);
      expect(read).toMatchObject({ verdict: "two speeds", referenceHolds: false });
      expect(read.bands.map((b) => b.runs)).toEqual([lo.length, hi.length]);
      expect(Math.abs((read.factor as number) / factor - 1)).toBeLessThan(0.07);
    }
  });

  it("gives one speed for each sample whose values are within a factor of 1.14", () => {
    for (const r of samples) {
      const read = speedsOfModel(M, Array.from({ length: r.int(6, 40) }, () => row(r.range(1, 1.14))));
      expect(read).toMatchObject({ verdict: "one speed", referenceHolds: true });
    }
  });
});

describe("the CPU line of a job", () => {
  const X86 = "processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel\t\t: 1\nmodel name\t: AMD EPYC 7763 64-Core Processor\nstepping\t: 1\ncpu MHz\t\t: 3242.065\n";
  const GUEST = `${X86}microcode\t: 0xa10113e\ncache size\t: 512 KB\nflags\t\t: fpu vme hypervisor lahf_lm\nbogomips\t: 4890.85\n`;
  const ONE = [{ model: "x" }];

  it("gives the model and each fact, and the log gives them back", () => {
    const line = cpuModelLine(GUEST, ONE);
    expect(line).toBe("cpu model: AMD EPYC 7763 64-Core Processor; stepping 1; MHz 3242.065; cores 1; microcode 0xa10113e; cache 512 KB; bogomips 4890.85; hypervisor yes");
    expect(cpuFactsOfLog(`2026-12-21T07:00:00.1Z start\n2026-12-21T07:00:00.1Z ${line}\r\n2026-12-21T07:00:00.2Z ; next 1`)).toEqual({
      model: "AMD EPYC 7763 64-Core Processor",
      facts: { stepping: "1", MHz: "3242.065", cores: "1", microcode: "0xa10113e", cache: "512 KB", bogomips: "4890.85", hypervisor: "yes" },
    });
    expect(cpuModelLine(GUEST.replace(" hypervisor", ""), ONE)).toMatch(/; hypervisor no$/);
  });

  it("gives unknown for a fact that the file does not have, and the reader leaves it out", () => {
    const line = cpuModelLine(X86, [...ONE, ...ONE]);
    expect(line).toBe("cpu model: AMD EPYC 7763 64-Core Processor; stepping 1; MHz 3242.065; cores 2; microcode unknown; cache unknown; bogomips unknown; hypervisor unknown");
    expect(cpuFactsOfLog(line)?.facts).toEqual({ stepping: "1", MHz: "3242.065", cores: "2" });
  });

  it("takes the model of the system with no file, and the name of the part of an ARM CPU", () => {
    expect(cpuModelLine("", [{ model: "Apple M3" }])).toMatch(/^cpu model: Apple M3; stepping unknown; /);
    expect(cpuModelLine("processor\t: 0\nCPU implementer\t: 0x41\nCPU part\t: 0xd49\n", [{ model: "unknown" }])).toMatch(/^cpu model: Neoverse-N2; /);
  });

  it("gives null for a log with no line and for a line with no model", () => {
    for (const log of ["no such line", "cpu model: unknown; stepping 1", "cpu model: \n; x 1"]) expect(cpuFactsOfLog(log)).toBeNull();
  });
});
