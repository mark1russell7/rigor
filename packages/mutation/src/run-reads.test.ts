import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "./run.ts";

/** The count of the reads of each source file, and of the lists of each folder. */
const counts = vi.hoisted(() => new Map<string, number>());

vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  const counted = <A extends unknown[], R>(kind: string, read: (...args: A) => R) =>
    (...args: A): R => {
      const key = `${kind} ${String(args[0]).replaceAll("\\", "/")}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return read(...args);
    };
  return { ...real, readFileSync: counted("read", real.readFileSync as (...args: unknown[]) => unknown), readdirSync: counted("list", real.readdirSync as (...args: unknown[]) => unknown) };
});

let root = "";
const put = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rigor-mutation-reads-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** This function starts the gate of `size` packages that share one folder, and gives the largest count of each kind. */
async function readsOfGate(size: number): Promise<{ read: number; list: number }> {
  const names = Array.from({ length: size }, (_, i) => `p${String(i)}`);
  put("mutation.json", JSON.stringify({ packages: Object.fromEntries(names.map((name) => [name, { dir: "site", mutate: [`src/${name}.ts`], gate: 80 }])) }));
  const testFiles = Object.fromEntries(names.map((name) => [`src/${name}.test.ts`, { tests: [{ id: "1", name: "t" }] }]));
  for (const name of names) {
    put(`site/src/${name}.ts`, "export const a = 1;\n");
    put(`site/src/${name}.test.ts`, `import "./${name}.ts";\n`);
    const mutant = { status: "Killed", mutatorName: "BooleanLiteral", location: { start: { line: 1 } } };
    put(`reports/mutation-${name}/mutation.json`, JSON.stringify({ files: { [`src/${name}.ts`]: { mutants: [mutant] } }, testFiles }));
  }
  counts.clear();
  let text = "";
  const code = await runCli(["scores", ...names, "--reports", "reports", "--test-files"], { cwd: root, stdout: (t) => (text += t), stderr: (t) => (text += t) });
  expect(code, text).toBe(0);
  const most = (kind: string, of: (path: string) => boolean): number => Math.max(...[...counts].flatMap(([key, n]) => (key.startsWith(`${kind} `) && of(key) ? [n] : [])));
  return { read: most("read", (key) => /^p\d+(\.test)?\.ts$/.test(basename(key))), list: most("list", (key) => key.endsWith("/site/src")) };
}

describe("the reads of a gate", () => {
  it("reads each file and lists each folder as many times for eight packages of one folder as for one", async () => {
    const one = await readsOfGate(1);
    expect(one.read).toBe(1);
    expect(await readsOfGate(8)).toEqual(one);
  });
});
