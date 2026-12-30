// The reader of the options of a bench program: the forms that the old small readers took, each fault, and round trips over generated values.
import { isErr } from "@mark1russell7/optional";
import { seedOf } from "@mark1russell7/rigor-generators";
import { uniformDouble } from "@mark1russell7/rigor-testkit/arbitrary";
import * as fc from "fast-check";
import { describe, expect, expectTypeOf, it } from "vitest";
import { type BenchOption, BenchOptionsError, benchOptions } from "./index.ts";

const BENCH = {
  command: "node src/bench.ts",
  options: {
    out: { type: "text", required: true, placeholder: "folder", text: "The folder of the results." },
    rounds: { type: "integer", default: 31, min: 1, text: "The rounds of each case." },
    ms: { type: "number", default: 10, min: 0, max: 1000, text: "The time of one batch in milliseconds." },
    cases: { type: "texts", text: "The names of the cases." },
    precisions: { type: "integers", default: [64, 128], min: 1, text: "The precisions in bits." },
    runner: { type: "text", choices: ["vitest", "jest"], default: "vitest", text: "The test runner." },
    check: { type: "flag", text: "Only the check, with no run." },
  },
} as const;

/** The options of a command that has no fault. */
function valuesOf(...argv: string[]) {
  const read = benchOptions(argv, BENCH);
  if (isErr(read)) throw read.error;
  return read.value.values;
}

/** The faults of a command, as `[at, text]`. */
function faultsOf(...argv: string[]): (readonly [string, string])[] {
  const read = benchOptions(argv, BENCH);
  return isErr(read) ? read.error.faults.map((f) => [f.at, f.text] as const) : [];
}

const one = (option: BenchOption, ...argv: string[]) => benchOptions(argv, { command: "bench", options: { x: option } });
const seed = (name: string) => ({ seed: seedOf(`bench-options ${name}`), numRuns: 300 });

describe("benchOptions", () => {
  it("gives the default of each option that the command does not name", () => {
    expect(valuesOf("--out", "results")).toEqual({ out: "results", rounds: 31, ms: 10, cases: undefined, precisions: [64, 128], runner: "vitest", check: false });
  });

  it("reads a value after the name and a value after an equals sign", () => {
    const next = valuesOf("--out", "a=b", "--rounds", "7", "--ms", "2.5", "--cases", "p, q", "--precisions", "64,256", "--runner", "jest", "--check");
    expect(next).toEqual({ out: "a=b", rounds: 7, ms: 2.5, cases: ["p", "q"], precisions: [64, 256], runner: "jest", check: true });
    expect(valuesOf("--out=a=b", "--rounds=7", "--ms=2.5", "--cases=p, q", "--precisions=64,256", "--runner=jest", "--check")).toEqual(next);
    expect(valuesOf("--out=--odd").out).toBe("--odd");
  });

  it("gives the type of each value, with undefined only for an option with no default", () => {
    const values = valuesOf("--out", "results");
    expectTypeOf(values.out).toEqualTypeOf<string>();
    expectTypeOf(values.rounds).toEqualTypeOf<number>();
    expectTypeOf(values.cases).toEqualTypeOf<readonly string[] | undefined>();
    expectTypeOf(values.precisions).toEqualTypeOf<readonly number[]>();
    expectTypeOf(values.runner).toEqualTypeOf<"vitest" | "jest">();
    expectTypeOf(values.check).toEqualTypeOf<boolean>();
  });

  it("refuses a name that the program does not have, and does not take its value as a second fault", () => {
    expect(faultsOf("--out", "results", "--round", "7")).toEqual([["--round", "--round is not an option of this program."]]);
    expect(faultsOf("--out", "results", "--round=7", "-o", "--constructor")).toEqual([
      ["--round", "--round is not an option of this program."],
      ["-o", "-o is not an option of this program."],
      ["--constructor", "--constructor is not an option of this program."],
    ]);
  });

  it("refuses a value that does not fit its type", () => {
    expect(faultsOf("--out", "results", "--rounds", "many")).toEqual([["--rounds", '--rounds is an integer of 1 or more, not "many".']]);
    for (const text of ["0", "-1", "7.5", "7e0", "0x7", "7 rounds", "9007199254740993", "Infinity"]) expect(faultsOf("--out", "r", `--rounds=${text}`), text).toHaveLength(1);
    for (const text of ["-1", "1001", "NaN", "Infinity", "1e999", "0x1", "1,5", "."]) expect(faultsOf("--out", "r", `--ms=${text}`), text).toEqual([["--ms", `--ms is a number from 0 to 1000, not "${text}".`]]);
    expect(faultsOf("--out", "r", "--precisions", "64,,128")).toEqual([["--precisions", '--precisions is a list with commas of integers of 1 or more, and its item 2 is "".']]);
    expect(faultsOf("--out", "r", "--precisions", "64,128,x")).toEqual([["--precisions", '--precisions is a list with commas of integers of 1 or more, and its item 3 is "x".']]);
    expect(faultsOf("--out", "r", "--runner", "mocha")).toEqual([["--runner", '--runner is one of vitest, jest, not "mocha".']]);
    expect(faultsOf("--out", "r", "--check=yes")).toEqual([["--check", "--check takes no value."]]);
  });

  it("refuses an option with no value, two times or missing", () => {
    expect(faultsOf("--out", "--rounds", "7")).toEqual([["--out", "--out has no value. For a value that starts with two dashes, write --out=<value>."]]);
    expect(faultsOf("--out")).toEqual([["--out", "--out has no value. For a value that starts with two dashes, write --out=<value>."]]);
    expect(faultsOf("--out", "a", "--out=b")).toEqual([["--out", "--out is there 2 times. Give it one time."]]);
    expect(faultsOf("--rounds", "7")).toEqual([["--out", "--out is missing."]]);
  });

  it("refuses an empty value, and reads it as no option only with emptyIsDefault", () => {
    expect(faultsOf("--out", "", "--rounds", "")).toEqual([
      ["--out", "--out has an empty value."],
      ["--rounds", "--rounds has an empty value."],
    ]);
    const from = { type: "text", text: "The first day.", emptyIsDefault: true } as const;
    expect(one(from, "--x", "")).toEqual({ tag: "ok", value: { values: { x: undefined }, words: [] } });
    expect(one({ ...from, default: "today" }, "--x=")).toMatchObject({ value: { values: { x: "today" } } });
    expect(one({ ...from, required: true }, "--x", " ")).toMatchObject({ error: { faults: [{ at: "--x", text: "--x is missing." }] } });
  });

  it("gives the words with no option in their order, and refuses them when the program has none", () => {
    const words = { name: "folder", text: "The folders of the records.", min: 1, max: 2 };
    const read = (...argv: string[]) => benchOptions(argv, { command: "bench", options: { out: BENCH.options.out, check: BENCH.options.check }, words });
    expect(read("a", "--out", "o", "--check", "b")).toMatchObject({ value: { words: ["a", "b"], values: { out: "o", check: true } } });
    expect(read("--out", "o")).toMatchObject({ error: { faults: [{ at: "<folder>", text: "Give 1 or more of <folder>, not 0." }] } });
    expect(read("a", "b", "c", "--out", "o")).toMatchObject({ error: { faults: [{ at: "<folder>", text: "Give 2 or less of <folder>, not 3." }] } });
    const two = { ...words, min: 2 };
    expect(benchOptions(["a"], { command: "bench", options: {}, words: two })).toMatchObject({ error: { faults: [{ text: "Give 2 of <folder>, not 1." }] } });
    expect(faultsOf("results", "--out", "o")).toEqual([["results", 'The word "results" belongs to no option.']]);
  });

  it("gives all faults in one error, with the usage text of the program", () => {
    const read = benchOptions(["--rounds", "x", "--case", "a"], BENCH);
    if (!isErr(read)) throw new Error("The command has three faults.");
    expect(read.error).toBeInstanceOf(BenchOptionsError);
    expect(read.error.message).toBe(
      [
        "--case is not an option of this program.",
        "--out is missing.",
        '--rounds is an integer of 1 or more, not "x".',
        "",
        "Usage: node src/bench.ts --out <folder> [--rounds <integer>] [--ms <number>] [--cases <texts>] [--precisions <integers>] [--runner <text>] [--check]",
        "  --out <folder>           The folder of the results.",
        "  --rounds <integer>       The rounds of each case. It is an integer of 1 or more. The default is 31.",
        "  --ms <number>            The time of one batch in milliseconds. It is a number from 0 to 1000. The default is 10.",
        "  --cases <texts>          The names of the cases. It is a list of texts with commas.",
        "  --precisions <integers>  The precisions in bits. It is a list with commas of integers of 1 or more. The default is 64,128.",
        "  --runner <text>          The test runner. It is one of vitest, jest. The default is vitest.",
        "  --check                  Only the check, with no run.",
      ].join("\n"),
    );
    expect(read.error.message.endsWith(read.error.usage)).toBe(true);
  });

  it("names the words in the usage text, with the largest value of an option", () => {
    const usage = (min: number, max?: number) => {
      const read = benchOptions(["--y"], { command: "bench", options: { x: { type: "integer", max: 5, text: "The job." } }, words: { name: "file", text: "The records.", min, ...(max === undefined ? {} : { max }) } });
      return isErr(read) ? read.error.usage : "";
    };
    expect(usage(1)).toBe("Usage: bench [--x <integer>] <file>...\n  --x <integer>  The job. It is an integer of 5 or less.\n  <file>...      The records.");
    expect(usage(0, 1).split("\n")[0]).toBe("Usage: bench [--x <integer>] [<file>]");
  });

  it("throws for a program that contradicts itself, also when the command does not name the option", () => {
    expect(() => one({ type: "integer", min: 1, default: 0, text: "" })).toThrow('benchOptions: the option "x" is an integer of 1 or more, and its default 0 is not.');
    expect(() => one({ type: "integers", default: [1, 1.5], text: "" })).toThrow(RangeError);
    expect(() => one({ type: "texts", choices: ["a"], default: ["b"], text: "" })).toThrow(RangeError);
    expect(() => one({ type: "text", required: true, default: "a", text: "" })).toThrow("is required, so it cannot have a default");
    expect(() => benchOptions([], { command: "bench", options: { "--x": { type: "flag", text: "" } } })).toThrow("letters, digits and dashes");
  });

  it("reads each number back from its text, in both forms (fast-check)", async () => {
    await fc.assert(
      fc.property(fc.maxSafeInteger(), uniformDouble({ min: -1e6, max: 1e6 }), fc.boolean(), (integer, number, equals) => {
        const argv = (value: number): string[] => (equals ? [`--x=${value}`] : ["--x", String(value)]);
        expect(one({ type: "integer", text: "" }, ...argv(integer))).toEqual({ tag: "ok", value: { values: { x: integer + 0 }, words: [] } });
        expect(one({ type: "number", text: "" }, ...argv(number))).toEqual({ tag: "ok", value: { values: { x: number + 0 }, words: [] } });
      }),
      seed("numbers"),
    );
  });

  it("gives a value in the type or a fault for each text, never NaN (fast-check)", async () => {
    const texts = fc.oneof(fc.string(), fc.stringMatching(/^[-+.,\dexE ]{1,8}$/));
    await fc.assert(
      fc.property(texts, (text) => {
        const integer = one({ type: "integer", min: -50, max: 50, text: "" }, `--x=${text}`);
        if (integer.tag === "ok") expect(Number.isSafeInteger(integer.value.values["x"]) && Math.abs(integer.value.values["x"] as number) <= 50).toBe(true);
        else expect(integer.error.faults).toHaveLength(1);
        const list = one({ type: "integers", text: "" }, `--x=${text}`);
        if (list.tag === "ok") expect((list.value.values["x"] as number[]).every(Number.isSafeInteger)).toBe(true);
        else expect(list.error.faults).toHaveLength(1);
      }),
      seed("texts"),
    );
  });

  it("gives the same values for each order of the options (fast-check)", async () => {
    const parts = [["--out", "o"], ["--rounds=7"], ["--cases", "a,b"], ["--check"], ["--ms", "1"]];
    await fc.assert(
      fc.property(fc.shuffledSubarray(parts, { minLength: parts.length }), (order) => {
        expect(valuesOf(...order.flat())).toEqual(valuesOf(...parts.flat()));
      }),
      seed("order"),
    );
  });
});
