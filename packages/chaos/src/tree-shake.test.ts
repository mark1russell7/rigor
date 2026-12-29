// A user of the schedules or of the fault plans must not get the checkers of histories in a bundle. This test makes the real
// build, with the real value of `sideEffects`, then bundles a small user of it.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { build } from "tsdown";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const { sideEffects: declared } = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { sideEffects?: boolean };
let outDir = "";

/** This function writes the package file of the build. The bundler reads `sideEffects` from it. */
const writePackage = (sideEffects: boolean | undefined): void => writeFileSync(join(outDir, "package.json"), JSON.stringify({ type: "module", sideEffects }));

/** This function bundles a user that imports `name`, and gives the output as text. The packages of the dependencies stay out. */
async function bundleOf(name: string, sideEffects = declared): Promise<string> {
  writePackage(sideEffects);
  const contents = `import { ${name} } from "./index.js";\nconsole.log(${name});\n`;
  const result = await bundle({ stdin: { contents, resolveDir: outDir }, bundle: true, minify: true, format: "esm", write: false, logLevel: "silent", external: ["@mark1russell7/*"] });
  return result.outputFiles.map((file) => file.text).join("");
}

describe("the bundle of a user of this package", () => {
  beforeAll(async () => {
    // The folder is in the package, thus the build finds its dependencies.
    outDir = mkdtempSync(join(packageDir, "node_modules", ".tree-shake-"));
    await build({ config: join(packageDir, "tsdown.config.ts"), cwd: packageDir, outDir, dts: false, publint: false, logLevel: "silent" });
  }, 60_000);

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  // The same tools make both bundles, thus a new version of a tool does not change the answer.
  it.each(["schedule", "faultPlan", "stopPlan", "measureLoad"])("%s holds no checker of histories, and no code of the start of another module", async (name) => {
    const text = await bundleOf(name);
    expect(text).not.toContain("ends before its call");
    expect(text.length).toBeLessThan((await bundleOf(name, true)).length);
  });

  it.each(["historyVerdict", "transactionVerdict"])("%s holds the search, and no code of the start of another module", async (name) => {
    const text = await bundleOf(name);
    expect(text).toContain("ends before its call");
    expect(text.length).toBeLessThan((await bundleOf(name, true)).length);
  });
});
