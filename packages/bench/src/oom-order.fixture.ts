// This file is a fixture of `container.test.ts` and `container.docker.test.ts`. The package does not export it.

/**
 * The probe of the order in which the memory limit of a container stops its processes. A test starts it as the child of
 * `PEAK_SCRIPT` or `SAMPLE_SCRIPT`, with the argv `node -e OOM_ORDER_PROBE <mode>`.
 *
 * - The probe reads `/proc`. It finds its shell (its parent) and the init of the container (the parent of the shell, with the number 1).
 *   It also finds the sampler (the other child of the shell) and the `sleep` of the sampler.
 * - It writes each of these processes with its `oom_score_adj` and its `oom_score` to stdout, as one line of JSON.
 * - The mode `peak` does not wait. The modes `sample` and `stop` wait until the sampler has a `sleep`, for at most 3 seconds.
 *
 * The mode `stop` acts as the memory limit in its worst case. The limit can stop one more process after the child. This
 * occurs when the sampler starts a `sleep` before the kernel frees the memory of the child.
 *
 * - The kernel then stops the process with the largest score, and `oom_score` is this score.
 * - The probe stops the process with the largest `oom_score` of the shell, the init, the sampler and its `sleep`.
 *   For equal scores, it stops the first of this list. This is the worst case for the line of the shell.
 * - The probe writes its line of JSON before the stop, with the stopped process in the field `victim`.
 * - Then the probe stops itself with `SIGKILL`, as the memory limit stops the child.
 */
export const OOM_ORDER_PROBE: string = String.raw`
const fs = process.getBuiltinModule("node:fs");
const mode = process.argv[1] ?? "peak";
const pause = new Int32Array(new SharedArrayBuffer(4));
const read = (pid, file) => { try { return fs.readFileSync("/proc/" + pid + "/" + file, "utf8"); } catch { return undefined; } };
const stat = (pid) => {
  const text = read(pid, "stat");
  if (text === undefined) return undefined;
  const close = text.lastIndexOf(")");
  return { pid, ppid: Number(text.slice(close + 2).split(" ")[1]), comm: text.slice(text.indexOf("(") + 1, close) };
};
const table = () => fs.readdirSync("/proc").filter((name) => /^\d+$/.test(name)).map((name) => stat(Number(name))).filter((p) => p !== undefined);
const isSampler = (all, p) => p.ppid === process.ppid && p.pid !== process.pid && all.some((c) => c.ppid === p.pid && c.comm === "sleep");
let all = table();
for (let tries = 0; mode !== "peak" && tries < 300 && !all.some((p) => isSampler(all, p)); tries += 1) {
  Atomics.wait(pause, 0, 0, 10);
  all = table();
}
const place = (p) => (p === undefined ? null : { pid: p.pid, comm: p.comm, adj: Number(read(p.pid, "oom_score_adj")), score: Number(read(p.pid, "oom_score")) });
const shell = all.find((p) => p.pid === process.ppid);
const sampler = all.find((p) => isSampler(all, p));
const order = {
  child: place(all.find((p) => p.pid === process.pid)),
  shell: place(shell),
  init: place(shell !== undefined && shell.ppid === 1 ? all.find((p) => p.pid === 1) : undefined),
  sampler: place(sampler),
  sleeps: sampler === undefined ? [] : all.filter((p) => p.ppid === sampler.pid && p.comm === "sleep").map(place),
  victim: null,
};
if (mode === "stop") {
  const roles = [["shell", order.shell], ["init", order.init], ["sampler", order.sampler], ...order.sleeps.map((p) => ["sleep", p])];
  let victim;
  for (const [role, p] of roles) if (p !== null && Number.isFinite(p.score) && (victim === undefined || p.score > victim[1].score)) victim = [role, p];
  order.victim = victim === undefined ? null : victim[0];
  fs.writeSync(1, JSON.stringify(order) + "\n");
  if (victim !== undefined) process.kill(victim[1].pid, "SIGKILL");
  process.kill(process.pid, "SIGKILL");
} else {
  fs.writeSync(1, JSON.stringify(order) + "\n");
}
`;

/** One process of the probe: its number, its name, its `oom_score_adj` and its `oom_score`. A value that the probe cannot read is `null`. */
export interface OomPlace {
  readonly pid: number;
  readonly comm: string;
  readonly adj: number | null;
  readonly score: number | null;
}

/** The line of the probe. A process that the probe does not find is `null`. `victim` is the process that the mode `stop` stopped. */
export interface OomOrder {
  readonly child: OomPlace | null;
  readonly shell: OomPlace | null;
  readonly init: OomPlace | null;
  readonly sampler: OomPlace | null;
  readonly sleeps: readonly OomPlace[];
  readonly victim: "shell" | "init" | "sampler" | "sleep" | null;
}

/** This function gives the first line of JSON of the probe in `stdout`, or `undefined` for no such line. */
export function readOomOrder(stdout: string): OomOrder | undefined {
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    try {
      return JSON.parse(line) as OomOrder;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
