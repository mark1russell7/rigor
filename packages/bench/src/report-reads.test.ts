// The check of a bench report with no speed claim: the reads that the old copies gave, and the path of each fault.
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { uniformDouble } from "@mark1russell7/rigor-testkit/arbitrary";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type GateRecordCase, type PairedTime, ReportFaultsError, type ReportRow, gateLine, gateRecord, reportReads, timeVerdict } from "./index.ts";

/** The faults of rows that can have each form, as `path text`. */
function faultsOf(rows: unknown, path?: string): string[] {
  try {
    reportReads(rows as ReportRow[], path === undefined ? {} : { path });
  } catch (error) {
    if (error instanceof ReportFaultsError) return error.faults.map((f) => `${f.path} ${f.text}`);
    throw error;
  }
  return [];
}

const PAIRS: readonly ReportRow[] = [
  { name: "64-exact", outcome: "slower", medianRatio: 1.5, families: [{ family: "sum", outcome: "cannot decide", medianRatio: 1.1 }, { family: "product", outcome: "same", medianRatio: 1 }] },
  { name: "stage", outcome: "cannot decide", medianRatio: 0.9, families: [] },
];

describe("reportReads", () => {
  it("gives one read for each row and each family, and only cannot decide is a no-read", () => {
    const reads = reportReads(PAIRS);
    expect(reads).toEqual([
      { case: "64-exact", outcome: "within", value: 1.5, unit: "ratio" },
      { case: "64-exact sum", outcome: "cannot decide", value: 1.1, unit: "ratio" },
      { case: "64-exact product", outcome: "within", value: 1, unit: "ratio" },
      { case: "stage", outcome: "cannot decide", value: 0.9, unit: "ratio" },
    ]);
    expect(gateLine(reads, { title: "bench" })).toMatchObject({ outcome: "no read", noReads: { count: 2 } });
    expect(gateRecord({ gate: "bench", at: "2026-12-30T00:00:00Z", cases: reads })).toMatchObject({ outcome: "no read" });
  });

  it("takes the value and the two ends from the interval of a time verdict, and only cannot decide can have neither", () => {
    const r = random("report-reads");
    const rounds = (b: number): PairedTime[] => Array.from({ length: 80 }, (_, i) => ({ case: `c${i % 8}`, round: Math.floor(i / 8), first: (i + Math.floor(i / 8)) % 2 === 0 ? "a" : "b", a: 100 * (1 + 0.01 * r.next()), b: b * (1 + 0.01 * r.next()) }));
    const verdict = timeVerdict(rounds(300), rounds(100));
    expect(verdict.interval).toBeDefined();
    const { estimate, low, high } = verdict.interval as { estimate: number; low: number; high: number };
    expect(reportReads([{ name: "random", outcome: verdict.outcome, interval: verdict.interval }])).toEqual([{ case: "random", outcome: "within", value: estimate, low, high, unit: "ratio" }]);
    expect(reportReads([{ name: "random", outcome: "same", medianRatio: 2, interval: verdict.interval }])[0]).toMatchObject({ value: 2, low, high });
    expect(reportReads([{ name: "random", outcome: "cannot decide", interval: undefined }])).toEqual([{ case: "random", outcome: "cannot decide" }]);
    // A renamed field in a JSON file leaves a decided row with no ratio. It is a fault, not a read with no value.
    const missing = "medianRatio is not there, and there is no interval. Only the outcome cannot decide can have no ratio";
    expect(faultsOf([{ name: "a", outcome: "same", ratio: 1, families: [{ family: "sum", outcome: "faster" }] }])).toEqual([`rows[0].${missing}`, `rows[0].families[0].${missing}`]);
  });

  it("gives each fault with its path, all in one error", () => {
    const rows = [
      { name: "a", outcome: "same", medianRatio: null, families: [{ family: "f", outcome: "fast", medianRatio: 1 }, { family: "", outcome: "same", medianRatio: 1 }, 3] },
      { name: "b", outcome: "same", interval: { estimate: 1, low: 2, high: 1 }, families: null },
      "c",
      { outcome: "same", medianRatio: 0, interval: [1, 2] },
      { name: "d", outcome: undefined, medianRatio: Number.POSITIVE_INFINITY, interval: { estimate: 1, low: "1" } },
    ];
    expect(faultsOf(rows, "pairs")).toEqual([
      "pairs[0].medianRatio is not a finite number above 0: null",
      'pairs[0].families[0].outcome is not an outcome of a time verdict: "fast"',
      'pairs[0].families[1].family is not a name: ""',
      "pairs[0].families[2] is not a family: 3",
      "pairs[1].interval has its low end 2 above its high end 1",
      "pairs[1].families is not a list: null",
      'pairs[2] is not a row: "c"',
      "pairs[3].name is not a name: undefined",
      "pairs[3].medianRatio is not a finite number above 0: 0",
      "pairs[3].interval is not an interval: an object",
      "pairs[4].outcome is not an outcome of a time verdict: undefined",
      "pairs[4].medianRatio is not a finite number above 0: Infinity",
      'pairs[4].interval.low is not a finite number above 0: "1"',
      "pairs[4].interval.high is not a finite number above 0: undefined",
    ]);
    expect(() => reportReads([{ name: "a", outcome: "same", medianRatio: Number.NaN }])).toThrow("reportReads: the report is not correct.\nrows[0].medianRatio is not a finite number above 0: NaN.");
  });

  it("refuses a report with no rows and a read that is there two times", () => {
    expect(faultsOf([], "groups")).toEqual(["groups has no row, so the report decides nothing"]);
    expect(faultsOf([{ name: "a", outcome: "same", medianRatio: 1, families: [{ family: "b", outcome: "same", medianRatio: 1 }] }, { name: "a b", outcome: "same", medianRatio: 1 }])).toEqual(['rows[1].name gives the read "a b" a second time, after rows[0].families[0].family']);
  });

  it("gives the reads of the old copies for each correct report (fast-check)", async () => {
    // The copy of the benches, before this function.
    const old = (rows: readonly ReportRow[]): GateRecordCase[] => {
      const read = (name: string, outcome: ReportRow["outcome"], value: number): GateRecordCase => ({ case: name, outcome: outcome === "cannot decide" ? outcome : "within", value, unit: "ratio" });
      return rows.flatMap((p) => [read(p.name, p.outcome, p.medianRatio as number), ...(p.families ?? []).map((f) => read(`${p.name} ${f.family}`, f.outcome, f.medianRatio as number))]);
    };
    const facts = { outcome: fc.constantFrom("faster", "slower", "same", "cannot decide"), medianRatio: uniformDouble({ min: 0.01, max: 100 }) } as const;
    const label = fc.stringMatching(/^[a-z\d-]{1,8}$/);
    const family = fc.record({ family: label, ...facts });
    const rows = fc.uniqueArray(fc.record({ name: label, families: fc.uniqueArray(family, { selector: (f) => f.family, maxLength: 4 }), ...facts }), { selector: (p) => p.name, minLength: 1, maxLength: 5 });
    await fc.assert(
      fc.property(rows, (report) => {
        const reads = reportReads(report);
        expect(reads).toEqual(old(report));
        expect(gateRecord({ gate: "bench", at: "2026-12-30T00:00:00Z", cases: reads }).cases).toEqual(reads);
      }),
      { seed: seedOf("report-reads"), numRuns: 300 },
    );
  });
});
