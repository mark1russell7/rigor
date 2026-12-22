import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type PairedTime, type TimeOutcome, aaBias, caseBias, firstArm, timeVerdict } from "./index.ts";

type Random = ReturnType<typeof random>;

/** A bench of `cases` cases and `rounds` rounds. Arm b takes `exp(shift)` times arm a, and each arm has a log noise of `sigma`. */
function bench(r: Random, cases: number, shift: number, { rounds = 5, sigma = 0.1, prefix = "c" }: { rounds?: number; sigma?: number; prefix?: string } = {}): PairedTime[] {
  const out: PairedTime[] = [];
  for (let c = 0; c < cases; c++) {
    for (let round = 0; round < rounds; round++) {
      out.push({ case: `${prefix}${c}`, round, first: firstArm(round, c), a: 10 * Math.exp(r.normal(0, sigma)), b: 10 * Math.exp(shift + r.normal(0, sigma)) });
    }
  }
  return out;
}

/** The share of 200 seeded pools whose bias test gives `biased`. */
function flagged(shift: number, margin: number, cases = 400): number {
  const r = random(`bias-${shift}-${margin}`);
  let count = 0;
  for (let t = 0; t < 200; t++) if (aaBias(margin, { records: bench(r, cases, shift), minimum: cases }).outcome === "biased") count++;
  return count / 200;
}

describe("aaBias", () => {
  it("flags a shift of 0.6 of the margin in 0.8 or more of the pools of the stated size", () => {
    expect(flagged(0.03, 0.05)).toBeGreaterThanOrEqual(0.8);
  });

  it("refuses an honest pool at most at the miss rate of its interval, also at the margin 0", () => {
    // 2 standard errors of a rate of 0.05 over 200 pools are 0.031.
    expect(flagged(0, 0.05)).toBeLessThanOrEqual(0.05);
    expect(flagged(0, 0)).toBeLessThanOrEqual(0.081);
  });

  it("gives no bias verdict for a pool below the minimum, and says so", () => {
    const small = aaBias(0.05, { records: bench(random(1), 20, 0.5) });
    expect(small.outcome).toBe("no bias verdict");
    expect(small.reason).toBe("The pool has 20 A/A cases, and a bias verdict needs 400 or more.");
    expect(aaBias(0.05, { records: [] })).toMatchObject({ outcome: "no bias verdict", cases: 0, shift: undefined, low: undefined });
  });

  it("does not flag a clear shift that is too small to matter", () => {
    const small = aaBias(0.05, { records: bench(random(2), 50, 0.01, { sigma: 0.001 }), minimum: 50 });
    expect(small.low).toBeGreaterThan(0);
    expect(small).toMatchObject({ outcome: "not biased", limit: 0.025 });
  });

  it("refuses a margin, a share and a minimum that are out of their ranges", () => {
    expect(() => aaBias(-1, { records: [] })).toThrow(/the margin is a finite number of 0 or more, not -1/);
    expect(() => aaBias(0, { records: [], biasShare: Number.NaN })).toThrow(/the bias share/);
    expect(() => aaBias(0, { records: [], minimum: 0 })).toThrow(/the minimum is a whole number/);
  });
});

describe("timeVerdict with the option bias", () => {
  const run = (records: readonly PairedTime[], ratio: number, trials: number): Record<TimeOutcome, number> => {
    const r = random("bias-verdict");
    const counts: Record<TimeOutcome, number> = { faster: 0, slower: 0, same: 0, "cannot decide": 0 };
    for (let t = 0; t < trials; t++) {
      const aa = bench(r, 20, 0, { prefix: "aa" });
      counts[timeVerdict(bench(r, 20, Math.log(ratio)), aa, { bootstrap: { runs: 200 }, ...(records.length === 0 ? {} : { bias: { records } }) }).outcome]++;
    }
    return counts;
  };

  it("keeps the power and the false rate with an honest pool", () => {
    const honest = bench(random("pool"), 400, 0);
    expect(run(honest, 0.93, 60)).toEqual(run([], 0.93, 60));
    expect(run(honest, 1, 60)).toEqual(run([], 1, 60));
  });

  it("gives cannot decide with a biased pool, and the reason has the outcome without the test", () => {
    const candidate = bench(random(3), 20, -0.5);
    const aa = bench(random(4), 20, 0);
    const v = timeVerdict(candidate, aa, { bias: { records: bench(random(5), 400, 0.04) } });
    expect(v.outcome).toBe("cannot decide");
    expect(v.bias?.outcome).toBe("biased");
    expect(v.reason).toMatch(/Without the bias test, the outcome is "faster"\.$/);
    // With no option, the verdict has no field of the test.
    expect(timeVerdict(candidate, aa)).not.toHaveProperty("bias");
  });

  it("keeps the outcome with a small pool, and the field tells that there is no bias verdict", () => {
    const v = timeVerdict(bench(random(3), 20, -0.5), bench(random(4), 20, 0), { bias: { records: bench(random(5), 10, 0.5) } });
    expect(v).toMatchObject({ outcome: "faster", bias: { outcome: "no bias verdict", cases: 10 } });
  });
});

describe("caseBias", () => {
  const jobs = (shiftOf: (job: number, name: string) => number, count = 6, rounds = 12) => {
    const r = random("case-bias");
    return Array.from({ length: count }, (_, j) => ({
      job: String(j),
      aa: Array.from({ length: 10 }, (_c, c) => bench(r, 1, shiftOf(j, `c${c}`), { rounds, sigma: 0.02, prefix: `c${c}-` })).flat(),
    }));
  };

  it("names the one case that is off 1 in most jobs, with the side of each job", () => {
    const reads = caseBias(jobs((j, name) => (name === "c3" ? (j % 2 === 0 ? 0.15 : -0.15) : 0)));
    expect(reads.filter((c) => c.outcome === "biased").map((c) => c.case)).toEqual(["c3-0"]);
    const biased = reads.find((c) => c.outcome === "biased")!;
    expect(biased).toMatchObject({ jobs: 6, above: ["0", "2", "4"], below: ["1", "3", "5"] });
    expect(biased.between).toBeGreaterThan(0.1);
    expect(biased.p).toBeLessThan(1e-6);
    expect(biased.reason).toBe('The A/A pair of the case "c3-0" is off 1 in 6 of 6 jobs: 3 above and 3 below.');
  });

  it("keeps the false rate of a quiet case near 0", () => {
    let biased = 0;
    for (let i = 0; i < 20; i++) {
      const r = random(`quiet-${i}`);
      const quiet = Array.from({ length: 6 }, (_, j) => ({ job: String(j), aa: bench(r, 20, 0, { rounds: 12 }) }));
      biased += caseBias(quiet).filter((c) => c.outcome === "biased").length;
    }
    expect(biased).toBeLessThanOrEqual(1);
  });

  it("permits a shift in the band, and gives no verdict for few jobs or few rounds", () => {
    const shifted = jobs(() => 0.05);
    expect(caseBias(shifted).every((c) => c.outcome === "biased")).toBe(true);
    expect(caseBias(shifted, { band: 0.1 }).every((c) => c.outcome === "not biased")).toBe(true);
    expect(caseBias(jobs(() => 0.05, 2)).every((c) => c.outcome === "no bias verdict" && c.jobs === 2)).toBe(true);
    // 5 rounds do not give an interval of the level 0.95.
    expect(caseBias(jobs(() => 0.05, 6, 5)).every((c) => c.outcome === "no bias verdict" && c.jobs === 0 && c.shift === undefined)).toBe(true);
  });

  it("refuses a repeated job and options that are out of their ranges", () => {
    const [one] = jobs(() => 0, 1);
    expect(() => caseBias([one!, one!])).toThrow(/two jobs have the label "0"/);
    expect(() => caseBias([], { band: -1 })).toThrow(/the band/);
    expect(() => caseBias([], { share: 1 })).toThrow(/the share/);
    expect(() => caseBias([], { minimum: 1 })).toThrow(/the minimum/);
  });
});
