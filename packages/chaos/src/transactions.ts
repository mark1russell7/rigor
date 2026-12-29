/**
 * This module checks a history of transactions for strict serializability. That is, one order of the transactions explains each
 * value that a client read, and the order keeps the time. A transaction is one operation on the whole store, thus the search of
 * `linearizable` gives the answer. A key has no check of its own, because one transaction joins its keys.
 */
import { isRecord } from "@mark1russell7/optional/read";
import { clientProblem, endProblem, operationsOf } from "./history-lines.ts";
import { type HistoryTime, type SearchLimits, type SequentialModel, type TimedOperation, linearizable, searchLimits } from "./linearizable.ts";

/** One step of a transaction. A get after a put of the same transaction reads that put. */
export type TransactionStep =
  /** The value that the step read. A key with no value gives null, and the field is necessary. */
  | { readonly op: "get"; readonly key: string; readonly value: string | null }
  | { readonly op: "put"; readonly key: string; readonly value: string }
  | { readonly op: "delete"; readonly key: string };

/** One transaction of a history, as its line spells it. */
export interface HistoryTransaction {
  /** The client that sent the transaction, a whole number from 0. */
  readonly client: number;
  /** The steps, in their sequence. A step whose answer the client did not see is not in the list. */
  readonly steps: readonly TransactionStep[];
  /** The time of the start, a whole number. */
  readonly call: HistoryTime;
  /** The time of the response to the commit, on the clock of the call. An unknown transaction has none. */
  readonly return?: HistoryTime | null | undefined;
  /** A `fail` had no effect. An `unknown` transaction had no response, thus it can take effect at each time after its call. */
  readonly result: "ok" | "fail" | "unknown";
}

/** The verdict on a history of transactions. `JSON.stringify` gives its line. */
export interface TransactionVerdict {
  readonly ev: "checked";
  /** `Ok` is strictly serializable, `Illegal` is not, and `Unknown` met a limit before the answer. */
  readonly result: "Ok" | "Illegal" | "Unknown";
  /** The transactions of the history, less the dropped transactions. It includes the open writes that the search can leave out. */
  readonly transactions: number;
  /** The keys of these transactions. */
  readonly keys: number;
  /** The transactions that the check does not use: each failed transaction, and each unknown transaction that writes nothing. */
  readonly dropped: number;
  /** The open writes: each unknown transaction with a put or a delete. */
  readonly unknown: number;
}

const FIELDS: ReadonlySet<string> = new Set(["client", "steps", "call", "return", "result"]);
const STEP_FIELDS: ReadonlySet<string> = new Set(["op", "key", "value"]);

/** This function gives the problem of a value as a step of a transaction, or undefined for a valid step. */
function stepProblem(step: unknown): string | undefined {
  if (!isRecord(step)) return "a step is an object";
  const other = Object.keys(step).find((field) => !STEP_FIELDS.has(field));
  if (other !== undefined) return `the field ${JSON.stringify(other)} is not a field of a step`;
  const { op, key, value: written } = step;
  if (typeof key !== "string") return "key must be a text";
  if (op === "get") return written === null || typeof written === "string" ? undefined : "a get needs the value that it read, a text or null";
  if (op === "put") return typeof written === "string" ? undefined : "a put needs a value, a text";
  if (op === "delete") return written === undefined ? undefined : "a delete has no value";
  return `op ${String(op)} is not put, get or delete`;
}

/** This function gives the problem of a value as a transaction of a history, or undefined for a valid transaction. */
function problemOf(line: unknown): string | undefined {
  if (!isRecord(line)) return "a transaction is an object";
  const other = Object.keys(line).find((field) => !FIELDS.has(field));
  if (other !== undefined) return `the field ${JSON.stringify(other)} is not a field of a transaction`;
  const client = clientProblem(line);
  if (client !== undefined) return client;
  const { steps } = line;
  if (!Array.isArray(steps) || steps.length === 0) return "steps must be a list of 1 or more steps";
  for (const [at, step] of steps.entries()) {
    const problem = stepProblem(step);
    if (problem !== undefined) return `step ${at}: ${problem}`;
  }
  return endProblem(line);
}

/**
 * This function reads a history of transactions from its text: one line of JSON for each transaction. It skips an empty line.
 * It throws a `RangeError` with the number of the line for a line that is not a transaction.
 */
export function parseTransactions(text: string): readonly HistoryTransaction[] {
  return operationsOf(text, "parseTransactions", problemOf);
}

/** The state of the store: the value of each key that has one. */
type Store = ReadonlyMap<string, string>;

/** The law of the store: each get reads the last write of its key, also a write of its own transaction. */
const STORE: SequentialModel<Store, HistoryTransaction> = {
  initial: new Map(),
  step: (store, { steps }) => {
    let written: Map<string, string> | undefined;
    for (const step of steps) {
      if (step.op === "get") {
        if (((written ?? store).get(step.key) ?? null) !== step.value) return undefined;
        continue;
      }
      written ??= new Map(store);
      if (step.op === "put") written.set(step.key, step.value);
      else written.delete(step.key);
    }
    return written ?? store;
  },
  key: (store) => JSON.stringify([...store].sort(([a], [b]) => (a < b ? -1 : 1))),
};

const writes = ({ steps }: HistoryTransaction): boolean => steps.some(({ op }) => op !== "get");

const valueName = (step: TransactionStep): string => JSON.stringify([step.key, step.op === "delete" ? null : step.value]);

/**
 * This function gives the transactions that the search needs. An open transaction can stay out of each order when no get read
 * one of its writes. No get then comes between a write of it and the next write of the key.
 */
function neededOf(transactions: readonly TimedOperation<HistoryTransaction>[]): readonly TimedOperation<HistoryTransaction>[] {
  const read = new Set(transactions.flatMap(({ operation: { steps } }) => steps.filter(({ op }) => op === "get").map(valueName)));
  return transactions.filter((each) => each.return !== undefined || each.operation.steps.some((step) => step.op !== "get" && read.has(valueName(step))));
}

/**
 * This function gives the verdict on a history of transactions: `Ok` when it is strictly serializable. The history of a store
 * with a weaker level, for example snapshot isolation, can be `Illegal` with no fault in the store. The search is one for all
 * keys, and the limits are for that search. This function throws a `RangeError` for a transaction that is not valid.
 */
export function transactionVerdict(history: Iterable<HistoryTransaction>, limits: SearchLimits = {}): TransactionVerdict {
  const checked = searchLimits(limits);
  const used: TimedOperation<HistoryTransaction>[] = [];
  const keys = new Set<string>();
  let dropped = 0;
  let unknown = 0;
  for (const transaction of history) {
    const problem = problemOf(transaction);
    if (problem !== undefined) throw new RangeError(`transactionVerdict: transaction ${used.length + dropped}: ${problem}.`);
    const { result, call, steps } = transaction;
    if (result === "fail" || (result === "unknown" && !writes(transaction))) {
      dropped++;
      continue;
    }
    if (result === "unknown") unknown++;
    for (const { key } of steps) keys.add(key);
    used.push({ call, return: transaction.return ?? undefined, operation: transaction });
  }
  return { ev: "checked", result: linearizable(neededOf(used), STORE, checked), transactions: used.length, keys: keys.size, dropped, unknown };
}
