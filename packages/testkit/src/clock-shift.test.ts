import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, promises, rmSync, stat, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { CLOCK_SHIFT_ENV, clockShiftEnv, shiftClocks, shiftClocksFromEnv, shiftDaysOf } from "./clock-shift.ts";
import { gitFixtures } from "./git-fixture.ts";

const DAY = 86_400_000;
const SHIFT = 40 * DAY;
const folder = mkdtempSync(join(tmpdir(), "rigor-clock-shift-"));
const repos = gitFixtures("rigor-clock-shift-git-", { config: true });
let end = (): void => undefined;
afterEach(() => end());
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
  repos.remove();
});
const near = (value: number, target: number): void => expect(Math.abs(value - target)).toBeLessThan(5000);

describe("shiftClocks", () => {
  it("moves the clock of the program, and puts it back", () => {
    const Real = Date;
    const real = Date.now();
    const origin = performance.timeOrigin;
    end = shiftClocks(SHIFT);
    near(Date.now(), real + SHIFT);
    near(new Date().getTime(), real + SHIFT);
    near(Date.parse(Date()), real + SHIFT);
    expect(performance.timeOrigin).toBe(origin + SHIFT);
    expect(new Date(5).getTime()).toBe(5);
    expect(new Date(2026, 0, 2).getDate()).toBe(2);
    expect(new Date()).toBeInstanceOf(Date);
    end();
    expect(Date).toBe(Real);
    expect(performance.timeOrigin).toBe(origin);
    end();
  });

  it("refuses a second shift and a shift that is not a whole number", () => {
    expect(() => shiftClocks(0.5)).toThrow(RangeError);
    end = shiftClocks(SHIFT);
    expect(() => shiftClocks(DAY)).toThrow("have a shift");
    end();
    end = shiftClocks(DAY);
    near(Date.now(), new Date().getTime());
  });

  it("gives a file that was written before as written later, in each form of stat", async () => {
    const file = join(folder, "a.txt");
    writeFileSync(file, "a");
    const real = statSync(file).mtimeMs;
    const exact = statSync(file, { bigint: true }).mtimeNs;
    end = shiftClocks(SHIFT);
    const stats = statSync(file);
    expect(stats.mtimeMs).toBe(real + SHIFT);
    expect(stats.mtime.getTime()).toBe(Math.trunc(real + SHIFT));
    expect(statSync(file, { bigint: true }).mtimeNs).toBe(exact + BigInt(SHIFT) * 1_000_000n);
    expect((await promises.stat(file)).mtimeMs).toBe(real + SHIFT);
    expect(await new Promise((done) => stat(file, (_error, s) => done(s.mtimeMs)))).toBe(real + SHIFT);
    expect(statSync(join(folder, "none"), { throwIfNoEntry: false })).toBeUndefined();
  });

  it("reads back each time that a test sets, as a date, in seconds and as a text", async () => {
    const file = join(folder, "b.txt");
    writeFileSync(file, "b");
    end = shiftClocks(SHIFT);
    const at = 1_700_000_000;
    for (const time of [at, String(at), new Date(at * 1000)]) {
      utimesSync(file, time, time);
      expect(statSync(file).mtimeMs).toBe(at * 1000);
    }
    await promises.utimes(file, at + 1, at + 1);
    expect(statSync(file).mtimeMs).toBe((at + 1) * 1000);
    end();
    expect(statSync(file).mtimeMs).toBe((at + 1) * 1000 - SHIFT);
  });

  it("gives git the shifted date, and keeps a date of the caller", () => {
    const root = repos.fixture({ "a.txt": "a\n" });
    repos.stageAll(root);
    const dateOf = (): number => Number(execFileSync("git", ["log", "-1", "--format=%ct"], { cwd: root, encoding: "utf8" })) * 1000;
    const real = Date.now();
    end = shiftClocks(SHIFT);
    execFileSync("git", ["commit", "-q", "-m", "one"], { cwd: root });
    near(dateOf(), real + SHIFT);
    execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "two"], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: "@1700000000 +0000" } });
    expect(dateOf()).toBe(1_700_000_000_000);
  });

  it("moves the start time in a PowerShell query, and no other argument", () => {
    const echo = (last: string): string => spawnSync(process.execPath, ["-e", "process.stdout.write(process.argv[1])", last], { encoding: "utf8" }).stdout;
    end = shiftClocks(1000);
    expect(echo("$p.StartTime.ToUnixTimeMilliseconds()")).toBe("($p.StartTime.ToUnixTimeMilliseconds()) + 1000");
    expect(echo("other")).toBe("other");
  });
});

describe("the environment of a shift", () => {
  it("reads whole days only", () => {
    expect([undefined, "", "0", "40", "-3"].map(shiftDaysOf)).toEqual([0, 0, 0, 40, -3]);
    for (const bad of ["x", "1.5", "Infinity"]) expect(() => shiftDaysOf(bad)).toThrow(`${CLOCK_SHIFT_ENV} is a whole number of days`);
  });

  it("adds the preload to the options of Node.js one time", () => {
    const env = clockShiftEnv(40, { NODE_OPTIONS: "--no-warnings", PATH: "/bin" });
    expect(env).toEqual({ NODE_OPTIONS: "--no-warnings --import=@mark1russell7/rigor-testkit/clock-shift/setup", PATH: "/bin", [CLOCK_SHIFT_ENV]: "40" });
    expect(clockShiftEnv(40, env)).toEqual(env);
  });

  it("shifts nothing with 0 days, and does nothing in a process with a shift", () => {
    const Real = Date;
    shiftClocksFromEnv({});
    expect(Date).toBe(Real);
    end = shiftClocks(DAY);
    const Shifted = Date;
    shiftClocksFromEnv({ [CLOCK_SHIFT_ENV]: "3" });
    expect(Date).toBe(Shifted);
  });

  it("shifts a child of Node.js and its own child", () => {
    const setup = pathToFileURL(fileURLToPath(new URL("./clock-shift-setup.ts", import.meta.url))).href;
    const inner = "process.stdout.write(String(Date.now()))";
    const outer = `process.stdout.write(Date.now() + " " + require("node:child_process").execFileSync(process.execPath, ["-e", ${JSON.stringify(inner)}], { encoding: "utf8" }))`;
    const { NODE_OPTIONS: _options, ...env } = process.env;
    const child = spawnSync(process.execPath, ["-e", outer], { encoding: "utf8", env: clockShiftEnv(40, env, setup) });
    expect(child.stderr).toBe("");
    const times = child.stdout.split(" ").map(Number);
    expect(times).toHaveLength(2);
    for (const time of times) expect(Math.abs(time - Date.now() - SHIFT)).toBeLessThan(20_000);
  });
});
