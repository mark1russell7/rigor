import { random } from "@mark1russell7/rigor-generators";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GATE_RECORD_SCHEMA,
  type GateLineCliIo,
  type GateRecordCase,
  budgetRecordCases,
  budgetVerdict,
  gateCaseMargin,
  gateLineCli,
  gateRecord,
  gateRecordFile,
  gateRecordMargin,
  gateRecordOutcome,
  gateRows,
  gateRunPlace,
  limitRecordCases,
  readGateRecord,
  writeGateRecord,
} from "./index.ts";

const AT = "2026-12-12T10:00:00.000Z";

describe("gateRecordOutcome", () => {
  it("gives block before no read, no read for no cases, and pass for each case within", () => {
    expect(gateRecordOutcome([{ outcome: "cannot decide" }, { outcome: "slower" }])).toBe("block");
    expect(gateRecordOutcome([{ outcome: "within" }, { outcome: "no read" }])).toBe("no read");
    expect(gateRecordOutcome([])).toBe("no read");
    expect(gateRecordOutcome([{ outcome: "within" }, { outcome: "not slower" }, { outcome: "same" }])).toBe("pass");
  });
});

describe("the kind of a row", () => {
  const row = (name: string, outcome: string, kind?: "gate" | "catch"): GateRecordCase => ({ case: name, outcome, value: kind === "catch" ? 1.4 : 1, limit: 1.1, ...(kind === undefined ? {} : { kind }) });

  it("does not read a catch row as a gate row: its injected loss gives no block and no margin", () => {
    const record = gateRecord({ gate: "g", at: AT, cases: [row("read", "within", "gate"), row("read", "beyond", "catch")] });
    expect(record.outcome).toBe("pass");
    expect(gateRows(record).map((c) => c.kind)).toEqual(["gate"]);
    expect(gateRecordMargin(record)).toBeCloseTo(0.1 / 1.1, 12);
    expect(gateRecordOutcome([row("read", "beyond"), row("read", "beyond", "catch")])).toBe("block");
  });

  it("gives no read when a catch row does not see its loss, and when no row is a gate row", () => {
    expect(gateRecordOutcome([row("read", "within"), row("read", "within", "catch")])).toBe("no read");
    expect(gateRecordOutcome([row("read", "within"), row("read", "cannot decide", "catch")])).toBe("no read");
    expect(gateRecordOutcome([row("read", "beyond"), row("read", "within", "catch")])).toBe("block");
    expect(gateRecordOutcome([row("read", "beyond", "catch")])).toBe("no read");
  });

  it("reads a row with no kind as a gate row, and refuses another word", () => {
    const record = gateRecord({ gate: "g", at: AT, cases: [row("read", "within")] });
    expect(gateRows(record)).toEqual(record.cases);
    expect(() => readGateRecord({ ...record, cases: [{ ...row("read", "within"), kind: "flip" }] })).toThrow(/kind of the case 0 is not gate or catch/);
  });

  it("stays true for each mix of rows, over 500 seeded draws: the catch rows that block change no outcome", () => {
    const r = random("gate-record-kinds");
    for (let draw = 0; draw < 500; draw += 1) {
      const gates = Array.from({ length: r.int(1, 4) }, (_, i) => row(`case-${i}`, r.pick(["within", "beyond", "cannot decide", "slower", "same"]), r.pick(["gate", undefined])));
      const caught = Array.from({ length: r.int(0, 4) }, (_, i) => row(`case-${i}`, r.pick(["beyond", "slower"]), "catch"));
      expect(gateRecordOutcome([...caught, ...gates]), `seed ${r.seed}, draw ${draw}`).toBe(gateRecordOutcome(gates));
    }
  });
});

describe("gateRecord and readGateRecord", () => {
  it("gives a record with the schema and the outcome of its cases", () => {
    const record = gateRecord({ gate: "store", enforced: true, at: new Date(AT), repo: "o/r", commit: "abc", cases: [{ case: "read", outcome: "within", value: 1, high: 1.05, limit: 1.1 }] });
    expect(record).toEqual({ schema: GATE_RECORD_SCHEMA, gate: "store", outcome: "pass", enforced: true, at: AT, repo: "o/r", commit: "abc", cases: [{ case: "read", outcome: "within", value: 1, high: 1.05, limit: 1.1 }] });
    expect(gateRecord({ gate: "store", at: AT, cases: [] }).enforced).toBe(false);
  });

  it("refuses a field that the schema does not know, a bad number, a bad time and a wrong outcome", () => {
    const good = gateRecord({ gate: "g", at: AT, cases: [{ case: "c", outcome: "beyond", value: 2, limit: 1 }] });
    expect(readGateRecord(JSON.parse(JSON.stringify(good)))).toEqual(good);
    expect(() => readGateRecord({ ...good, extra: 1 })).toThrow(/extra is not known/);
    expect(() => readGateRecord({ ...good, schema: "gate-run/2" })).toThrow(/schema/);
    expect(() => readGateRecord({ ...good, at: "yesterday" })).toThrow(/not a time/);
    expect(() => readGateRecord({ ...good, outcome: "pass" })).toThrow(/the cases give block/);
    expect(() => readGateRecord({ ...good, cases: [{ case: "c", outcome: "beyond", value: Number.NaN }] })).toThrow(/finite number/);
    expect(() => readGateRecord({ ...good, cases: [{ case: "c", outcome: "beyond", spread: 1 }] })).toThrow(/spread of the case 0 is not known/);
    expect(() => readGateRecord({ ...good, gate: "" })).toThrow(/gate is not a text/);
    expect(() => readGateRecord([])).toThrow(/not an object/);
    expect(() => readGateRecord({ ...good, cases: "c" })).toThrow(/not a list/);
    expect(() => readGateRecord({ ...good, enforced: "yes" })).toThrow(/boolean/);
  });

  it("keeps each record that it makes through a JSON round trip, over 500 seeded draws", () => {
    const r = random("gate-record-round-trip");
    const words = ["within", "beyond", "cannot decide", "slower", "not slower", "no read", "same"];
    for (let draw = 0; draw < 500; draw += 1) {
      const cases: GateRecordCase[] = Array.from({ length: r.int(0, 5) }, (_, i) => {
        const c: { -readonly [K in keyof GateRecordCase]: GateRecordCase[K] } = { case: `case-${i}`, outcome: r.pick(words) };
        if (r.chance(0.7)) c.value = r.range(-5, 5);
        if (r.chance(0.5)) c.high = r.range(-5, 5);
        if (r.chance(0.7)) c.limit = r.range(-5, 5);
        if (r.chance(0.3)) c.unit = "ms";
        return c;
      });
      const record = gateRecord({ gate: `gate ${draw}/x`, at: AT, cases });
      expect(readGateRecord(JSON.parse(JSON.stringify(record))), `seed ${r.seed}, draw ${draw}`).toEqual(record);
      const margins = cases.map(gateCaseMargin).filter((m): m is number => m !== undefined);
      expect(gateRecordMargin(record), `seed ${r.seed}, draw ${draw}`).toBe(margins.length === 0 ? undefined : Math.min(...margins));
    }
  });
});

describe("margins", () => {
  it("gives the margin to the limit as a share of the limit, from the high end or else the value", () => {
    expect(gateCaseMargin({ case: "c", outcome: "within", value: 0.9, high: 1, limit: 1.25 })).toBeCloseTo(0.2, 12);
    expect(gateCaseMargin({ case: "c", outcome: "beyond", value: 150, limit: 100 })).toBeCloseTo(-0.5, 12);
    expect(gateCaseMargin({ case: "c", outcome: "within", value: 1 })).toBeUndefined();
    expect(gateCaseMargin({ case: "c", outcome: "within", limit: 1 })).toBeUndefined();
    expect(gateCaseMargin({ case: "c", outcome: "within", value: 0, limit: 0 })).toBeUndefined();
    expect(gateRecordMargin({ cases: [] })).toBeUndefined();
  });
});

describe("the cases of a verdict", () => {
  it("gives the median, the interval and the limit of each case of a budget verdict", () => {
    const rounds = (name: string, values: readonly number[]) => values.map((value, round) => ({ case: name, round, value }));
    const v = budgetVerdict(rounds("pond", [100, 110, 120, 105, 115, 108]), rounds("pond", [101, 111, 119, 104, 116, 109]), { limit: 450, maxDifference: 200 });
    const [c] = budgetRecordCases(v, "ms");
    expect(c).toEqual({ case: "pond", outcome: "within", value: v.cases[0]?.median, low: v.cases[0]?.low, high: v.cases[0]?.high, limit: 450, unit: "ms" });
    expect(budgetRecordCases(v)[0]?.unit).toBeUndefined();
  });

  it("gives the ratio, the floor and the bound of each case of a limit verdict", () => {
    const cases = limitRecordCases({ limit: 1.1, cases: [{ case: "c", ratio: 1, rounds: 6, low: 0.95, high: 1.04, coverage: 0.97, bound: 1.06, floor: 0.92, noise: 0.01, outcome: "within" }] });
    expect(cases).toEqual([{ case: "c", outcome: "within", value: 1, low: 0.92, high: 1.06, limit: 1.1, unit: "ratio" }]);
  });
});

describe("gateRunPlace", () => {
  it("gives the repository, the commit and the address of a GitHub Actions run", () => {
    expect(gateRunPlace({ GITHUB_REPOSITORY: "o/r", GITHUB_SHA: "abc", GITHUB_RUN_ID: "7" })).toEqual({ repo: "o/r", commit: "abc", run: "https://github.com/o/r/actions/runs/7" });
    expect(gateRunPlace({})).toEqual({});
  });
});

describe("writeGateRecord and the record folder of rigor-gate-line", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "gate-record-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes the record as a file of its gate, and writes nothing with no folder", () => {
    const record = gateRecord({ gate: "store/read gate", at: AT, cases: [{ case: "c", outcome: "within" }] });
    expect(gateRecordFile("store/read gate")).toBe("store-read-gate.json");
    const path = writeGateRecord(record, join(dir, "records"));
    expect(path).toBe(join(dir, "records", "store-read-gate.json"));
    expect(readGateRecord(JSON.parse(readFileSync(path ?? "", "utf8")))).toEqual(record);
    expect(writeGateRecord(record, undefined)).toBeUndefined();
    expect(writeGateRecord(record, "")).toBeUndefined();
  });

  const io = (doc: unknown, env: Record<string, string | undefined>): GateLineCliIo & { err: string[] } => {
    const err: string[] = [];
    return { err, readFile: () => JSON.stringify(doc), readStdin: () => "", stdout: () => undefined, stderr: (t) => err.push(t), env, now: () => new Date(AT) };
  };

  it("writes the record of each read with a folder, also a read that passes", async () => {
    const doc = { gate: "store", reads: [{ case: "read", outcome: "within", value: 1, high: 1.02, limit: 1.1, unit: "ratio" }], options: { title: "store gate", enforced: true } };
    const verdict = join(dir, "verdict.txt");
    const code = await gateLineCli(["--from", "doc.json", "--record-dir", dir, "--verdict", verdict], io(doc, { GITHUB_REPOSITORY: "o/r", GITHUB_SHA: "abc", GITHUB_RUN_ID: "9" }));
    expect(code).toBe(0);
    const record = readGateRecord(JSON.parse(readFileSync(join(dir, "store.json"), "utf8")));
    expect(record).toEqual({
      schema: GATE_RECORD_SCHEMA,
      gate: "store",
      title: "store gate",
      outcome: "pass",
      enforced: true,
      at: AT,
      repo: "o/r",
      commit: "abc",
      run: "https://github.com/o/r/actions/runs/9",
      cases: doc.reads,
    });
  });

  it("keeps a catch read out of the line and the verdict, writes its kind to the record, and refuses another kind", async () => {
    const reads = [{ case: "read", outcome: "within", kind: "gate" }, { case: "read", outcome: "beyond", kind: "catch" }];
    const verdict = join(dir, "verdict.txt");
    const start = (rows: unknown): Promise<number> => gateLineCli(["--from", "doc.json", "--record-dir", dir, "--verdict", verdict], io({ gate: "store", reads: rows, options: { title: "store gate", enforced: true } }, {}));
    expect(await start(reads)).toBe(0);
    expect(readGateRecord(JSON.parse(readFileSync(join(dir, "store.json"), "utf8")))).toMatchObject({ outcome: "pass", cases: reads });
    expect(await start([{ ...reads[0] }, { ...reads[1], outcome: "within" }])).toBe(0);
    expect(await start([reads[1]])).toBe(0);
    expect(readFileSync(verdict, "utf8").trim().split("\n")).toEqual(["pass", "no-read", "no-read"]);
    expect(await start([{ ...reads[1], kind: "flip" }])).toBe(2);
  });

  it("takes the folder from GATE_RECORD_DIR and the id from the title, and refuses a bad number", async () => {
    const doc = { reads: [{ case: "read", outcome: "beyond" }], options: { title: "slow gate" } };
    expect(await gateLineCli(["--from", "doc.json"], io(doc, { GATE_RECORD_DIR: dir }))).toBe(0);
    expect(readGateRecord(JSON.parse(readFileSync(join(dir, "slow-gate.json"), "utf8"))).outcome).toBe("block");
    const bad = io({ ...doc, reads: [{ case: "read", outcome: "beyond", limit: "1" }] }, {});
    expect(await gateLineCli(["--from", "doc.json"], bad)).toBe(2);
    expect(bad.err.join("")).toMatch(/limit is not a finite number/);
    const badGate = io({ ...doc, gate: 3 }, {});
    expect(await gateLineCli(["--from", "doc.json"], badGate)).toBe(2);
    expect(badGate.err.join("")).toMatch(/"gate" is not a text/);
    const badUnit = io({ ...doc, reads: [{ case: "read", outcome: "beyond", unit: "" }] }, {});
    expect(await gateLineCli(["--from", "doc.json"], badUnit)).toBe(2);
  });
});
