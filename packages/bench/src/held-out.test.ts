import { describe, expect, it } from "vitest";
import { type HeldOutOptions, heldOutCheck, heldOutRowText } from "./held-out.ts";
import { type MixedRule, MIXED_RULES } from "./mixed-limit.ts";
import type { JobReads } from "./noise-cap.ts";
import { processEntries, processLimits } from "./process-limits.ts";
import { processVerdict } from "./process-verdict.ts";

/** This function gives a job of the CPU model `cpu` with 5 reads around the median `ratio`. */
const job = (cpu: string, n: number, ratio: number): JobReads => ({
  job: `${cpu}#${n}`,
  reads: [0, -0.002, 0.002, -0.001, 0.001].map((d, i) => ({ process: `p${i}`, case: "c0", ratio: ratio + d, aa: [0.99, 1.01] as const })),
});
const cpuOf = (j: JobReads): string => j.job.split("#")[0]!;

/** Three CPU models at 1.0, 1.1 and 1.2. The range within a model is 0.02 at most. */
const JOBS = [
  ...[1, 1.01, 1.02, 1, 1.01].map((r, n) => job("a", n, r)),
  ...[1.1, 1.11, 1.105].map((r, n) => job("b", n, r)),
  ...[1.2, 1.21].map((r, n) => job("c", n, r)),
];
const K = { k: 5, digits: 3 };
const limitOf = (mixed: MixedRule): number => {
  const fit = processLimits(JOBS, { ...K, group: cpuOf, mixed });
  if (fit.source !== "jobs") throw new Error("expected limits");
  return fit.limits.limit;
};
const check = (mixed: MixedRule, options: Partial<HeldOutOptions> = {}) =>
  heldOutCheck(
    JOBS,
    cpuOf,
    (rest) => {
      const fit = processLimits(rest, { ...K, group: cpuOf, mixed });
      return fit.source === "jobs" ? fit.limits : undefined;
    },
    { k: 5, ...options },
  );

describe("processLimits with groups", () => {
  it("adds the spread of the rule to the worst median of all jobs", () => {
    // The worst is 1.21. The group medians are 1.01, 1.105 and 1.205.
    expect(limitOf("range")).toBe(1.42);
    expect(limitOf("within")).toBe(1.23);
    expect(limitOf("between")).toBe(1.405);
    expect(limitOf("between-and-within")).toBe(1.425);
  });

  it("uses the between-and-within rule by default, and refuses a rule with no group or with two modes", () => {
    const fit = processLimits(JOBS, { ...K, group: cpuOf });
    expect(fit.source === "jobs" && fit.limits.limit).toBe(1.425);
    expect(() => processLimits(JOBS, { ...K, mixed: "within" })).toThrow(/needs the option group/u);
    expect(() => processLimits(JOBS, { ...K, group: cpuOf, modes: true })).toThrow(/reads one group/u);
    expect(() => processLimits(JOBS, { ...K, group: cpuOf, mixed: "other" as MixedRule })).toThrow(/is one of range, within/u);
  });
});

describe("processEntries", () => {
  it("gives a group with 5 jobs its own limits, and a group with 3 jobs the largest spread within one group", () => {
    const entries = processEntries(JOBS, { ...K, group: cpuOf });
    const own = processLimits(JOBS.slice(0, 5), K);
    expect(entries.groups.get("a")).toEqual(own);
    const b = entries.groups.get("b");
    // The worst of the 3 jobs is 1.11, and the largest range is 0.02 from the group a. Its own range is only 0.01.
    expect(b?.source === "jobs" && b.limits.limit).toBe(1.13);
    expect(entries.few).toEqual(["c"]);
    expect([...entries.groups.keys()]).toEqual(["a", "b"]);
    expect(entries.other).toEqual(processLimits(JOBS, { ...K, group: cpuOf }));
  });

  it("refuses a bad count of own jobs", () => {
    expect(() => processEntries(JOBS, { ...K, group: cpuOf, own: 1 })).toThrow(/own is a whole number from 2/u);
    expect(() => processEntries(JOBS, { ...K, group: cpuOf, own: 6 })).toThrow(/to the minimum \(5\)/u);
  });
});

describe("heldOutCheck", () => {
  it("shows the false fails of the within rule on a group that it did not see", () => {
    const within = check("within");
    expect(within.falseFails).toBe(2);
    expect(within.rows.map((r) => [r.group, r.falseFails.length, r.jobs])).toEqual([["a", 0, 5], ["b", 0, 3], ["c", 2, 2]]);
    expect(within.rows[2]?.caught).toBeLessThan(0);
    const both = check("between-and-within");
    expect(both.falseFails).toBe(0);
    expect(both.caught!.median).toBeGreaterThan(within.caught!.median);
  });

  it("agrees with processVerdict on each job, at the smallest change that it reports", () => {
    for (const mixed of MIXED_RULES) {
      const read = check(mixed);
      for (const row of read.rows) {
        const fit = processLimits(JOBS.filter((j) => cpuOf(j) !== row.group), { ...K, group: cpuOf, mixed });
        if (fit.source !== "jobs") throw new Error("expected limits");
        const own = JOBS.filter((j) => cpuOf(j) === row.group);
        const failed = (factor: number): string[] =>
          own.filter((j) => processVerdict(j.reads.map((r) => ({ ...r, ratio: r.ratio * factor })), { k: 5, limits: fit.limits }).cases[0]!.outcome === "beyond").map((j) => j.job);
        expect(failed(1)).toEqual(row.falseFails);
        expect(failed((1 + row.caught!) * 1.0001).length).toBeGreaterThanOrEqual(own.length / 2);
        expect(failed((1 + row.caught!) * 0.9999).length).toBeLessThanOrEqual(own.length / 2);
      }
    }
  });

  it("holds out one job of a known group with the option job, and counts the jobs with no limits", () => {
    const read = heldOutCheck(
      JOBS,
      cpuOf,
      (rest, group) => {
        const fit = processEntries(rest, { ...K, group: cpuOf }).groups.get(group);
        return fit?.source === "jobs" ? fit.limits : undefined;
      },
      { k: 5, hold: "job" },
    );
    // Without one job, the group a has 4 jobs, the group b has 2 and the group c has 1. Only a keeps 3 or more.
    expect(read).toMatchObject({ jobs: 5, falseFails: 0, none: 5 });
    expect(read.rows[1]).toMatchObject({ jobs: 0, none: ["b#0", "b#1", "b#2"], caught: undefined });
    expect(heldOutRowText(read.rows[1]!)).toBe("b: 0 false fails of 0 held-out jobs, 3 with no limits.");
    expect(heldOutRowText(read.rows[0]!)).toMatch(/^a: 0 false fails of 5 held-out jobs\. The smallest change caught is \d\.\d%\.$/u);
  });

  it("refuses one group, a bad k and limits with two modes", () => {
    expect(() => heldOutCheck(JOBS.slice(0, 5), cpuOf, () => undefined, { k: 5 })).toThrow(/2 groups or more/u);
    expect(() => heldOutCheck(JOBS, cpuOf, () => undefined, { k: 0 })).toThrow(/k is a whole number/u);
    expect(() => heldOutCheck(JOBS, cpuOf, () => ({ limit: 2, modes: { cut: 1, lower: 1, maxUpper: 1 } }), { k: 5 })).toThrow(/one mode/u);
  });
});
