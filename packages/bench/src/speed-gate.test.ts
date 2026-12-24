import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { afterEach, describe, expect, it } from "vitest";
import type { BenchEnv, ChildExit, StartChild } from "./fresh.ts";
import { readGateRecord } from "./gate-record.ts";
import { type PairedTime, balancedRounds } from "./paired.ts";
import { SPEED_ARMS, SPEED_GATE_HELP, SPEED_ROUNDS, type SpeedGateOptions, speedChild, speedGate, speedGateCli, speedGateRead } from "./speed-gate.ts";

const ENV: BenchEnv = { cpu: "test cpu", cores: 4, os: "linux", arch: "x64", node: "v26.0.0" };
const NOW = new Date("2026-12-22T00:00:00.000Z");

const folders: string[] = [];
function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "rigor-speed-gate-"));
  folders.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The records of one pair of one case: 8 rounds by default, with the ratio `b / a` and a seeded noise of 2 percent. */
function pair(seed: string, id: string, ratio: number, rounds = 8): PairedTime[] {
  const draws = random(`${seed}/${id}`);
  const noisy = (): number => 1 + 0.02 * draws.next();
  return Array.from({ length: rounds }, (_, round) => ({ case: id, round, first: round % 2 === 0 ? "a" : "b", a: noisy(), b: ratio * noisy() }));
}

/** The pairs of a run: the ratio of the head of each case, and the ratio of the flip. */
function pairs(heads: Readonly<Record<string, number>>, flip = 2, rounds = 8): Record<string, PairedTime[]> {
  const ids = Object.keys(heads);
  return {
    [SPEED_ARMS.head]: ids.flatMap((id) => pair("head", id, heads[id]!, rounds)),
    [SPEED_ARMS.flip]: ids.flatMap((id) => pair("flip", id, flip, rounds)),
    [SPEED_ARMS.aa]: ids.flatMap((id) => pair("aa", id, 1, rounds)),
  };
}

describe("speedGateRead", () => {
  it.each([
    ["the same speed", 1, "pass"],
    ["a head that is 3 times faster", 1 / 3, "pass"],
    ["a head that is 2 times slower", 2, "block"],
    ["a head at the limit", 1.5, "no read"],
  ])("reads %s", (_name, ratio, outcome) => {
    const read = speedGateRead(pairs({ hash: ratio, draw: 1 }), { cases: ["hash", "draw"] });
    expect(read.gate.outcome).toBe(outcome);
    expect(read.cases.map((c) => c.case)).toEqual(["hash", "draw"]);
    expect(read.record[0]).toMatchObject({ case: "hash", limit: 1.5, unit: "ratio" });
  });

  it("gives no read when the flip does not read beyond the limit", () => {
    const read = speedGateRead(pairs({ hash: 1 }, 1.1), { cases: ["hash"] });
    expect(read.gate.outcome).toBe("no read");
    expect(read.cases).toEqual([{ case: "hash", outcome: "within" }, { case: "hash (flip 2x)", outcome: "cannot decide" }]);
  });

  it("gives no read for a case with no time, for no A/A pair and for no case", () => {
    expect(speedGateRead(pairs({ hash: 1 }), { cases: ["hash", "gone"] }).gate).toMatchObject({ outcome: "no read", noRead: ["gone"] });
    const { [SPEED_ARMS.aa]: _aa, ...noAa } = pairs({ hash: 1 });
    expect(speedGateRead(noAa, { cases: ["hash"] }).gate.outcome).toBe("no read");
    expect(speedGateRead(pairs({}), { cases: [] }).gate.outcome).toBe("no read");
    expect(speedGateRead(pairs({}), { cases: ["new"], newCases: ["new"] }).gate.outcome).toBe("no read");
  });

  it("leaves a new case out, and a block still decides", () => {
    expect(speedGateRead(pairs({ hash: 1 }), { cases: ["hash", "new"], newCases: ["new"] }).gate.outcome).toBe("pass");
    expect(speedGateRead(pairs({ hash: 2 }), { cases: ["hash", "new"], newCases: ["new"] }).gate.outcome).toBe("block");
  });

  it("decides at the default rounds when one whole process of the A/A pair is slow", () => {
    // The readings of a CI run: one child of 32 took 1.6 times the time of the others, in each of its samples.
    const read = (head: number): string => {
      const all: Record<string, PairedTime[]> = {};
      for (const [arm, records] of Object.entries(pairs({ hash: head }, 2, SPEED_ROUNDS))) all[arm] = records.map((r) => (arm === SPEED_ARMS.aa && r.round === 5 ? { ...r, b: r.b * 1.6 } : r));
      return speedGateRead(all, { cases: ["hash"] }).gate.outcome;
    };
    expect(read(1)).toBe("pass");
    expect(read(2)).toBe("block");
    expect(SPEED_ROUNDS % balancedRounds(Object.keys(SPEED_ARMS).length)).toBe(0);
  });

  it("refuses a limit of 1 or less, and a flip that is not above the limit", () => {
    for (const limit of [1, 0, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => speedGateRead({}, { cases: [], limit })).toThrow(/limit is a finite number above 1/);
    for (const slow of [1.5, 1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => speedGateRead({}, { cases: [], slow })).toThrow(/above the limit 1.5/);
  });
});

/** The time of a child of a fake run. `child` is the number of the child of its case in this arm, from 0, with no warm-up and no flip. */
type FakeTime = (arm: "base" | "head", id: string, child: number) => number | undefined;

/** The start of a run with no process. `ms` gives the time of a child, or undefined for a skip line. */
function fakeStart(ms: FakeTime, seed = "start"): { start: StartChild; argvs: string[] } {
  const argvs: string[] = [];
  const draws = random(seed);
  const started = new Map<string, number>();
  const start: StartChild = async (argv, options) => {
    argvs.push(argv.join(" "));
    const exit = (stdout: string): ChildExit => ({ stdout, stderr: "", code: 0 });
    if (argv.includes("rev-parse")) return exit(`${(argv.at(-1)!.startsWith("HEAD") ? "b" : "a").repeat(40)}\n`);
    if (argv[0] !== "child") return exit("");
    const slowAt = argv.indexOf("--slow");
    const slow = slowAt < 0 ? 1 : Number(argv[slowAt + 1]);
    const arm = options.cwd === REPO ? "head" : "base";
    const id = argv[argv.indexOf("--case") + 1]!;
    const key = `${arm} ${id}${slowAt < 0 ? "" : " slow"}`;
    const child = started.get(key) ?? 0;
    started.set(key, child + 1);
    const time = ms(arm, id, child);
    return exit(JSON.stringify(time === undefined ? { skipped: "no such function" } : { ms: time * slow * (1 + 0.02 * draws.next()), hash: "same" }));
  };
  return { start, argvs };
}

const REPO = join(tmpdir(), "rigor-speed-gate-repo");
const DIR = join(tmpdir(), `rigor-speed-gate-base-${process.pid}`);
const options = (start: StartChild, cases: string[]): SpeedGateOptions => ({ cases, command: ["child"], base: "main", dir: DIR, repo: REPO, env: ENV, start });

describe("speedGate", () => {
  it("prepares the base, runs the four arms of each case and removes the base", async () => {
    const { start, argvs } = fakeStart(() => 1);
    const read = await speedGate(options(start, ["hash", "draw"]));
    expect(read.gate.outcome).toBe("pass");
    expect(read.run.pairs[SPEED_ARMS.head]![0]).toMatchObject({ commits: { a: "a".repeat(40), b: "b".repeat(40) } });
    expect(argvs.indexOf("pnpm install --frozen-lockfile")).toBe(2);
    expect(argvs.at(-1)).toContain(`worktree remove --force ${DIR}`);
    // A warm-up child of the base, the head and the flip, then 4 arms, 2 cases and the default rounds.
    expect(argvs.filter((a) => a.startsWith("child"))).toHaveLength(3 + 4 * 2 * SPEED_ROUNDS);
  });

  it("blocks a slow head, and sees it in one case only", async () => {
    const { start } = fakeStart((arm, id) => (arm === "head" && id === "hash" ? 2 : 1));
    expect((await speedGate(options(start, ["hash", "draw"]))).gate).toMatchObject({ outcome: "block", blocks: ["hash"] });
  });

  it("leaves a case out when only the head has it", async () => {
    const { start } = fakeStart((arm, id) => (arm === "base" && id === "new" ? undefined : 1));
    const read = await speedGate(options(start, ["hash", "new"]));
    expect(read.newCases).toEqual([{ case: "new", reason: "no such function" }]);
    expect(read.gate.outcome).toBe("pass");
  });

  it.each([
    ["the two arms skip", () => undefined],
    ["only the head skips", (arm: string) => (arm === "head" ? undefined : 1)],
  ])("gives no read when %s", async (_name, time) => {
    const { start } = fakeStart((arm, id) => (id === "gone" ? time(arm) : 1));
    const read = await speedGate(options(start, ["hash", "gone"]));
    expect(read.newCases).toEqual([]);
    expect(read.gate).toMatchObject({ outcome: "no read", noRead: ["gone"] });
  });

  // The first run of a case starts at most SPEED_ROUNDS children of the head, and one warm-up child.
  const inFirst = (child: number): boolean => child <= SPEED_ROUNDS;
  // A loud head takes 1 or 2 times the time of the base, from child to child. Its interval holds the limit.
  const loud = (child: number): number => (child % 2 === 0 ? 1 : 2);
  const children = (argvs: string[], id: string): number => argvs.filter((a) => a.startsWith("child") && a.includes(`--case ${id}`)).length;

  it.each([
    ["passes when the head is as fast as the base", 1, "pass"],
    ["blocks when the head is slow", 2, "block"],
  ])("reads one loud case again with two times the rounds, and %s", async (_name, ratio, outcome) => {
    const { start, argvs } = fakeStart((arm, id, child) => (arm === "head" && id === "draw" ? (inFirst(child) ? loud(child) : ratio) : 1));
    const read = await speedGate(options(start, ["hash", "draw"]));
    expect(read.second).toMatchObject({ cases: ["draw"], rounds: 2 * SPEED_ROUNDS, first: { outcome: "no read", noRead: ["draw"] } });
    expect(read.gate.outcome).toBe(outcome);
    // The quiet case keeps its first read. The loud case has 4 arms in the 16 rounds and in the 32 rounds, and 3 warm-up children.
    expect(children(argvs, "hash")).toBe(3 + 4 * SPEED_ROUNDS);
    expect(children(argvs, "draw")).toBe(4 * SPEED_ROUNDS + 3 + 4 * 2 * SPEED_ROUNDS);
    // Only the second times decide the loud case.
    expect(read.head.cases.map((c) => [c.case, c.rounds])).toEqual([["hash", SPEED_ROUNDS], ["draw", 2 * SPEED_ROUNDS]]);
    expect(argvs.at(-1)).toContain("worktree remove");
  });

  it("keeps a no read when the second read has no outcome, and starts no third read", async () => {
    const { start, argvs } = fakeStart((arm, _id, child) => (arm === "head" ? loud(child) : 1));
    const read = await speedGate(options(start, ["hash"]));
    expect(read.gate).toMatchObject({ outcome: "no read", noRead: ["hash"] });
    expect(children(argvs, "hash")).toBe(3 + 4 * SPEED_ROUNDS + 3 + 4 * 2 * SPEED_ROUNDS);
  });

  it("does not read again after a block, so a failure stays a failure", async () => {
    // The head is slow only in the first run. A second read of it gives a pass.
    const { start, argvs } = fakeStart((arm, id, child) => (arm === "head" && inFirst(child) ? (id === "hash" ? 2 : loud(child)) : 1));
    const read = await speedGate(options(start, ["hash", "draw"]));
    expect(read.gate).toMatchObject({ outcome: "block", blocks: ["hash"], noRead: ["draw"] });
    expect(read.second).toBeUndefined();
    expect(children(argvs, "hash") + children(argvs, "draw")).toBe(3 + 4 * 2 * SPEED_ROUNDS);
  });

  it("does not read again when a case has no time, because more rounds give no time", async () => {
    const { start } = fakeStart((arm, id, child) => (arm === "head" ? (id === "gone" ? undefined : loud(child)) : 1));
    const read = await speedGate(options(start, ["hash", "gone"]));
    expect(read.gate).toMatchObject({ outcome: "no read", noRead: ["hash", "gone"] });
    expect(read.second).toBeUndefined();
  });

  it("removes the base after a child that fails, and refuses one round", async () => {
    const { start, argvs } = fakeStart(() => {
      throw new Error("the child broke");
    });
    await expect(speedGate(options(start, ["hash"]))).rejects.toThrow(/the child broke/);
    expect(argvs.at(-1)).toContain("worktree remove");
    await expect(speedGate({ ...options(start, ["hash"]), rounds: 1 })).rejects.toThrow(/2 or more/);
  });
});

describe("speedGateCli", () => {
  function run(argv: string[], ms: FakeTime): Promise<{ code: number; out: string; err: string; dir: string }> {
    const dir = folder();
    let out = "";
    let err = "";
    const { start } = fakeStart(ms);
    const env = { GITHUB_STEP_SUMMARY: join(dir, "summary.md"), GATE_VERDICT_FILE: join(dir, "verdict"), GATE_RECORD_DIR: dir };
    const io = { stdout: (t: string) => void (out += t), stderr: (t: string) => void (err += t), env, now: () => NOW };
    return speedGateCli(argv, { gate: "speed", title: "speed gate", cases: ["hash", "draw"], command: ["child"], repo: REPO, env: ENV, start }, io).then((code) => ({ code, out, err, dir }));
  }
  const args = ["--base", "main", "--dir", DIR];

  it("passes with the exit code 0, the verdict and the record", async () => {
    const { code, out, dir } = await run(args, () => 1);
    expect(code).toBe(0);
    expect(out).toMatch(/hash: within, .* the limit is 1\.5\. The flip: beyond, /);
    expect(out).toContain('{"record":"pair","pair":"head"');
    expect(readFileSync(join(dir, "verdict"), "utf8")).toBe("pass\n");
    expect(existsSync(join(dir, "summary.md"))).toBe(false);
    const record = readGateRecord(JSON.parse(readFileSync(join(dir, "speed.json"), "utf8")));
    expect(record).toMatchObject({ gate: "speed", outcome: "pass", enforced: true, at: NOW.toISOString() });
  });

  it("blocks with the exit code 1 and an error annotation", async () => {
    const { code, out, dir } = await run(args, (arm, id) => (arm === "head" && id === "hash" ? 2 : 1));
    expect(code).toBe(1);
    expect(out).toContain("::error title=speed gate%3A block%2C 1 block::");
    expect(readFileSync(join(dir, "verdict"), "utf8")).toBe("block\n");
    expect(readFileSync(join(dir, "summary.md"), "utf8")).toContain("**Block.**");
  });

  it("prints the reason of the first read and the pairs of the second read", async () => {
    const { code, out, dir } = await run(args, (arm, id, child) => (arm === "head" && id === "draw" && child < SPEED_ROUNDS ? 1 + (child % 2) : 1));
    expect(code).toBe(0);
    expect(out).toContain('The first read gave no outcome: 1 of 2 cases have no outcome. The first is "draw". The second read has 32 rounds of draw.');
    expect(out.match(/"record":"second-pair"/g)).toHaveLength(3);
    expect(out).toContain("Each of the 2 cases is within the claim. It is the second read, with 32 rounds, after a no read.");
    expect(readFileSync(join(dir, "verdict"), "utf8")).toBe("pass\n");
  });

  it("fails with the exit code 1 when the second read has no outcome", async () => {
    const { code, dir } = await run(args, (arm, _id, child) => (arm === "head" ? 1 + (child % 2) : 1));
    expect(code).toBe(1);
    expect(readFileSync(join(dir, "verdict"), "utf8")).toBe("no-read\n");
  });

  it("names a case that the base does not have", async () => {
    const { code, out } = await run(args, (arm, id) => (arm === "base" && id === "draw" ? undefined : 1));
    expect(code).toBe(0);
    expect(out).toContain("draw: not in the gate. The base commit does not have it (no such function).");
  });

  it("runs only the cases of --case", async () => {
    const { code, out } = await run([...args, "--case", "draw", "--rounds", "8"], () => 1);
    expect(code).toBe(0);
    expect(out).not.toContain("hash");
  });

  it("gives the help, and the exit code 2 for a bad argument", async () => {
    expect(await run(["--help"], () => 1)).toMatchObject({ code: 0, out: SPEED_GATE_HELP });
    expect(await run([], () => 1)).toMatchObject({ code: 2, err: expect.stringContaining("give --base") as string });
    expect(await run([...args, "--case", "none"], () => 1)).toMatchObject({ code: 2, err: expect.stringContaining('no case has the name "none"') as string });
    expect(await run([...args, "--rounds", "many"], () => 1)).toMatchObject({ code: 2 });
    expect(await run([...args, "--wrong"], () => 1)).toMatchObject({ code: 2 });
  });
});

describe("speedChild", () => {
  const quick = { samples: 3, targetMs: 0.05, warmMs: 0 };

  it("times a case of the folder, and slows each sample for the flip", async () => {
    const seen: string[] = [];
    const cases = { hash: (root: string) => ({ run: () => seen.push(root), hash: "h1" }) };
    const line = JSON.parse(await speedChild(["--case", "hash"], cases, { ...quick, root: "/checkout" })) as Record<string, unknown>;
    expect(line).toMatchObject({ hash: "h1", ms: expect.any(Number) as number, calls: expect.any(Number) as number });
    expect(new Set(seen)).toEqual(new Set(["/checkout"]));
    await expect(speedChild(["--case", "hash", "--slow", "0"], cases, quick)).rejects.toThrow(/slowdown factor/);
  });

  it("gives a skip line for a function that the checkout does not have", async () => {
    expect(JSON.parse(await speedChild(["--case", "hash"], { hash: () => undefined }))).toEqual({ skipped: "the code of the checkout does not have the function" });
  });

  it("refuses a case that is not in the record", async () => {
    for (const argv of [[], ["--case", "none"], ["--case", "toString"]]) await expect(speedChild(argv, { hash: () => undefined })).rejects.toThrow(/--case is one of hash/);
  });
});

describe("a speed gate on a real repository", () => {
  it("reads the change of the head against the code of the base commit", async () => {
    const repo = folder();
    const git = (...argv: string[]): void => void execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.org", ...argv], { stdio: "pipe" });
    // The child has a time from its folder, so the test holds the path of each arm and no time of this computer.
    mkdirSync(join(repo, "bench"));
    const child = join(repo, "bench", "child.mjs");
    writeFileSync(
      child,
      `import { readFileSync } from "node:fs";
const slow = process.argv.indexOf("--slow");
console.log(JSON.stringify({ ms: Number(readFileSync("ms.txt", "utf8")) * (slow < 0 ? 1 : Number(process.argv[slow + 1])) }));\n`,
    );
    writeFileSync(join(repo, "ms.txt"), "10");
    git("init", "-q");
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    git("tag", "start");
    writeFileSync(join(repo, "ms.txt"), "30");
    git("commit", "-q", "-am", "slow");
    const dir = join(folder(), "base");
    const read = await speedGate({ cases: ["one"], command: [process.execPath, child], base: "start", dir, repo, setup: [], rounds: 4 });
    expect(read.head.cases[0]!.ratio).toBeCloseTo(3, 9);
    expect(read.flip.cases[0]!.ratio).toBeCloseTo(2, 9);
    expect(existsSync(dir)).toBe(false);
  });
});
