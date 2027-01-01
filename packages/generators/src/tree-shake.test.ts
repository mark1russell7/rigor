// The draws of this package must not bring the recorded tables into a bundle. Each table has license text and 100 numbers.
// This test makes the real build, with the real value of `sideEffects`, then bundles a small user of it.
// It also reads the types of that build: a user sees a deprecation only when the built file has it.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { build } from "tsdown";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as covering from "./covering.ts";
import * as designs from "./entries/designs.ts";
import * as distributions from "./entries/distributions.ts";
import * as probability from "./entries/probability.ts";
import * as hash from "./hash.ts";
import * as recorded from "./recorded.ts";
import * as shrink from "./shrink.ts";

/** The texts that only the tables have: one of each table and its license. */
const TABLE_TEXTS = ["Ptolemy", "Microsoft Corporation"];

const packageDir = fileURLToPath(new URL("..", import.meta.url));
let outDir = "";

/** This function bundles a user that imports `names`, and gives the output as text. */
async function bundleOf(names: string): Promise<string> {
  const contents = `import { ${names} } from "./index.js";\nconsole.log(${names});\n`;
  const result = await bundle({
    stdin: { contents, resolveDir: outDir },
    bundle: true,
    minify: true,
    format: "esm",
    write: false,
    logLevel: "silent",
  });
  return result.outputFiles.map((file) => file.text).join("");
}

describe("the bundle of a user of this package", () => {
  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), "generators-tree-shake-"));
    const { sideEffects } = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { sideEffects?: boolean };
    await build({ config: join(packageDir, "tsdown.config.ts"), cwd: packageDir, outDir, dts: true, publint: false, logLevel: "silent" });
    writeFileSync(join(outDir, "package.json"), JSON.stringify({ type: "module", sideEffects }));
  }, 60_000);

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  it.each(["fnv1a32, random, mulberry32", "fnv1a32, mulberry32", "sampler", "seedOf, deriveSeed", "sha256Hex, canonicalJson, canonicalHash"])("%s holds no table", async (names) => {
    const text = await bundleOf(names);
    for (const own of TABLE_TEXTS) expect(text).not.toContain(own);
  });

  // Each limit is above the bytes of this build, which the README gives. A build with one file, which holds the tables, is above each limit.
  it.each([
    ["fnv1a32", 2300],
    ["random", 4200],
    ["sha256Hex", 5500],
    ["canonicalJson", 5450],
  ])("%s stays below its limit of bytes", async (name, limit) => {
    expect(Buffer.byteLength(await bundleOf(name))).toBeLessThan(limit);
  });

  it("holds a table when the user imports it", async () => {
    const text = await bundleOf("DIAGRAM_BOX_AREA, GIT_BLOB_BYTES");
    for (const own of TABLE_TEXTS) expect(text).toContain(own);
  });

  it.each(Object.entries({ covering, designs, distributions, hash, probability, recorded, shrink }))("the types of the root entry deprecate each name of the entry %s", (subject, entry) => {
    const types = readFileSync(join(outDir, "index.d.ts"), "utf8");
    const home = subject === "probability" ? "@mark1russell7/rigor-statistics" : `@mark1russell7/rigor-generators/${subject}`;
    for (const name of Object.keys(entry)) expect(types, name).toContain(`/** @deprecated Import it from \`${home}\`. */\nexport declare const ${name}:`);
  });
});
