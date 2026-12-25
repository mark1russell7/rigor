/**
 * The shift of all clocks of a process by some days. A suite that passes today and fails on a later day has a test that depends on
 * the day. A run of the suite with a shift finds that test before the day.
 *
 * A mock of `Date` alone is not enough, because a test compares clocks. It compares a file time with `Date.now()`, or the date of a
 * commit with the day. So all clocks of the process move by the same time:
 *
 * - the clock of the program: `Date.now()` and `new Date()` with no argument, and `performance.timeOrigin`,
 * - the file times: each `stat` gives the time on the disk plus the shift, and each `utimes` stores the time minus the shift. So a time
 *   that a test sets reads back with no change,
 * - the dates of git: each start of git gets `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE` from the shifted clock. A date of the caller stays,
 * - the start time of a process in a PowerShell query whose last argument ends in `.ToUnixTimeMilliseconds()`.
 *
 * A fake clock of a test runner replaces this `Date`, so a test with a fake clock keeps its own time. The bigint form of a time keeps
 * its nanoseconds. A program that is not Node.js or git keeps the real clock.
 */
import childProcess from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

/** The variable that gives the shift in whole days to the entry `/clock-shift/setup`. */
export const CLOCK_SHIFT_ENV = "RIGOR_CLOCK_SHIFT_DAYS";

/** The module that shifts the clocks of each Node.js process that loads it. */
export const CLOCK_SHIFT_SETUP = "@mark1russell7/rigor-testkit/clock-shift/setup";

const DAY_MS = 86_400_000;
const STATE = Symbol.for("@mark1russell7/rigor-testkit/clock-shift");
const holder = globalThis as unknown as Record<symbol, (() => void) | undefined>;

type Fn = (this: unknown, ...args: unknown[]) => unknown;

/** This function reads the shift in days from a text. No text and `0` give 0. It throws for a text that is not a whole number. */
export function shiftDaysOf(text: string | undefined): number {
  const days = text === undefined || text.trim() === "" ? 0 : Number(text);
  if (!Number.isSafeInteger(days)) throw new RangeError(`${CLOCK_SHIFT_ENV} is a whole number of days, not ${JSON.stringify(text)}.`);
  return days;
}

/** This function gives the environment of a command whose Node.js processes, and their Node.js children, run some days later. `setup` is the module to load. */
export function clockShiftEnv(days: number, env: NodeJS.ProcessEnv = process.env, setup: string = CLOCK_SHIFT_SETUP): NodeJS.ProcessEnv {
  const shift = String(shiftDaysOf(String(days)));
  const load = `--import=${setup}`;
  const options = (env["NODE_OPTIONS"] ?? "").split(" ").filter((option) => option !== "" && option !== load);
  return { ...env, [CLOCK_SHIFT_ENV]: shift, NODE_OPTIONS: [...options, load].join(" ") };
}

/** This function replaces a function of a module with a wrap of it, and gives the function that puts the first one back. */
function patch(target: object, name: string, wrap: (real: Fn) => Fn): () => void {
  const table = target as Record<string, unknown>;
  const real = table[name];
  if (typeof real !== "function") return () => undefined;
  table[name] = wrap(real as Fn);
  return () => void (table[name] = real);
}

/** This function moves the times of the stats of a file. */
function laterStats(stats: unknown, shift: number, Real: DateConstructor): unknown {
  if (stats === null || typeof stats !== "object") return stats;
  const table = stats as Record<string, unknown>;
  for (const key of ["atime", "mtime", "ctime", "birthtime"]) {
    const ms = table[`${key}Ms`];
    const ns = table[`${key}Ns`];
    if (typeof ms === "bigint") table[`${key}Ms`] = ms + BigInt(shift);
    else if (typeof ms === "number") table[`${key}Ms`] = ms + shift;
    else continue;
    if (typeof ns === "bigint") table[`${key}Ns`] = ns + BigInt(shift) * 1_000_000n;
    Object.defineProperty(table, key, { value: new Real(Number(ms) + shift), writable: true, configurable: true, enumerable: true });
  }
  return stats;
}

/** This function gives the time of a `utimes` call on the disk. A number is in seconds, as `node:fs` reads it. */
function earlierTime(time: unknown, shift: number, Real: DateConstructor): Date {
  if (typeof time === "number" || typeof time === "bigint") return new Real(Number(time) * 1000 - shift);
  if (typeof time === "string") return new Real((Number.isFinite(Number(time)) ? Number(time) * 1000 : Real.parse(time)) - shift);
  return new Real((time as Date).getTime() - shift);
}

/** This function tells if a command is git: a path to git, or a command line that starts with it. */
const isGit = (file: unknown): boolean => typeof file === "string" && /^(?:.*[\\/])?git(?:\.exe)?(?:\s|$)/i.test(file);

/** This function gives the arguments of a git start with the dates of the shifted clock in its environment. */
function datedArgs(rest: readonly unknown[], date: string): unknown[] {
  const at = rest.findIndex((value) => value !== null && typeof value === "object" && !Array.isArray(value));
  const given = (at < 0 ? {} : rest[at]) as { readonly env?: NodeJS.ProcessEnv };
  const options = { ...given, env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, ...(given.env ?? process.env) } };
  if (at >= 0) return rest.map((value, index) => (index === at ? options : value));
  // The options go after the arguments and before a callback.
  const index = Array.isArray(rest[0]) ? 1 : 0;
  return [...rest.slice(0, index), options, ...rest.slice(index)];
}

/** This function moves the start time in a PowerShell query. */
function laterQuery(args: unknown, shift: number): unknown {
  const last: unknown = Array.isArray(args) ? args.at(-1) : undefined;
  return typeof last === "string" && last.endsWith(".ToUnixTimeMilliseconds()") ? [...(args as unknown[]).slice(0, -1), `(${last}) + ${String(shift)}`] : args;
}

/**
 * This function moves all clocks of this process by `ms`, and gives the function that puts them back. A process has one shift at a
 * time, so a second call before that throws. The named imports of the `node:` modules see the shift too.
 */
export function shiftClocks(ms: number): () => void {
  if (!Number.isSafeInteger(ms)) throw new RangeError(`shiftClocks: the shift is a whole number of ms, not ${String(ms)}.`);
  if (holder[STATE] !== undefined) throw new Error("shiftClocks: the clocks of this process have a shift. End it first.");
  const Real = globalThis.Date;
  const puts: (() => void)[] = [];

  class ShiftedDate extends Real {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(Real.now() + ms);
      else super(...(args as [number]));
    }
    static override now(): number {
      return Real.now() + ms;
    }
  }
  // The call with no `new` gives the text of the time, as `Date()` does.
  globalThis.Date = new Proxy(ShiftedDate, { apply: () => new ShiftedDate().toString() }) as unknown as DateConstructor;
  puts.push(() => void (globalThis.Date = Real));

  const origin = Object.getOwnPropertyDescriptor(performance, "timeOrigin");
  Object.defineProperty(performance, "timeOrigin", { value: performance.timeOrigin + ms, configurable: true });
  puts.push(() => {
    if (origin === undefined) Reflect.deleteProperty(performance, "timeOrigin");
    else Object.defineProperty(performance, "timeOrigin", origin);
  });

  const wrap = (target: object, names: readonly string[], make: (real: Fn) => Fn): void => {
    for (const name of names) puts.push(patch(target, name, make));
  };
  const later = (stats: unknown): unknown => laterStats(stats, ms, Real);
  const earlier = (time: unknown): Date => earlierTime(time, ms, Real);
  wrap(fs, ["statSync", "lstatSync", "fstatSync"], (real) => function (this: unknown, ...args) {
    return later(real.apply(this, args));
  });
  wrap(fs, ["stat", "lstat", "fstat"], (real) => function (this: unknown, ...args) {
    const done = args.at(-1);
    if (typeof done !== "function") return real.apply(this, args);
    return real.apply(this, [...args.slice(0, -1), (error: unknown, stats: unknown) => (done as Fn)(error, later(stats))]);
  });
  wrap(fs.promises, ["stat", "lstat"], (real) => async function (this: unknown, ...args) {
    return later(await real.apply(this, args));
  });
  const store = (real: Fn): Fn => function (this: unknown, target, atime, mtime, ...rest) {
    return real.call(this, target, earlier(atime), earlier(mtime), ...rest);
  };
  wrap(fs, ["utimesSync", "futimesSync", "lutimesSync", "utimes", "futimes", "lutimes"], store);
  wrap(fs.promises, ["utimes", "lutimes"], store);

  for (const name of ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync"]) {
    const line = name === "exec" || name === "execSync";
    wrap(childProcess, [name], (real) => function (this: unknown, file, ...rest) {
      const args = line || rest.length === 0 ? rest : [laterQuery(rest[0], ms), ...rest.slice(1)];
      return real.call(this, file, ...(isGit(file) ? datedArgs(args, `@${String(Math.floor((Real.now() + ms) / 1000))} +0000`) : args));
    });
  }
  syncBuiltinESMExports();
  const end = (): void => {
    if (holder[STATE] !== end) return;
    for (const put of puts.reverse()) put();
    syncBuiltinESMExports();
    holder[STATE] = undefined;
  };
  holder[STATE] = end;
  return end;
}

/** This function shifts the clocks by the days of the variable `RIGOR_CLOCK_SHIFT_DAYS`. With 0 days, or in a process with a shift, it does nothing. */
export function shiftClocksFromEnv(env: NodeJS.ProcessEnv = process.env): void {
  const days = shiftDaysOf(env[CLOCK_SHIFT_ENV]);
  if (days !== 0 && holder[STATE] === undefined) shiftClocks(days * DAY_MS);
}
