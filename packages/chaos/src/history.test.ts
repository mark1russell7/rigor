import { type Random, random, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type HistoryOperation, historyVerdict, linearizable, parseHistory } from "./index.ts";

/**
 * The histories that the checker must judge, each with its verdict. They come from the tests of an earlier checker in Go, on
 * Porcupine v1.3.1: packages/cells/checkers/linearizability of metrograph-labs/systems, at the commit 4803bf35.
 */
const HISTORIES = {
  sequential: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":1,"op":"get","key":"x","value":"1","call":20,"return":30,"result":"ok"}
`,
  stale: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":0,"op":"put","key":"x","value":"2","call":20,"return":30,"result":"ok"}
{"client":1,"op":"get","key":"x","value":"1","call":40,"return":50,"result":"ok"}
`,
  overlap: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":0,"op":"put","key":"x","value":"2","call":20,"return":30,"result":"ok"}
{"client":1,"op":"get","key":"x","value":"1","call":25,"return":35,"result":"ok"}
`,
  touching: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":0,"op":"put","key":"x","value":"2","call":20,"return":30,"result":"ok"}
{"client":1,"op":"get","key":"x","value":"1","call":30,"return":40,"result":"ok"}
`,
  empty: `
{"client":1,"op":"get","key":"x","value":null,"call":0,"return":10,"result":"ok"}
{"client":0,"op":"put","key":"x","value":"1","call":20,"return":30,"result":"ok"}
`,
  unknownSeen: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":2,"op":"put","key":"x","value":"2","call":20,"result":"unknown"}
{"client":1,"op":"get","key":"x","value":"2","call":40,"return":50,"result":"ok"}
`,
  unknownUnseen: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":2,"op":"put","key":"x","value":"2","call":20,"result":"unknown"}
{"client":1,"op":"get","key":"x","value":"1","call":40,"return":50,"result":"ok"}
`,
  unknownBack: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":2,"op":"put","key":"x","value":"2","call":20,"result":"unknown"}
{"client":1,"op":"get","key":"x","value":"2","call":40,"return":50,"result":"ok"}
{"client":1,"op":"get","key":"x","value":"1","call":60,"return":70,"result":"ok"}
`,
  failed: `
{"client":0,"op":"put","key":"x","value":"9","call":0,"return":10,"result":"fail"}
{"client":1,"op":"get","key":"x","value":"9","call":20,"return":30,"result":"ok"}
`,
  deleted: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":0,"op":"delete","key":"x","call":20,"return":30,"result":"ok"}
{"client":1,"op":"get","key":"x","value":null,"call":40,"return":50,"result":"ok"}
`,
  deletedBack: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":0,"op":"delete","key":"x","call":20,"return":30,"result":"ok"}
{"client":1,"op":"get","key":"x","value":"1","call":40,"return":50,"result":"ok"}
`,
  twoKeys: `
{"client":0,"op":"put","key":"x","value":"1","call":0,"return":10,"result":"ok"}
{"client":0,"op":"put","key":"y","value":"1","call":0,"return":10,"result":"ok"}
{"client":0,"op":"put","key":"y","value":"2","call":20,"return":30,"result":"ok"}
{"client":1,"op":"get","key":"x","value":"1","call":40,"return":50,"result":"ok"}
{"client":1,"op":"get","key":"y","value":"1","call":40,"return":50,"result":"ok"}
{"client":1,"op":"get","key":"y","value":null,"call":60,"result":"unknown"}
`,
};

const CASES: readonly { readonly name: string; readonly history: keyof typeof HISTORIES; readonly result: string; readonly illegal: readonly string[] }[] = [
  { name: "a get after a put reads it", history: "sequential", result: "Ok", illegal: [] },
  { name: "a get after a newer put reads the old value: the stale read", history: "stale", result: "Illegal", illegal: ["x"] },
  { name: "a get that overlaps the newer put can read the old value", history: "overlap", result: "Ok", illegal: [] },
  { name: "an interval is closed: a get from the return of the put can come first", history: "touching", result: "Ok", illegal: [] },
  { name: "a get before the first put reads no value", history: "empty", result: "Ok", illegal: [] },
  { name: "an unknown put can take effect", history: "unknownSeen", result: "Ok", illegal: [] },
  { name: "an unknown put can have no effect", history: "unknownUnseen", result: "Ok", illegal: [] },
  { name: "a value cannot come back after the unknown put took effect", history: "unknownBack", result: "Illegal", illegal: ["x"] },
  { name: "a failed put has no effect", history: "failed", result: "Illegal", illegal: ["x"] },
  { name: "a get after a delete reads no value", history: "deleted", result: "Ok", illegal: [] },
  { name: "a get after a delete cannot read the old value", history: "deletedBack", result: "Illegal", illegal: ["x"] },
  { name: "each key is checked apart, and only the stale key is illegal", history: "twoKeys", result: "Illegal", illegal: ["y"] },
];

/** The lines that the reader refuses. */
const REFUSED: Readonly<Record<string, string>> = {
  "no client": '{"op":"get","key":"x","value":null,"call":0,"return":1,"result":"ok"}',
  "a negative client": '{"client":-1,"op":"get","key":"x","value":null,"call":0,"return":1,"result":"ok"}',
  "no key": '{"client":0,"op":"get","value":null,"call":0,"return":1,"result":"ok"}',
  "no call": '{"client":0,"op":"get","key":"x","value":null,"return":1,"result":"ok"}',
  "no return": '{"client":0,"op":"get","key":"x","value":null,"call":0,"result":"ok"}',
  "a return first": '{"client":0,"op":"get","key":"x","value":null,"call":5,"return":1,"result":"ok"}',
  "a put of nothing": '{"client":0,"op":"put","key":"x","call":0,"return":1,"result":"ok"}',
  "a delete of value": '{"client":0,"op":"delete","key":"x","value":"1","call":0,"return":1,"result":"ok"}',
  "another op": '{"client":0,"op":"cas","key":"x","value":"1","call":0,"return":1,"result":"ok"}',
  "another result": '{"client":0,"op":"get","key":"x","value":null,"call":0,"return":1,"result":"maybe"}',
  "an unknown return": '{"client":0,"op":"put","key":"x","value":"1","call":0,"return":1,"result":"unknown"}',
  "another field": '{"client":0,"op":"get","key":"x","value":null,"call":0,"return":1,"result":"ok","node":2}',
  "no JSON": 'get x',
};

const verdictOf = (text: string) => historyVerdict(parseHistory(text));

describe("the known histories", () => {
  for (const { name, history, result, illegal } of CASES) {
    it(`${result}: ${name}`, () => {
      expect(verdictOf(HISTORIES[history])).toMatchObject({ result, illegal, undecided: [] });
    });
  }

  it("counts the operations, the keys, the dropped operations and the open writes", () => {
    // The history has 9 operations with the open one, 2 keys, 2 dropped operations and 1 open write.
    expect(verdictOf(HISTORIES.twoKeys + HISTORIES.failed + HISTORIES.unknownSeen)).toMatchObject({ operations: 9, keys: 2, dropped: 2, unknown: 1 });
  });

  it("gives the verdict line of the format, field by field", () => {
    expect(JSON.stringify(verdictOf(HISTORIES.sequential))).toBe('{"ev":"checked","result":"Ok","operations":2,"keys":1,"illegal":[],"undecided":[],"dropped":0,"unknown":0}');
    expect(JSON.stringify(verdictOf(HISTORIES.stale))).toBe('{"ev":"checked","result":"Illegal","operations":3,"keys":1,"illegal":["x"],"undecided":[],"dropped":0,"unknown":0}');
    expect(verdictOf("")).toMatchObject({ result: "Ok", operations: 0, keys: 0 });
  });
});

describe("the reader of a history", () => {
  for (const [name, line] of Object.entries(REFUSED)) {
    it(`refuses a line with ${name}, and names the line`, () => {
      expect(() => parseHistory(`${HISTORIES.sequential}\n${line}\n`)).toThrow(RangeError);
      expect(() => parseHistory(`${HISTORIES.sequential}\n${line}\n`)).toThrow("parseHistory: line 5: ");
    });
  }

  it("reads a get with no value field as a get of no value", () => {
    const line = '{"client":1,"op":"get","key":"x","call":0,"return":10,"result":"ok"}';
    expect(verdictOf(line).result).toBe("Ok");
    expect(verdictOf(HISTORIES.sequential + line.replace("0,", "40,").replace("10,", "50,")).result).toBe("Illegal");
  });

  it("refuses the same operations as data", () => {
    for (const line of Object.values(REFUSED).filter((each) => each.startsWith("{"))) {
      expect(() => historyVerdict([JSON.parse(line) as HistoryOperation])).toThrow("historyVerdict: operation 0: ");
    }
    for (const bad of [null, [], "get x"]) expect(() => historyVerdict([bad as never])).toThrow("an operation is an object");
    for (const call of [0.5, Number.NaN, "1"]) expect(() => historyVerdict([{ client: 0, op: "get", key: "x", call: call as number, return: 2, result: "ok" }])).toThrow("call must be a whole number");
    expect(() => historyVerdict([{ client: 0, op: "put", key: "x", value: 3 as never, call: 0, return: 2, result: "ok" }])).toThrow("value must be a text or null");
  });

  it("keeps each digit of a time in nanoseconds of a wall clock", () => {
    const at = 1_798_000_000_000_000_000n;
    const lines = (from: bigint) => [
      `{"client":0,"op":"put","key":"x","value":"1","call":${at},"return":${at + 1n},"result":"ok"}`,
      `{"client":0,"op":"put","key":"x","value":"2","call":${at + 2n},"return":${at + 3n},"result":"ok"}`,
      `{"client":1,"op":"get","key":"x","value":"1","call":${from},"return":${at + 9n},"result":"ok"}`,
    ];
    // A number has steps of 256 at this size. With rounded times, the get touches the second put, and its stale read is legal.
    expect(parseHistory(lines(at + 4n).join("\n"))[2]!.call).toBe(at + 4n);
    expect(verdictOf(lines(at + 4n).join("\n")).result).toBe("Illegal");
    expect(verdictOf(lines(at + 3n).join("\n")).result).toBe("Ok");
    expect(() => parseHistory(lines(at).join("\n").replace(`${at},`, "1.5,"))).toThrow("line 1: call must be a whole number");
  });
});

/** This function gives each order of the items. */
function* ordersOf<T>(items: readonly T[]): Generator<readonly T[]> {
  if (items.length === 0) yield [];
  for (const [at, first] of items.entries()) for (const rest of ordersOf(items.toSpliced(at, 1))) yield [first, ...rest];
}

/** This function gives each subset of the items. */
const subsetsOf = <T>(items: readonly T[]): T[][] => items.reduce<T[][]>((all, item) => [...all, ...all.map((each) => [...each, item])], [[]]);

/**
 * This function is the definition of a linearizable history of one key, with no search: it tries each order. An open write is
 * in the order or not. The order keeps the time, and each get reads the last write before it.
 */
function byDefinition(history: readonly HistoryOperation[]): boolean {
  const ended = history.filter(({ result }) => result === "ok");
  const open = history.filter(({ result, op }) => result === "unknown" && op !== "get");
  const keepsTime = (order: readonly HistoryOperation[]) =>
    order.every((late, at) => order.slice(0, at).every((early) => !(late.result === "ok" && late.return! < early.call)));
  const isLegal = (order: readonly HistoryOperation[]) =>
    order.every(({ op, value }, at) => op !== "get" || (value ?? null) === (order.slice(0, at).findLast((each) => each.op !== "get")?.value ?? null));
  for (const some of subsetsOf(open)) for (const order of ordersOf([...ended, ...some])) if (isLegal(order) && keepsTime(order)) return true;
  return false;
}

/** This function draws a history of one key with few values and few times, thus many operations touch and overlap. */
function drawnHistory(r: Random): HistoryOperation[] {
  return Array.from({ length: r.int(1, 6) }, (_, client): HistoryOperation => {
    const op = r.pick(["put", "put", "get", "get", "get", "delete"] as const);
    const result = r.pick(["ok", "ok", "ok", "ok", "ok", "unknown", "fail"] as const);
    const call = r.int(0, 9);
    const value = op === "put" ? r.pick(["1", "2"]) : op === "get" ? r.pick([null, "1", "2"]) : undefined;
    return { client, op, key: "x", ...(value === undefined ? {} : { value }), call, ...(result === "unknown" ? {} : { return: call + r.int(0, 4) }), result };
  });
}

describe("the search against the definition", () => {
  it("gives the verdict of the definition for 3000 seeded histories", () => {
    const seen = { Ok: 0, Illegal: 0, Unknown: 0 };
    for (let i = 0; i < 3000; i++) {
      const history = drawnHistory(random(seedOf(`history/${i}`)));
      const { result } = historyVerdict(history);
      expect(result, JSON.stringify(history)).toBe(byDefinition(history) ? "Ok" : "Illegal");
      seen[result]++;
    }
    expect(Math.min(seen.Ok, seen.Illegal)).toBeGreaterThan(500);
  });

  it("gives the same verdict for the lines in another sequence, and on a clock with another start and unit", () => {
    for (let i = 0; i < 500; i++) {
      const r = random(seedOf(`history-same/${i}`));
      const history = drawnHistory(r);
      const moved = r.shuffle(history).map((each) => ({
        ...each,
        call: BigInt(each.call) * 7n - 1_000_000_000_000_000_000n,
        ...(each.return === undefined ? {} : { return: BigInt(each.return!) * 7n - 1_000_000_000_000_000_000n }),
      }));
      expect(historyVerdict(moved)).toEqual(historyVerdict(history));
    }
  });
});

/**
 * This function gives the history of a run of a correct store. Each client sends one operation after the other. Each operation
 * takes effect at one time between its call and its response. An open put takes effect or not, and a failed put does not.
 */
function runOf(seed: string, clients: number, each: number, keys: number): HistoryOperation[] {
  const r = random(seedOf(seed));
  const drawn = Array.from({ length: clients }, (_, client) => {
    let t = 0;
    return Array.from({ length: each }, (_unused, n) => {
      const call = t + r.int(1, 5);
      const point = call + r.int(1, 9);
      t = point + r.int(1, 9);
      const op = r.pick(["put", "get", "get", "delete"] as const);
      const result = r.next() < 0.96 ? ("ok" as const) : r.pick(["unknown", "fail"] as const);
      return { client, op, key: `k${r.int(0, keys - 1)}`, written: `${client}-${n}`, call, point, back: t, result, effect: result === "ok" || (result === "unknown" && r.next() < 0.5) };
    });
  }).flat();
  const store = new Map<string, string | null>();
  return drawn
    .sort((a, b) => a.point - b.point)
    .map(({ client, op, key, written, call, back, result, effect }): HistoryOperation => {
      if (effect && op !== "get") store.set(key, op === "put" ? written : null);
      const value = op === "put" ? { value: written } : op === "get" ? { value: store.get(key) ?? null } : {};
      return { client, op, key, ...value, call, ...(result === "unknown" ? {} : { return: back }), result };
    });
}

describe("a run of a store", () => {
  it("is linearizable for a correct store, and a stale read at its end makes only its key illegal", () => {
    for (let i = 0; i < 40; i++) {
      const history = runOf(`run/${i}`, 6, 100, 3);
      expect(historyVerdict(history)).toMatchObject({ result: "Ok", illegal: [], undecided: [] });
      const end = Math.max(...history.map((each) => Number(each.return ?? each.call)));
      const late = (client: number, at: number, rest: Pick<HistoryOperation, "op" | "value">): HistoryOperation => ({ client, key: "k1", call: end + at, return: end + at + 1, result: "ok", ...rest });
      const stale = [late(0, 1, { op: "put", value: "old" }), late(0, 3, { op: "put", value: "new" }), late(1, 5, { op: "get", value: "old" })];
      expect(historyVerdict([...history, ...stale])).toMatchObject({ result: "Illegal", illegal: ["k1"] });
    }
  });

  it("takes less than 100 steps for each operation, for 8000 and for 32,000 operations of one key", () => {
    // The search reads its clock one time in 256 steps, thus the reads count the steps with no time. A run takes about 25 steps.
    for (const each of [1000, 4000]) {
      const history = runOf("linear", 8, each, 1);
      const limit = (100 * history.length) / 256;
      let reads = 0;
      const now = () => {
        if (++reads > limit) throw new Error(`more than 100 steps for each of ${history.length} operations`);
        return 0;
      };
      expect(historyVerdict(history, { now }).result).toBe("Ok");
      expect(reads).toBeGreaterThan(history.length / 256);
    }
  });

  it("finds a stale read after 40 open puts that no get read, with a small cache", () => {
    const open = Array.from({ length: 40 }, (_, client): HistoryOperation => ({ client, op: "put", key: "x", value: `open ${client}`, call: 0, result: "unknown" }));
    const verdict = historyVerdict([...open, ...parseHistory(HISTORIES.stale)], { maxPairs: 1000 });
    expect(verdict).toMatchObject({ result: "Illegal", illegal: ["x"], operations: 43, unknown: 40 });
  });
});

describe("the limits of a search", () => {
  // Each open put and its get can come before the last get or not, thus the search meets each of the 2^18 sets of puts.
  const hard: HistoryOperation[] = [
    ...Array.from({ length: 18 }, (_, client): HistoryOperation => ({ client, op: "put", key: "x", value: `${client}`, call: 0, result: "unknown" })),
    ...Array.from({ length: 18 }, (_, client): HistoryOperation => ({ client: 20 + client, op: "get", key: "x", value: `${client}`, call: 0, return: 9, result: "ok" })),
    { client: 99, op: "get", key: "x", value: "none of them", call: 1, return: 2, result: "ok" },
    { client: 99, op: "put", key: "y", value: "1", call: 1, return: 2, result: "ok" },
  ];

  it("gives Unknown and names the key at the limit of the cache and at the limit of time", () => {
    expect(historyVerdict(hard, { maxPairs: 1000 })).toMatchObject({ result: "Unknown", illegal: [], undecided: ["x"], keys: 2 });
    let t = 0;
    expect(historyVerdict(hard, { timeoutMs: 5, now: () => t++ })).toMatchObject({ result: "Unknown", undecided: ["x"] });
    // The reads are the start of x, 6 reads of its search, and the start and one read of y.
    expect(t).toBe(9);
  });

  it("gives Illegal before Unknown, and no limit of time with the value 0", () => {
    const illegal = parseHistory(HISTORIES.stale.replaceAll('"x"', '"z"'));
    expect(historyVerdict([...hard, ...illegal], { maxPairs: 1000 })).toMatchObject({ result: "Illegal", illegal: ["z"], undecided: ["x"] });
    let t = 0;
    expect(historyVerdict(parseHistory(HISTORIES.sequential), { timeoutMs: 0, now: () => (t += 1e9) }).result).toBe("Ok");
  });

  it("refuses a limit that is not valid, also for an empty history", () => {
    for (const timeoutMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => historyVerdict([], { timeoutMs })).toThrow(RangeError);
    for (const maxPairs of [0, 1.5]) expect(() => historyVerdict([], { maxPairs })).toThrow(RangeError);
  });
});

describe("linearizable with another law", () => {
  // A counter: each operation adds 1 and gives the value before it.
  const counter = { initial: 0, step: (state: number, read: number) => (read === state ? state + 1 : undefined), key: String };

  it("orders the operations of a counter, and refuses a value that two clients get", () => {
    expect(linearizable([{ call: 0, return: 9, operation: 1 }, { call: 1, return: 8, operation: 0 }, { call: 10, return: 11, operation: 2 }], counter)).toBe("Ok");
    expect(linearizable([{ call: 0, return: 9, operation: 0 }, { call: 1, return: 8, operation: 0 }], counter)).toBe("Illegal");
    expect(linearizable([{ call: 0, return: 1, operation: 1 }, { call: 2, return: 3, operation: 0 }], counter)).toBe("Illegal");
  });

  it("lets an operation with no response stay out, also when the law never allows it", () => {
    expect(linearizable([{ call: 0, operation: 7 }, { call: 1, return: 2, operation: 0 }], counter)).toBe("Ok");
    expect(linearizable([], counter)).toBe("Ok");
  });

  it("refuses an operation that ends before its call", () => {
    expect(() => linearizable([{ call: 5, return: 4, operation: 0 }], counter)).toThrow("the operation 0 ends before its call");
    expect(() => linearizable([{ call: Number.NaN, operation: 0 }], counter)).toThrow(RangeError);
  });
});
