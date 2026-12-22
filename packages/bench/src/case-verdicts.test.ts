import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type JobRecords, type PairedTime, firstArm, jobCaseVerdicts, pairedCaseVerdicts, timeVerdict } from "./index.ts";

type Random = ReturnType<typeof random>;

/** The settings of one simulated case. Each `shift`, `copy`, `sigma` and `base` is on a log scale. */
interface Sim {
  readonly shift?: number;
  readonly copy?: number;
  readonly sigma?: number;
  readonly base?: number;
  readonly from?: number;
}

/** One case of one job: a base process, a copy of the base and a candidate in each round. The two pairs share the base. */
function shared(r: Random, name: string, rounds: number, { shift = 0, copy = 0, sigma = 0.03, base = 0.03, from = 0 }: Sim = {}): { candidate: PairedTime[]; aa: PairedTime[] } {
  const candidate: PairedTime[] = [];
  const aa: PairedTime[] = [];
  for (let round = from; round < from + rounds; round++) {
    const a = 100 * Math.exp(r.normal(0, base));
    candidate.push({ case: name, round, first: firstArm(round), a, b: 100 * Math.exp(shift + r.normal(0, sigma)) });
    aa.push({ case: name, round, first: firstArm(round), a, b: 100 * Math.exp(copy + r.normal(0, sigma)) });
  }
  return { candidate, aa };
}

const join = (parts: readonly { candidate: readonly PairedTime[]; aa: readonly PairedTime[] }[]) => ({ candidate: parts.flatMap((p) => p.candidate), aa: parts.flatMap((p) => p.aa) });

/** The form that this function replaces: each round is a case of its own, and `timeVerdict` draws the two samples as independent. */
const roundsAsCases = (records: readonly PairedTime[]): PairedTime[] => records.map((r) => ({ ...r, case: `r${r.round}`, round: 0 }));

describe("pairedCaseVerdicts", () => {
  it("gives a slower case and a faster case of one bench their own outcomes", () => {
    const r = random(1);
    const { candidate, aa } = join([shared(r, "slow", 12, { shift: 0.3 }), shared(r, "fast", 12, { shift: -0.3 }), shared(r, "even", 40, { sigma: 0.01 })]);
    const verdicts = pairedCaseVerdicts(candidate, aa);
    expect(verdicts.map((v) => [v.case, v.outcome, v.pairs])).toEqual([
      ["slow", "slower", 12],
      ["fast", "faster", 12],
      ["even", "same", 40],
    ]);
    expect(verdicts[0]!.ratio).toBeCloseTo(Math.exp(0.3), 1);
    expect(verdicts[0]!.reason).toMatch(/^The interval of the case "slow" is \[1\.\d+, 1\.\d+\]\. The interval is above 1\.$/);
  });

  it("removes the noise of the shared base, so it decides more often than two independent samples", () => {
    const r = random("shared-base");
    let paired = 0;
    let independent = 0;
    for (let t = 0; t < 100; t++) {
      const { candidate, aa } = shared(r, "c", 12, { shift: 0.12, sigma: 0.04, base: 0.15 });
      if (pairedCaseVerdicts(candidate, aa)[0]!.outcome === "slower") paired++;
      if (timeVerdict(roundsAsCases(candidate), roundsAsCases(aa), { bootstrap: { runs: 200 } }).outcome === "slower") independent++;
    }
    expect(paired).toBeGreaterThan(90);
    expect(paired).toBeGreaterThan(independent + 20);
  });

  it("keeps the false rate of an equal case at most at the miss rate of the level", () => {
    const r = random("false");
    let wrong = 0;
    for (let t = 0; t < 400; t++) {
      const { candidate, aa } = shared(r, "c", 12);
      const { outcome } = pairedCaseVerdicts(candidate, aa, { margin: 0 })[0]!;
      if (outcome === "faster" || outcome === "slower") wrong++;
    }
    // The miss rate is 0.05 or less, and 2 standard errors over 400 trials are 0.022.
    expect(wrong / 400).toBeLessThanOrEqual(0.072);
  });

  it("removes a bias that the two pairs share, and uses only the rounds of both pairs", () => {
    const { candidate, aa } = shared(random(2), "c", 20, { shift: 0.2, copy: 0.2, sigma: 0.005 });
    expect(pairedCaseVerdicts(candidate, aa.slice(4))[0]).toMatchObject({ outcome: "same", pairs: 16 });
  });

  it("cannot decide with too few rounds or no A/A records, and says why", () => {
    const { candidate, aa } = shared(random(3), "c", 5, { shift: 1 });
    expect(pairedCaseVerdicts(candidate, aa)[0]).toMatchObject({ outcome: "cannot decide", reason: 'The case "c" has 5 paired rounds, too few for the level 0.95.', low: undefined });
    expect(pairedCaseVerdicts(candidate, [])[0]).toMatchObject({ outcome: "cannot decide", pairs: 0, ratio: undefined });
    expect(pairedCaseVerdicts([], aa)).toEqual([]);
  });

  it("refuses a round that comes twice and options that are out of their ranges", () => {
    const { candidate, aa } = shared(random(4), "c", 6);
    expect(() => pairedCaseVerdicts([...candidate, candidate[0]!], aa)).toThrow(/pairedCaseVerdicts: the round 0 of "c" comes twice/);
    expect(() => pairedCaseVerdicts(candidate, aa, { margin: -1 })).toThrow(/the margin/);
    expect(() => pairedCaseVerdicts(candidate, aa, { level: 1 })).toThrow(/the level/);
  });
});

describe("jobCaseVerdicts", () => {
  /** Six jobs. The A/A copy of the case `odd` has a shift that changes from job to job. */
  const jobsOf = (seed: string, shift = 0): JobRecords[] => {
    const r = random(seed);
    const one = (name: string, j: number) => shared(r, name, 12, { shift, from: 12 * j, sigma: 0.02, base: 0.02, copy: name === "odd" ? r.normal(0, 0.15) : 0 });
    return Array.from({ length: 6 }, (_, j) => ({ job: String(j), ...join(["odd", "quiet", "other"].map((name) => one(name, j))) }));
  };

  it("gives fewer false decisions than the pooled rounds, and names the biased case", () => {
    const wrong = (list: readonly { outcome: string }[]): number => list.filter((v) => v.outcome === "faster" || v.outcome === "slower").length;
    let pooled = 0;
    let between = 0;
    let named = 0;
    for (let t = 0; t < 100; t++) {
      const jobs = jobsOf(`jobs-${t}`);
      const all = join(jobs);
      pooled += wrong(pairedCaseVerdicts(all.candidate, all.aa));
      const { cases, biased } = jobCaseVerdicts(jobs);
      between += wrong(cases);
      if (biased.length === 1 && biased[0] === "odd") named++;
    }
    expect(pooled).toBeGreaterThan(20);
    // The miss rate is 0.05 for each of the 3 cases of 100 trials.
    expect(between).toBeLessThanOrEqual(15);
    expect(between).toBeLessThan(pooled / 2);
    expect(named).toBeGreaterThan(90);
  });

  it("keeps a true change of a quiet case, and the reason of a biased case names the bias", () => {
    const { cases, biased } = jobCaseVerdicts(jobsOf("change", 0.2));
    expect(cases.map((c) => c.case)).toEqual(["odd", "quiet", "other"]);
    expect(cases.slice(1).map((c) => c.outcome)).toEqual(["slower", "slower"]);
    expect(biased).toEqual(["odd"]);
    expect(cases[0]!.reason).toMatch(/The A\/A pair of the case "odd" is off 1 in \d of 6 jobs/);
    expect(cases[1]!.reason).not.toMatch(/A\/A pair/);
  });

  it("cannot decide from one job, because one job shows no variance between jobs", () => {
    const one = jobsOf("one", 0.5)[0]!;
    const { cases } = jobCaseVerdicts([one]);
    expect(cases.every((c) => c.outcome === "cannot decide" && c.pairs === 1)).toBe(true);
    expect(cases[1]!.reason).toBe('The case "quiet" has too few jobs with paired rounds: 1. The variance between jobs needs 2 or more.');
    expect(jobCaseVerdicts([{ ...one, aa: [] }]).cases[0]).toMatchObject({ pairs: 0, bias: undefined, ratio: undefined });
  });
});
