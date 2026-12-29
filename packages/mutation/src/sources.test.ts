import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { strykerPlugins } from "@stryker-mutator/vitest-runner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "./run.ts";
import { isSetupOfStryker } from "./sandbox.ts";

let root = "";
let out = "";
let err = "";
const run = (...argv: string[]): Promise<number> => runCli(argv, { cwd: root, stdout: (t) => (out += t), stderr: (t) => (err += t) });
const put = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
/** This function gives the output of a command, and starts the next one with no output. */
const take = async (...argv: string[]): Promise<{ readonly code: number; readonly out: string; readonly err: string }> => {
  out = "";
  err = "";
  const code = await run(...argv);
  return { code, out, err };
};

/** The setup file of the installed Vitest runner, with its own disable comment. A stopped run leaves a copy of it. */
const SETUP_TEXT = readFileSync(join(dirname(createRequire(import.meta.url).resolve("@stryker-mutator/vitest-runner/package.json")), "dist/src/stryker-setup.js"), "utf8");

/** This function gives the name that the installed Vitest runner gives its setup file in the worker `worker`. */
function setupNameOf(worker: string | undefined): string {
  vi.stubEnv("STRYKER_MUTATOR_WORKER", worker);
  interface Runner {
    readonly localSetupFile: string;
  }
  const injector = {
    provideValue: () => injector,
    injectClass: (Made: new (...args: unknown[]) => Runner) => new Made({}, {}, "ns"),
  };
  const factory = (strykerPlugins[0] as unknown as { readonly factory: (from: typeof injector) => Runner }).factory;
  return basename(factory(injector).localSetupFile);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rigor-left-over-"));
  const lib = { dir: "packages/lib", mutate: ["**/*.ts", "**/*.js", "!**/*.test.ts"], parts: { core: ["src/core/**/*.ts"], rest: ["src/*.ts"] }, stryker: { inPlace: true, tempDirName: "mutants" } };
  put("mutation.json", JSON.stringify({ packages: { lib, all: { dir: ".", mutate: ["packages/*/src/**/*.ts"] } } }));
  put("packages/lib/src/a.ts", "// Stryker disable next-line all: an equivalent mutant\nexport const a = 1;\n");
  put("packages/lib/src/core/c.ts", "export const c = 3;\n");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("a file that a stopped Stryker run left behind", () => {
  // The name comes from the installed runner, so an update of Stryker with a new name makes this test red.
  it("has the name that the installed Vitest runner gives", () => {
    for (const worker of [undefined, "0", "7", "12"]) expect(isSetupOfStryker(setupNameOf(worker))).toBe(true);
    for (const name of ["stryker-setup.js", "stryker-setup-1.ts", "my-stryker-setup-1.js", "stryker-setup-1.js.map", "setup.js"]) expect(isSetupOfStryker(name)).toBe(false);
    expect(SETUP_TEXT).toContain("Stryker disable");
  });

  it("does not change the count of disables, and the command names the file one time", async () => {
    expect((await take("disables", "--write")).code).toBe(0);
    const clean = await take("disables");
    expect(clean).toEqual({ code: 0, out: "disables: 1 in 1 files\n  packages/lib/src/a.ts: 1\n", err: "" });
    put(`packages/lib/${setupNameOf("1")}`, SETUP_TEXT);
    const after = await take("disables");
    expect(after).toMatchObject({ code: 0, out: clean.out });
    expect(after.err.match(/packages\/lib\/stryker-setup-1\.js/g)).toHaveLength(1);
    expect(after.err).toContain("Remove it");
    // --write does not put the comment of the file into the list.
    expect((await take("disables", "--write")).out).toBe("disables: wrote 1 comments to mutation-disables.json\n");
  });

  it("does not change the count for a file in the temporary folder of Stryker", async () => {
    await run("disables", "--write");
    put("packages/lib/mutants/backup-x1/src/a.ts", "// Stryker disable next-line all: an equivalent mutant\n");
    expect(await take("disables")).toMatchObject({ code: 0, out: "disables: 1 in 1 files\n  packages/lib/src/a.ts: 1\n" });
  });

  it("is in no part and is not a file of load-check, and each command keeps its output", async () => {
    const commands = [["list", "--runs"], ["config", "lib.core"], ["load-check"]];
    const clean: { readonly code: number; readonly out: string }[] = [];
    for (const argv of commands) clean.push(await take(...argv));
    expect(clean.map((c) => c.code)).toEqual([0, 0, 0]);
    put("packages/lib/stryker-setup-1.js", SETUP_TEXT);
    for (const [i, argv] of commands.entries()) {
      const after = await take(...argv);
      expect({ code: after.code, out: after.out }).toEqual({ code: clean[i]?.code, out: clean[i]?.out });
      expect(after.err).toContain("packages/lib/stryker-setup-1.js");
    }
  });

  it("gets a glob of its own in the config of a package with no parts, because Stryker reads the globs itself", async () => {
    put("flat.json", JSON.stringify({ packages: { flat: { dir: "packages/lib", mutate: ["**/*.js"] } } }));
    const mutateOf = async (): Promise<unknown> => (JSON.parse((await take("config", "flat", "--lane", "flat.json")).out) as { readonly mutate: unknown }).mutate;
    expect(await mutateOf()).toEqual(["**/*.js"]);
    put("packages/lib/stryker-setup-1.js", SETUP_TEXT);
    expect(await mutateOf()).toEqual(["**/*.js", "!stryker-setup-1.js"]);
  });

  it("does not come into a copy from the temporary folder of a package", async () => {
    const lib = { dir: "packages/lib", mutate: ["src/**/*.ts"], stryker: { tempDirName: "mutants" } };
    const pair = { dir: "lane", mutate: ["work/**/*.ts"], copies: [{ from: "packages/lib", to: "work" }] };
    put("copies.json", JSON.stringify({ packages: { lib, pair }, disables: "copies-disables.json" }));
    put("lane/package.json", "{}\n");
    await run("disables", "--write", "--lane", "copies.json");
    const clean = await take("disables", "--lane", "copies.json");
    expect(clean.code).toBe(0);
    put("packages/lib/mutants/backup-x1/src/a.ts", "// Stryker disable next-line all: an equivalent mutant\n");
    expect(await take("disables", "--lane", "copies.json")).toEqual(clean);
    expect(existsSync(join(root, "lane/work/mutants"))).toBe(false);
  });

  it("is not in a copy of a folder, and the command names the file of the repository", async () => {
    const pair = { dir: "lane", mutate: ["work/**/*.ts"], copies: [{ from: "packages/lib", to: "work" }] };
    put("copies.json", JSON.stringify({ packages: { pair }, disables: "copies-disables.json" }));
    put("lane/package.json", "{}\n");
    await run("disables", "--write", "--lane", "copies.json");
    put("packages/lib/stryker-setup-0.js", SETUP_TEXT);
    const after = await take("disables", "--lane", "copies.json");
    expect(after.code).toBe(0);
    expect(after.err.match(/stryker-setup-0\.js/g)).toHaveLength(1);
    expect(after.err).toContain("packages/lib/stryker-setup-0.js");
  });
});
