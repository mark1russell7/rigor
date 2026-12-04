// The limit that stopped a child: its time limit, the memory limit of its container, or the heap limit of V8.
import type { ChildExit } from "./child-types.ts";

/**
 * The limits that can stop a child.
 *
 * - `time`: the child took more time than its time limit (`timedOut`).
 * - `memory`: the memory limit of the container of the child stopped the child (`oomKilled`).
 * - `heap`: V8 stopped the child at its heap limit, with the error `JavaScript heap out of memory`.
 */
export type LimitStop = "time" | "memory" | "heap";

/**
 * This rule finds the fatal error of V8 at the heap limit in the output of a child. V8 sets the heap limit from the memory
 * of the computer or the container. Thus this error can stop a child below the memory limit of its container.
 */
export const HEAP_OUT: RegExp = /JavaScript heap out of memory|Reached heap limit/;

/**
 * This function gives the limit that stopped a child, or `undefined` when no limit stopped it. A time-out comes first,
 * then a stop by the memory limit of the container. A heap stop is an exit code other than 0 with the fatal error of V8 in
 * `stderr` or in `stdout`. A tool, for example `pnpm`, can copy the `stderr` of its children to its `stdout`.
 */
export function limitStopOf(exit: ChildExit): LimitStop | undefined {
  if (exit.timedOut === true) return "time";
  if (exit.oomKilled === true) return "memory";
  if (exit.code !== 0 && (HEAP_OUT.test(exit.stderr) || HEAP_OUT.test(exit.stdout))) return "heap";
  return undefined;
}
