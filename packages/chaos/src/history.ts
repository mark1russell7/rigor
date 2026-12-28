/**
 * This module checks a history of a key-value store for linearizability. A history has one operation for each line of JSON.
 * The model is a register for each key, thus the check of each key is apart from the others. The module knows nothing of the
 * store that made the history.
 */
import { type HistoryTime, type SearchLimits, type SequentialModel, type TimedOperation, linearizable, searchLimits } from "./linearizable.ts";

/** One operation of a history, as its line spells it. */
export interface HistoryOperation {
  /** The client that sent the operation, a whole number from 0. */
  readonly client: number;
  readonly op: "put" | "get" | "delete";
  readonly key: string;
  /** The value of a put, or the value that a get read. A get of a key with no value has null or no field, and a delete has no value. */
  readonly value?: string | null | undefined;
  /** The time of the call, a whole number. */
  readonly call: HistoryTime;
  /** The time of the response, on the clock of the call. An unknown operation has none. */
  readonly return?: HistoryTime | null | undefined;
  /** A `fail` had no effect. An `unknown` operation had no response, thus it can take effect at each time after its call. */
  readonly result: "ok" | "fail" | "unknown";
}

/** The verdict on a history. `JSON.stringify` gives its line. */
export interface HistoryVerdict {
  readonly ev: "checked";
  /** `Illegal` when a key has no linearization, then `Unknown` when a key is undecided, then `Ok`. */
  readonly result: "Ok" | "Illegal" | "Unknown";
  /** The operations of the history, less the dropped operations. It includes the open writes that the search can leave out. */
  readonly operations: number;
  readonly keys: number;
  /** Each key with no linearization. */
  readonly illegal: readonly string[];
  /** Each key whose search met a limit. */
  readonly undecided: readonly string[];
  /** The operations that the check does not use: each failed operation and each unknown get. */
  readonly dropped: number;
  /** The open writes: each unknown put and each unknown delete. */
  readonly unknown: number;
}

const FIELDS: ReadonlySet<string> = new Set(["client", "op", "key", "value", "call", "return", "result"]);

const isWhole = (value: unknown): value is HistoryTime => typeof value === "bigint" || Number.isSafeInteger(value);

/** This function gives the problem of a value as an operation of a history, or undefined for a valid operation. */
function problemOf(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "an operation is an object";
  const line = value as Readonly<Record<string, unknown>>;
  const other = Object.keys(line).find((field) => !FIELDS.has(field));
  if (other !== undefined) return `the field ${JSON.stringify(other)} is not a field of an operation`;
  if (!Number.isSafeInteger(line["client"]) || (line["client"] as number) < 0) return "client must be a whole number from 0";
  if (typeof line["key"] !== "string") return "key must be a text";
  const { op, result } = line;
  const written = line["value"] ?? undefined;
  if (written !== undefined && typeof written !== "string") return "value must be a text or null";
  if (op !== "put" && op !== "get" && op !== "delete") return `op ${String(op)} is not put, get or delete`;
  if (op === "put" && written === undefined) return "a put needs a value";
  if (op === "delete" && written !== undefined) return "a delete has no value";
  if (result !== "ok" && result !== "fail" && result !== "unknown") return `result ${String(result)} is not ok, fail or unknown`;
  const call = line["call"];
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
 * This function reads a history from its text: one line of JSON for each operation. It skips an empty line. It throws a
 * `RangeError` with the number of the line for a line that is not an operation. A field with a different name is an error.
 */
export function parseHistory(text: string): readonly HistoryOperation[] {
  return text.split("\n").flatMap((line, at) => {
    if (line.trim() === "") return [];
    let value: unknown;
    try {
      value = JSON.parse(line, exactTime);
    } catch (error) {
      throw new RangeError(`parseHistory: line ${at + 1}: the line is not JSON.`, { cause: error });
    }
    const problem = problemOf(value);
    if (problem !== undefined) throw new RangeError(`parseHistory: line ${at + 1}: ${problem}.`);
    return [value as HistoryOperation];
  });
}

/** The law of one key: a get reads the last put, or no value after a delete. The state null is no value. */
const REGISTER: SequentialModel<string | null, HistoryOperation> = {
  initial: null,
  step: (state, { op, value }) => (op === "put" ? value! : op === "delete" ? null : (value ?? null) === state ? state : undefined),
  key: (state) => (state === null ? "-" : `=${state}`),
};

/**
 * This function gives the operations of one key that the search needs. An open write whose value no get read can stay out of
 * each linearization, because no get comes between it and the next write. Each open write doubles the sets of the search in
 * the worst case, thus the search does not get those.
 */
function neededOf(operations: readonly TimedOperation<HistoryOperation>[]): readonly TimedOperation<HistoryOperation>[] {
  const read = new Set(operations.flatMap(({ operation: { op, value } }) => (op === "get" ? [value ?? null] : [])));
  return operations.filter((each) => each.return !== undefined || read.has(each.operation.value ?? null));
}

/**
 * This function gives the verdict on a history. It searches for a linearization of each key, and the limits are for the
 * search of one key. A failed operation had no effect, thus the check does not use it. A get with a value that only a failed
 * put wrote is thus illegal. This function throws a `RangeError` for an operation that is not valid.
 */
export function historyVerdict(history: Iterable<HistoryOperation>, limits: SearchLimits = {}): HistoryVerdict {
  const checked = searchLimits(limits);
  const byKey = new Map<string, TimedOperation<HistoryOperation>[]>();
  const counts = { all: 0, operations: 0, dropped: 0, unknown: 0 };
  for (const operation of history) {
    const problem = problemOf(operation);
    if (problem !== undefined) throw new RangeError(`historyVerdict: operation ${counts.all}: ${problem}.`);
    counts.all++;
    const { op, key, call, result } = operation;
    if (result === "fail" || (result === "unknown" && op === "get")) {
      counts.dropped++;
      continue;
    }
    if (result === "unknown") counts.unknown++;
    counts.operations++;
    const timed = { call, return: operation.return ?? undefined, operation };
    const same = byKey.get(key);
    if (same === undefined) byKey.set(key, [timed]);
    else same.push(timed);
  }
  const illegal: string[] = [];
  const undecided: string[] = [];
  for (const key of [...byKey.keys()].sort()) {
    const answer = linearizable(neededOf(byKey.get(key)!), REGISTER, checked);
    if (answer === "Illegal") illegal.push(key);
    else if (answer === "Unknown") undecided.push(key);
  }
  const result = illegal.length > 0 ? "Illegal" : undecided.length > 0 ? "Unknown" : "Ok";
  return { ev: "checked", result, operations: counts.operations, keys: byKey.size, illegal, undecided, dropped: counts.dropped, unknown: counts.unknown };
}
