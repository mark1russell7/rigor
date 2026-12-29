/**
 * This module makes the histories of a run of a store, for the tests and for the bench of the checker. The store is correct, or it
 * has one fault of a given class. Each put writes a value of its own, thus a value names its writer.
 */
import { type Random, random, seedOf } from "@mark1russell7/rigor-generators";
import type { HistoryOperation, HistoryTransaction, TransactionStep } from "./index.ts";

/** The shape of a run: each client sends one operation after the other. */
export interface RunShape {
  readonly clients: number;
  /** The count of the operations of each client. */
  readonly each: number;
  readonly keys: number;
  /** The first letters of each key. The default is `k`. */
  readonly prefix?: string;
  /** The start of the run on the clock. The default is 0. */
  readonly start?: number;
  /** The share of the operations with no response or with a failure. The default is 0.04. */
  readonly lost?: number;
}

/** The faults of a store that a history can show. */
export type StoreFault = "lost write" | "stale read";
export type TransactionFault = StoreFault | "dirty read" | "lost update" | "write skew" | "long fork";

interface Moment {
  readonly client: number;
  readonly name: string;
  readonly call: number;
  readonly point: number;
  readonly back: number;
  readonly result: "ok" | "unknown" | "fail";
  readonly effect: boolean;
}

/** This function gives the operations of the clients in the order of the times when they take effect. An open one takes effect or not. */
function momentsOf(r: Random, { clients, each, start = 0, lost = 0.04 }: RunShape): Moment[] {
  return Array.from({ length: clients }, (_, client) => {
    let t = start;
    return Array.from({ length: each }, (_unused, n): Moment => {
      const call = t + r.int(1, 5);
      const point = call + r.int(1, 9);
      t = point + r.int(1, 9);
      const result = r.next() >= lost ? "ok" : r.pick(["unknown", "fail"] as const);
      return { client, name: `${client}-${n}`, call, point, back: t, result, effect: result === "ok" || (result === "unknown" && r.next() < 0.5) };
    });
  })
    .flat()
    .sort((a, b) => a.point - b.point);
}

const timesOf = ({ client, call, back, result }: Moment) => ({ client, call, ...(result === "unknown" ? {} : { return: back }), result });

/** This function gives the history of a run of a correct key-value store. */
export function runOf(seed: string, shape: RunShape): HistoryOperation[] {
  const r = random(seedOf(seed));
  const store = new Map<string, string | null>();
  return momentsOf(r, shape).map((moment): HistoryOperation => {
    const op = r.pick(["put", "get", "get", "delete"] as const);
    const key = `${shape.prefix ?? "k"}${r.int(0, shape.keys - 1)}`;
    if (moment.effect && op !== "get") store.set(key, op === "put" ? moment.name : null);
    const value = op === "put" ? { value: moment.name } : op === "get" ? { value: store.get(key) ?? null } : {};
    return { op, key, ...value, ...timesOf(moment) };
  });
}

/** This function gives the history of a run of a strictly serializable store. A transaction has 1 to 3 steps. */
export function transactionsOf(seed: string, shape: RunShape): HistoryTransaction[] {
  const r = random(seedOf(seed));
  const store = new Map<string, string>();
  return momentsOf(r, shape).map((moment): HistoryTransaction => {
    const own = new Map(store);
    const steps = Array.from({ length: r.int(1, 3) }, (_, at): TransactionStep => {
      const op = r.pick(["put", "get", "get", "delete"] as const);
      const key = `${shape.prefix ?? "k"}${r.int(0, shape.keys - 1)}`;
      if (op === "get") return { op, key, value: own.get(key) ?? null };
      if (op === "delete") {
        own.delete(key);
        return { op, key };
      }
      const value = `${moment.name}.${at}`;
      own.set(key, value);
      return { op, key, value };
    });
    if (moment.effect) {
      store.clear();
      for (const [key, value] of own) store.set(key, value);
    }
    return { steps, ...timesOf(moment) };
  });
}

/**
 * This function gives two runs with an instant between them for a fault. The operations of the first run end before the instant,
 * and the second run starts 20 later, on keys of its own.
 */
function around<Each extends { readonly call: number | bigint; readonly return?: number | bigint | null | undefined }>(
  runFrom: (seed: string, shape: RunShape) => readonly Each[],
  seed: string,
  shape: RunShape,
  middle: (at: number) => readonly Each[],
): Each[] {
  const half = { ...shape, each: Math.ceil(shape.each / 2) };
  const before = runFrom(`${seed}/before`, half);
  const at = 1 + before.reduce((end, each) => Math.max(end, Number(each.return ?? each.call)), 0);
  return [...before, ...middle(at), ...runFrom(`${seed}/after`, { ...half, prefix: "m", start: at + 20 })];
}

const ok = (client: number, call: number, back: number) => ({ client, call, return: back, result: "ok" as const });

/** The operations of a fault, or of the same clients on a correct store with the fault undefined. The key is the first key of the run. */
function probeOf(at: number, fault: StoreFault | undefined): HistoryOperation[] {
  // The second put has its response before the first get starts, thus each get must read it.
  return [
    { op: "put", key: "k0", value: "old", ...ok(0, at + 1, at + 2) },
    { op: "put", key: "k0", value: "new", ...ok(0, at + 3, at + 6) },
    // A lost write is never there again. A stale read is one get of a copy that is late, and the next get reads the write.
    { op: "get", key: "k0", value: fault === undefined ? "new" : "old", ...ok(1, at + 7, at + 9) },
    { op: "get", key: "k0", value: fault === "lost write" ? "old" : "new", ...ok(2, at + 10, at + 12) },
  ];
}

/** This function gives a run of a store with one fault in its middle. With no fault, it gives the same run of a correct store. */
export function runWith(seed: string, shape: RunShape, fault?: StoreFault): HistoryOperation[] {
  return around(runOf, seed, shape, (at) => probeOf(at, fault));
}

const get = (key: string, value: string | null): TransactionStep => ({ op: "get", key, value });
const put = (key: string, value: string): TransactionStep => ({ op: "put", key, value });

/** The two transactions of each fault, for the store with the fault and for a correct store. The keys `k0` and `k1` of the run start as `x0` and `y0`. */
const PROBES: Readonly<Record<TransactionFault, (bad: boolean, at: number) => HistoryTransaction[]>> = {
  "lost write": (bad, at) => [
    { steps: [put("k0", "x1")], ...ok(1, at, at + 1) },
    { steps: [get("k0", bad ? "x0" : "x1")], ...ok(2, at + 2, at + 3) },
    { steps: [get("k0", bad ? "x0" : "x1")], ...ok(3, at + 4, at + 5) },
  ],
  "stale read": (bad, at) => [
    { steps: [put("k0", "x1")], ...ok(1, at, at + 1) },
    { steps: [get("k0", bad ? "x0" : "x1")], ...ok(2, at + 2, at + 3) },
    { steps: [get("k0", "x1")], ...ok(3, at + 4, at + 5) },
  ],
  // The first transaction ends with a failure, thus no other one can read its put.
  "dirty read": (bad, at) => [
    { steps: [put("k0", "x1")], client: 1, call: at, return: at + 5, result: "fail" },
    { steps: [get("k0", bad ? "x1" : "x0")], ...ok(2, at + 1, at + 6) },
  ],
  // The transactions overlap. In a correct store, the second one reads the put of the first one.
  "lost update": (bad, at) => [
    { steps: [get("k0", "x0"), put("k0", "x1")], ...ok(1, at, at + 5) },
    { steps: [get("k0", bad ? "x0" : "x1"), put("k0", "x2")], ...ok(2, at + 1, at + 6) },
  ],
  "write skew": (bad, at) => [
    { steps: [get("k0", "x0"), get("k1", "y0"), put("k0", "x1")], ...ok(1, at, at + 5) },
    { steps: [get("k0", bad ? "x0" : "x1"), get("k1", "y0"), put("k1", "y1")], ...ok(2, at + 1, at + 6) },
  ],
  // Two readers see the two puts in opposite orders.
  "long fork": (bad, at) => [
    { steps: [put("k0", "x1")], ...ok(1, at, at + 9) },
    { steps: [put("k1", "y1")], ...ok(2, at, at + 9) },
    { steps: [get("k0", "x1"), get("k1", "y0")], ...ok(3, at, at + 9) },
    { steps: [get("k0", bad ? "x0" : "x1"), get("k1", "y1")], ...ok(4, at, at + 9) },
  ],
};

/** This function gives a run of transactions with the probe of a fault in its middle. With `bad` false, the store of the probe is correct. */
export function transactionsWith(seed: string, shape: RunShape, fault: TransactionFault, bad: boolean): HistoryTransaction[] {
  return around(transactionsOf, seed, shape, (at) => [{ steps: [put("k0", "x0"), put("k1", "y0")], ...ok(0, at, at + 1) }, ...PROBES[fault](bad, at + 2)]);
}
