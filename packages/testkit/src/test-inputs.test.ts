// The trace of the files that a test reads: in the process of the test, in its children, and in a real run of vitest.
import { execFile, execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it, onTestFinished } from "vitest";
import { TEST_INPUTS_FORMAT, type TestInputs, pathFromRoot, testInputsSettings, traceChildren } from "./test-inputs.ts";

const CHILD = new URL("./test-inputs-child.ts", import.meta.url).href;
const SETUP = fileURLToPath(new URL("./test-inputs-setup.ts", import.meta.url));

/** A repository of a test, with a folder for the records outside of it. */
function repository(files: Record<string, string>): { root: string; out: string; env: Record<string, string | undefined>; records: () => TestInputs[] } {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "test-inputs-")));
  onTestFinished(() => rmSync(top, { recursive: true, force: true }));
  const root = join(top, "repo");
  const out = join(top, "records");
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const env: Record<string, string | undefined> = { PATH: process.env["PATH"] };
  traceChildren(env, { folder: out, root }, "a.test.ts", CHILD);
  return { root, out, env, records: () => readdirSync(out).map((name) => JSON.parse(readFileSync(join(out, name), "utf8")) as TestInputs) };
}

const run = (root: string, env: Record<string, string | undefined>, file: string): string => execFileSync(process.execPath, [file], { cwd: root, env, encoding: "utf8" });

describe("testInputsSettings", () => {
  it("gives nothing with no folder, and refuses a folder with no root", () => {
    expect(testInputsSettings({})).toBeUndefined();
    expect(testInputsSettings({ CI_TEST_INPUTS: "", GITHUB_WORKSPACE: "/w" })).toBeUndefined();
    expect(testInputsSettings({ CI_TEST_INPUTS: "/out", GITHUB_WORKSPACE: "/w" })).toEqual({ folder: "/out", root: "/w" });
    expect(testInputsSettings({ CI_TEST_INPUTS: "/out", CI_TEST_INPUTS_ROOT: "/r", GITHUB_WORKSPACE: "/w" })?.root).toBe("/r");
    expect(() => testInputsSettings({ CI_TEST_INPUTS: "/out" })).toThrow("GITHUB_WORKSPACE");
  });
});

describe("pathFromRoot", () => {
  it("gives a path from the root, and nothing for a path outside, in .git or in an installed package", () => {
    const { root } = repository({ "packages/b/x.json": "{}", "node_modules/c/x.json": "{}", "..data/x": "" });
    symlinkSync(join(root, "packages/b"), join(root, "node_modules/b"));
    expect(pathFromRoot(root, join(root, "packages/b/x.json"))).toBe("packages/b/x.json");
    expect(pathFromRoot(root, join(root, "node_modules/b/x.json"))).toBe("packages/b/x.json");
    expect(pathFromRoot(root, join(root, "node_modules/c/x.json"))).toBeUndefined();
    expect(pathFromRoot(root, join(root, ".git/HEAD"))).toBeUndefined();
    expect(pathFromRoot(root, join(root, "..", "other"))).toBeUndefined();
    expect(pathFromRoot(root, join(root, "..data/x"))).toBe("..data/x");
    expect(pathFromRoot(root, root)).toBe("");
  });
});

describe("the trace of a child process", () => {
  it("records each form of a read, a lookup and a list, with each module, and no write", () => {
    const { root, env, records } = repository({
      "main.mjs": `
        import fs, { readFileSync, createReadStream, existsSync, readdirSync, writeFileSync, openSync, globSync } from "node:fs";
        import { readFile, readdir } from "node:fs/promises";
        import { promisify } from "node:util";
        import "./dep.mjs";
        readFileSync("sync.txt");
        fs.readFileSync(new URL("./url.txt", import.meta.url));
        readFileSync(Buffer.from("buffer.txt"));
        await readFile("promise.txt");
        await promisify(fs.readFile)("callback.txt");
        for await (const part of createReadStream("stream.txt")) part;
        existsSync("missing.txt");
        readdirSync("flat");
        await readdir("deep", { recursive: true });
        globSync("glob/*.txt");
        writeFileSync("written.txt", "x");
        openSync("opened.txt", "w");
      `,
      "dep.mjs": 'import { createRequire } from "node:module"; createRequire(import.meta.url)("./old.cjs");',
      "old.cjs": "module.exports = 1;",
      ...Object.fromEntries(["sync", "url", "buffer", "promise", "callback", "stream", "flat/a", "deep/one/two/a", "glob/a"].map((name) => [`${name}.txt`, "x"])),
    });
    run(root, env, "main.mjs");
    const [record, ...others] = records();
    expect(others).toEqual([]);
    expect(record).toMatchObject({ format: TEST_INPUTS_FORMAT, test: "a.test.ts" });
    const files = record?.files ?? [];
    expect(files).toEqual(expect.arrayContaining(["main.mjs", "dep.mjs", "old.cjs", "sync.txt", "url.txt", "buffer.txt", "promise.txt", "callback.txt", "stream.txt", "missing.txt"]));
    expect(files).not.toContain("written.txt");
    expect(files).not.toContain("opened.txt");
    expect(record?.folders).toEqual(expect.arrayContaining(["flat", "deep", "deep/one", "deep/one/two", "glob"]));
    expect(files).toEqual([...files].sort());
  });

  it("gives the trace to a child of a child", () => {
    const { root, env, records } = repository({
      "main.mjs": 'import { execFileSync } from "node:child_process"; execFileSync(process.execPath, ["inner.mjs"]);',
      "inner.mjs": 'import { readFileSync } from "node:fs"; readFileSync("data.txt");',
      "data.txt": "x",
    });
    run(root, env, "main.mjs");
    expect(records().map((record) => record.test)).toEqual(["a.test.ts", "a.test.ts"]);
    expect(records().flatMap((record) => record.files)).toEqual(expect.arrayContaining(["main.mjs", "inner.mjs", "data.txt"]));
  });

  it("has a record of a server that a signal stops", async () => {
    const { root, env, records } = repository({
      "server.mjs": 'import { readFileSync } from "node:fs"; readFileSync("data.txt"); setTimeout(() => console.log("ready"), 600); setInterval(() => {}, 1000);',
      "data.txt": "x",
    });
    const child = spawn(process.execPath, ["server.mjs"], { cwd: root, env, stdio: ["ignore", "pipe", "inherit"] });
    onTestFinished(() => void child.kill("SIGKILL"));
    await new Promise((done) => child.stdout.once("data", done));
    child.kill("SIGKILL");
    await new Promise((done) => child.once("exit", done));
    expect(records().flatMap((record) => record.files)).toContain("data.txt");
  });

  it("names the test of node --test by its main file, and writes no record with no folder", () => {
    const { root, out, env, records } = repository({
      "test/one.test.mjs": 'import { readFileSync } from "node:fs"; import { test } from "node:test"; test("reads", () => void readFileSync("data.txt"));',
      "data.txt": "x",
    });
    delete env["CI_TEST_INPUTS_TEST"];
    execFileSync(process.execPath, ["--test", "test/one.test.mjs"], { cwd: root, env });
    expect(records().map((record) => record.test)).toEqual(["test/one.test.mjs"]);
    expect(records()[0]?.files).toEqual(expect.arrayContaining(["data.txt", "test/one.test.mjs"]));
    rmSync(out, { recursive: true });
    delete env["CI_TEST_INPUTS"];
    run(root, env, "test/one.test.mjs");
    expect(() => readdirSync(out)).toThrow("ENOENT");
  });
});

describe("the setup file of vitest", () => {
  it("writes a record for each test file, with the reads at import time and the reads of its children", async () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    const work = mkdtempSync(join(root, "test/inputs-"));
    onTestFinished(() => rmSync(work, { recursive: true, force: true }));
    const name = work.slice(root.length).replaceAll("\\", "/");
    const write = (file: string, text: string): void => writeFileSync(join(work, file), text);
    write("one.txt", "1");
    write("two.txt", "2");
    write("inner.mjs", 'import { readFileSync } from "node:fs"; readFileSync(new URL("./two.txt", import.meta.url));');
    write(
      "one.test.ts",
      `import { execFileSync } from "node:child_process"; import { readFileSync } from "node:fs"; import { expect, it } from "vitest";
       const text = readFileSync(new URL("./one.txt", import.meta.url), "utf8");
       it("reads", () => { expect(text).toBe("1"); execFileSync(process.execPath, [new URL("./inner.mjs", import.meta.url).pathname]); });`,
    );
    write("two.test.ts", 'import { existsSync } from "node:fs"; import { expect, it } from "vitest"; it("looks", () => expect(existsSync(new URL("./none.txt", import.meta.url))).toBe(false));');
    write("vitest.config.ts", `export default { test: { setupFiles: [${JSON.stringify(SETUP)}], include: ["*.test.ts"], maxWorkers: 1, isolate: false } };`);
    const out = join(work, "records");
    const env: Record<string, string | undefined> = { ...process.env, CI_TEST_INPUTS: out, CI_TEST_INPUTS_ROOT: root };
    for (const key of Object.keys(env)) if (key.startsWith("VITEST")) delete env[key];
    await promisify(execFile)(process.execPath, [join(root, "node_modules/vitest/vitest.mjs"), "run", "--root", work], { cwd: work, env });
    const records = readdirSync(out).map((file) => JSON.parse(readFileSync(join(out, file), "utf8")) as TestInputs);
    const filesOf = (test: string): string[] => records.filter((record) => record.test === `${name}/${test}`).flatMap((record) => record.files);
    expect(filesOf("one.test.ts")).toEqual(expect.arrayContaining([`${name}/one.txt`, `${name}/inner.mjs`, `${name}/two.txt`]));
    expect(filesOf("one.test.ts")).not.toContain(`${name}/none.txt`);
    // The two files share one worker, so the trace of the second file starts empty.
    expect(filesOf("two.test.ts")).toContain(`${name}/none.txt`);
    expect(filesOf("two.test.ts")).not.toContain(`${name}/one.txt`);
  });
});
