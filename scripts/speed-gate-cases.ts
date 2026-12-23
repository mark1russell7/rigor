// The cases of the speed gate of this repository: the hot functions of rigor-generators and rigor-statistics. Each case loads
// its function from the checkout of its arm, so the base arm times the code of the base commit. The inputs come from this file.

import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { SpeedArm, SpeedCase } from "../packages/bench/src/speed-gate.ts";
import { random } from "../packages/generators/src/random.ts";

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
  "quantileSummary of 1000 values": caseOf<Statistics, "quantileSummary">(STATISTICS, "quantileSummary", (quantileSummary) => {
    const values = numbers("speed-gate/values", 1000);
    return () => quantileSummary(values);
  }),
  "bootstrapMedianRatio of 2 samples of 20": caseOf<Statistics, "bootstrapMedianRatio">(STATISTICS, "bootstrapMedianRatio", (bootstrapMedianRatio) => {
    const a = numbers("speed-gate/a", 20).map((x) => 1 + x);
    const b = numbers("speed-gate/b", 20).map((x) => 1 + x);
    return () => bootstrapMedianRatio(a, b, { seed: 1 });
  }),
};
