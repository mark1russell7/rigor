// A user that calls one function of this package must not get the top-level values of the other functions.
// This test makes the real build, with the real value of `sideEffects`, then bundles a small user of it.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { build } from "tsdown";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
let outDir = "";

/** This function bundles a user that imports `name`, and gives the output as text. The bundle holds the dependencies that it reads. */
async function bundleOf(name: string): Promise<string> {
  const result = await bundle({
    stdin: { contents: `import { ${name} } from "./index.js";\nconsole.log(${name});\n`, resolveDir: outDir },
    bundle: true,
    minify: true,
    format: "esm",
    write: false,
    logLevel: "silent",
    // The build is in a temporary folder, so the dependencies come from this package
    nodePaths: [join(packageDir, "node_modules")],
  });
  return result.outputFiles.map((file) => file.text).join("");
}

describe("the bundle of a user of this package", () => {
  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), "statistics-tree-shake-"));
    const { sideEffects } = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { sideEffects?: boolean };
    await build({ config: join(packageDir, "tsdown.config.ts"), cwd: packageDir, outDir, dts: false, publint: false, logLevel: "silent" });
    writeFileSync(join(outDir, "package.json"), JSON.stringify({ type: "module", sideEffects }));
  }, 60_000);

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  // The limits are between the bytes of this build and the bytes of a build with one file: 332 and 755, 900 and 1323, 362 and 772, 444 and 854.
  it.each([
    ["median", 540],
    ["quantile", 1100],
    ["holm", 560],
    ["wilson", 640],
  ])("%s holds no value of another function", async (name, limit) => {
    const text = await bundleOf(name);
    expect(text).not.toContain("Object.freeze");
    expect(Buffer.byteLength(text)).toBeLessThan(limit);
  });

  it("holds the frozen record when the user imports it", async () => {
    expect(await bundleOf("EMPTY_RUNNING")).toContain("Object.freeze");
  });
});
