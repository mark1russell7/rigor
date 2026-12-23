#!/usr/bin/env node
// The bin `rigor-gate-line`. The work is in gate-line-cli.ts, so a test can start the same command.
import { fileChunks } from "./file-chunks.ts";
import { gateLineCli } from "./gate-line-cli.ts";

process.exitCode = await gateLineCli(process.argv.slice(2), {
  readFile: (path) => fileChunks(path),
  readStdin: () => fileChunks(0),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
});
