import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { speedChild } from "../packages/bench/src/speed-gate.ts";
import { SPEED_CASES } from "./speed-gate-cases.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const QUICK = { samples: 1, targetMs: 0.01, warmMs: 0 };

for (const id of Object.keys(SPEED_CASES)) {
  test(`the case "${id}" gives a time and a stable hash with the code of this checkout`, async () => {
    const read = async (): Promise<{ ms: number; hash: string }> => JSON.parse(await speedChild(["--case", id], SPEED_CASES, { ...QUICK, root: ROOT })) as { ms: number; hash: string };
    const first = await read();
    assert.ok(first.ms > 0);
    assert.match(first.hash, /^[0-9a-f]{64}$/);
    assert.equal((await read()).hash, first.hash);
  });
}

test("a checkout with no function of the case gives a skip line", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigor-speed-cases-"));
  try {
    for (const name of ["chaos", "generators", "statistics"]) {
      mkdirSync(join(root, "packages", name, "src"), { recursive: true });
      writeFileSync(join(root, "packages", name, "src", "index.ts"), "export {};\n");
    }
    for (const id of Object.keys(SPEED_CASES)) assert.ok("skipped" in (JSON.parse(await speedChild(["--case", id], SPEED_CASES, { root })) as object), id);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the child times the code of the folder where it starts", () => {
  const id = Object.keys(SPEED_CASES)[0]!;
  const out = execFileSync(process.execPath, [join(ROOT, "scripts/speed-gate-child.ts"), "--case", id], { cwd: ROOT, encoding: "utf8" });
  assert.ok((JSON.parse(out) as { ms: number }).ms > 0);
});
