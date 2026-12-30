// The cases of the speed gate of this repository: the hot functions of rigor-generators, rigor-statistics and rigor-chaos. Each case loads
// its function from the checkout of its arm, so the base arm times the code of the base commit. The inputs come from this file.

import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { SpeedArm, SpeedCase } from "../packages/bench/src/speed-gate.ts";
import { runOf, transactionsOf } from "../packages/chaos/src/history.fixture.ts";
import { random } from "../packages/generators/src/random.ts";

type Chaos = typeof import("../packages/chaos/src/index.ts");
type Generators = typeof import("../packages/generators/src/index.ts");
type Statistics = typeof import("../packages/statistics/src/index.ts");

/** A module of a checkout. An older commit can have no function with a name of the module of this commit. */
type Loaded<T> = { readonly [K in keyof T]?: T[K] };

/** This function gives a case: it loads a package from the checkout, takes a function by name, and makes the call to time. */
function caseOf<T, K extends keyof T>(file: string, name: K, call: (fn: NonNullable<T[K]>) => () => unknown): SpeedCase {
  return async (root): Promise<SpeedArm | undefined> => {
    const loaded = (await import(pathToFileURL(join(root, file)).href)) as Loaded<T>;
    const fn = loaded[name];
    if (fn === undefined || fn === null) return undefined;
    const run = call(fn);
    return { run, hash: createHash("sha256").update(JSON.stringify(run())).digest("hex") };
  };
}

const CHAOS = "packages/chaos/src/index.ts";
const GENERATORS = "packages/generators/src/index.ts";
const STATISTICS = "packages/statistics/src/index.ts";

/** This function gives `count` seeded numbers from 0 to 1. */
function numbers(seed: string, count: number): number[] {
  const r = random(seed);
  return Array.from({ length: count }, () => r.next());
}

/** This function gives 100 nested records, as a program hashes them. */
function records(): unknown[] {
  const r = random("speed-gate/records");
  return Array.from({ length: 100 }, (_, i) => ({
    id: `record-${i}`,
    version: r.int(1, 9),
    meta: { source: { name: `source-${r.int(1, 40)}`, region: `region-${r.int(1, 12)}` }, tags: Array.from({ length: 4 }, () => `tag-${r.int(1, 200)}`), note: null },
    values: Array.from({ length: 5 }, (_, j) => ({ name: `value-${j}`, amount: r.int(-5000, 5000) / 100, flags: { checked: j % 2 === 0 } })),
  }));
}

/**
 * This function gives a good response record in the shape of a large sweep: 100 dimensions, 60 of them with a condition,
 * 10 measures and two folds with predictions. A parser that makes the text of an error for each good point is 3 times slower on it.
 */
function sweepRecord(count: number): unknown {
  const r = random("speed-gate/sweep");
  const dimension = (i: number): object => {
    const common = { id: `dimension-${i}`, label: `Dimension ${i}`, unit: "", ...(i < 40 ? {} : { when: { dimension: `dimension-${2 * (i % 5)}`, levels: ["a", "b"] } }) };
    return i % 2 === 0 ? { ...common, kind: "categorical", levels: ["a", "b", "c", "d"] } : { ...common, kind: "continuous", range: [0, 1] };
  };
  const measures = Array.from({ length: 10 }, (_, i) => ({ id: `measure-${i}`, label: `Measure ${i}`, unit: "", direction: "lower", range: [0, 1] }));
  const points = Array.from({ length: count }, (_, i) => {
    const values: Record<string, unknown> = {};
    for (let d = 0; d < 100; d += 1) {
      const absent = d >= 40 && !["a", "b"].includes(values[`dimension-${2 * (d % 5)}`] as string);
      values[`dimension-${d}`] = absent ? null : d % 2 === 0 ? r.pick(["a", "b", "c", "d"]) : r.next();
    }
    return { id: `point-${i}`, group: `group-${i >> 2}`, values, measures: Object.fromEntries(measures.map(({ id }) => [id, r.next()])) };
  });
  const folds = [0, 1].map((fold) => {
    const held = points.filter((_, i) => (i >> 2) % 2 === fold).map(({ id }) => id);
    const each = (value: () => unknown): object => Object.fromEntries(measures.map(({ id }) => [id, value()]));
    return { heldOut: held, errors: each(() => ({ n: held.length, mae: 0.25, rmse: 0.3, baselineMae: 0.25 })), predictions: each(() => Object.fromEntries(held.map((id) => [id, 0.5]))) };
  });
  const models = measures.map(({ id }) => ({ kind: "ridge", measure: id, scale: "linear", lambda: 1, inputs: [], intercept: 0.5, terms: [] }));
  return { schema: "response-records/1", name: "sweep", dimensions: Array.from({ length: 100 }, (_, i) => dimension(i)), measures, points, models, folds };
}

/** The cases of the speed gate, by id. */
export const SPEED_CASES: Readonly<Record<string, SpeedCase>> = {
  "canonicalJson of 100 records": caseOf<Generators, "canonicalJson">(GENERATORS, "canonicalJson", (canonicalJson) => {
    const docs = records();
    return () => canonicalJson(docs);
  }),
  "sha256Hex of 64 KiB": caseOf<Generators, "sha256Hex">(GENERATORS, "sha256Hex", (sha256Hex) => {
    const text = JSON.stringify(numbers("speed-gate/text", 4000)).slice(0, 65_536);
    return () => sha256Hex(text);
  }),
  "random with 1000 draws": caseOf<Generators, "random">(GENERATORS, "random", (seeded) => () => {
    const r = seeded("speed-gate/draws");
    let sum = 0;
    for (let i = 0; i < 1000; i += 1) sum += r.int(0, 1000);
    return sum;
  }),
  "coveringArray of 8 dimensions": caseOf<Generators, "coveringArray">(GENERATORS, "coveringArray", (coveringArray) => () => coveringArray([4, 4, 3, 3, 3, 2, 2, 2], random("speed-gate/covering"))),
  "coveringArray of 8 dimensions with 3 rules": caseOf<Generators, "coveringArray">(GENERATORS, "coveringArray", (coveringArray) => {
    // Each rule names 2 dimensions by level, so the search of the rules runs for each candidate row.
    const forbid = [[[0], [1]], [undefined, [0, 2], [1]], [undefined, undefined, undefined, [2], undefined, [0]]];
    return () => coveringArray([4, 4, 3, 3, 3, 2, 2, 2], random("speed-gate/covering-rules"), { forbid });
  }),
  "quantileSummary of 1000 values": caseOf<Statistics, "quantileSummary">(STATISTICS, "quantileSummary", (quantileSummary) => {
    const values = numbers("speed-gate/values", 1000);
    return () => quantileSummary(values);
  }),
  "bootstrapMedianRatio of 2 samples of 20": caseOf<Statistics, "bootstrapMedianRatio">(STATISTICS, "bootstrapMedianRatio", (bootstrapMedianRatio) => {
    const a = numbers("speed-gate/a", 20).map((x) => 1 + x);
    const b = numbers("speed-gate/b", 20).map((x) => 1 + x);
    return () => bootstrapMedianRatio(a, b, { seed: 1 });
  }),
  "parseResponseRecord of 400 points": caseOf<Statistics, "parseResponseRecord">(STATISTICS, "parseResponseRecord", (parseResponseRecord) => {
    const record = sweepRecord(400);
    const first = parseResponseRecord(record);
    if (!first.ok) throw new Error(`The record of this case is not good: ${JSON.stringify(first.faults.slice(0, 3))}`);
    return () => parseResponseRecord(record).ok;
  }),
  "historyVerdict of 2000 operations": caseOf<Chaos, "historyVerdict">(CHAOS, "historyVerdict", (historyVerdict) => {
    const history = runOf("speed-gate/history", { clients: 8, each: 250, keys: 2 });
    return () => historyVerdict(history);
  }),
  "transactionVerdict of 400 transactions": caseOf<Chaos, "transactionVerdict">(CHAOS, "transactionVerdict", (transactionVerdict) => {
    const history = transactionsOf("speed-gate/transactions", { clients: 6, each: 67, keys: 8 });
    return () => transactionVerdict(history);
  }),
};
