// The bin rigor-flip: the file of the flips, the arguments, the log and the exit codes.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { parseFlips, runFlips } from "./flip-run.ts";

const node = (code: string): { argv: string[] } => ({ argv: [process.execPath, "-e", code] });
const holds = { gate: "size", check: node('console.log("2 passed")'), passes: { pattern: "[1-9]\\d* passed" }, faults: [{ name: "2 kB more", reasons: ["over the budget"], check: node('console.error("over the budget"); process.exit(1)') }] };
const crash = { gate: "time", check: node(""), faults: [{ name: "2 times slower", reasons: ["over the limit"], check: node('throw new Error("crash")') }] };
const file = (...flips: unknown[]): string => JSON.stringify({ flips });

/** This function runs the bin on the text of a file, and gives its code and its texts. */
async function run(text: string, ...argv: string[]): Promise<{ code: number; stdout: string; stderr: string; summary: string }> {
  const out = { stdout: "", stderr: "", summary: "" };
  const code = await runFlips(argv, {
    read: async () => text,
    stdout: (part) => (out.stdout += part),
    stderr: (part) => (out.stderr += part),
    summary: async (part) => void (out.summary += part),
  });
  return { code, ...out };
}

describe("runFlips", () => {
  it("exits with 0 when each fault holds, and writes the runs and the report", async () => {
    const result = await run(file(holds));
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("::group::size: clean (exit 0)\n2 passed\n::endgroup::\n");
    expect(result.summary).toContain("| 2 kB more | holds |");
    expect(result.stderr).toBe("");
  });

  it("exits with 1 for a crash that is not the stated reason, and --only selects one gate", async () => {
    const result = await run(file(holds, crash));
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("| 2 times slower | other-reason |");
    expect((await run(file(holds, crash), "--only", "size")).code).toBe(0);
    await expect(run(file(holds, crash), "--only", "memory")).rejects.toThrow('no gate "memory". The gates are size, time.');
  });

  it("refuses an argument that is not known, and a bad time limit", async () => {
    await expect(run(file(holds), "--all")).rejects.toThrow(/--all is not known or has no value/);
    await expect(run(file(holds), "--timeout-minutes", "soon")).rejects.toThrow(/needs a number above 0/);
  });
});

describe("parseFlips", () => {
  const fault = holds.faults[0]!;
  const cases: readonly (readonly [string, unknown, string])[] = [
    ["a fault with no reasons", { ...holds, faults: [{ ...fault, reasons: [] }] }, "faults[0].reasons is not a list with one item or more"],
    ["an empty reason", { ...holds, faults: [{ ...fault, reasons: [""] }] }, "faults[0].reasons[0] is not a text, or it is empty"],
    ["a wrong field name", { ...holds, faults: [{ ...fault, reason: "x" }] }, 'unknown field "reason"'],
    ["a fault with no change", { ...holds, faults: [{ name: "x", reasons: ["y"] }] }, "no edits and no check of its own"],
    ["a pattern that is not a regular expression", { ...holds, passes: { pattern: "(" } }, "passes.pattern is not a regular expression"],
    ["a command as one text", { ...holds, check: "pnpm test" }, "check is not an object"],
    ["an edit of two forms", { ...holds, faults: [{ ...fault, edits: [{ file: "a", text: "b", from: "c", to: "d" }] }] }, "needs the field text alone"],
    ["an environment that is not texts", { ...holds, check: { ...holds.check, env: { A: 1 } } }, "check.env is not an object of texts"],
  ];
  it.each(cases)("names the field of %s", (_name, flip, message) => {
    expect(() => parseFlips(file(flip), "f.json")).toThrow(message);
    expect(() => parseFlips(file(flip), "f.json")).toThrow(/^f\.json: flips\[0\]/);
  });

  it("refuses a text that is not JSON, no flips, and one gate two times", () => {
    expect(() => parseFlips("{")).toThrow("flips.json is not JSON.");
    expect(() => parseFlips(file())).toThrow("flips is not a list with one item or more");
    expect(() => parseFlips(file(holds, holds))).toThrow('has the gate "size" two times');
  });
});

describe("the bin rigor-flip", () => {
  it("runs a file with an edit, and gives 0, 1 and 2", () => {
    const root = mkdtempSync(join(tmpdir(), "flip-cli-"));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(join(root, "size.txt"), "small");
    const check = node('const text = require("node:fs").readFileSync("size.txt", "utf8"); if (text !== "small") { console.error("the size is " + text); process.exit(1); }');
    const write = (reason: string): void => writeFileSync(join(root, "flips.json"), file({ gate: "size", check, faults: [{ name: "a large size", reasons: [reason], edits: [{ file: "size.txt", from: "small", to: "large" }] }] }));
    const bin = (...argv: string[]): number | null => spawnSync(process.execPath, [join(import.meta.dirname, "flip-cli.ts"), ...argv], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: join(root, "summary.md") } }).status;
    write("the size is large");
    expect(bin()).toBe(0);
    expect(readFileSync(join(root, "summary.md"), "utf8")).toContain("| a large size | holds |");
    write("the time is long");
    expect(bin()).toBe(1);
    expect(bin("--file", "absent.json")).toBe(1);
    expect(bin("--file")).toBe(2);
    expect(readFileSync(join(root, "size.txt"), "utf8")).toBe("small");
  });
});
