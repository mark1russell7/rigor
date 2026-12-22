import { describe, expect, it } from "vitest";
import type { JobReads } from "./noise-cap.ts";
import { processLimits } from "./process-limits.ts";
import { type ProcessLimits, type ProcessRead, processCaseLine, processVerdict } from "./process-verdict.ts";

/** The ratios of one case of a real gate: 5 jobs on one CPU model, with 11 fresh processes in each job. */
const RATIOS = [
  [1.72, 1.74, 1.72, 1.84, 1.74, 1.75, 1.7, 1.75, 1.71, 1.84, 1.79],
  [1.8, 1.72, 1.56, 1.84, 1.72, 1.8, 1.71, 1.8, 1.82, 1.83, 1.79],
  [1.706, 1.71, 1.724, 1.793, 1.727, 1.86, 1.822, 1.818, 1.729, 1.696, 1.809],
  [1.835, 1.726, 1.815, 1.834, 1.857, 1.826, 1.759, 1.782, 1.718, 1.739, 1.737],
  [1.728, 1.794, 1.786, 1.79, 1.713, 1.712, 1.725, 1.828, 1.731, 1.82, 1.744],
];

const readsOf = (ratios: readonly number[]): ProcessRead[] => ratios.map((ratio, i) => ({ process: `p${i + 1}`, case: "c0", ratio, aa: [0.99, 1.01] }));
const JOBS: readonly JobReads[] = RATIOS.map((ratios, i) => ({ job: `j${i}`, reads: readsOf(ratios) }));

/** Limits with a cut at 1.5: the lower mode is at most 1.1, the upper mode is at most 2.1, and at most 3 of 5 processes are in the upper mode. */
const LIMITS = { limit: 2.1, modes: { cut: 1.5, lower: 1.1, maxUpper: 3 } };
const caseOf = (ratios: readonly number[], limits: ProcessLimits = LIMITS, k = 5) => processVerdict(readsOf(ratios), { k, limits }).cases[0]!;

describe("processLimits with the search for two modes", () => {
  const fit = processLimits(JOBS, { k: 11, digits: 2, modes: true });
  if (fit.source !== "jobs" || fit.modes?.found === undefined) throw new Error("expected two modes");
  const { found } = fit.modes;

  it("gives a limit for each mode from the medians of the jobs in the mode", () => {
    expect(found.lower.values).toHaveLength(5);
    expect(found.upper.values).toHaveLength(5);
    expect(found.lower.worst).toBeLessThanOrEqual(found.limits.cut);
    expect(Math.min(...found.upper.values)).toBeGreaterThan(found.limits.cut);
    expect(fit.limits).toMatchObject({ limit: found.upper.limit, slow: found.upper.limit, modes: found.limits });
    expect(found.limits.maxUpper).toBe(found.share.maxSlow);
  });

  it("passes each good job, and catches a change in each job that the one limit does not catch", () => {
    const one = processLimits(JOBS, { k: 11, digits: 2 });
    if (one.source !== "jobs") throw new Error("expected limits");
    const caught = (factor: number, limits: ProcessLimits): number =>
      JOBS.filter((j) => {
        const reads = j.reads.map((r) => ({ ...r, ratio: r.ratio * factor }));
        return processVerdict(reads, { k: 11, limits }).cases[0]!.outcome === "beyond";
      }).length;
    expect(caught(1, fit.limits)).toBe(0);
    expect(caught(1.06, fit.limits)).toBe(5);
    expect(caught(1.06, one.limits)).toBeLessThan(5);
  });

  it("gives the one-mode limits, with the reason, when the reads show one mode", () => {
    const jobs = JOBS.map((j, i) => ({ ...j, reads: readsOf(Array.from({ length: 11 }, (_, n) => 1 + 0.001 * ((n * 7 + i) % 11))) }));
    const plain = processLimits(jobs, { k: 11 });
    const search = processLimits(jobs, { k: 11, modes: {} });
    if (plain.source !== "jobs" || search.source !== "jobs") throw new Error("expected limits");
    expect(search.limits).toEqual(plain.limits);
    expect(search.modes?.found).toBeUndefined();
    expect(search.modes?.reason).toMatch(/do not show two modes/u);
    expect("modes" in plain).toBe(false);
  });

  it("gives no modes when a mode has reads in too few jobs", () => {
    const jobs = [...JOBS, ...JOBS.map((j) => ({ job: `${j.job}-low`, reads: j.reads.filter((r) => r.ratio < found.limits.cut) }))];
    const few = processLimits(jobs, { k: 11, digits: 2, minimum: 6, modes: true });
    if (few.source !== "jobs") throw new Error("expected limits");
    expect(few.modes?.reason).toMatch(/upper mode in 5\. Each mode needs 6 jobs/u);
    expect(few.limits.modes).toBeUndefined();
  });
});

describe("processVerdict with two modes", () => {
  it("reports the share and the median of each mode, and decides each mode", () => {
    const c = caseOf([1, 2, 1.05, 2.05, 1.02]);
    expect(c.outcome).toBe("within");
    expect(c.modes).toMatchObject({ cut: 1.5, lower: { count: 3, share: 0.6, median: 1.02, limit: 1.1 }, upper: { count: 2, share: 0.4, limit: 2.1 } });
    expect(c.reason).toMatch(/two modes: 3 reads of the lower mode/u);
    expect(processCaseLine(c)).toContain("two modes at the cut 1.5: 3 reads (60%, median 1.02, limit 1.1) below and 2 reads (40%, median 2.025, limit 2.1) above");
  });

  it("does not change its outcome when the median goes from one mode to the other", () => {
    expect(caseOf([1, 1, 1, 2, 2]).outcome).toBe("within");
    expect(caseOf([1, 1, 2, 2, 2]).outcome).toBe("within");
    // One limit for the lower mode fails the second run, with no change of the code.
    expect(caseOf([1, 1, 2, 2, 2], { limit: 1.1 }).outcome).toBe("beyond");
  });

  it("is beyond when one mode goes above its own limit, and names the mode", () => {
    expect(caseOf([1.2, 1.2, 1.2, 2, 2])).toMatchObject({ outcome: "beyond", reason: "The median 1.2 of the lower mode is above its limit 1.1." });
    expect(caseOf([1, 1, 1, 2.3, 2.3])).toMatchObject({ outcome: "beyond", reason: "The median 2.3 of the upper mode is above its limit 2.1." });
  });

  it("is beyond when too many processes are in the upper mode, also before k valid processes", () => {
    expect(caseOf([1, 2, 2, 2, 2]).reason).toBe("4 valid processes are in the upper mode, and the limit is 3.");
    expect(caseOf([2, 2, 2, 2])).toMatchObject({ outcome: "beyond", more: 0 });
    expect(caseOf([1, 2, 2, 2])).toMatchObject({ outcome: "cannot decide", more: 1 });
  });

  it("does not decide a mode with no read", () => {
    const c = caseOf([1, 1, 1, 1, 1]);
    expect(c.outcome).toBe("within");
    expect(c.modes?.upper).toEqual({ limit: 2.1, count: 0, share: 0, median: undefined });
    expect(processCaseLine(c)).toContain("and 0 reads above");
  });

  it("does not add the field to a case with one mode", () => {
    expect("modes" in caseOf([1, 1, 1, 1, 1], { limit: 1.1 })).toBe(false);
  });

  it("refuses bad modes", () => {
    const bad = (modes: Partial<typeof LIMITS.modes>, limit = 2.1) => () => caseOf([1], { limit, modes: { ...LIMITS.modes, ...modes } }, 1);
    expect(bad({ cut: 0 })).toThrow(/the cut of the case "c0"/u);
    expect(bad({ lower: Number.NaN })).toThrow(/the lower limit/u);
    expect(bad({ maxUpper: 1.5 })).toThrow(/maxUpper/u);
    expect(bad({}, 1.4)).toThrow(/above the cut 1\.5/u);
  });
});
