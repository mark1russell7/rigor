#!/usr/bin/env node
/**
 * The read of the Vitest config for `scores --test-files`. The CLI starts this file in the folder of a package, in a
 * new process: `node matched.ts <request> <out>`. The request is a `MatchedRequest` as JSON. The script loads the
 * Vitest that the folder resolves, and that Vitest finds the test files of its config. The script writes a
 * `MatchedResult` as JSON to `<out>`. It starts no test file.
 *
 * Vitest gets the options that the runner of Stryker gives it. The script gives no `root`, because an explicit root
 * replaces the `root` of the config.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { MatchedRequest, MatchedResult } from "./load.ts";

const [requestFile, out] = process.argv.slice(2);
if (requestFile === undefined || out === undefined) throw new Error("matched.ts takes <request> <out>");
const { configFile, dir } = JSON.parse(readFileSync(requestFile, "utf8")) as MatchedRequest;
const cwd = process.cwd();
const write = (result: MatchedResult): void => {
  writeFileSync(out, `${JSON.stringify(result)}\n`);
};

try {
  const entry = createRequire(join(cwd, "package.json")).resolve("vitest/node");
  const vitestNode = (await import(pathToFileURL(entry).href)) as typeof import("vitest/node");
  const vitest = await vitestNode.createVitest("test", {
    watch: false,
    coverage: { enabled: false },
    ...(configFile === undefined ? {} : { config: configFile }),
    ...(dir === undefined ? {} : { dir }),
  });
  try {
    const specifications = await vitest.globTestSpecifications();
    write({ files: [...new Set(specifications.map((s) => relative(cwd, s.moduleId).replaceAll("\\", "/")))].toSorted() });
  } finally {
    await vitest.close();
  }
  process.exitCode = 0;
} catch (e) {
  write({ error: e instanceof Error ? e.message : String(e) });
}
