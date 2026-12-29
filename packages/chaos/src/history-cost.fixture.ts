/**
 * This module counts the steps of the check of a history, for the test and for the bench of its cost. The count is the same on
 * each computer. The law comes from seeded runs of 1000 operations with 6 to 16 clients on one key, or on 8 keys for transactions.
 */
import { runWith, transactionsWith } from "./history.fixture.ts";
import { type SearchLimits, historyVerdict, transactionVerdict } from "./index.ts";

export type CostKind = "operations" | "transactions";

/** The factor of the law, for a run that passes and for a run with one fault in its middle. */
export const COST_FACTORS: Readonly<Record<CostKind, { readonly passes: number; readonly refused: number }>> = {
  operations: { passes: 0.1, refused: 0.78 },
  transactions: { passes: 0.2, refused: 1.55 },
};

/** This function gives the steps for each operation that the law tells: the count doubles with each client, and the length has no effect. */
export const stepsByLaw = (kind: CostKind, bad: boolean, clients: number): number => 1 + COST_FACTORS[kind][bad ? "refused" : "passes"] * 2 ** clients;

/**
 * This count is the fewest steps of the search for each pair of its cache. The smallest measured count is 5.6, over runs of 4000
 * operations with 10 to 14 clients. Thus a search with fewer steps than this count for each pair of `maxPairs` gets an answer.
 */
export const STEPS_PER_PAIR = 5;

/** This function gives the largest count of clients whose check stays below `maxPairs`, from the law. */
export const kneeByLaw = (kind: CostKind, bad: boolean, length: number, maxPairs = 2_000_000): number => {
  let clients = 1;
  while (length * stepsByLaw(kind, bad, clients + 1) <= STEPS_PER_PAIR * maxPairs) clients += 1;
  return clients;
};

/** One check of a seeded run, with its cost. */
export interface CostRead {
  readonly result: "Ok" | "Illegal" | "Unknown";
  readonly length: number;
  /** The steps of the search for each operation. The search reads its clock one time in 256 steps, thus the count is a multiple of 256. */
  readonly stepsEach: number;
  /** The time of the check, in ms. */
  readonly ms: number;
}

/** This function checks a run of about `length` operations, with a write skew or a stale read when `bad` is true. */
export function costOf(kind: CostKind, bad: boolean, clients: number, length: number, seed: string, limits: SearchLimits = {}): CostRead {
  const shape = { clients, each: Math.round(length / clients), keys: kind === "operations" ? 1 : 8, lost: 0 };
  let reads = 0;
  const counted = { ...limits, now: () => (reads++, 0) };
  const check =
    kind === "operations"
      ? ((history) => () => ({ length: history.length, ...historyVerdict(history, counted) }))(runWith(seed, shape, bad ? "stale read" : undefined))
      : ((history) => () => ({ length: history.length, ...transactionVerdict(history, counted) }))(transactionsWith(seed, shape, "write skew", bad));
  const start = performance.now();
  const { result, length: count } = check();
  return { result, length: count, stepsEach: (reads * 256) / count, ms: performance.now() - start };
}
