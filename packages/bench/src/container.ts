/**
 * The start of one child in a Docker container with the limits of a target machine. The limits are its image, its memory,
 * its swap, its CPUs and the rates of its disks. Thus a bench on a large host can measure a child as it operates on a small machine.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { posix } from "node:path";
import type { ChildExit, SidecarEnd, StartChild, StartOptions } from "./child-types.ts";
import { startProcess, stderrTail } from "./start.ts";

export type { SidecarEnd } from "./child-types.ts";

/** The smallest memory limit of a container that Docker accepts: 6 MiB. */
export const MIN_CONTAINER_MEMORY: number = 6 * 1024 * 1024;

/**
 * The limits of a container on one disk of the host. Each rate is for each second. A cloud disk has such limits.
 * Docker applies them to each read and write of the container on that disk that the page cache does not serve.
 */
export interface DiskLimit {
  /** The whole disk of the host as an absolute path, for example `/dev/sda`. `diskOf` gives the disk of a folder. */
  readonly device: string;
  /** The most bytes that the container reads from the disk in each second: `--device-read-bps`. */
  readonly readBytes?: number;
  /** The most read operations of the container on the disk in each second: `--device-read-iops`. */
  readonly readOps?: number;
  /** The most bytes that the container writes to the disk in each second: `--device-write-bps`. */
  readonly writeBytes?: number;
  /** The most write operations of the container on the disk in each second: `--device-write-iops`. */
  readonly writeOps?: number;
}

/** The flag of `docker run` for each limit of a `DiskLimit`, in the order of the argv. */
const DISK_FLAGS = [
  ["readBytes", "--device-read-bps"],
  ["readOps", "--device-read-iops"],
  ["writeBytes", "--device-write-bps"],
  ["writeOps", "--device-write-iops"],
] as const;

/**
 * A container that starts before each child of `containerStart` and stops after the child. The child and the other
 * sidecars join the network of the first sidecar. Thus the child reaches a fake server of a sidecar on `127.0.0.1`.
 * The memory of the sidecar is not in the cgroup of the child.
 */
export interface Sidecar {
  /** The program of the sidecar and its arguments. The first item is the program in the image. */
  readonly argv: readonly string[];
  /** The image of the sidecar. The default is the image of the child. */
  readonly image?: string;
  /** The memory limit of the container of the sidecar, in bytes. The sidecar has no swap. */
  readonly memory: number;
  /** The CPUs of the host for the sidecar, in the form of `--cpuset-cpus`. The default is each CPU. */
  readonly cpuset?: string;
  /** The folders that the sidecar reads or writes. Each folder is an absolute POSIX path, and it mounts at the same path. */
  readonly mounts?: readonly string[];
  /** The environment variables of the sidecar, in addition to the variables of the image. */
  readonly env?: Readonly<Record<string, string>>;
  /** The folder where the sidecar starts, in its container. */
  readonly cwd?: string;
  /**
   * This argv starts in the sidecar with `docker exec` after the start of the sidecar. The sidecar is ready when it
   * exits with the code 0. The default is no ready command: the child starts after `docker run`.
   */
  readonly ready?: readonly string[];
  /** The longest time of the command `ready` in milliseconds. The default is 60000. */
  readonly readyMs?: number;
}

/** The options of `containerStart`. The sizes are in bytes. */
export interface ContainerOptions {
  /** The image of each child, for example `node:24.21.0-bookworm-slim`. The image must be on the host before the start. */
  readonly image: string;
  /** The memory limit of the container: the field `memory.max` of its cgroup. Node sizes the heap of V8 from it. */
  readonly memory: number;
  /** The swap of the container, in addition to the memory. The default is 0: no swap. */
  readonly swap?: number;
  /** The CPUs of the host for the container, in the form of `--cpuset-cpus`, for example `0-1`. The default is each CPU. */
  readonly cpuset?: string;
  /** The read and write limits of the container on the disks of the host. The default is no limit. */
  readonly disks?: readonly DiskLimit[];
  /** The folders that the child reads or writes. Each folder is an absolute POSIX path, and it mounts at the same path. */
  readonly mounts?: readonly string[];
  /** The environment variables of the child, in addition to the variables of the image. */
  readonly env?: Readonly<Record<string, string>>;
  /** The network of the container. The default is `none`. Thus a child has no network. With sidecars, it is the network of the first sidecar. */
  readonly network?: string;
  /** The sidecars of each child, in the order of their start. The default is no sidecar. */
  readonly sidecars?: readonly Sidecar[];
  /** The user of the child as `uid:gid`. The default is the user of this process on POSIX, and the user of the image on Windows. */
  readonly user?: string;
  /**
   * With the value `true`, the end of each child has the memory peak of its container in `cgroupPeak`. The default is `false`.
   * The option also makes `oomKilled` sure: the count `oom_kill` of the cgroup gives it, not only the field of Docker.
   * The image needs `/bin/sh`. `PEAK_SCRIPT` tells how the shell starts the child and reads the cgroup.
   */
  readonly peak?: boolean;
  /**
   * This option is an interval in milliseconds. The shell then also samples the working set of the container at this interval, during the child.
   * The end of each child then has the largest sample in `cgroupWorkingSet`. The option needs `peak: true`.
   * The working set does not count the inactive page cache, so a limit from it can go up. `SAMPLE_SCRIPT` tells the samples.
   */
  readonly sampleMs?: number;
  /** The program of Docker. The default is `docker`. */
  readonly docker?: string;
  /** This function starts each command of Docker. The default is `startProcess`. A test gives its own. */
  readonly start?: StartChild;
}

/**
 * The script of `/bin/sh -c` for a child with the option `peak`. The shell gets the name of the container as `$0`, and the
 * argv of the child as its arguments.
 *
 * - The shell starts the argv. Then it reads the file `memory.peak` of the cgroup of the container, or `memory.max_usage_in_bytes` on cgroup v1.
 * - It reads the count `oom_kill` of the file `memory.events`, or of `memory.oom_control` on cgroup v1.
 * - It writes a new line and the line `<name> <bytes> <kills>` to stderr. It exits with the code of the child.
 * - `containerStart` takes the two out of stderr. A file that the shell cannot read gives an empty field.
 * - The shell gives the child the `oom_score_adj` 1000, the largest value. Thus the memory limit stops the child and its
 *   processes before the shell, also a small child. A child that passes the limit then has a peak.
 * - A child that passes its time limit has no peak. The time limit stops `docker run`, and the shell with it.
 *
 * The kernel adds 1 to the count `oom_kill` for each stop by the memory limit, before the child ends. The field `OOMKilled`
 * of Docker comes from a separate event. That event can come after the end of the child, so a read of the field can miss a stop.
 */
export const PEAK_SCRIPT: string = String.raw`( { echo 1000 > /proc/self/oom_score_adj; } 2>/dev/null; "$@" ); code=$?; peak=; kills=; { read -r peak < /sys/fs/cgroup/memory.peak || read -r peak < /sys/fs/cgroup/memory/memory.max_usage_in_bytes; } 2>/dev/null; for file in /sys/fs/cgroup/memory.events /sys/fs/cgroup/memory/memory.oom_control; do if [ -r "$file" ]; then while read -r key value; do if [ "$key" = oom_kill ]; then kills=$value; fi; done < "$file"; break; fi; done; printf '\n%s %s %s\n' "$0" "$peak" "$kills" >&2; exit "$code"`;

/** The least and the largest interval of the option `sampleMs`, in milliseconds. */
export const SAMPLE_MS: { readonly min: number; readonly max: number } = { min: 10, max: 60_000 };

/**
 * The script of `/bin/sh -c` for a child with the option `sampleMs`. The shell gets the name of the container as `$0`.
 * It gets the interval in seconds as `$1`, and the argv of the child as its next arguments.
 *
 * - A sampler starts in the background before the child. At each interval, it reads the working set of the container.
 *   The working set is `memory.current` minus the field `inactive_file` of `memory.stat` (cgroup v2), or the same data of cgroup v1.
 *   This is the working set of cAdvisor and of the kubelet. The sampler keeps the largest sample.
 * - The shell starts the argv in the foreground, as `PEAK_SCRIPT` does. Thus the child keeps the standard input.
 * - After the child, the shell stops the sampler. The sampler writes the line of `PEAK_SCRIPT` with the largest sample
 *   as a fourth field: `<name> <bytes> <kills> <working set>`.
 * - A sampler that stops with no line gives the line with an empty fourth field. This occurs for a child that ends before the first sample.
 * - A stop can come before the sampler sets its trap. The signal then ends the sampler, and the shell writes its job message of the
 *   signal to `/dev/null`, not to the stderr of the child.
 * - A sample is a lower bound of the working set: a peak between two samples is not in it. `memory.peak` is the upper bound.
 * - The sampler takes only values of digits. It writes its errors to `/dev/null`, so the stderr of the child gets only the line.
 * - Each sample starts one `sleep`. A `sleep` with no fractions of a second makes the interval 1 second.
 * - The sampler waits for each `sleep` with `wait`, and the stop of the sampler stops its `sleep`. Thus the end of the child does
 *   not wait for the end of an interval.
 * - The stop stops `$!`, the last background process of the sampler. A stop can come after the start of a `sleep` and before
 *   the next command. A copy of `$!` then has the number of the previous `sleep`. The new `sleep` then keeps the output of
 *   the child open to the end of its interval.
 * - The stop sends `KILL` to `$!`, not `TERM`. A new `sleep` gets the trap of the sampler from the fork. The shell dash
 *   removes this trap before the `sleep` starts. A `TERM` in that gap has no effect, and the `sleep` keeps the output open.
 * - The child gets the `oom_score_adj` 1000, as in `PEAK_SCRIPT`. The sampler gets the middle value between the value of the shell and 1000.
 * - The memory limit can stop one more process after the child. This occurs when the sampler starts a `sleep` before the kernel
 *   frees the memory of the child. The limit then stops the sampler or its `sleep`, not the shell, and the shell writes the line.
 */
export const SAMPLE_SCRIPT: string = String.raw`interval=$1; shift; report() { peak=; kills=; { read -r peak < /sys/fs/cgroup/memory.peak || read -r peak < /sys/fs/cgroup/memory/memory.max_usage_in_bytes; } 2>/dev/null; for file in /sys/fs/cgroup/memory.events /sys/fs/cgroup/memory/memory.oom_control; do if [ -r "$file" ]; then while read -r key value; do if [ "$key" = oom_kill ]; then kills=$value; fi; done < "$file"; break; fi; done; printf '\n%s %s %s %s\n' "$0" "$peak" "$kills" "$1" >&2; }; sample() { now=; inactive=; { read -r now < /sys/fs/cgroup/memory.current || read -r now < /sys/fs/cgroup/memory/memory.usage_in_bytes; } 2>/dev/null; for file in /sys/fs/cgroup/memory.stat /sys/fs/cgroup/memory/memory.stat; do if [ -r "$file" ]; then while read -r key value; do case $key in inactive_file) [ -n "$inactive" ] || inactive=$value ;; total_inactive_file) inactive=$value ;; esac; done < "$file"; break; fi; done; case $now:$inactive in *[!0-9:]* | :* | *:) ;; *) set=$((now - inactive)); if [ "$set" -lt 0 ]; then set=0; fi; if [ -z "$most" ] || [ "$set" -gt "$most" ]; then most=$set; fi ;; esac; }; most=; ( trap 'kill -s KILL "$!"; report "$most" 2>&3; exit 0' TERM; if read -r adj < /proc/self/oom_score_adj; then case $adj in '' | - | *[!0-9-]* | ?*-* | 0?* | -0*) ;; *) echo $((adj + (1000 - adj) / 2)) > /proc/self/oom_score_adj ;; esac; fi; while :; do sample; sleep "$interval" & wait "$!" || interval=1; done ) 3>&2 2>/dev/null & sampler=$!; ( { echo 1000 > /proc/self/oom_score_adj; } 2>/dev/null; "$@" ); code=$?; kill "$sampler" 2>/dev/null; wait "$sampler" 2>/dev/null || report ""; exit "$code"`;

/** The limits of the commands that examine and remove a container after its child. */
const AFTER: StartOptions = { timeoutMs: 60_000, maxBuffer: 1 << 16 };

/** The count of the containers of this process. Each container gets a name that no other container of this process has. */
let containers = 0;

/** This function gives the user of this process as `uid:gid`, or `undefined` on a system with no user ids. */
const processUser = (): string | undefined => (typeof process.getuid === "function" && typeof process.getgid === "function" ? `${process.getuid()}:${process.getgid()}` : undefined);

/** This function examines the options of `containerStart`, and it throws a `RangeError` at the first bad option. */
function check(options: ContainerOptions): void {
  const fail = (what: string): never => {
    throw new RangeError(`containerStart: ${what}`);
  };
  if (!(typeof options.image === "string" && /^\S+$/.test(options.image))) fail(`the image is a name with no space, not ${JSON.stringify(options.image)}.`);
  if (!(Number.isSafeInteger(options.memory) && options.memory >= MIN_CONTAINER_MEMORY)) fail(`the memory is a whole number of bytes, ${MIN_CONTAINER_MEMORY} or more, not ${options.memory}.`);
  const swap = options.swap ?? 0;
  if (!(Number.isSafeInteger(swap) && swap >= 0)) fail(`the swap is a whole number of bytes, 0 or more, not ${swap}.`);
  if (options.cpuset !== undefined && !/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(options.cpuset)) fail(`the CPU set is a list such as 0-1 or 0,2, not ${JSON.stringify(options.cpuset)}.`);
  const devices = new Set<string>();
  for (const disk of options.disks ?? []) {
    if (!(typeof disk.device === "string" && /^\/dev\/[^\s:,]+$/.test(disk.device))) fail(`the device of a disk is a path in /dev with no colon, comma or space, not ${JSON.stringify(disk.device)}.`);
    if (devices.has(disk.device)) fail(`two disks have the device ${disk.device}. Give each limit of a device in one entry.`);
    devices.add(disk.device);
    if (DISK_FLAGS.every(([key]) => disk[key] === undefined)) fail(`the disk ${disk.device} has no limit. Give readBytes, readOps, writeBytes or writeOps.`);
    for (const [key] of DISK_FLAGS) {
      const value = disk[key];
      if (value !== undefined && !(Number.isSafeInteger(value) && value >= 1)) fail(`the ${key} of the disk ${disk.device} is a whole number of 1 or more, not ${value}.`);
    }
  }
  for (const mount of options.mounts ?? []) {
    if (!(mount.startsWith("/") && !/[,:\s]/.test(mount))) fail(`a mount is an absolute POSIX path with no comma, colon or space, not ${JSON.stringify(mount)}.`);
  }
  for (const name of Object.keys(options.env ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) fail(`the name of an environment variable is a letter or _, then letters, digits or _, not ${JSON.stringify(name)}.`);
  }
  if (options.network !== undefined && !/^\S+$/.test(options.network)) fail(`the network is a name with no space, not ${JSON.stringify(options.network)}.`);
  if (options.user !== undefined && !/^\d+(?::\d+)?$/.test(options.user)) fail(`the user is uid or uid:gid, not ${JSON.stringify(options.user)}.`);
  if (options.peak !== undefined && typeof options.peak !== "boolean") fail(`the option peak is true or false, not ${JSON.stringify(options.peak)}.`);
  if (options.sampleMs !== undefined) {
    const { min, max } = SAMPLE_MS;
    if (!(Number.isSafeInteger(options.sampleMs) && options.sampleMs >= min && options.sampleMs <= max)) fail(`the sampleMs is a whole number from ${min} to ${max}, not ${options.sampleMs}.`);
    if (options.peak !== true) fail("the option sampleMs needs peak: true.");
  }
  const argvOf = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every((each) => typeof each === "string");
  for (const [index, sidecar] of (options.sidecars ?? []).entries()) {
    if (!argvOf(sidecar.argv)) fail(`the argv of the sidecar ${index} is a list of one text or more.`);
    if (sidecar.ready !== undefined && !argvOf(sidecar.ready)) fail(`the command ready of the sidecar ${index} is a list of one text or more.`);
    const readyMs = sidecar.readyMs ?? READY_MS;
    if (!(Number.isSafeInteger(readyMs) && readyMs >= 1)) fail(`the readyMs of the sidecar ${index} is a whole number of 1 or more, not ${readyMs}.`);
    try {
      check(sidecarOptions(options, sidecar, undefined));
    } catch (error) {
      fail(`the sidecar ${index}: ${error instanceof Error ? error.message.replace(/^containerStart: /, "") : String(error)}`);
    }
  }
}

/** The longest time of the command `ready` of a sidecar, in milliseconds, when the sidecar gives none. */
const READY_MS = 60_000;

/** This function gives the options of the container of a sidecar: its own limits, and the user and Docker of the child. */
const sidecarOptions = (options: ContainerOptions, sidecar: Sidecar, network: string | undefined): ContainerOptions => ({
  image: sidecar.image ?? options.image,
  memory: sidecar.memory,
  ...(sidecar.cpuset === undefined ? {} : { cpuset: sidecar.cpuset }),
  ...(sidecar.mounts === undefined ? {} : { mounts: sidecar.mounts }),
  ...(sidecar.env === undefined ? {} : { env: sidecar.env }),
  ...(network === undefined ? {} : { network }),
  ...(options.user === undefined ? {} : { user: options.user }),
  ...(options.docker === undefined ? {} : { docker: options.docker }),
});

/** This function tells why a command of Docker failed: its time limit, its fault, a signal or its exit code. */
const failureOf = (exit: ChildExit, timeoutMs: number): string =>
  exit.timedOut === true
    ? `the command took more than ${timeoutMs} ms`
    : exit.error !== undefined
      ? exit.error
      : exit.code === null
        ? "a signal stopped the command"
        : `the command exited with the code ${exit.code}`;

/**
 * This function starts the sidecars of a child in their order, each with `docker run --detach`, then its command
 * `ready`. It gives the end of the first failed start as a fault outside the child, or `undefined` when each sidecar is ready.
 */
async function startSidecars(start: StartChild, options: ContainerOptions, names: readonly string[]): Promise<ChildExit | undefined> {
  for (const [index, sidecar] of (options.sidecars ?? []).entries()) {
    const name = names[index]!;
    const network = index === 0 ? options.network : `container:${names[0]!}`;
    const argv = containerArgv(sidecarOptions(options, sidecar, network), name, sidecar.argv, sidecar.cwd);
    argv.splice(2, 0, "--detach");
    const run = await start(argv, AFTER);
    if (run.code !== 0 || run.timedOut === true || run.error !== undefined) {
      return { stdout: "", stderr: run.stderr, code: null, error: `the sidecar ${index} did not start: ${failureOf(run, AFTER.timeoutMs)}` };
    }
    if (sidecar.ready === undefined) continue;
    const timeoutMs = sidecar.readyMs ?? READY_MS;
    const ready = await start([options.docker ?? "docker", "exec", name, ...sidecar.ready], { timeoutMs, maxBuffer: AFTER.maxBuffer });
    if (ready.code !== 0 || ready.timedOut === true || ready.error !== undefined) {
      return { stdout: "", stderr: ready.stderr, code: null, error: `the sidecar ${index} was not ready: ${failureOf(ready, timeoutMs)}` };
    }
  }
  return undefined;
}

/**
 * This function reads the state and the output of each sidecar at the end of its child. A sidecar that stopped before
 * the end of the child makes the end a fault. The child lost a server that it used.
 */
async function sidecarEnds(start: StartChild, docker: string, names: readonly string[], exit: ChildExit, maxBuffer: number): Promise<ChildExit> {
  const ends: SidecarEnd[] = [];
  let stopped: string | undefined;
  for (const [index, name] of names.entries()) {
    const state = await start([docker, "inspect", "--format", "{{.State.Running}} {{.State.OOMKilled}} {{.State.ExitCode}}", name], AFTER).catch(() => undefined);
    const [running, oom, code] = state !== undefined && state.code === 0 ? state.stdout.split(/\s+/).filter((each) => each !== "") : [];
    if (stopped === undefined && running !== "true") {
      stopped =
        running === undefined
          ? `the state of the sidecar ${index} is not known`
          : oom === "true"
            ? `the sidecar ${index} passed its memory limit before the end of the child`
            : `the sidecar ${index} stopped with the code ${String(code)} before the end of the child`;
    }
    const logs = await start([docker, "logs", name], { timeoutMs: AFTER.timeoutMs, maxBuffer }).catch(() => undefined);
    ends.push({ stdout: logs?.stdout ?? "", stderr: logs?.stderr ?? "" });
  }
  return { ...exit, sidecars: ends, ...(stopped === undefined || exit.error !== undefined ? {} : { error: stopped }) };
}

/**
 * This function gives the argv of `docker run` for one child. The container has a name, an init process, the
 * limits of the options, and no network by default. `--pull never` makes an image that is not on the host an error.
 * A pull in the time of a child is not a part of the child. The folder of the child is `cwd`.
 * The limits of the disks follow `--cpuset-cpus`, in the order of `options.disks`.
 *
 * With the option `peak`, the container gets its own cgroup namespace. Then `/bin/sh -c PEAK_SCRIPT` with the name starts the argv.
 * With the option `sampleMs` too, `/bin/sh -c SAMPLE_SCRIPT` with the name and the interval in seconds starts it.
 * With `interactive` set to `true`, the argv has `--interactive`. Then the child reads the standard input of `docker run`.
 */
export function containerArgv(options: ContainerOptions, name: string, argv: readonly string[], cwd?: string, interactive = false): string[] {
  check(options);
  const user = options.user ?? processUser();
  const peak = options.peak === true;
  return [
    options.docker ?? "docker",
    "run",
    "--name",
    name,
    "--init",
    ...(interactive ? ["--interactive"] : []),
    ...(peak ? ["--cgroupns", "private"] : []),
    "--pull",
    "never",
    "--network",
    options.network ?? "none",
    "--memory",
    `${options.memory}b`,
    "--memory-swap",
    `${options.memory + (options.swap ?? 0)}b`,
    ...(options.cpuset === undefined ? [] : ["--cpuset-cpus", options.cpuset]),
    ...(options.disks ?? []).flatMap((disk) => DISK_FLAGS.flatMap(([key, flag]) => (disk[key] === undefined ? [] : [flag, `${disk.device}:${disk[key]}`]))),
    ...(user === undefined ? [] : ["--user", user]),
    ...(options.mounts ?? []).flatMap((mount) => ["--mount", `type=bind,source=${mount},target=${mount}`]),
    ...Object.entries(options.env ?? {}).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
    ...(cwd === undefined ? [] : ["--workdir", cwd]),
    options.image,
    ...(!peak ? [] : options.sampleMs === undefined ? ["/bin/sh", "-c", PEAK_SCRIPT, name] : ["/bin/sh", "-c", SAMPLE_SCRIPT, name, String(options.sampleMs / 1000)]),
    ...argv,
  ];
}

/** This function gives the number of a field of the line of `PEAK_SCRIPT`. An empty field or a number that is not safe gives `undefined`. */
function fieldNumber(text: string): number | undefined {
  const value = Number(text);
  return text !== "" && Number.isSafeInteger(value) ? value : undefined;
}

/**
 * This function takes the line of `PEAK_SCRIPT` and the new line before it out of the stderr of a child. It gives the
 * bytes of the line as `cgroupPeak`, and `oomKilled: true` for a count `oom_kill` above 0. A field `oomKilled` of Docker stays.
 * It takes the last line with the name. Thus a process that writes after the child does not hide it.
 * An end with no such line does not change.
 *
 * With `sampled`, the line is the line of `SAMPLE_SCRIPT`, with a fourth field. It gives the bytes of that field as `cgroupWorkingSet`.
 */
function takeCgroupLine(exit: ChildExit, name: string, sampled: boolean): ChildExit {
  const mark = `\n${name} `;
  const at = exit.stderr.lastIndexOf(mark);
  if (at < 0) return exit;
  const end = exit.stderr.indexOf("\n", at + mark.length);
  if (end < 0) return exit;
  const fields = (sampled ? /^(\d*) (\d*) (\d*)$/ : /^(\d*) (\d*)$/).exec(exit.stderr.slice(at + mark.length, end));
  if (fields === null) return exit;
  const stderr = exit.stderr.slice(0, at) + exit.stderr.slice(end + 1);
  const bytes = fieldNumber(fields[1]!);
  const kills = fieldNumber(fields[2]!);
  const set = fields[3] === undefined ? undefined : fieldNumber(fields[3]);
  return {
    ...exit,
    stderr,
    ...(bytes === undefined ? {} : { cgroupPeak: bytes }),
    ...(set === undefined ? {} : { cgroupWorkingSet: set }),
    ...(kills !== undefined && kills > 0 ? { oomKilled: true } : {}),
  };
}

/**
 * This function gives a start of children in Docker containers. Give it as `start` to `freshRun` or to `freshArms`.
 *
 * - Each child is the argv in a new container of `options.image`. The first item of the argv is the program in the image.
 * - The time limit and the output limit of the child are the limits of the command `docker run`.
 * - After each child, the start reads the field `OOMKilled` of the container, and it removes the container. A
 *   child that the memory limit stopped gives `oomKilled: true`. A removal also stops a container after a time limit.
 * - Each sidecar of the options starts before each child, and its command `ready` ends before the child starts. The
 *   child joins the network of the first sidecar. The end has the output of each sidecar.
 * - A sidecar can fail to start, fail its command `ready`, or stop before the end of the child. Then the field `error` of the end tells it.
 * - With the option `peak`, the end has the memory peak of the container of the child in `cgroupPeak`. Its line is not in `stderr`.
 *   A count `oom_kill` above 0 gives `oomKilled: true`, also when the field of Docker misses the stop.
 * - With the option `sampleMs` too, the end has the largest sample of the working set of the container in `cgroupWorkingSet`.
 * - A child with an `input` gets `docker run --interactive`, and `docker run` gets the input. Thus the child reads it.
 * - The options are examined at once. A bad option is a `RangeError`.
 */
export function containerStart(options: ContainerOptions): StartChild {
  check(options);
  const start = options.start ?? startProcess;
  const docker = options.docker ?? "docker";
  return async (argv, limits) => {
    containers += 1;
    const name = `rigor-bench-${process.pid}-${containers}`;
    const names = (options.sidecars ?? []).map((_, index) => `${name}-sidecar-${index}`);
    const child: ContainerOptions = names.length === 0 ? options : { ...options, network: `container:${names[0]!}` };
    const { cwd, ...rest } = limits;
    let exit: ChildExit | undefined;
    let fault: unknown;
    try {
      exit = (await startSidecars(start, options, names)) ?? (await start(containerArgv(child, name, argv, cwd, rest.input !== undefined), rest));
      if (names.length > 0) exit = await sidecarEnds(start, docker, names, exit, rest.maxBuffer);
    } catch (error) {
      fault = error;
    }
    // The container can exist after each start of `docker run`, also after a failure. The removal of a container that does not exist fails, and it changes nothing.
    const state = await start([docker, "inspect", "--format", "{{.State.OOMKilled}}", name], AFTER).catch(() => undefined);
    for (const each of [name, ...names]) await start([docker, "rm", "--force", each], AFTER).catch(() => undefined);
    if (exit === undefined) throw fault;
    if (options.peak === true) exit = takeCgroupLine(exit, name, options.sampleMs !== undefined);
    return state !== undefined && state.code === 0 && state.stdout.trim() === "true" ? { ...exit, oomKilled: true } : exit;
  };
}

/** The reads of the file system that `diskOf` uses. A test gives a fake `/sys`. */
export interface DiskReads {
  /** This function gives the device number of the file system of a path: the field `dev` of `stat`. */
  readonly stat: (path: string) => { readonly dev: bigint | number };
  /** This function gives the real path of a path, with no symbolic link in it. */
  readonly realpath: (path: string) => string;
  /** This function gives the text of a file. */
  readonly readFile: (path: string) => string;
  /** This function gives `true` when a file or a folder exists at the path. */
  readonly exists: (path: string) => boolean;
}

/** The reads of `node:fs`. The `bigint` form of `stat` keeps each bit of the device number. */
const NODE_READS: DiskReads = {
  stat: (path) => statSync(path, { bigint: true }),
  realpath: (path) => realpathSync(path),
  readFile: (path) => readFileSync(path, "utf8"),
  exists: (path) => existsSync(path),
};

/**
 * This function gives the major and the minor number of a Linux device number. It is the decode of `gnu_dev_major`
 * and `gnu_dev_minor` of glibc. The 12 low bits of the major are bits 8 to 19, and its high bits are bits 44 to 63.
 */
function deviceNumbers(dev: bigint): { major: bigint; minor: bigint } {
  const major = ((dev >> 8n) & 0xfffn) | ((dev >> 32n) & 0xfffff000n);
  const minor = (dev & 0xffn) | ((dev >> 12n) & 0xffffff00n);
  return { major, minor };
}

/**
 * This function gives the whole disk of the host that holds `path`, as `/dev/<name>`, on Linux. Give it as the
 * `device` of a `DiskLimit`. Docker sets the limits of a whole disk, not of a partition.
 *
 * - The function reads the device of the path from `stat`, and its entry in `/sys/dev/block`.
 * - For a partition, the disk is the parent folder of the entry. The name is the `DEVNAME` line of its `uevent` file.
 * - A device with no entry in `/sys/dev/block` is an `Error`. Examples are a tmpfs, an overlay and a different anonymous device.
 */
export function diskOf(path: string, read: DiskReads = NODE_READS): string {
  const { major, minor } = deviceNumbers(BigInt(read.stat(path).dev));
  const id = `${major}:${minor}`;
  const entry = `/sys/dev/block/${id}`;
  if (!read.exists(entry)) {
    throw new Error(`diskOf: the path ${path} is on the device ${id}, and ${entry} does not exist. A tmpfs, an overlay or a different device with no disk has no entry.`);
  }
  let folder = read.realpath(entry);
  if (read.exists(posix.join(folder, "partition"))) folder = posix.dirname(folder);
  const uevent = posix.join(folder, "uevent");
  const name = /^DEVNAME=(.*)$/m.exec(read.readFile(uevent))?.[1]?.trim();
  if (name === undefined || name === "") throw new Error(`diskOf: the file ${uevent} of the device ${id} of the path ${path} has no DEVNAME line.`);
  return `/dev/${name}`;
}

/**
 * The command that writes the dirty pages to the disks and drops the page cache of the host. The user of the
 * process needs `sudo` with no password for it. The flag `-n` makes a password prompt an error.
 */
export const PAGE_CACHE_DROP: readonly string[] = Object.freeze(["sudo", "-n", "sh", "-c", "sync && echo 3 > /proc/sys/vm/drop_caches"]);

/** The limits of the command of `dropPageCache`. */
const DROP: StartOptions = { timeoutMs: 60_000, maxBuffer: 1 << 16 };

/**
 * This function drops the page cache of the host with `PAGE_CACHE_DROP`, so the next child reads its files from the disk.
 * Give it in the step `before` of `freshRun` or `freshArms`, after a fresh copy of the state of the child.
 *
 * - `start` starts the command. The default is `startProcess`. The time limit is 60 seconds.
 * - An exit code that is not 0, a time-out or a fault of the start is an `Error` with the tail of `stderr`.
 * - A child that needs a cold cache must not start on a warm cache. Thus each failure is an error.
 */
export async function dropPageCache(start: StartChild = startProcess): Promise<void> {
  let exit: ChildExit;
  try {
    exit = await start(PAGE_CACHE_DROP, DROP);
  } catch (error) {
    throw new Error(`dropPageCache: the drop of the page cache did not start: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (exit.code === 0 && exit.timedOut !== true && exit.error === undefined) return;
  const why =
    exit.timedOut === true
      ? `took more than ${DROP.timeoutMs} ms`
      : exit.error !== undefined
        ? `failed: ${exit.error}`
        : exit.code === null
          ? "stopped on a signal"
          : `exited with the code ${exit.code}`;
  throw new Error(`dropPageCache: the drop of the page cache ${why}. The tail of stderr: ${stderrTail(exit.stderr)}`);
}
