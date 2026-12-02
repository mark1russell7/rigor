#!/usr/bin/env node
// The bin `rigor-rigs`. It reads the files of GitHub with the GitHub CLI `gh`, thus the job gives a token in GH_TOKEN.
// The work is in rigs-run.ts, so a test can give fake reads.
import { execFile } from "node:child_process";
import { appendFile, readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { runRigs } from "./rigs-run.ts";

const run = promisify(execFile);

try {
  const summaryFile = process.env["GITHUB_STEP_SUMMARY"];
  process.exitCode = await runRigs(process.argv.slice(2), {
    read: async (source, ref) => {
      const query = ref === undefined ? "" : `?ref=${encodeURIComponent(ref)}`;
      const { stdout } = await run("gh", ["api", "-H", "Accept: application/vnd.github.raw", `repos/${source.repo}/contents/${source.path}${query}`], { maxBuffer: 1 << 24 });
      return stdout;
    },
    readLocal: (path) => readFile(path, "utf8"),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    env: process.env,
    ...(summaryFile === undefined || summaryFile === "" ? {} : { summary: (markdown: string) => appendFile(summaryFile, markdown) }),
  });
} catch (error) {
  process.stderr.write(`rigor-rigs: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
