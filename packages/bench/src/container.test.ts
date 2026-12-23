import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type ContainerOptions, type DiskLimit, type DiskReads, type Sidecar, MIN_CONTAINER_MEMORY, PAGE_CACHE_DROP, PEAK_SCRIPT, SAMPLE_MS, SAMPLE_SCRIPT, containerArgv, containerStart, diskOf, dropPageCache } from "./container.ts";
import type { ChildExit, StartChild, StartOptions } from "./fresh.ts";
import { OOM_ORDER_PROBE, readOomOrder } from "./oom-order.fixture.ts";

/** A target of 1011425280 bytes of memory, 2 GiB of swap and 2 CPUs, with a fixed user. */
const TARGET: ContainerOptions = {
  image: "node:24.21.0-bookworm-slim",
  memory: 1_011_425_280,
  swap: 2 * 1024 ** 3,
  cpuset: "0-1",
  mounts: ["/work", "/repo"],
  user: "1001:118",
};

interface Call {
  readonly argv: readonly string[];
  readonly options: StartOptions;
}

/** A fake start of the commands of Docker. `reply` gives the end of each command, from its argv. */
function fake(reply: (argv: readonly string[]) => Partial<ChildExit> = () => ({})): { start: StartChild; calls: Call[] } {
  const calls: Call[] = [];
  const start: StartChild = async (argv, options) => {
    calls.push({ argv, options });
    return { stdout: "", stderr: "", code: 0, ...reply(argv) };
  };
  return { start, calls };
}

describe("containerArgv", () => {
  it("gives the argv of docker run with a name, an init, no pull, no network, the limits, the mounts and the folder", () => {
    expect(containerArgv(TARGET, "box", ["node", "--expose-gc", "/repo/child.ts"], "/work/tree")).toEqual([
      "docker",
      "run",
      "--name",
      "box",
      "--init",
      "--pull",
      "never",
      "--network",
      "none",
      "--memory",
      "1011425280b",
      "--memory-swap",
      `${1_011_425_280 + 2 * 1024 ** 3}b`,
      "--cpuset-cpus",
      "0-1",
      "--user",
      "1001:118",
      "--mount",
      "type=bind,source=/work,target=/work",
      "--mount",
      "type=bind,source=/repo,target=/repo",
      "--workdir",
      "/work/tree",
      "node:24.21.0-bookworm-slim",
      "node",
      "--expose-gc",
      "/repo/child.ts",
    ]);
  });

  it("gives no swap, each CPU and the user of the image by default, and the environment and the network of the options", () => {
    const argv = containerArgv({ image: "node:24", memory: MIN_CONTAINER_MEMORY, env: { TZ: "UTC" }, network: "bridge", user: "0", docker: "/usr/bin/docker" }, "box", ["node"]);
    expect(argv.slice(0, 2)).toEqual(["/usr/bin/docker", "run"]);
    expect(argv.slice(argv.indexOf("--memory"), argv.indexOf("--memory") + 4)).toEqual(["--memory", `${MIN_CONTAINER_MEMORY}b`, "--memory-swap", `${MIN_CONTAINER_MEMORY}b`]);
    expect(argv).not.toContain("--cpuset-cpus");
    expect(argv).not.toContain("--workdir");
    expect(argv.slice(argv.indexOf("--network"), argv.indexOf("--network") + 2)).toEqual(["--network", "bridge"]);
    expect(argv.slice(argv.indexOf("--env"), argv.indexOf("--env") + 2)).toEqual(["--env", "TZ=UTC"]);
    expect(argv.slice(-2)).toEqual(["node:24", "node"]);
  });

  it("gives a cgroup namespace of the container and the shell of PEAK_SCRIPT with the name before the argv, with the option peak", () => {
    const plain = containerArgv(TARGET, "c1", ["node", "child.ts"], "/work");
    const peak = containerArgv({ ...TARGET, peak: true }, "c1", ["node", "child.ts"], "/work");
    expect(peak).toEqual([...plain.slice(0, 5), "--cgroupns", "private", ...plain.slice(5, -2), "/bin/sh", "-c", PEAK_SCRIPT, "c1", "node", "child.ts"]);
    expect(containerArgv({ ...TARGET, peak: false }, "c1", ["node"])).toEqual(containerArgv(TARGET, "c1", ["node"]));
    expect(() => containerArgv({ ...TARGET, peak: "yes" as unknown as boolean }, "c1", ["node"])).toThrow("the option peak is true or false, not \"yes\".");
  });

  it("gives the shell of SAMPLE_SCRIPT with the name and the interval in seconds before the argv, with the option sampleMs", () => {
    const peak = containerArgv({ ...TARGET, peak: true }, "c1", ["node", "child.ts"], "/work");
    const at = peak.indexOf(PEAK_SCRIPT);
    for (const [ms, seconds] of [[100, "0.1"], [10, "0.01"], [1500, "1.5"], [60_000, "60"]] as const) {
      const sampled = containerArgv({ ...TARGET, peak: true, sampleMs: ms }, "c1", ["node", "child.ts"], "/work");
      expect(sampled).toEqual([...peak.slice(0, at), SAMPLE_SCRIPT, "c1", seconds, "node", "child.ts"]);
    }
    expect(SAMPLE_MS).toEqual({ min: 10, max: 60_000 });
  });

  it("refuses a sampleMs that is not a whole number from 10 to 60000, or that has no option peak", () => {
    for (const ms of [9, 0, -1, 60_001, 1.5, Number.NaN]) {
      expect(() => containerArgv({ ...TARGET, peak: true, sampleMs: ms }, "c1", ["node"]), String(ms)).toThrow(`the sampleMs is a whole number from 10 to 60000, not ${ms}.`);
    }
    for (const peak of [undefined, false]) {
      expect(() => containerArgv({ ...TARGET, ...(peak === undefined ? {} : { peak }), sampleMs: 100 }, "c1", ["node"])).toThrow("the option sampleMs needs peak: true.");
      expect(() => containerStart({ ...TARGET, ...(peak === undefined ? {} : { peak }), sampleMs: 100 })).toThrow("the option sampleMs needs peak: true.");
    }
  });

  it("gives --interactive after the init only for an interactive child, also with the option peak", () => {
    const plain = containerArgv(TARGET, "c1", ["node", "child.ts"], "/work");
    expect(containerArgv(TARGET, "c1", ["node", "child.ts"], "/work", true)).toEqual([...plain.slice(0, 5), "--interactive", ...plain.slice(5)]);
    expect(containerArgv(TARGET, "c1", ["node", "child.ts"], "/work", false)).toEqual(plain);
    const peak = containerArgv({ ...TARGET, peak: true }, "c1", ["node"]);
    expect(containerArgv({ ...TARGET, peak: true }, "c1", ["node"], undefined, true)).toEqual([...peak.slice(0, 5), "--interactive", ...peak.slice(5)]);
  });

  it("refuses each bad option with a RangeError", () => {
    const bad: Partial<ContainerOptions>[] = [
      { image: "" },
      { image: "node 24" },
      { memory: MIN_CONTAINER_MEMORY - 1 },
      { memory: 1.5e9 + 0.5 },
      { swap: -1 },
      { cpuset: "0..1" },
      { mounts: ["work"] },
      { mounts: ["/a:b"] },
      { mounts: ["/a,b"] },
      { env: { "1X": "y" } },
      { network: "a b" },
      { user: "runner" },
    ];
    for (const each of bad) expect(() => containerArgv({ ...TARGET, ...each }, "box", ["node"])).toThrow(RangeError);
    expect(() => containerStart({ ...TARGET, memory: 0 })).toThrow(/the memory is a whole number of bytes/);
  });

  it("puts the limits of each disk after the CPU set and before the user, in the order of the disks and of the four flags", () => {
    const disks = [
      { device: "/dev/sda", writeOps: 300, readBytes: 5_242_880 },
      { device: "/dev/nvme0n1", readOps: 1500, writeBytes: 1_048_576 },
      { device: "/dev/dm-0", readBytes: 1, readOps: 2, writeBytes: 3, writeOps: 4 },
    ];
    const argv = containerArgv({ ...TARGET, disks }, "box", ["node"]);
    const from = argv.indexOf("--cpuset-cpus") + 2;
    expect(argv.slice(from, argv.indexOf("--user"))).toEqual([
      "--device-read-bps",
      "/dev/sda:5242880",
      "--device-write-iops",
      "/dev/sda:300",
      "--device-read-iops",
      "/dev/nvme0n1:1500",
      "--device-write-bps",
      "/dev/nvme0n1:1048576",
      "--device-read-bps",
      "/dev/dm-0:1",
      "--device-read-iops",
      "/dev/dm-0:2",
      "--device-write-bps",
      "/dev/dm-0:3",
      "--device-write-iops",
      "/dev/dm-0:4",
    ]);
    // With no CPU set, the limits of the disks follow the swap.
    const { cpuset: _cpuset, ...rest } = TARGET;
    const plain = containerArgv({ ...rest, disks: [{ device: "/dev/sda", readBytes: 7 }] }, "box", ["node"]);
    expect(plain.slice(plain.indexOf("--memory-swap") + 2, plain.indexOf("--user"))).toEqual(["--device-read-bps", "/dev/sda:7"]);
    expect(containerArgv(TARGET, "box", ["node"]).filter((item) => item.startsWith("--device-"))).toEqual([]);
    expect(containerArgv({ ...TARGET, disks: [] }, "box", ["node"])).toEqual(containerArgv(TARGET, "box", ["node"]));
  });

  it("refuses a bad device, a disk with no limit, a limit that is not a whole number of 1 or more, and two entries of one device", () => {
    const argv = (disks: readonly DiskLimit[]) => () => containerArgv({ ...TARGET, disks }, "box", ["node"]);
    for (const device of ["sda", "/dev/", "/dev/sd a", "/dev/sda:1", "/dev/a,b", "/sys/sda", " /dev/sda"]) {
      expect(argv([{ device, readBytes: 1 }])).toThrow(/^containerStart: the device of a disk is a path in \/dev/);
    }
    expect(argv([{ device: "/dev/sda" }])).toThrow(new RangeError("containerStart: the disk /dev/sda has no limit. Give readBytes, readOps, writeBytes or writeOps."));
    for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      for (const key of ["readBytes", "readOps", "writeBytes", "writeOps"] as const) {
        expect(argv([{ device: "/dev/sda", [key]: value }])).toThrow(new RangeError(`containerStart: the ${key} of the disk /dev/sda is a whole number of 1 or more, not ${value}.`));
      }
    }
    expect(argv([{ device: "/dev/sda", readBytes: 1 }, { device: "/dev/sdb", readBytes: 1 }, { device: "/dev/sda", writeBytes: 1 }])).toThrow(/^containerStart: two disks have the device \/dev\/sda\./);
    expect(() => containerStart({ ...TARGET, disks: [{ device: "/dev/sda", readOps: 0 }] })).toThrow(RangeError);
  });
});

/** The device number of a major and a minor number, as `gnu_dev_makedev` of glibc gives it. */
function makedev(major: bigint, minor: bigint): bigint {
  return ((major & 0xfffn) << 8n) | ((major & ~0xfffn) << 32n) | (minor & 0xffn) | ((minor & ~0xffn) << 12n);
}

/** A fake file system for `diskOf`: the device of each path, the links of `/sys`, and the files and folders. */
function fakeSys(devices: Record<string, bigint | number>, links: Record<string, string>, files: Record<string, string>): { read: DiskReads; reads: string[] } {
  const reads: string[] = [];
  const folders = new Set(Object.keys(files).flatMap((file) => file.split("/").map((_, i, parts) => parts.slice(0, i).join("/"))));
  const read: DiskReads = {
    stat: (path) => {
      const dev = devices[path];
      if (dev === undefined) throw new Error(`ENOENT: ${path}`);
      return { dev };
    },
    realpath: (path) => links[path] ?? path,
    readFile: (path) => {
      reads.push(path);
      const text = files[path];
      if (text === undefined) throw new Error(`ENOENT: ${path}`);
      return text;
    },
    exists: (path) => path in links || path in files || folders.has(path),
  };
  return { read, reads };
}

const SATA = "/sys/devices/pci0000:00/0000:00:1f.2/ata1/host0/target0:0:0/0:0:0:0/block/sda";
const NVME = "/sys/devices/pci0000:00/0000:00:1d.0/0000:3d:00.0/nvme/nvme0/nvme0n1";

describe("diskOf", () => {
  const { read, reads } = fakeSys(
    { "/work": makedev(8n, 1n), "/srv": Number(makedev(259n, 0n)), "/far": makedev(5000n, 300_000n), "/tmp": makedev(0n, 47n), "/odd": makedev(8n, 16n) },
    { "/sys/dev/block/8:1": `${SATA}/sda1`, "/sys/dev/block/259:0": NVME, "/sys/dev/block/5000:300000": "/sys/devices/virtual/block/dm-7", "/sys/dev/block/8:16": "/sys/devices/virtual/block/sdb" },
    {
      [`${SATA}/uevent`]: "MAJOR=8\nMINOR=0\nDEVNAME=sda\nDEVTYPE=disk\n",
      [`${SATA}/sda1/partition`]: "1\n",
      [`${SATA}/sda1/uevent`]: "MAJOR=8\nMINOR=1\nDEVNAME=sda1\nDEVTYPE=partition\nPARTN=1\n",
      [`${NVME}/uevent`]: "MAJOR=259\nMINOR=0\nDEVNAME=nvme0n1\nDEVTYPE=disk\n",
      "/sys/devices/virtual/block/dm-7/uevent": "MAJOR=5000\nMINOR=300000\nDEVNAME=dm-7\nDEVTYPE=disk\n",
      "/sys/devices/virtual/block/sdb/uevent": "MAJOR=8\nMINOR=16\nDEVTYPE=disk\n",
    },
  );

  it("gives the whole disk of a path on a partition, from the parent folder of the entry of the partition", () => {
    expect(diskOf("/work", read)).toBe("/dev/sda");
    expect(reads.at(-1)).toBe(`${SATA}/uevent`);
  });

  it("gives the disk of a path on a whole disk, also from a device number that is a number", () => {
    expect(diskOf("/srv", read)).toBe("/dev/nvme0n1");
    expect(reads.at(-1)).toBe(`${NVME}/uevent`);
  });

  it("decodes the high bits of the major and the minor number", () => {
    expect(diskOf("/far", read)).toBe("/dev/dm-7");
  });

  it("refuses a device with no entry in /sys/dev/block, and a disk with no DEVNAME line", () => {
    expect(() => diskOf("/tmp", read)).toThrow("diskOf: the path /tmp is on the device 0:47, and /sys/dev/block/0:47 does not exist.");
    expect(() => diskOf("/odd", read)).toThrow("diskOf: the file /sys/devices/virtual/block/sdb/uevent of the device 8:16 of the path /odd has no DEVNAME line.");
    expect(() => diskOf("/none", read)).toThrow("ENOENT: /none");
  });
});

describe("dropPageCache", () => {
  it("runs the command of the drop with a time limit of 60 s", async () => {
    expect(PAGE_CACHE_DROP).toEqual(["sudo", "-n", "sh", "-c", "sync && echo 3 > /proc/sys/vm/drop_caches"]);
    expect(Object.isFrozen(PAGE_CACHE_DROP)).toBe(true);
    const { start, calls } = fake();
    await dropPageCache(start);
    expect(calls).toEqual([{ argv: PAGE_CACHE_DROP, options: { timeoutMs: 60_000, maxBuffer: 1 << 16 } }]);
  });

  it("throws with the tail of stderr when the command fails, takes too long or does not start", async () => {
    const denied = fake(() => ({ code: 1, stderr: "sudo: a password is required\n" }));
    await expect(dropPageCache(denied.start)).rejects.toThrow("dropPageCache: the drop of the page cache exited with the code 1. The tail of stderr: sudo: a password is required");
    await expect(dropPageCache(fake(() => ({ code: null, timedOut: true })).start)).rejects.toThrow("dropPageCache: the drop of the page cache took more than 60000 ms. The tail of stderr: (empty)");
    await expect(dropPageCache(fake(() => ({ code: null })).start)).rejects.toThrow("stopped on a signal");
    await expect(dropPageCache(fake(() => ({ code: null, error: "spawn sudo ENOENT" })).start)).rejects.toThrow("dropPageCache: the drop of the page cache failed: spawn sudo ENOENT.");
    const throws: StartChild = async () => {
      throw new Error("no start");
    };
    await expect(dropPageCache(throws)).rejects.toThrow("dropPageCache: the drop of the page cache did not start: no start");
  });
});

describe("containerStart", () => {
  it("starts the child in a container with the limits of the child, then reads OOMKilled and removes the container", async () => {
    const { start, calls } = fake((argv) => (argv[1] === "run" ? { stdout: '{"ms":5}\n' } : argv[1] === "inspect" ? { stdout: "false\n" } : {}));
    const exit = await containerStart({ ...TARGET, start })(["node", "child.ts"], { timeoutMs: 9000, maxBuffer: 1024, cwd: "/work/tree" });
    expect(exit).toEqual({ stdout: '{"ms":5}\n', stderr: "", code: 0 });
    expect(calls.map((call) => call.argv[1])).toEqual(["run", "inspect", "rm"]);
    const name = calls[0]!.argv[3]!;
    expect(name).toMatch(new RegExp(`^rigor-bench-${process.pid}-\\d+$`));
    expect(calls[0]!.argv).toContain("/work/tree");
    // The folder of the child is the folder in the container. The command docker run starts in the folder of this process.
    expect(calls[0]!.options).toEqual({ timeoutMs: 9000, maxBuffer: 1024 });
    expect(calls[1]!.argv).toEqual(["docker", "inspect", "--format", "{{.State.OOMKilled}}", name]);
    expect(calls[2]!.argv).toEqual(["docker", "rm", "--force", name]);
  });

  it("gives the input of a child to docker run with --interactive, and gives no input to the commands after the child", async () => {
    const bytes = Uint8Array.from([123, 10, 0, 255]);
    for (const input of ['{"jsonrpc":"2.0","id":1}\n', "", bytes]) {
      const { start, calls } = fake();
      await containerStart({ ...TARGET, start })(["node", "server.ts"], { timeoutMs: 9000, maxBuffer: 1024, cwd: "/work", input });
      expect(calls.map((call) => call.argv[1])).toEqual(["run", "inspect", "rm"]);
      expect(calls[0]!.argv.slice(4, 6)).toEqual(["--init", "--interactive"]);
      expect(calls[0]!.options).toEqual({ timeoutMs: 9000, maxBuffer: 1024, input });
      expect(calls[0]!.options.input).toBe(input);
      for (const after of calls.slice(1)) expect(after.options.input).toBeUndefined();
    }
    // Only the child gets the input: the start of a sidecar and its command ready get none.
    const withSidecar = fake((argv) => (argv[1] === "inspect" && argv[3]!.includes("Running") ? { stdout: "true false 0\n" } : {}));
    const sidecars: Sidecar[] = [{ argv: ["node", "fake.ts"], memory: MIN_CONTAINER_MEMORY, ready: ["true"] }];
    expect(await containerStart({ ...TARGET, sidecars, start: withSidecar.start })(["node"], { timeoutMs: 1, maxBuffer: 1, input: "x" })).toMatchObject({ code: 0 });
    const marked = withSidecar.calls.filter((call) => call.argv.includes("--interactive") || call.options.input !== undefined);
    expect(marked).toHaveLength(1);
    expect(marked[0]!.argv).toContain("--interactive");
    expect(marked[0]!.argv).not.toContain("--detach");
    expect(marked[0]!.options.input).toBe("x");
    const none = fake();
    await containerStart({ ...TARGET, start: none.start })(["node"], { timeoutMs: 1, maxBuffer: 1 });
    expect(none.calls[0]!.argv).not.toContain("--interactive");
    expect(none.calls[0]!.options).toEqual({ timeoutMs: 1, maxBuffer: 1 });
  });

  it("gives oomKilled for a child that the memory limit stopped, and a new name to each container", async () => {
    const { start, calls } = fake((argv) => (argv[1] === "run" ? { code: 137 } : argv[1] === "inspect" ? { stdout: "true\n" } : {}));
    const child = containerStart({ ...TARGET, start });
    expect(await child(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "", code: 137, oomKilled: true });
    await child(["node"], { timeoutMs: 1, maxBuffer: 1 });
    expect(calls[0]!.argv[3]).not.toBe(calls[3]!.argv[3]);
  });

  it("keeps the end of a child when the inspect fails, and removes the container after a start that throws", async () => {
    const failed = fake((argv) => (argv[1] === "inspect" ? { code: 1, stdout: "true\n" } : { code: 3 }));
    expect(await containerStart({ ...TARGET, start: failed.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "", code: 3 });
    const calls: string[] = [];
    const throws: StartChild = async (argv) => {
      calls.push(argv[1]!);
      if (argv[1] !== "rm") throw new Error(`no ${argv[1]}`);
      return { stdout: "", stderr: "", code: 0 };
    };
    await expect(containerStart({ ...TARGET, start: throws })(["node"], { timeoutMs: 1, maxBuffer: 1 })).rejects.toThrow("no run");
    expect(calls).toEqual(["run", "inspect", "rm"]);
  });
});

describe("containerStart with the option peak", () => {
  /** A fake start whose child writes `text` to stderr, and then the text `line` of PEAK_SCRIPT with the name of its container. */
  const peakStart = (text: string, line: (name: string) => string, code = 3, oom = "false") =>
    fake((argv) => (argv[1] === "run" ? { stderr: text + line(argv[3]!), code } : argv[1] === "inspect" ? { stdout: `${oom}\n` } : {}));

  it("gives the bytes of the line of the shell, and the stderr of the child with no line, for each text of the child", async () => {
    const texts = ["", "warn", "warn\n", "\n", "a\n\nb\n", "rigor-bench-1-1 5 0\n", "\nrigor-bench-0-0 7 1\n"];
    for (const text of texts) {
      const { start, calls } = peakStart(text, (name) => `\n${name} 73400320 0\n`);
      expect(await containerStart({ ...TARGET, peak: true, start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: text, code: 3, cgroupPeak: 73_400_320 });
      expect(calls[0]!.argv).toContain(PEAK_SCRIPT);
      const none = peakStart(text, (name) => `\n${name}  \n`);
      expect(await containerStart({ ...TARGET, peak: true, start: none.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: text, code: 3 });
    }
  });

  it("takes the last line with the name, so the output of a process after the child stays, and keeps oomKilled", async () => {
    const late = peakStart("warn\n", (name) => `\n${name} 5 0\n\n${name} 1024 0\nlate\n`);
    const exit = await containerStart({ ...TARGET, peak: true, start: late.start })(["node"], { timeoutMs: 1, maxBuffer: 1 });
    expect(exit).toEqual({ stdout: "", stderr: `warn\n\n${late.calls[0]!.argv[3]!} 5 0\nlate\n`, code: 3, cgroupPeak: 1024 });
    const oom = peakStart("", (name) => `\n${name} 268435456 \n`, 137, "true");
    expect(await containerStart({ ...TARGET, peak: true, start: oom.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "", code: 137, cgroupPeak: 268_435_456, oomKilled: true });
  });

  it("gives oomKilled for a count of kills above 0, also when the field of Docker misses the kill", async () => {
    const missed = peakStart("", (name) => `\n${name} 134217728 1\n`, 137, "false");
    expect(await containerStart({ ...TARGET, peak: true, start: missed.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "", code: 137, cgroupPeak: 134_217_728, oomKilled: true });
    // A process of the child can get the kill, and the child can end with its own code.
    const worker = peakStart("", (name) => `\n${name}  2\n`, 1, "false");
    expect(await containerStart({ ...TARGET, peak: true, start: worker.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "", code: 1, oomKilled: true });
    const none = peakStart("", (name) => `\n${name} 1024 0\n`, 0, "false");
    expect(await containerStart({ ...TARGET, peak: true, start: none.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "", code: 0, cgroupPeak: 1024 });
  });

  it("keeps the stderr of a child with no whole line of the shell, with bytes that are not a safe integer, or with no option peak", async () => {
    const lines: ReadonlyArray<(name: string) => string> = [
      () => "",
      (name) => `\n${name} 1024 0`,
      (name) => `\n${name} 12x 0\n`,
      (name) => `\n${name} 1024 1x\n`,
      (name) => `\n${name} 1024\n`,
      (name) => `\n${name} 1024 0 0\n`,
      (name) => `${name} 1024 0\n`,
      (name) => `\n${name}1 1024 0\n`,
    ];
    for (const line of lines) {
      const { start, calls } = peakStart("warn", line);
      const exit = await containerStart({ ...TARGET, peak: true, start })(["node"], { timeoutMs: 1, maxBuffer: 1 });
      expect(exit).toEqual({ stdout: "", stderr: `warn${line(calls[0]!.argv[3]!)}`, code: 3 });
    }
    const huge = peakStart("warn", (name) => `\n${name} 9007199254740993 9007199254740993\n`);
    expect(await containerStart({ ...TARGET, peak: true, start: huge.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "warn", code: 3 });
    const off = peakStart("warn", (name) => `\n${name} 1024 1\n`);
    const plain = await containerStart({ ...TARGET, start: off.start })(["node"], { timeoutMs: 1, maxBuffer: 1 });
    expect(plain).toEqual({ stdout: "", stderr: `warn\n${off.calls[0]!.argv[3]!} 1024 1\n`, code: 3 });
    expect(off.calls[0]!.argv).not.toContain(PEAK_SCRIPT);
  });

  it("gives the working set of the fourth field with the option sampleMs, and no working set for an empty field", async () => {
    const sampled = { ...TARGET, peak: true, sampleMs: 50 } as const;
    const { start, calls } = peakStart("warn\n", (name) => `\n${name} 314572800 0 62914560\n`);
    expect(await containerStart({ ...sampled, start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "warn\n", code: 3, cgroupPeak: 314_572_800, cgroupWorkingSet: 62_914_560 });
    expect(calls[0]!.argv).toContain(SAMPLE_SCRIPT);
    expect(calls[0]!.argv).not.toContain(PEAK_SCRIPT);
    // A sampler that stops before its first sample gives an empty field. A kill count above 0 still gives oomKilled.
    const early = peakStart("", (name) => `\n${name} 134217728 1 \n`, 137);
    expect(await containerStart({ ...sampled, start: early.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "", code: 137, cgroupPeak: 134_217_728, oomKilled: true });
  });

  it("keeps the stderr of a sampled child whose line has three fields, or a fourth field that is not a safe integer", async () => {
    const lines: ReadonlyArray<(name: string) => string> = [(name) => `\n${name} 1024 0\n`, (name) => `\n${name} 1024 0 12x\n`, (name) => `\n${name} 1024 0 0 0\n`];
    for (const line of lines) {
      const { start, calls } = peakStart("warn", line);
      const exit = await containerStart({ ...TARGET, peak: true, sampleMs: 50, start })(["node"], { timeoutMs: 1, maxBuffer: 1 });
      expect(exit).toEqual({ stdout: "", stderr: `warn${line(calls[0]!.argv[3]!)}`, code: 3 });
    }
    const huge = peakStart("warn", (name) => `\n${name} 1024 0 9007199254740993\n`);
    expect(await containerStart({ ...TARGET, peak: true, sampleMs: 50, start: huge.start })(["node"], { timeoutMs: 1, maxBuffer: 1 })).toEqual({ stdout: "", stderr: "warn", code: 3, cgroupPeak: 1024 });
  });
});

describe("containerStart with sidecars", () => {
  // test-ports: the argv is data for a fake start, and no process binds this port
  const FAKE: Sidecar = { argv: ["node", "fake.ts", "--port", "4100"], memory: 64 * 1024 * 1024, cpuset: "2", mounts: ["/repo"], cwd: "/repo", ready: ["node", "ready.ts"], readyMs: 5000 };
  const PROXY: Sidecar = { argv: ["proxy"], image: "proxy:1", memory: MIN_CONTAINER_MEMORY };
  /** The reply of Docker to a child with sidecars that each start, are ready and still run at the end of the child. */
  const running = (argv: readonly string[]): Partial<ChildExit> =>
    argv[1] === "run" && !argv.includes("--detach")
      ? { stdout: '{"ms":5}\n' }
      : argv[1] === "inspect"
        ? { stdout: argv[3]!.includes("Running") ? "true false 0\n" : "false\n" }
        : argv[1] === "logs"
          ? { stdout: `out of ${argv[2]!}\n`, stderr: "" }
          : {};

  it("starts each sidecar and waits for it, starts the child in the network of the first sidecar, then reads and removes each container", async () => {
    const { start, calls } = fake(running);
    const exit = await containerStart({ ...TARGET, network: "lab", sidecars: [FAKE, PROXY], start })(["node", "child.ts"], { timeoutMs: 9000, maxBuffer: 1024 });
    const name = calls[0]!.argv[4]!.replace(/-sidecar-0$/, "");
    expect(name).toMatch(new RegExp(`^rigor-bench-${process.pid}-\\d+$`));
    const [first, second] = [`${name}-sidecar-0`, `${name}-sidecar-1`];
    expect(calls.map((call) => call.argv.slice(1, 3).join(" "))).toEqual([
      "run --detach",
      `exec ${first}`,
      "run --detach",
      `run --name`,
      `inspect --format`,
      `logs ${first}`,
      `inspect --format`,
      `logs ${second}`,
      "inspect --format",
      `rm --force`,
      `rm --force`,
      `rm --force`,
    ]);
    // The first sidecar has the network of the options, its own limits, and the user of the child. The second joins the first.
    expect(calls[0]!.argv).toEqual(["docker", "run", "--detach", ...containerArgv({ image: TARGET.image, memory: FAKE.memory, cpuset: "2", mounts: ["/repo"], network: "lab", user: "1001:118" }, first, FAKE.argv, "/repo").slice(2)]);
    expect(calls[1]!.argv).toEqual(["docker", "exec", first, "node", "ready.ts"]);
    expect(calls[1]!.options).toEqual({ timeoutMs: 5000, maxBuffer: 1 << 16 });
    expect(calls[2]!.argv).toContain(`container:${first}`);
    expect(calls[2]!.argv).toContain("proxy:1");
    expect(calls[3]!.argv).toEqual(containerArgv({ ...TARGET, network: `container:${first}` }, name, ["node", "child.ts"]));
    expect(calls[3]!.options).toEqual({ timeoutMs: 9000, maxBuffer: 1024 });
    expect(calls[5]!.options).toEqual({ timeoutMs: 60_000, maxBuffer: 1024 });
    expect(calls.slice(-3).map((call) => call.argv[3])).toEqual([name, first, second]);
    expect(exit).toEqual({ stdout: '{"ms":5}\n', stderr: "", code: 0, sidecars: [{ stdout: `out of ${first}\n`, stderr: "" }, { stdout: `out of ${second}\n`, stderr: "" }] });
  });

  it("gives a fault outside the child for a sidecar that does not start or is not ready, and starts no child after it", async () => {
    const failed = fake((argv) => (argv.includes("--detach") ? { code: 125, stderr: "no such image" } : running(argv)));
    const exit = await containerStart({ ...TARGET, sidecars: [FAKE], start: failed.start })(["node"], { timeoutMs: 1, maxBuffer: 1 });
    expect(exit).toMatchObject({ code: null, stderr: "no such image", error: "the sidecar 0 did not start: the command exited with the code 125" });
    expect(failed.calls.some((call) => call.argv[1] === "run" && !call.argv.includes("--detach"))).toBe(false);
    expect(failed.calls.filter((call) => call.argv[1] === "rm")).toHaveLength(2);
    const slow = fake((argv) => (argv[1] === "exec" ? { code: null, timedOut: true } : running(argv)));
    const late = await containerStart({ ...TARGET, sidecars: [FAKE], start: slow.start })(["node"], { timeoutMs: 1, maxBuffer: 1 });
    expect(late.error).toBe("the sidecar 0 was not ready: the command took more than 5000 ms");
    expect(late.sidecars).toEqual([{ stdout: `out of ${slow.calls[0]!.argv[4]!}\n`, stderr: "" }]);
  });

  it("gives a fault for a sidecar that stopped or passed its memory limit before the end of the child, and keeps a fault of the child", async () => {
    const endOf = async (state: string, child: Partial<ChildExit> = {}): Promise<ChildExit> => {
      const { start } = fake((argv) => (argv[1] === "inspect" && argv[3]!.includes("Running") ? { stdout: state } : argv[1] === "run" && !argv.includes("--detach") ? child : running(argv)));
      return containerStart({ ...TARGET, sidecars: [FAKE], start })(["node"], { timeoutMs: 1, maxBuffer: 1 });
    };
    expect((await endOf("false false 1\n")).error).toBe("the sidecar 0 stopped with the code 1 before the end of the child");
    expect((await endOf("false true 137\n")).error).toBe("the sidecar 0 passed its memory limit before the end of the child");
    expect((await endOf("")).error).toBe("the state of the sidecar 0 is not known");
    expect((await endOf("false false 1\n", { error: "spawn docker ENOENT" })).error).toBe("spawn docker ENOENT");
    expect((await endOf("true false 0\n")).error).toBeUndefined();
  });

  it("refuses a sidecar with no argv, a bad command ready or readyMs, and a bad limit, with the index of the sidecar", () => {
    const refused = (sidecar: Partial<Sidecar>): (() => StartChild) => () => containerStart({ ...TARGET, sidecars: [FAKE, { ...FAKE, ...sidecar } as Sidecar] });
    expect(refused({ argv: [] })).toThrow("the argv of the sidecar 1 is a list of one text or more.");
    expect(refused({ ready: [] })).toThrow("the command ready of the sidecar 1");
    expect(refused({ readyMs: 0 })).toThrow("the readyMs of the sidecar 1");
    expect(refused({ memory: 1 })).toThrow(/^containerStart: the sidecar 1: the memory is a whole number/);
    expect(refused({ mounts: ["repo"] })).toThrow("the sidecar 1: a mount is an absolute POSIX path");
  });
});

// The real shell runs SAMPLE_SCRIPT on a fake cgroup: each path of /sys/fs/cgroup points into a temporary folder. The
// child changes the fake memory.current, as a process of a container changes the real one. /bin/sh is dash on Ubuntu.
describe.skipIf(process.platform === "win32")("SAMPLE_SCRIPT in /bin/sh", () => {
  /** This function starts the script with the name box and an interval of 20 ms by default, with the paths of the cgroup in `root`. */
  const run = (root: string, child: string, input = "", interval = "0.02") =>
    spawnSync("/bin/sh", ["-c", SAMPLE_SCRIPT.replaceAll("/sys/fs/cgroup", root), "box", interval, "/bin/sh", "-c", child], { input, encoding: "utf8", timeout: 20_000 });

  /** This function makes a fake cgroup folder with the files of `files`, runs `body` with it, and removes it. */
  const withCgroup = (files: Record<string, string>, body: (root: string) => void): void => {
    const root = mkdtempSync(join(tmpdir(), "rigor-cgroup-"));
    try {
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(join(root, path, ".."), { recursive: true });
        writeFileSync(join(root, path), text);
      }
      body(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it("gives the largest sample of memory.current minus inactive_file of cgroup v2, the peak, the kills, and the code and output of the child", () => {
    const v2 = { "memory.current": "1000\n", "memory.stat": "anon 900\nfile 300\nactive_file 100\ninactive_file 200\n", "memory.peak": "5000\n", "memory.events": "low 0\nmax 2\noom 1\noom_kill 1\n" };
    withCgroup(v2, (root) => {
      const child = `echo 3000 > ${root}/memory.current; sleep 0.5; echo 1500 > ${root}/memory.current; sleep 0.1; echo out; echo err >&2; exit 3`;
      expect(run(root, child)).toMatchObject({ status: 3, stdout: "out\n", stderr: "err\n\nbox 5000 1 2800\n" });
    });
  });

  it("reads the cgroup v1 files, with total_inactive_file before inactive_file, and gives 0 for an inactive cache above the usage", () => {
    const v1 = { "memory/memory.usage_in_bytes": "4000\n", "memory/memory.stat": "cache 10\ninactive_file 100\ntotal_inactive_file 1000\n", "memory/memory.max_usage_in_bytes": "9000\n", "memory/memory.oom_control": "oom_kill_disable 0\nunder_oom 0\noom_kill 0\n" };
    withCgroup(v1, (root) => expect(run(root, "sleep 0.5")).toMatchObject({ status: 0, stdout: "", stderr: "\nbox 9000 0 3000\n" }));
    withCgroup({ ...v1, "memory/memory.usage_in_bytes": "500\n" }, (root) => expect(run(root, "sleep 0.5").stderr).toBe("\nbox 9000 0 0\n"));
  });

  it("gives one line with empty fields with no cgroup files or for a child that ends at once, and keeps the input of the child", () => {
    withCgroup({}, (root) => {
      for (const child of ["exit 0", "sleep 0.2"]) expect(run(root, child)).toMatchObject({ status: 0, stdout: "", stderr: "\nbox   \n" });
      expect(run(root, "cat", "line 1\nline 2\n")).toMatchObject({ status: 0, stdout: "line 1\nline 2\n", stderr: "\nbox   \n" });
    });
  });

  // A stop that came before the trap of the sampler ended the sampler by the signal. dash then wrote "Terminated" to the
  // stderr of the child. A builtin child ends before the sampler gets to its trap, so many of these runs stop it there.
  // A sleep that a stop did not stop kept the output open. Each run has a limit of 5 s, so such a run fails with its seed.
  it("writes no message of the shell to stderr when the stop comes before the trap of the sampler, for each seed", () => {
    const children: readonly (readonly string[])[] = [["true"], [":"], ["/bin/sh", "-c", "exit 0"]];
    withCgroup({}, (root) => {
      for (let seed = 1; seed <= 60; seed += 1) {
        const r = random(seed);
        const argv = r.pick(children);
        const interval = r.pick(["0.01", "0.02", "1", "60"]);
        const exit = spawnSync("/bin/sh", ["-c", SAMPLE_SCRIPT.replaceAll("/sys/fs/cgroup", root), "box", interval, ...argv], { encoding: "utf8", timeout: 5_000 });
        const end = { status: exit.status, stdout: exit.stdout, stderr: exit.stderr, error: exit.error?.message };
        expect(end, `seed ${seed}: ${argv.join(" ")}, ${interval} s`).toEqual({ status: 0, stdout: "", stderr: "\nbox   \n", error: undefined });
      }
    });
  });

  // A stop after the start of a sleep and before the next command ran the trap with the number of the previous sleep. The
  // new sleep then kept the output of the child open to the end of its interval. Here the sampler stops itself in that gap.
  it("stops the sleep that started just before the stop, so that no sleep keeps the output of the child open", () => {
    const gap = `sleep "$interval" & wait "$!"`;
    withCgroup({}, (root) => {
      const script = SAMPLE_SCRIPT.replaceAll("/sys/fs/cgroup", root);
      expect(script.split(gap)).toHaveLength(2);
      const stopped = script.replace(gap, `sleep "$interval" & /bin/sh -c 'kill -TERM "$PPID"'; wait "$!"`);
      const exit = spawnSync("/bin/sh", ["-c", stopped, "box", "60", "sleep", "1"], { encoding: "utf8", timeout: 5_000 });
      const end = { status: exit.status, stdout: exit.stdout, stderr: exit.stderr, error: exit.error?.message };
      expect(end).toEqual({ status: 0, stdout: "", stderr: "\nbox   \n", error: undefined });
    });
  });

  // A TERM that came just after the fork of a sleep had no effect: the new process had the trap of the sampler, and dash
  // removed the trap before the sleep started. The sleep then kept the output of the child open to the end of its interval.
  // Here the sleep ignores TERM, so each run has that order. The stop must end the sleep with a signal that it cannot ignore.
  it("stops a sleep that does not end on TERM, so that no sleep keeps the output of the child open", () => {
    const gap = `sleep "$interval" & wait "$!"`;
    withCgroup({}, (root) => {
      const script = SAMPLE_SCRIPT.replaceAll("/sys/fs/cgroup", root);
      expect(script.split(gap)).toHaveLength(2);
      const stopped = script.replace(gap, `( trap '' TERM; exec sleep "$interval" ) & /bin/sh -c 'kill -TERM "$PPID"'; wait "$!"`);
      const exit = spawnSync("/bin/sh", ["-c", stopped, "box", "60", "sleep", "1"], { encoding: "utf8", timeout: 5_000 });
      const end = { status: exit.status, stdout: exit.stdout, stderr: exit.stderr, error: exit.error?.message };
      expect(end).toEqual({ status: 0, stdout: "", stderr: "\nbox   \n", error: undefined });
    });
  });

  // A value that is not a number stopped the sampler of dash with an error on stderr, and bash read it as the name of a
  // variable. The sampler now takes only digits, and the stderr of the child gets no error of the sampler.
  it("takes no sample from a value that is not a number, and writes no error of the sampler to stderr", () => {
    for (const current of ["x\n", "-5\n", "12 34\n"]) {
      withCgroup({ "memory.current": current, "memory.stat": "inactive_file 300\n", "memory.peak": "5000\n" }, (root) => {
        expect(run(root, "sleep 0.2"), current).toMatchObject({ status: 0, stdout: "", stderr: "\nbox 5000  \n" });
      });
    }
  });

  // A shell runs a trap only after its foreground command. A sampler with a foreground sleep held the end of each child
  // back by up to one interval. The bound of 10 seconds is far above the time of the child and far below the interval.
  it("ends soon after the child with an interval of 60 seconds, with the first sample in the line", () => {
    withCgroup({ "memory.current": "700\n", "memory.stat": "inactive_file 300\n" }, (root) => {
      const begin = performance.now();
      expect(run(root, "sleep 0.3", "", "60")).toMatchObject({ status: 0, stderr: "\nbox   400\n" });
      expect(performance.now() - begin).toBeLessThan(10_000);
    });
  });

  // The memory limit can stop one more process after the child: the sampler starts a sleep before the kernel frees the
  // memory of the child. The kernel stops the process with the largest oom_score. The shell, the sampler and the sleeps had
  // the same score, so the kernel could stop the shell, and the line was lost: a child at the limit got no peak.
  // The probe is the child. It stops the process with the largest oom_score, the shell for equal scores, and then itself.
  it("keeps the line when the memory limit stops one more process after the child", () => {
    withCgroup({ "memory.peak": "5000\n", "memory.events": "oom 1\noom_kill 1\n" }, (root) => {
      const script = SAMPLE_SCRIPT.replaceAll("/sys/fs/cgroup", root);
      const exit = spawnSync("/bin/sh", ["-c", script, "box", "0.02", process.execPath, "-e", OOM_ORDER_PROBE, "stop"], { encoding: "utf8", timeout: 8_000 });
      const order = readOomOrder(exit.stdout);
      // A stop of the shell leaves its sampler with no parent, and the sampler does not stop. The test stops it.
      if (order?.sampler) {
        try {
          process.kill(order.sampler.pid, "SIGKILL");
        } catch {
          // The sampler ended.
        }
      }
      const end = { status: exit.status, line: /\nbox 5000 1 \d*\n$/.test(exit.stderr), victim: order?.victim };
      expect(end, `${exit.stdout}${exit.stderr}`).toEqual({ status: 137, line: true, victim: expect.stringMatching(/^(sampler|sleep)$/) });
    });
  });

  // The child and its processes get the oom_score_adj 1000, so the memory limit stops them first, also a small child. The
  // sampler gets the middle value between the value of the shell and 1000, so the limit stops it before the shell.
  it("gives the child the oom_score_adj 1000 and the sampler the middle value between the shell and 1000", () => {
    withCgroup({}, (root) => {
      const probe = (script: string, interval: readonly string[], mode: string) =>
        readOomOrder(spawnSync("/bin/sh", ["-c", script.replaceAll("/sys/fs/cgroup", root), "box", ...interval, process.execPath, "-e", OOM_ORDER_PROBE, mode], { encoding: "utf8", timeout: 8_000 }).stdout);
      const peak = probe(PEAK_SCRIPT, [], "peak");
      const sample = probe(SAMPLE_SCRIPT, ["0.02"], "sample");
      const shell = sample?.shell?.adj ?? Number.NaN;
      expect({ peak: [peak?.child?.adj, peak?.shell?.adj], sample: [sample?.child?.adj, sample?.sampler?.adj] }, JSON.stringify({ peak, sample })).toEqual({
        peak: [1000, shell],
        sample: [1000, shell + Math.trunc((1000 - shell) / 2)],
      });
      expect(shell).toBeLessThan(1000);
    });
  });
});
