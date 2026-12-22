import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type StampOsRead, type StampOsRow, stampOsFindings, withInjectedFault } from "./stamp-os-compare.ts";
import { readStampOs } from "./stamp-os.ts";

const row = (code: string, data = "d", engines = "e"): StampOsRow => ({ hash: `${code}${data}${engines}`, parts: { code, data, engines, bundler: "esbuild@1.0.0", node: "any" }, inputs: ["lib/old.cjs", "sub/entry.ts"] });

const read = (platform: string): StampOsRead => ({
  platform,
  rows: { checkout: row("real"), tree: row("c"), "flip-code": row("c2"), "flip-data": row("c", "d2"), "flip-engine": row("c", "d", "e2") },
});

describe("the compare of two reads", () => {
  it("has no finding when two operating systems agree and each flip moved", () => {
    expect(stampOsFindings(read("linux"), read("win32"))).toEqual([]);
  });

  it("reads two reads of one operating system as a fault", () => {
    expect(stampOsFindings(read("linux"), read("linux"))).toEqual(["both reads come from linux"]);
  });

  it("reads the injected fault", () => {
    expect(stampOsFindings(read("linux"), withInjectedFault(read("win32")))).toEqual(["tree: the part code differs"]);
  });

  it("names a hash that differs, and an input with a backslash", () => {
    const other = read("win32");
    const found = stampOsFindings(read("linux"), { ...other, rows: { ...other.rows, checkout: { ...row("real"), hash: "other", inputs: ["lib\\old.cjs", "sub/entry.ts"] } } });
    expect(found).toEqual(["checkout: the hash differs", "checkout: the inputs differ", "checkout: the input lib\\old.cjs has a backslash"]);
  });

  it("names a row that only one read has", () => {
    const { checkout: _left, ...rest } = read("win32").rows;
    expect(stampOsFindings(read("linux"), { platform: "win32", rows: rest })).toEqual(["checkout: one read has no such row"]);
  });

  it("names a flip that did not move, on each read", () => {
    const stuck = (platform: string): StampOsRead => {
      const plain = read(platform);
      return { ...plain, rows: { ...plain.rows, "flip-data": row("c") } };
    };
    expect(stampOsFindings(stuck("linux"), stuck("win32"))).toEqual([
      "flip-data on linux: the hash did not move",
      "flip-data on linux: the part data did not move",
      "flip-data on win32: the hash did not move",
      "flip-data on win32: the part data did not move",
    ]);
  });

  it("refuses a fault in a read with no row tree", () => {
    expect(() => withInjectedFault({ platform: "linux", rows: {} })).toThrow(/no row tree/);
  });
});

describe("the command compare of scripts/stamp-os.ts", () => {
  it("runs in a checkout with no installed package, as the job Stamp compare does", () => {
    const repository = fileURLToPath(new URL("../../../", import.meta.url));
    const root = mkdtempSync(join(tmpdir(), "stamp-compare-"));
    try {
      writeFileSync(join(root, "package.json"), '{"type":"module"}');
      cpSync(join(repository, "scripts/stamp-os.ts"), join(root, "scripts/stamp-os.ts"));
      cpSync(join(repository, "packages/bench/src"), join(root, "packages/bench/src"), { recursive: true });
      const compare = (left: StampOsRead, right: StampOsRead) => {
        writeFileSync(join(root, "a.json"), JSON.stringify(left));
        writeFileSync(join(root, "b.json"), JSON.stringify(right));
        return spawnSync(process.execPath, ["scripts/stamp-os.ts", "compare", "a.json", "b.json"], { cwd: root, encoding: "utf8" });
      };
      const same = compare(read("linux"), read("win32"));
      expect(same.stderr).not.toContain("ERR_MODULE_NOT_FOUND");
      expect(same.stdout).toContain("linux against win32: 0 findings. The copy with a fault: 1 findings.");
      expect(same.status).toBe(0);
      expect(compare(read("linux"), withInjectedFault(read("win32"))).status).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("a read on this computer", () => {
  it("gives the rows, and the line ends of the other operating system keep each row", async () => {
    const repository = fileURLToPath(new URL("../../../", import.meta.url));
    const here = await readStampOs(repository, "linux");
    const crlf = await readStampOs(repository, "win32");
    expect(Object.keys(here.rows).sort()).toEqual(["checkout", "flip-code", "flip-data", "flip-engine", "tree"]);
    expect(stampOsFindings(here, crlf)).toEqual([]);
  }, 60_000);
});
