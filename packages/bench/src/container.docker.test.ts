// The tests of containerStart with a real Docker. Each test starts a container, so the tests run only in CI: the workflow
// bench-docker.yml pulls the image and starts `pnpm test:docker`. `pnpm test` does not run them.
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { containerStart } from "./container.ts";
import { OOM_ORDER_PROBE, readOomOrder } from "./oom-order.fixture.ts";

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

  it("gives the input of a child to its process in the container, also through the shell of the options peak and sampleMs", async () => {
    const input = '{"jsonrpc":"2.0","id":1,"method":"initialize"}\nline 2\n';
    const echo = ["node", "-e", "process.stdin.pipe(process.stdout)"];
    for (const shell of [{ peak: false }, { peak: true }, { peak: true, sampleMs: 50 }]) {
      const exit = await containerStart({ image: IMAGE, memory: 256 * MIB, ...shell })(echo, { ...LIMITS, input });
      expect(exit, JSON.stringify(shell)).toMatchObject({ stdout: input, stderr: "", code: 0 });
    }
    const count = ["node", "-e", "let n = 0; process.stdin.on('data', (c) => { n += c.length; }).on('end', () => console.log(n));"];
    expect(await containerStart({ image: IMAGE, memory: 256 * MIB })(count, LIMITS)).toMatchObject({ stdout: "0\n", code: 0 });
  });

  it("gives a working set of 64 MiB or more, and not more than the peak, for a child that holds 64 MiB", async () => {
    const hold = ["node", "-e", "const b = Buffer.alloc(64 * 1024 * 1024, 1); setTimeout(() => { console.log(b.length); process.exitCode = 3; }, 1000);"];
    const exit = await containerStart({ image: IMAGE, memory: 512 * MIB, peak: true, sampleMs: 50 })(hold, LIMITS);
    expect(exit).toMatchObject({ stdout: `${64 * MIB}\n`, stderr: "", code: 3 });
    expect(exit.cgroupWorkingSet).toBeGreaterThanOrEqual(64 * MIB);
    expect(exit.cgroupWorkingSet).toBeLessThanOrEqual(exit.cgroupPeak!);
  });

  // A file that the child writes once is in the page cache of the cgroup, on the inactive list. memory.peak counts it, and
  // the working set does not. The child writes in chunks of 1 MiB, so its own heap stays small.
  it("gives a working set far below the peak for a child that writes 256 MiB to a file", async () => {
    const write = [
      "node",
      "-e",
      "const fs = require('node:fs'); const fd = fs.openSync('/tmp/cache', 'w'); const chunk = Buffer.alloc(1024 * 1024, 1); for (let i = 0; i < 256; i += 1) fs.writeSync(fd, chunk); fs.closeSync(fd); setTimeout(() => {}, 1000);",
    ];
    const exit = await containerStart({ image: IMAGE, memory: 512 * MIB, peak: true, sampleMs: 50 })(write, LIMITS);
    expect(exit).toMatchObject({ stderr: "", code: 0 });
    expect(exit.cgroupPeak).toBeGreaterThanOrEqual(256 * MIB);
    expect(exit.cgroupWorkingSet).toBeLessThan(exit.cgroupPeak! - 128 * MIB);
  });

  it("gives oomKilled and a peak through the sampler for a child that passes the limit", async () => {
    const exit = await containerStart({ image: IMAGE, memory: 128 * MIB, peak: true, sampleMs: 20 })(filler(256), LIMITS);
    expect(exit).toMatchObject({ code: 137, oomKilled: true });
    expect(exit.cgroupPeak).toBeGreaterThanOrEqual(120 * MIB);
    if (exit.cgroupWorkingSet !== undefined) expect(exit.cgroupWorkingSet).toBeLessThanOrEqual(exit.cgroupPeak!);
  });

  // The memory limit can stop one more process after the child: the sampler starts a sleep before the kernel frees the
  // memory of the child. A stop of the shell or of the init lost the line, so runs in CI gave the code 137 with no peak.
  // The probe is the child. It stops the process with the largest oom_score, the shell for equal scores, and then itself.
  it("keeps the line of the peak when the memory limit stops one more process of the container after the child", async () => {
    const exit = await containerStart({ image: IMAGE, memory: 128 * MIB, peak: true, sampleMs: 20 })(["node", "-e", OOM_ORDER_PROBE, "stop"], LIMITS);
    const order = readOomOrder(exit.stdout);
    const end = { code: exit.code, peak: exit.cgroupPeak !== undefined, child: order?.child?.adj, victim: order?.victim };
    expect(end, JSON.stringify(exit)).toEqual({ code: 137, peak: true, child: 1000, victim: expect.stringMatching(/^(sampler|sleep)$/) });
  });

  // The probe of this class of fault: the memory limit stops a process of the shell, and the line of the peak is lost.
  // Each seed gives a limit, a size above it and an interval. A failure gives the seed and the whole end, with its stderr.
  it("gives oomKilled and a peak at the limit in each seeded run of a child that passes the limit with the sampler", async () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const r = random(seed);
      const limit = r.pick([64, 96, 128]);
      const size = limit * r.pick([2, 3]);
      const sampleMs = r.pick([10, 20, 50]);
      const exit = await containerStart({ image: IMAGE, memory: limit * MIB, peak: true, sampleMs })(filler(size), LIMITS);
      const end = { code: exit.code, oomKilled: exit.oomKilled, peak: exit.cgroupPeak !== undefined && exit.cgroupPeak >= (limit - 8) * MIB };
      expect(end, `seed ${seed}: ${limit} MiB, ${size} MiB, ${sampleMs} ms: ${JSON.stringify(exit)}`).toEqual({ code: 137, oomKilled: true, peak: true });
    }
  });

  it("gives the same output and code with no option peak, and no peak", async () => {
    const exit = await containerStart({ image: IMAGE, memory: 512 * MIB })(filler(64), LIMITS);
    expect(exit).toMatchObject({ stdout: `${64 * MIB}\n`, stderr: "done\n", code: 3 });
    expect(exit.cgroupPeak).toBeUndefined();
    expect(exit.oomKilled).toBeUndefined();
  });
});
