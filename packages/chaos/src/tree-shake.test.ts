// A user of the schedules or of the fault plans must not get the checkers of histories in a bundle. This test makes the real
// build, with the real value of `sideEffects`, then bundles a small user of it.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { build } from "tsdown";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
let outDir = "";

/** This function bundles a user that imports `name`, and gives the output as text. The packages of the dependencies stay out. */
async function bundleOf(name: string): Promise<string> {
  const contents = `import { ${name} } from "./index.js";\nconsole.log(${name});\n`;
  const result = await bundle({ stdin: { contents, resolveDir: outDir }, bundle: true, minify: true, format: "esm", write: false, logLevel: "silent", external: ["@mark1russell7/*"] });
  return result.outputFiles.map((file) => file.text).join("");
}

describe("the bundle of a user of this package", () => {
  beforeAll(async () => {
    // The folder is in the package, thus the build finds its dependencies.
    outDir = mkdtempSync(join(packageDir, "node_modules", ".tree-shake-"));
    const { sideEffects } = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { sideEffects?: boolean };
    await build({ config: join(packageDir, "tsdown.config.ts"), cwd: packageDir, outDir, dts: false, publint: false, logLevel: "silent" });
    writeFileSync(join(outDir, "package.json"), JSON.stringify({ type: "module", sideEffects }));
  }, 60_000);

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  // Each limit is between the bytes of this build and the bytes of a build with no `sideEffects: false`.
  it.each([
    ["schedule", 1230],
    ["faultPlan", 3240],
    ["stopPlan", 1860],
    ["measureLoad", 1560],
  ])("%s holds no checker of histories, and stays below its limit of bytes", async (name, limit) => {
    const text = await bundleOf(name);
    expect(text).not.toContain("ends before its call");
    expect(Buffer.byteLength(text)).toBeLessThan(limit);
  });

  it.each([
    ["historyVerdict", 4020],
    ["transactionVerdict", 4430],
  ])("%s holds the search, and stays below its limit of bytes", async (name, limit) => {
    const text = await bundleOf(name);
    expect(text).toContain("ends before its call");
    expect(Buffer.byteLength(text)).toBeLessThan(limit);
  });
});
