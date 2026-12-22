#!/usr/bin/env node
// The bin `rigor-flip`. The work is in flip-run.ts, so a test can give fake reads.
import { appendFile, readFile } from "node:fs/promises";
import { FlipFileError, runFlips } from "./flip-run.ts";

// A stop in a run with a fault must put the files back, so a signal goes to the runner and does not end the process
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort(new Error(`The signal ${signal} stopped the flip.`)));

try {
  const summaryFile = process.env["GITHUB_STEP_SUMMARY"];
  process.exitCode = await runFlips(process.argv.slice(2), {
    read: (path) => readFile(path, "utf8"),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    options: { signal: stop.signal },
    ...(summaryFile === undefined || summaryFile === "" ? {} : { summary: (markdown: string) => appendFile(summaryFile, markdown) }),
  });
} catch (error) {
  process.stderr.write(`rigor-flip: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = error instanceof FlipFileError ? 2 : 1;
}
