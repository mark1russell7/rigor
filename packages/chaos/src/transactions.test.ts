import { type Random, random, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type StoreFault, type TransactionFault, runWith, transactionsWith } from "./history.fixture.ts";
import { type HistoryTransaction, type TransactionStep, historyVerdict, parseTransactions, transactionVerdict } from "./index.ts";

const SKEW = `
{"client":0,"steps":[{"op":"put","key":"x","value":"0"},{"op":"put","key":"y","value":"0"}],"call":0,"return":1,"result":"ok"}
{"client":1,"steps":[{"op":"get","key":"x","value":"0"},{"op":"get","key":"y","value":"0"},{"op":"put","key":"x","value":"1"}],"call":2,"return":9,"result":"ok"}
{"client":2,"steps":[{"op":"get","key":"x","value":"0"},{"op":"get","key":"y","value":"0"},{"op":"put","key":"y","value":"1"}],"call":3,"return":8,"result":"ok"}
`;

const line = (steps: readonly unknown[], rest: object = {}): string => JSON.stringify({ client: 0, steps, call: 0, return: 1, result: "ok", ...rest });
const GET = { op: "get", key: "x", value: null };

/** The lines that the reader refuses, each with its reason. */
const REFUSED: readonly (readonly [string, string])[] = [
  ["get x", "the line is not JSON"],
  ["[]", "a transaction is an object"],
  [line([GET], { client: -1 }), "client must be a whole number from 0"],
  [line([GET], { node: 2 }), 'the field "node" is not a field of a transaction'],
  [line([]), "steps must be a list of 1 or more steps"],
  [line([GET, null]), "step 1: a step is an object"],
  [line([{ ...GET, at: 1 }]), 'step 0: the field "at" is not a field of a step'],
  [line([{ op: "get", value: "1" }]), "step 0: key must be a text"],
  [line([{ op: "get", key: "x" }]), "step 0: a get needs the value that it read"],
  [line([{ op: "put", key: "x", value: null }]), "step 0: a put needs a value"],
  [line([{ op: "delete", key: "x", value: "1" }]), "step 0: a delete has no value"],
  [line([{ op: "cas", key: "x" }]), "step 0: op cas is not put, get or delete"],
  [line([GET], { result: "maybe" }), "result maybe is not ok, fail or unknown"],
  [line([GET], { call: 0.5 }), "call must be a whole number"],
  [line([GET], { call: 5 }), "return is before call"],
  [line([GET], { result: "unknown" }), "an unknown operation has no return"],
  [line([GET], { return: null }), "return must be a whole number"],
];

describe("the reader of transactions", () => {
  it("refuses each line that is not a transaction, and names the line and the reason", () => {
    for (const [text, reason] of REFUSED) expect(() => parseTransactions(`\n${text}`), text).toThrow(`parseTransactions: line 2: ${reason}`);
  });

  it("refuses the same transactions as data, and a limit that is not valid", () => {
    for (const [text, reason] of REFUSED.slice(1)) expect(() => transactionVerdict([...parseTransactions(line([GET])), JSON.parse(text) as HistoryTransaction]), text).toThrow(`transactionVerdict: transaction 1: ${reason}`);
    expect(() => transactionVerdict([], { maxPairs: 0 })).toThrow(RangeError);
  });

  it("keeps each digit of a time", () => {
    expect(parseTransactions('{"client":0,"steps":[{"op":"delete","key":"x"}],"call":1798000000000000001,"result":"unknown"}')[0]!.call).toBe(1_798_000_000_000_000_001n);
  });
});

describe("the verdict on transactions", () => {
  const verdictOf = (text: string) => transactionVerdict(parseTransactions(text));

  it("refuses a write skew, field by field", () => {
    expect(JSON.stringify(verdictOf(SKEW))).toBe('{"ev":"checked","result":"Illegal","transactions":3,"keys":2,"dropped":0,"unknown":0}');
  });

  it("cannot see that write skew in the history of each key", () => {
    // The skew is a fault of the two keys together. The check of single operations passes the same reads and writes.
    const single = parseTransactions(SKEW).flatMap(({ steps, ...rest }) => steps.map((step) => ({ ...step, ...rest })));
    expect(historyVerdict(single).result).toBe("Ok");
  });

  it("keeps the order in time, and lets concurrent transactions come in each order", () => {
    const put = line([{ op: "put", key: "x", value: "1" }], { call: 0, return: 5 });
    expect(verdictOf(`${put}\n${line([GET], { call: 5, return: 9 })}`).result).toBe("Ok");
    expect(verdictOf(`${put}\n${line([GET], { call: 6, return: 9 })}`).result).toBe("Illegal");
  });

  it("reads the writes of the same transaction", () => {
    const own = [{ op: "put", key: "x", value: "1" }, { op: "get", key: "x", value: "1" }, { op: "delete", key: "x" }, GET];
    expect(verdictOf(line(own)).result).toBe("Ok");
    expect(verdictOf(line(own.slice(0, 3).concat({ op: "get", key: "x", value: "1" }))).result).toBe("Illegal");
  });

  it("drops a failed transaction and an unknown one that writes nothing, and counts an open write", () => {
    const open = { result: "unknown", return: undefined };
    const text = [line([GET], open), line([{ op: "put", key: "z", value: "1" }], { result: "fail" }), line([{ op: "put", key: "x", value: "1" }, { op: "put", key: "y", value: "2" }], open), line([GET], { call: 3, return: 4 })];
    expect(verdictOf(text.join("\n"))).toMatchObject({ result: "Ok", transactions: 2, keys: 2, dropped: 2, unknown: 1 });
    // A get of one write of the open transaction shows that it took effect, thus the other write is there too.
    const seen = line([{ op: "get", key: "y", value: "2" }], { call: 5, return: 6 });
    expect(verdictOf([...text, seen].join("\n")).result).toBe("Ok");
    expect(verdictOf([...text, seen, line([GET], { call: 7, return: 8 })].join("\n")).result).toBe("Illegal");
  });

  it("finds a fault after 40 open transactions that no get read, with a small cache", () => {
    const open = Array.from({ length: 40 }, (_, client) => line([{ op: "put", key: "x", value: `open ${client}` }], { client, result: "unknown", return: undefined }));
    expect(transactionVerdict(parseTransactions([...open, SKEW].join("\n")), { maxPairs: 100 })).toMatchObject({ result: "Illegal", unknown: 40 });
  });

  it("gives Unknown at a limit", () => {
    const hard = transactionsWith("hard", { clients: 6, each: 20, keys: 2 }, "write skew", true);
    expect(transactionVerdict(hard, { maxPairs: 10 }).result).toBe("Unknown");
  });
});

/** This function gives each order of the items. */
function* ordersOf<T>(items: readonly T[]): Generator<readonly T[]> {
  if (items.length === 0) yield [];
  for (const [at, first] of items.entries()) for (const rest of ordersOf(items.toSpliced(at, 1))) yield [first, ...rest];
}

/** This function is the definition of strict serializability, with no search: it tries each order of the transactions, and each set of the open ones. */
function byDefinition(history: readonly HistoryTransaction[]): boolean {
  const ended = history.filter(({ result }) => result === "ok");
  const open = history.filter(({ result }) => result === "unknown");
  const isLegal = (order: readonly HistoryTransaction[]): boolean => {
    const store: Record<string, string | null> = {};
    return order.every(({ steps }) =>
      steps.every((step) => {
        if (step.op === "get") return (store[step.key] ?? null) === step.value;
        store[step.key] = step.op === "put" ? step.value : null;
        return true;
      }),
    );
  };
  const keepsTime = (order: readonly HistoryTransaction[]) =>
    order.every((late, at) => order.slice(0, at).every((early) => !(late.result === "ok" && late.return! < early.call)));
  for (let some = 0; some < 2 ** open.length; some++) {
    for (const order of ordersOf([...ended, ...open.filter((_, at) => (some >> at) & 1)])) if (isLegal(order) && keepsTime(order)) return true;
  }
  return false;
}

/** This function draws a few transactions with few keys, values and times, thus many of them overlap and conflict. */
function drawnTransactions(r: Random): HistoryTransaction[] {
  return Array.from({ length: r.int(1, 5) }, (_, client): HistoryTransaction => {
    const steps = Array.from({ length: r.int(1, 3) }, (): TransactionStep => {
      const key = r.pick(["x", "y"]);
      const op = r.pick(["put", "get", "get", "delete"] as const);
      return op === "put" ? { op, key, value: r.pick(["1", "2"]) } : op === "get" ? { op, key, value: r.pick([null, null, "1", "2"]) } : { op, key };
    });
    const result = r.pick(["ok", "ok", "ok", "ok", "unknown", "fail"] as const);
    const call = r.int(0, 9);
    return { client, steps, call, ...(result === "unknown" ? {} : { return: call + r.int(0, 6) }), result };
  });
}

describe("the search of transactions against the definition", () => {
  it("gives the verdict of the definition for 3000 seeded histories", () => {
    const seen = { Ok: 0, Illegal: 0, Unknown: 0 };
    for (let i = 0; i < 3000; i++) {
      const history = drawnTransactions(random(seedOf(`transactions/${i}`)));
      const { result } = transactionVerdict(history);
      expect(result, JSON.stringify(history)).toBe(byDefinition(history) ? "Ok" : "Illegal");
      seen[result]++;
    }
    expect(Math.min(seen.Ok, seen.Illegal)).toBeGreaterThan(500);
  });
});

describe("a run with one injected fault", () => {
  const SEEDS = Array.from({ length: 20 }, (_, i) => `fault/${i}`);

  it.each<StoreFault>(["lost write", "stale read"])("%s: the store with the fault is illegal at its key, and the same run with no fault passes", (fault) => {
    for (const seed of SEEDS) {
      const shape = { clients: 5, each: 60, keys: 3 };
      expect(historyVerdict(runWith(seed, shape)), seed).toMatchObject({ result: "Ok", undecided: [] });
      expect(historyVerdict(runWith(seed, shape, fault)), seed).toMatchObject({ result: "Illegal", illegal: ["k0"] });
    }
  });

  it.each<TransactionFault>(["lost write", "stale read", "dirty read", "lost update", "write skew", "long fork"])("%s between transactions: the run with the fault is illegal, and the same run with no fault passes", (fault) => {
    for (const seed of SEEDS) {
      const shape = { clients: 4, each: 30, keys: 4 };
      expect(transactionVerdict(transactionsWith(seed, shape, fault, false)).result, seed).toBe("Ok");
      expect(transactionVerdict(transactionsWith(seed, shape, fault, true)).result, seed).toBe("Illegal");
    }
  });
});
