#!/usr/bin/env node
// The bin `rigor-pinned`. The work is in pinned-cli.ts, so a test can start the same command.
import { appendFileSync, readFileSync } from "node:fs";
import { pinnedCli } from "./pinned-cli.ts";

process.exitCode = await pinnedCli(process.argv.slice(2), {
  readFile: (path) => readFileSync(path, "utf8"),
  appendFile: (path, text) => appendFileSync(path, text),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
});
