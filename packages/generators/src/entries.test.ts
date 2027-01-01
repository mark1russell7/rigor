// Each subject of this package has its own entry. The root entry has the seeded random numbers, and it keeps the names of the
// other subjects as deprecated exports for one version.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as covering from "./covering.ts";
import * as designs from "./entries/designs.ts";
import * as distributions from "./entries/distributions.ts";
import * as probability from "./entries/probability.ts";
import * as hash from "./hash.ts";
import * as root from "./index.ts";
import * as recorded from "./recorded.ts";
import * as shrink from "./shrink.ts";

const ENTRIES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = { covering, designs, distributions, hash, probability, recorded, shrink };
const ROOT: Readonly<Record<string, unknown>> = { ...root };

/** The names that the root entry keeps: the source, the draws and the seeds. */
const RANDOM = ["deriveSeed", "fnv1a32", "mulberry32", "plackettLuceOrder", "random", "randomOf", "seedOf", "seedsFrom", "stablePick", "wideRandom"];

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  exports: Record<string, string>;
  publishConfig: { exports: Record<string, unknown> };
};

describe("the entries of the package", () => {
  it("are in the two export maps of the package", () => {
    const paths = [".", ...Object.keys(ENTRIES).map((name) => `./${name}`), "./package.json"].sort();
    expect(Object.keys(packageJson.exports).sort()).toEqual(paths);
    expect(Object.keys(packageJson.publishConfig.exports).sort()).toEqual(paths);
  });

  it("have each name of the root entry that is not a seeded random number, in one entry only", () => {
    const names = Object.values(ENTRIES).flatMap((entry) => Object.keys(entry));
    expect(new Set(names).size).toBe(names.length);
    expect(Object.keys(ROOT).sort()).toEqual([...names, ...RANDOM].sort());
  });

  it.each(Object.entries(ENTRIES))("the root entry gives the same values as the entry %s", (_, entry) => {
    for (const [name, value] of Object.entries(entry)) expect(ROOT[name], name).toBe(value);
  });
});
