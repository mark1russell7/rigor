import { describe, expect, it } from "vitest";
import { HEAP_OUT, limitStopOf } from "./child-stop.ts";
import type { ChildExit } from "./child-types.ts";

/** This function gives the end of a child with made-up values. */
function exit(more: Partial<ChildExit> = {}): ChildExit {
  return { stdout: "", stderr: "", code: 0, ...more };
}

/** The fatal error of V8 at the heap limit, in its old form and in its new form. */
const OLD_HEAP = "<--- Last few GCs --->\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory";
const NEW_HEAP = "Fatal JavaScript out of memory: Reached heap limit";

describe("limitStopOf", () => {
  it("gives no stop for an exit with code 0, or for a failure with no limit", () => {
    expect(limitStopOf(exit())).toBeUndefined();
    expect(limitStopOf(exit({ code: 1, stderr: "error TS2322: Type 'string' is not assignable to type 'number'." }))).toBeUndefined();
    expect(limitStopOf(exit({ code: null }))).toBeUndefined();
  });

  it("gives a time stop first, then a stop of the memory limit of the container", () => {
    expect(limitStopOf(exit({ code: null, timedOut: true, oomKilled: true, stderr: OLD_HEAP }))).toBe("time");
    expect(limitStopOf(exit({ code: 137, oomKilled: true, stderr: OLD_HEAP }))).toBe("memory");
  });

  it("gives a heap stop for the fatal error of V8 in stderr or in stdout, only with an exit code other than 0", () => {
    expect(limitStopOf(exit({ code: 134, stderr: OLD_HEAP }))).toBe("heap");
    expect(limitStopOf(exit({ code: null, stderr: NEW_HEAP }))).toBe("heap");
    // pnpm copies the stderr of the tools of each package to its stdout, with the name of the package.
    expect(limitStopOf(exit({ code: 1, stdout: `packages/site typecheck: ${OLD_HEAP.split("\n")[1]}\n ELIFECYCLE  Command failed.` }))).toBe("heap");
    // A child that prints the words and passes did not stop.
    expect(limitStopOf(exit({ stdout: NEW_HEAP }))).toBeUndefined();
    expect(HEAP_OUT.test("heap out of memory")).toBe(false);
  });
});
