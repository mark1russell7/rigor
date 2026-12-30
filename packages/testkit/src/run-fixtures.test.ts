import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { childGroup } from "./child.ts";
import { tempFolders } from "./temp-folders.ts";

/**
 * The laws of the fixtures that clean up. Each case runs a test program of `node:test` that fails, in its own process.
 * After the end of that program, no folder and no child of it stays.
 */

const temp = tempFolders({ prefix: "rigor-laws-", after: afterEach });
const children = childGroup({ after: afterEach });

/** This function gives true when a process with this id exists. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** A child that writes its process id to a file and never ends by itself. */
const FOREVER = `require("node:fs").writeFileSync(process.argv[1], String(process.pid)); console.log("up"); setInterval(() => {}, 1000);`;

/** This function runs a test program with one failed test. It gives the folder and the process that the program made. */
async function runFailed(body: string): Promise<{ folder: string; pid: number; output: string }> {
  const record = temp.folder();
  const program = join(record, "failed.test.mjs");
  const source = (name: string): string => JSON.stringify(new URL(name, import.meta.url).href);
  writeFileSync(
    program,
    `import { afterEach, test } from "node:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { childGroup } from ${source("./child.ts")};
import { waitUntil } from ${source("./wait-until.ts")};
import { tempFolders } from ${source("./temp-folders.ts")};
const temp = tempFolders({ after: afterEach });
const children = childGroup({ after: afterEach });
const record = ${JSON.stringify(record)};
const forever = { command: process.execPath, args: ["-e", ${JSON.stringify(FOREVER)}, ${JSON.stringify(join(record, "pid"))}] };
const folder = () => {
  const path = temp.folder();
  writeFileSync(path + "/file", "text");
  writeFileSync(${JSON.stringify(join(record, "folder"))}, path);
};
${body}
`,
  );
  const run = await children.start({ command: process.execPath, args: ["--test", "--test-reporter=tap", program], env: { ...process.env, NODE_TEST_CONTEXT: undefined, NODE_OPTIONS: undefined } });
  const { code } = await run.ended;
  // The program failed, and it failed for its own cause
  expect(code, run.output()).toBe(1);
  return { folder: readFileSync(join(record, "folder"), "utf8"), pid: Number(readFileSync(join(record, "pid"), "utf8")), output: run.output() };
}

describe("the end of a failed test", () => {
  it("leaves no folder and no child after a failed check", async () => {
    const { folder, pid, output } = await runFailed(`test("fails", async () => {
  folder();
  const child = await children.start(forever);
  await child.line(/^up$/);
  throw new Error("the check failed");
});`);
    expect(output).toContain("the check failed");
    expect(existsSync(folder)).toBe(false);
    expect(alive(pid)).toBe(false);
  });

  it("leaves no child after a failure in the start of a server that reports no port", async () => {
    const { folder, pid, output } = await runFailed(`test("fails in a start", async () => {
  folder();
  void children.startServer({ ...forever, timeoutMs: 600000 }).catch(() => {});
  await waitUntil(() => existsSync(record + "/pid") && readFileSync(record + "/pid", "utf8") !== "", { what: "the child", timeoutMs: 30000 });
  throw new Error("the check failed in the start");
});`);
    expect(output).toContain("the check failed in the start");
    expect(existsSync(folder)).toBe(false);
    expect(alive(pid)).toBe(false);
  });
});
