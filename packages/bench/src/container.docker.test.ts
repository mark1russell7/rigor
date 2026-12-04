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

  // The field OOMKilled of Docker comes from an event that can come after the end of the child. A run in CI gave the code
  // 137 with no OOMKilled. The count `oom_kill` of the cgroup has no such race, so each of 10 runs gives oomKilled.
  it("gives oomKilled and a peak at the memory limit in each of 10 runs of a child that passes the limit", async () => {
    const start = containerStart({ image: IMAGE, memory: 128 * MIB, peak: true });
    for (let run = 0; run < 10; run += 1) {
      const exit = await start(filler(256), LIMITS);
      expect(exit, `run ${run}`).toMatchObject({ code: 137, oomKilled: true });
      expect(exit.cgroupPeak, `run ${run}`).toBeGreaterThanOrEqual(120 * MIB);
      expect(exit.cgroupPeak, `run ${run}`).toBeLessThanOrEqual(128 * MIB);
    }
  });

  it("gives the input of a child to its process in the container, also through the shell of the option peak", async () => {
    const input = '{"jsonrpc":"2.0","id":1,"method":"initialize"}\nline 2\n';
    const echo = ["node", "-e", "process.stdin.pipe(process.stdout)"];
    for (const peak of [false, true]) {
      const exit = await containerStart({ image: IMAGE, memory: 256 * MIB, peak })(echo, { ...LIMITS, input });
      expect(exit, `peak ${peak}`).toMatchObject({ stdout: input, stderr: "", code: 0 });
    }
    const count = ["node", "-e", "let n = 0; process.stdin.on('data', (c) => { n += c.length; }).on('end', () => console.log(n));"];
    expect(await containerStart({ image: IMAGE, memory: 256 * MIB })(count, LIMITS)).toMatchObject({ stdout: "0\n", code: 0 });
  });

  it("gives the same output and code with no option peak, and no peak", async () => {
    const exit = await containerStart({ image: IMAGE, memory: 512 * MIB })(filler(64), LIMITS);
    expect(exit).toMatchObject({ stdout: `${64 * MIB}\n`, stderr: "done\n", code: 3 });
    expect(exit.cgroupPeak).toBeUndefined();
    expect(exit.oomKilled).toBeUndefined();
  });
});
