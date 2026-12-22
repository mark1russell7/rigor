import { describe, expect, it } from "vitest";
import { SPEED_EVIDENCE_SCHEMA, type SpeedEvidence, evidenceGate, readSpeedEvidence, speedClaims } from "./evidence.ts";

const notes = `## 1.4.0

- The scan is **2 times as fast** on large
  documents. The API does not change.
- A new option \`rows\`.

\`\`\`ts
// faster
\`\`\`

The start takes less time.`;
const release = { package: "@scope/scan", version: "1.4.0", notes };
const record = (change: Partial<SpeedEvidence> = {}): SpeedEvidence => ({
  schema: SPEED_EVIDENCE_SCHEMA,
  package: "@scope/scan",
  version: "1.4.0",
  base: "1.3.2",
  claim: "2 times as fast",
  ratio: 0.5,
  value: 0.45,
  low: 0.42,
  high: 0.48,
  aaSpread: 0.02,
  jobs: 5,
  cpus: ["AMD EPYC 7763"],
  run: "https://example.com/run/1",
  ...change,
});
const start = record({ claim: "The start takes less time", ratio: 1, value: 0.9, low: 0.85, high: 0.95 });

describe("speedClaims", () => {
  it("gives each sentence with a speed word, and it does not read code", () => {
    expect(speedClaims(notes)).toEqual(["The scan is 2 times as fast on large documents.", "The start takes less time."]);
  });

  it("finds the usual words", () => {
    for (const text of ["It is 30% faster.", "A 3x speedup.", "This speeds up the parse.", "It has twice the speed.", "It takes 40% of the time."]) expect(speedClaims(text), text).toHaveLength(1);
    expect(speedClaims("A fix of the time zone. The speed gate has a new option.")).toEqual([]);
  });
});

describe("evidenceGate", () => {
  it("passes when each claim has evidence that supports it, and a text with no claim", () => {
    const gate = evidenceGate(release, [record(), start]);
    expect(gate.outcome).toBe("pass");
    expect(gate.cases.map((c) => c.evidence?.ratio)).toEqual([0.5, 1]);
    expect(evidenceGate({ ...release, notes: "A new option." }, []).outcome).toBe("pass");
  });

  it("blocks a claim that the measurement is against", () => {
    const gate = evidenceGate(release, [record({ value: 0.7, low: 0.6, high: 0.8 }), start]);
    expect(gate.outcome).toBe("block");
    expect(gate.cases[0]!.reason).toContain("0.7 (0.6 to 0.8), and the claim is 0.5 or less");
  });

  it("cannot decide with no evidence, few jobs, much noise or an interval that holds the claim", () => {
    const read = (list: readonly SpeedEvidence[], options = {}): string => evidenceGate(release, list, options).cases[0]!.outcome;
    expect(read([start])).toBe("cannot decide");
    expect(read([record({ jobs: 1 })])).toBe("cannot decide");
    expect(read([record({ jobs: 1 })], { minJobs: 1 })).toBe("within");
    expect(read([record({ aaSpread: 0.2 })], { noiseCap: 0.1 })).toBe("cannot decide");
    expect(read([record({ high: 0.6 })])).toBe("cannot decide");
  });

  it("does not take the evidence of a different version or package, and it lists a record that no claim uses", () => {
    expect(evidenceGate(release, [record({ version: "1.3.0" }), record({ package: "other" }), start]).outcome).toBe("no read");
    const gate = evidenceGate(release, [record(), start, record({ claim: "4 times as fast" })]);
    expect(gate.unused.map((e) => e.claim)).toEqual(["4 times as fast"]);
  });

  it("takes the worst record of one sentence", () => {
    const bad = record({ value: 0.7, low: 0.6, high: 0.8 });
    expect(evidenceGate(release, [record(), bad, start]).outcome).toBe("block");
  });

  it("refuses bad options", () => {
    expect(() => evidenceGate(release, [], { minJobs: 0 })).toThrow("minJobs");
    expect(() => evidenceGate(release, [], { noiseCap: 0 })).toThrow("noiseCap");
  });
});

describe("readSpeedEvidence", () => {
  it("reads a record, and it refuses each bad field", () => {
    expect(readSpeedEvidence(JSON.parse(JSON.stringify(record())))).toEqual(record());
    expect(() => readSpeedEvidence([])).toThrow("not an object");
    for (const [change, words] of [
      [{ schema: "x" }, "the schema"],
      [{ claim: " " }, "field claim"],
      [{ ratio: 0 }, "field ratio"],
      [{ aaSpread: -1 }, "field aaSpread"],
      [{ jobs: 1.5 }, "field jobs"],
      [{ cpus: [] }, "field cpus"],
      [{ low: 0.46 }, "out of its interval"],
    ] as const) expect(() => readSpeedEvidence({ ...record(), ...change })).toThrow(words);
  });
});
