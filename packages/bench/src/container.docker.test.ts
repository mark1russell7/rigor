// The tests of containerStart with a real Docker. Each test starts a container, so the tests run only in CI: the workflow
// bench-docker.yml pulls the image and starts `pnpm test:docker`. `pnpm test` does not run them.
import { describe, expect, it } from "vitest";
import { containerStart } from "./container.ts";

/** The image of the tests. The workflow pulls it before the tests, because `containerStart` does not pull. */
const IMAGE = process.env["RIGOR_BENCH_IMAGE"] ?? "node:26-bookworm-slim";

/** The bytes of one MiB. */
const MIB = 1024 * 1024;

/** The limits of each child: the first start of Node in a new container can take some seconds. */
const LIMITS = { timeoutMs: 120_000, maxBuffer: 1 << 20 };

/** This function gives a child that fills a buffer of `mib` MiB. The child writes the size to stdout and a word to stderr. Its exit code is 3. */
const filler = (mib: number): string[] => ["node", "-e", `const b = Buffer.alloc(${mib} * 1024 * 1024, 1); console.log(b.length); console.error("done"); process.exitCode = 3;`];

describe("containerStart in Docker", () => {
  it("gives the memory peak of a child that fills 64 MiB, with the output and the code of the child", async () => {
    const exit = await containerStart({ image: IMAGE, memory: 512 * MIB, peak: true })(filler(64), LIMITS);
    expect(exit).toMatchObject({ stdout: `${64 * MIB}\n`, stderr: "done\n", code: 3 });
    expect(exit.oomKilled).toBeUndefined();
    expect(exit.cgroupPeak).toBeGreaterThanOrEqual(64 * MIB);
    expect(exit.cgroupPeak).toBeLessThanOrEqual(512 * MIB);
  });

  it("gives oomKilled and a peak at the memory limit for a child that passes the limit", async () => {
    const exit = await containerStart({ image: IMAGE, memory: 128 * MIB, peak: true })(filler(256), LIMITS);
    expect(exit).toMatchObject({ code: 137, oomKilled: true });
    expect(exit.cgroupPeak).toBeGreaterThanOrEqual(120 * MIB);
    expect(exit.cgroupPeak).toBeLessThanOrEqual(128 * MIB);
  });

  it("gives the same output and code with no option peak, and no peak", async () => {
    const exit = await containerStart({ image: IMAGE, memory: 512 * MIB })(filler(64), LIMITS);
    expect(exit).toMatchObject({ stdout: `${64 * MIB}\n`, stderr: "done\n", code: 3 });
    expect(exit.cgroupPeak).toBeUndefined();
    expect(exit.oomKilled).toBeUndefined();
  });
});
