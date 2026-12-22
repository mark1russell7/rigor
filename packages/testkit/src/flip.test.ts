// The flip runner on small programs of node: each verdict, the files after a run, a time limit, a stop and the spans.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SpanStatusCode } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flipReport, judgeFault, runFlip, type Flip, type FlipCommand, type FlipFault, type FlipRun } from "./flip.ts";
import { captureTelemetry } from "./otel.ts";

const pass: FlipRun = { code: 0, output: "Tests  3 passed\n" };
const red: FlipRun = { code: 1, output: "the page is 90 kB, over 80 kB\n" };
const fault = { name: "10 kB more", reasons: [/the page is \d+ kB, over/] };

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "flip-"));
  writeFileSync(join(root, "limit.txt"), "size=70\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A gate as a program: it is red when the size is over 80. It prints its reason, and a crash prints a different text. */
const GATE = `
const text = require("node:fs").readFileSync("limit.txt", "utf8");
const size = Number(/^size=(\\d+)$/m.exec(text)?.[1]);
if (Number.isNaN(size)) throw new Error("no size");
if (size > 80) { console.error("the page is " + size + " kB, over 80 kB"); process.exit(1); }
console.log("1 page passed");
`;
const check: FlipCommand = { argv: [process.execPath, "-e", GATE] };
const grow = (to: string): FlipFault => ({ name: `the size is ${to}`, reasons: [/is \d+ kB, over/], edits: [{ file: "limit.txt", from: "size=70", to: `size=${to}` }] });
const text = (): string => readFileSync(join(root, "limit.txt"), "utf8");
const verdicts = async (flip: Omit<Flip, "gate">): Promise<string[]> => (await runFlip({ gate: "size", ...flip }, { root })).rows.map((row) => row.verdict);

describe("judgeFault", () => {
  it("holds only for a red run that states each reason", () => {
    expect(judgeFault(fault, pass, red).verdict).toBe("holds");
    expect(judgeFault({ ...fault, reasons: [/over/, "the script"] }, pass, red)).toMatchObject({ verdict: "other-reason", detail: 'The check is red with the code 1, but it does not state "the script".' });
  });

  it("does not hold for a crash, a green run or a run with no code", () => {
    expect(judgeFault(fault, pass, { code: 1, output: "Error: Cannot find module" }).verdict).toBe("other-reason");
    expect(judgeFault(fault, pass, { ...red, code: 0 }).verdict).toBe("stays-green");
    expect(judgeFault(fault, pass, { ...red, code: null }).verdict).toBe("no-read");
  });

  it("does not hold when the clean run is red, has no code, ran nothing or states the reason too", () => {
    expect(judgeFault(fault, red, red).verdict).toBe("clean-red");
    expect(judgeFault(fault, { code: null, output: "" }, red).verdict).toBe("no-read");
    expect(judgeFault(fault, { code: 0, output: "No test files found" }, red, /[1-9]\d* passed/).verdict).toBe("clean-empty");
    expect(judgeFault(fault, { code: 0, output: red.output }, red).verdict).toBe("reason-in-clean");
  });

  it("reads an output with colors, and a pattern with the flag g gives the same answer each time", () => {
    const colored = { code: 1, output: "the page is \u001B[31m90\u001B[39m kB, over 80 kB" };
    const global = { name: "g", reasons: [/the page is \d+ kB/g] };
    expect([judgeFault(global, pass, colored).verdict, judgeFault(global, pass, colored).verdict]).toEqual(["holds", "holds"]);
  });

  it("refuses a fault that states no reason", () => {
    expect(() => judgeFault({ name: "x", reasons: [] }, pass, red)).toThrow(/states no reason/);
    expect(() => judgeFault({ name: "x", reasons: [" "] }, pass, red)).toThrow(/states no reason/);
  });
});

describe("runFlip", () => {
  it("holds for a gate that finds the fault, and puts the file back", async () => {
    const result = await runFlip({ gate: "size", check, passes: "page passed", faults: [grow("81"), grow("500")] }, { root });
    expect(result).toMatchObject({ gate: "size", holds: true, rows: [{ verdict: "holds", cleanCode: 0, faultCode: 1 }, { verdict: "holds" }] });
    expect(text()).toBe("size=70\n");
  });

  it("does not hold for a fault under the limit, and for a fault that makes the check crash", async () => {
    expect(await verdicts({ check, faults: [grow("80"), grow("none")] })).toEqual(["stays-green", "other-reason"]);
    expect(text()).toBe("size=70\n");
  });

  it("gives no read when the fault site is not there one time, or the edit changes nothing", async () => {
    const edits = (from: string, to: string): FlipFault => ({ ...grow("90"), edits: [{ file: "limit.txt", from, to }] });
    const result = await runFlip({ gate: "size", check, faults: [edits("size=71", "size=90"), edits("size=70", "size=70"), { ...grow("90"), edits: [{ file: "no.txt", from: "a", to: "b" }] }] }, { root });
    expect(result.rows.map((row) => row.detail)).toEqual(["The fault site occurs 0 times in limit.txt, not one time.", "The fault does not change limit.txt.", "The file no.txt of the fault does not exist."]);
    expect(result.rows.every((row) => row.verdict === "no-read" && !("faultCode" in row))).toBe(true);
  });

  it("puts the first file back when the second edit of a fault cannot go in", async () => {
    const both = { ...grow("90"), edits: [...grow("90").edits!, { file: "limit.txt", from: "absent", to: "x" }] };
    expect(await verdicts({ check, faults: [both] })).toEqual(["no-read"]);
    expect(text()).toBe("size=70\n");
  });

  it("writes a new file for a fault and removes it, and takes a dollar sign in an edit as text", async () => {
    const seen: FlipCommand = { argv: [process.execPath, "-e", 'const fs = require("node:fs"); if (fs.existsSync("a/new.txt")) { console.error(fs.readFileSync("a/new.txt", "utf8") + fs.readFileSync("limit.txt", "utf8")); process.exit(3); }'] };
    const one: FlipFault = { name: "a new file", reasons: ["fault text", "$& and $1"], edits: [{ file: "a/new.txt", text: "fault text" }, { file: "limit.txt", from: "size=70", to: "$& and $1" }] };
    expect(await verdicts({ check: seen, faults: [one] })).toEqual(["holds"]);
    expect(existsSync(join(root, "a/new.txt"))).toBe(false);
    expect(text()).toBe("size=70\n");
  });

  it("does not start a fault after a clean run that is red", async () => {
    const names: string[] = [];
    writeFileSync(join(root, "limit.txt"), "size=99\n");
    const result = await runFlip({ gate: "size", check, faults: [grow("120")] }, { root, onRun: (name) => names.push(name) });
    expect(result).toMatchObject({ holds: false, rows: [{ verdict: "clean-red" }] });
    expect(names).toEqual(["clean"]);
  });

  it("prepares before each run and after the last fault, and a failed prepare is not a red", async () => {
    const copy: FlipCommand = { argv: [process.execPath, "-e", 'const fs = require("node:fs"); const text = fs.readFileSync("limit.txt", "utf8"); if (text.includes("77")) process.exit(1); fs.writeFileSync("built.txt", text);'] };
    const built: FlipCommand = { argv: [process.execPath, "-e", GATE.replace('"limit.txt"', '"built.txt"')] };
    expect(await verdicts({ check: built, prepare: copy, faults: [grow("77"), grow("90")] })).toEqual(["no-read", "holds"]);
    expect(readFileSync(join(root, "built.txt"), "utf8")).toBe("size=70\n");
  });

  it("takes a function as the check, and a check of its own for a fault", async () => {
    const one: FlipFault = { name: "a copy with a fault", reasons: ["over"], check: () => red };
    expect(await verdicts({ check: () => pass, faults: [one] })).toEqual(["holds"]);
  });

  it("gives no read for a program that is not there and for a command over its time limit", async () => {
    expect(await verdicts({ check: { argv: ["no-such-program-of-a-flip"] }, faults: [grow("90")] })).toEqual(["no-read"]);
    // The command starts a child that holds the output open, so a stop of the first process alone does not end the run
    const long: FlipCommand = { argv: [process.execPath, "-e", 'require("node:child_process").spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "inherit" })'] };
    const runs: FlipRun[] = [];
    const result = await runFlip({ gate: "size", check: long, faults: [grow("90")] }, { root, timeoutMs: 300, onRun: (_name, run) => runs.push(run) });
    expect(result.rows[0]?.verdict).toBe("no-read");
    expect(runs[0]).toEqual({ code: null, output: "The command passed its time limit of 300 ms.\n" });
  });

  it("puts the file back when a signal stops a run with a fault", async () => {
    const stop = new AbortController();
    const hang: FlipCommand = { argv: [process.execPath, "-e", 'if (require("node:fs").readFileSync("limit.txt", "utf8").includes("90")) setTimeout(() => {}, 60000);'] };
    const run = runFlip({ gate: "size", check: hang, faults: [grow("90")] }, { root, signal: stop.signal, onRun: () => setTimeout(() => stop.abort(new Error("stop")), 200) });
    await expect(run).rejects.toThrow("stop");
    expect(text()).toBe("size=70\n");
  });

  it("refuses a flip with no fault, and a fault with no reason before the first run", async () => {
    await expect(runFlip({ gate: "size", check, faults: [] })).rejects.toThrow(/has no fault/);
    let runs = 0;
    const counted = (): FlipRun => (runs++, pass);
    await expect(runFlip({ gate: "size", check: counted, faults: [{ name: "x", reasons: [] }] })).rejects.toThrow(/states no reason/);
    expect(runs).toBe(0);
  });

  it("writes one span for each fault, with an error for a verdict that does not hold", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    try {
      await runFlip({ gate: "size", check: () => pass, faults: [{ ...fault, check: () => red }, { ...fault, name: "no change" }] }, { root });
      const spans = await capture.spans();
      expect(spans.map((span) => [span.name, span.attributes["rigor.flip.fault"], span.attributes["rigor.flip.verdict"], span.status.code])).toEqual([
        ["rigor.flip.fault", "10 kB more", "holds", SpanStatusCode.UNSET],
        ["rigor.flip.fault", "no change", "stays-green", SpanStatusCode.ERROR],
      ]);
    } finally {
      unregister();
      await capture.shutdown();
    }
  });
});

describe("flipReport", () => {
  it("gives one row for each fault and keeps the table whole", () => {
    const report = flipReport({ gate: "size", holds: false, rows: [{ fault: "a | b", verdict: "stays-green", detail: "one\ntwo", cleanCode: 0, faultCode: 0 }] });
    expect(report).toBe("### The flip test of size: does not hold\n\n| Fault | Verdict | Detail |\n|---|---|---|\n| a \\| b | stays-green | one two |\n");
  });
});
