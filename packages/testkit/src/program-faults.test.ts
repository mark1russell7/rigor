import { type Fault, faultPlanOf } from "@mark1russell7/rigor-chaos";
import { describe, expect, it } from "vitest";
import { type ProgramResult, faultedProgram } from "./program-faults.ts";

const ok = (args: readonly string[]): ProgramResult => ({ code: 0, stdout: args.join(" "), stderr: "" });
const down = (connection: number, fault: object): Fault => ({ connection, direction: "down", at: { frame: 0 }, ...fault }) as Fault;

describe("faultedProgram", () => {
  it("applies the faults of each call, and gives each other call its answer", async () => {
    const waits: number[] = [];
    const plan = faultPlanOf([down(0, { kind: "delay", ms: 30, forMs: 1 }), down(1, { kind: "reset" }), down(2, { kind: "answer", status: 502 }), down(3, { kind: "stall", ms: 7 }), down(3, { kind: "cut" })]);
    let answers = 0;
    const run = faultedProgram(plan, (args) => ((answers += 1), ok(args)), { wait: async (ms) => void waits.push(ms) });
    expect(await run(["a", "b"])).toEqual({ code: 0, stdout: "a b", stderr: "" });
    expect(await run([])).toEqual({ code: 1, stdout: "", stderr: "read: connection reset by peer" });
    expect(await run([])).toMatchObject({ code: 1, stderr: "HTTP 502" });
    expect(await run([])).toMatchObject({ code: 1 });
    expect(await run(["z"])).toMatchObject({ code: 0, stdout: "z" });
    expect(waits).toEqual([30, 7]);
    expect(answers).toBe(2);
  });

  it("takes the number of the call and the result of a fault from the caller", async () => {
    const run = faultedProgram(faultPlanOf([down(4, { kind: "answer", status: 503 })]), ok, { failed: (fault) => ({ code: 4, stdout: "", stderr: `gh: busy (${fault.kind})` }) });
    expect(await run([], 4)).toEqual({ code: 4, stdout: "", stderr: "gh: busy (answer)" });
    expect(await run([])).toMatchObject({ code: 0 });
  });

  it("waits with a timer by default", async () => {
    const start = performance.now();
    await faultedProgram(faultPlanOf([down(0, { kind: "stall", ms: 30 })]), ok)([]);
    expect(performance.now() - start).toBeGreaterThan(25);
  });

  it("refuses a plan with a fault that a whole answer cannot have", () => {
    expect(() => faultedProgram(faultPlanOf([down(0, { kind: "reorder", count: 2, holdMs: 1 })]), ok)).toThrow("a whole answer cannot have the fault reorder");
    expect(() => faultedProgram(faultPlanOf([{ ...down(0, { kind: "reset" }), direction: "up" } as Fault]), ok)).toThrow("its direction is down");
    expect(() => faultedProgram(faultPlanOf([], [{ window: { from: 0, to: 5 }, direction: "down", at: { ms: 0 }, kind: "reset" }]), ok)).toThrow("no window of time");
  });
});
