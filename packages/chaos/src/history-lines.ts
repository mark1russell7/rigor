/**
 * This module reads the lines of a history, for each kind of operation. A line is one operation as JSON, and its times are
 * whole numbers on one clock.
 */
import type { HistoryTime } from "./linearizable.ts";

const isWhole = (value: unknown): value is HistoryTime => typeof value === "bigint" || Number.isSafeInteger(value);

/** This function gives the problem of the client of a line, or undefined for a valid client. */
export const clientProblem = ({ client }: Readonly<Record<string, unknown>>): string | undefined =>
  Number.isSafeInteger(client) && (client as number) >= 0 ? undefined : "client must be a whole number from 0";

/** This function gives the problem of the result and of the times of a line, or undefined for a valid line. */
export function endProblem(line: Readonly<Record<string, unknown>>): string | undefined {
  const { call, result } = line;
  if (result !== "ok" && result !== "fail" && result !== "unknown") return `result ${String(result)} is not ok, fail or unknown`;
  const back = line["return"] ?? undefined;
  if (!isWhole(call)) return "call must be a whole number";
  if (result === "unknown") return back === undefined ? undefined : "an unknown operation has no return";
  if (!isWhole(back)) return "return must be a whole number";
  return back < call ? "return is before call" : undefined;
}

/**
 * This function keeps each digit of a time. A time in nanoseconds of a wall clock is larger than a number can hold. Thus it
 * becomes a `bigint` from the text of the line. The parser of an old engine does not give that text, and the check then
 * refuses the time.
 */
function exactTime(this: unknown, field: string, value: unknown, context?: { readonly source?: string }): unknown {
  if ((field !== "call" && field !== "return") || typeof value !== "number" || Number.isSafeInteger(value)) return value;
  return /^-?\d+$/.test(context?.source ?? "") ? BigInt(context!.source!) : value;
}

/**
 * This function reads one operation from each line of a text, and skips an empty line. It throws a `RangeError` with `reader`
 * and the number of the line for a line that is not JSON, or that `problemOf` refuses.
 */
export function operationsOf<Operation>(text: string, reader: string, problemOf: (value: unknown) => string | undefined): readonly Operation[] {
  return text.split("\n").flatMap((line, at) => {
    if (line.trim() === "") return [];
    let value: unknown;
    try {
      value = JSON.parse(line, exactTime);
    } catch (error) {
      throw new RangeError(`${reader}: line ${at + 1}: the line is not JSON.`, { cause: error });
    }
    const problem = problemOf(value);
    if (problem !== undefined) throw new RangeError(`${reader}: line ${at + 1}: ${problem}.`);
    return [value as Operation];
  });
}
