import { seedOf } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  holdOutcomePins,
  MEASURED_MARK,
  measuredHolds,
  OutcomePinError,
  pinHolds,
  pinProblems,
  pinSetProblems,
  pinsFromRuns,
  pinsOf,
  type OutcomePin,
  type OutcomePins,
  type PinReader,
  type PinSkip,
  type RunReports,
} from "./outcome-pins.ts";

/** The settings of each property: a fixed seed from the name of the property, so a fail comes again on each run. */
const settings = (name: string) => ({ seed: seedOf(`outcome-pins ${name}`), numRuns: 200 });

/** A result of the suite of this test. Its names are different from the names of the entry. */
interface Row {
  readonly cell: string;
  readonly got: string;
  readonly ok: boolean;
}
const reader: PinReader<Row> = { failed: (row) => !row.ok, line: (row) => row.cell, observation: (row) => row.got };
const fail = (cell: string, got: string): Row => ({ cell, got, ok: false });

const ARMS: PinSkip = { prefix: "arm-", reason: "The test of the arm checks its fails." };
const sample = {
  sources: [{ run: 1, date: "2026-12-12" }],
  skip: [ARMS],
  pins: [
    { report: "r", line: "a | one", rule: "exact", outcomes: ["no cookie"] },
    { report: "r", line: "a | two", rule: "measured", outcomes: ["the worker ended {ms} ms after the report"], reason: "a measured time" },
    { report: "r", line: "a | three", rule: "one-of", outcomes: ["1 call", "2 calls"], reason: "a race of two polls" },
  ],
} as const satisfies OutcomePins;
const agreed = [fail("a | one", "no cookie"), fail("a | two", "the worker ended 87 ms after the report"), fail("a | three", "2 calls")];

describe("pinProblems", () => {
  it("gives no problem when each fail agrees with its pin", () => {
    expect(pinProblems("r", agreed, sample, reader)).toEqual([]);
  });

  it("gives changed when the outcome of a known fail changes and the result stays a fail", () => {
    const results = [fail("a | one", "cookie lb_route=node-a"), ...agreed.slice(1)];
    expect(pinProblems("r", results, sample, reader)).toEqual([{ kind: "changed", report: "r", line: "a | one", pin: sample.pins[0], observed: "cookie lb_route=node-a" }]);
  });

  it("gives unpinned for a fail with no pin, and gone for a pin with no fail", () => {
    const problems = pinProblems("r", [...agreed.slice(0, 2), fail("a | four", "x"), { cell: "a | three", got: "1 call", ok: true }], sample, reader);
    expect(problems).toEqual([
      { kind: "unpinned", report: "r", line: "a | four", observed: "x" },
      { kind: "gone", report: "r", line: "a | three", pin: sample.pins[2] },
    ]);
  });

  it("reads only the fails, and only the pins of the report", () => {
    expect(pinProblems("r", [...agreed, { cell: "b", got: "x", ok: true }], sample, reader)).toEqual([]);
    expect(pinProblems("other", [], sample, reader)).toEqual([]);
  });

  it("takes the reports with the prefix of a skip rule out of the gate", () => {
    expect(pinProblems("arm-base", [fail("a", "x")], sample, reader)).toEqual([]);
    expect(pinProblems("arms", [fail("a", "x")], sample, reader).map((one) => one.kind)).toEqual(["unpinned"]);
  });
});

describe("holdOutcomePins", () => {
  it("throws an error that holds the report and each problem as a record", () => {
    expect(() => holdOutcomePins("r", agreed, sample, reader)).not.toThrow();
    let caught: unknown;
    try {
      holdOutcomePins("r", [fail("a | one", "timeout after 5000 ms"), fail("b", "x")], sample, reader);
    } catch (error) {
      caught = error;
    }
    if (!(caught instanceof OutcomePinError)) throw new Error("The gate did not throw an OutcomePinError.");
    expect(caught.name).toBe("OutcomePinError");
    expect(caught.report).toBe("r");
    expect(caught.problems.map((one) => one.kind)).toEqual(["changed", "unpinned", "gone", "gone"]);
    expect(caught.message.split("\n")).toEqual([
      'The report "r" breaks its outcome pins. The count of the problems is 4:',
      'changed: a | one: pin exact ["no cookie"], outcome "timeout after 5000 ms"',
      'unpinned: b: no pin, outcome "x"',
      'gone: a | two: pin measured ["the worker ended {ms} ms after the report"], no fail',
      'gone: a | three: pin one-of ["1 call","2 calls"], no fail',
    ]);
  });
});

describe("the rules of a pin", () => {
  it("measured: accepts a whole number at each mark, and no other text", () => {
    const template = "failed at {ms} ms, ended {ms} ms after";
    expect(measuredHolds(template, "failed at 3012 ms, ended 7 ms after")).toBe(true);
    for (const text of ["failed at ms, ended 7 ms after", "failed at -3 ms, ended 7 ms after", "stopped at 3 ms, ended 7 ms after", "failed at 3 ms, ended 7 ms after.", "failed at 3 ms, ended 7 ms", "failed at 3 ms, ended 7.5 ms after"]) {
      expect(measuredHolds(template, text)).toBe(false);
    }
  });

  it("one-of and exact: accept only the listed texts", () => {
    expect(["1 call", "2 calls", "3 calls"].map((text) => pinHolds(sample.pins[2], text))).toEqual([true, true, false]);
    expect(pinHolds(sample.pins[0], "no cookie ")).toBe(false);
  });

  it("a record has one of the fields outcome, oneOf and measured, and only one", () => {
    const file = (record: object) => ({ sources: [], skip: [], reports: { r: [{ line: "a", ...record }] } });
    expect(pinsOf(file({ outcome: "" })).pins).toEqual([{ report: "r", line: "a", rule: "exact", outcomes: [""] }]);
    expect(() => pinsOf(file({}))).toThrow(/has 0 of the fields/);
    expect(() => pinsOf(file({ outcome: "x", measured: "{ms} ms" }))).toThrow(/has 2 of the fields/);
  });

  it("pinSetProblems names each fault of the pins", () => {
    const pins: OutcomePin[] = [
      { report: "r", line: "a", rule: "exact", outcomes: ["x"] },
      { report: "r", line: "a", rule: "exact", outcomes: ["y"] },
      { report: "s", line: "a", rule: "exact", outcomes: ["y"] },
      { report: "r", line: "b", rule: "one-of", outcomes: ["x", "x"], reason: "r" },
      { report: "r", line: "c", rule: "measured", outcomes: ["7 ms"], reason: "r" },
      { report: "r", line: "d", rule: "measured", outcomes: ["{ms} ms"] },
      { report: "r", line: "e", rule: "measured", outcomes: ["{ms}0 ms"], reason: "r" },
      { report: "r", line: "f", rule: "measured", outcomes: ["at {ms}{ms}"], reason: "r" },
      { report: "r", line: "g", rule: "measured", outcomes: ["{ms} or {ms}"], reason: "r" },
      { report: "arm-x", line: "e", rule: "exact", outcomes: ["x"] },
    ];
    expect(pinSetProblems({ sources: [], skip: [ARMS], pins })).toEqual([
      "r: a: the line has 2 pins.",
      "r: b: the rule one-of needs 2 different texts or more.",
      "r: c: the rule measured needs the mark {ms}.",
      "r: d: the rule measured needs a reason.",
      "r: e: a digit or a mark comes immediately after a mark {ms}, so no outcome agrees.",
      "r: f: a digit or a mark comes immediately after a mark {ms}, so no outcome agrees.",
      "arm-x: e: a skip rule takes the report out of the gate.",
    ]);
    expect(pinSetProblems(sample)).toEqual([]);
  });
});

const runOf = (run: number, reports: Record<string, readonly Row[]>): RunReports<Row> => ({ source: { run, date: "2026-12-12" }, reports: new Map(Object.entries(reports)) });

describe("pinsFromRuns", () => {
  it("gives exact, measured and one-of pins, in the order of the cells of the first run", () => {
    const first = runOf(1, { r: [fail("b", "same"), fail("a", "ended 12 ms, at 1500 ms"), fail("c", "1 call")], "arm-x": [fail("z", "x")] });
    const second = runOf(2, { r: [fail("b", "same"), fail("a", "ended 7 ms, at 1500 ms"), fail("c", "2 calls"), { cell: "d", got: "x", ok: true }] });
    expect(pinsFromRuns({ runs: [first, second], reader, skip: [ARMS] })).toEqual({
      sources: [first.source, second.source],
      skip: [ARMS],
      reports: {
        r: [
          { line: "b", outcome: "same" },
          { line: "a", measured: "ended {ms} ms, at 1500 ms", reason: "The outcome holds a measured time. 2 runs gave 2 different times." },
          { line: "c", oneOf: ["1 call", "2 calls"], reason: "2 runs gave 2 outcomes: 1 for the text 1, 1 for the text 2." },
        ],
      },
    });
  });

  it("keeps the rule and the reason of an earlier pin that agrees, and replaces a pin that does not", () => {
    const file = pinsFromRuns({ runs: [runOf(2, { r: [fail("a | one", "a cookie"), fail("a | two", "the worker ended 5 ms after the report"), fail("a | three", "3 calls")] })], reader, before: sample });
    expect(file.skip).toEqual([ARMS]);
    expect(file.sources.map((one) => one.run)).toEqual([2]);
    expect(file.reports["r"]).toEqual([
      { line: "a | one", outcome: "a cookie" },
      { line: "a | two", measured: "the worker ended {ms} ms after the report", reason: "a measured time" },
      { line: "a | three", outcome: "3 calls" },
    ]);
  });

  it("keeps the pins and the sources of a report that no run has, and drops the pins of a report with no fail", () => {
    const file = pinsFromRuns({ runs: [runOf(2, { q: [fail("b", "x")] })], reader, before: sample });
    expect(file.sources.map((one) => one.run)).toEqual([1, 2]);
    expect(Object.keys(file.reports)).toEqual(["q", "r"]);
    expect(pinsOf(file).pins.filter((pin) => pin.report === "r")).toEqual(sample.pins);
    expect(pinsFromRuns({ runs: [runOf(2, { r: [] })], reader, before: sample }).reports).toEqual({});
  });

  it("refuses two different outcomes on one line of one run", () => {
    expect(pinsFromRuns({ runs: [runOf(1, { r: [fail("a", "x"), fail("a", "x")] })], reader }).reports).toEqual({ r: [{ line: "a", outcome: "x" }] });
    expect(() => pinsFromRuns({ runs: [runOf(1, { r: [fail("a", "x"), fail("a", "y")] })], reader })).toThrow(/^The report "r" of the run 1 has 2 outcomes on the line "a"/);
  });
});

describe("the properties of the pins", () => {
  const outcome = fc.oneof(
    fc.constantFrom("value []", "timeout after 5000 ms", "error 2: no", "", "{ms} ms"),
    fc.nat({ max: 99_999 }).map((ms) => `the worker ended ${String(ms)} ms after the report`),
  );
  const drawnRuns = fc
    .array(fc.array(fc.tuple(fc.constantFrom("r", "s", "__proto__"), fc.uniqueArray(fc.constantFrom("a", "b | 1", "c | x", "constructor"), { maxLength: 4 }), fc.array(outcome, { minLength: 4, maxLength: 4 })), { maxLength: 3 }), { minLength: 1, maxLength: 5 })
    .map((runs) =>
      runs.map((reports, index): RunReports<Row> => ({
        source: { run: index + 1, date: "2026-12-12" },
        reports: new Map(reports.map(([name, lines, outcomes]) => [name, lines.map((line, at) => fail(line, outcomes[at] ?? ""))])),
      })),
    );

  it("the pins accept each run that gave them, also after a write and a read of the file", async () => {
    await fc.assert(
      fc.property(drawnRuns, (runs) => {
        const file = pinsFromRuns({ runs, reader });
        const pins = pinsOf(JSON.parse(JSON.stringify(file)) as typeof file);
        expect(pinSetProblems(pins)).toEqual([]);
        for (const run of runs) for (const [name, results] of run.reports) expect(pinProblems(name, results, pins, reader).filter((one) => one.kind !== "gone")).toEqual([]);
      }),
      settings("a build accepts its runs"),
    );
  });

  it("a second build from the same runs gives the same reports", async () => {
    await fc.assert(
      fc.property(drawnRuns, (runs) => {
        const file = pinsFromRuns({ runs, reader });
        expect(pinsFromRuns({ runs, reader, before: pinsOf(file) })).toEqual(file);
      }),
      settings("a build is stable"),
    );
  });

  it("measured: a template with whole numbers at its marks agrees, and another text at a mark does not", async () => {
    const part = fc.string({ unit: fc.constantFrom("a", " ", "(", ")", ",", "x"), maxLength: 6 }).map((text) => `${text} ms`);
    const cases = fc.tuple(fc.array(part, { minLength: 2, maxLength: 4 }), fc.array(fc.nat(), { minLength: 4, maxLength: 4 }), fc.constantFrom("", "x", "-1", "1.5"));
    await fc.assert(
      fc.property(cases, ([parts, numbers, wrong]) => {
        const fill = (first: string): string => parts.map((one, at) => (at === 0 ? one : `${at === 1 ? first : String(numbers[at] ?? 0)}${one}`)).join("");
        expect(measuredHolds(parts.join(MEASURED_MARK), fill(String(numbers[0] ?? 0)))).toBe(true);
        expect(measuredHolds(parts.join(MEASURED_MARK), fill(wrong))).toBe(false);
      }),
      settings("measured holds"),
    );
  });
});
