/**
 * The speed gate of a repository, for Node only: the code of the base commit against the code of this checkout in one job.
 * The entry has the read, the runner, the command and the child, so a repository gives only its cases.
 *
 * The gate has two claims for each case:
 * - The head arm takes at most `limit` times the time of the base arm. A head that is slower beyond it blocks.
 * - The flip arm, the base with each sample `slow` times slower, reads beyond the limit. Else the run cannot see such a
 *   slowdown, and the case is a no read. A no read is not a pass.
 *
 * A gate with no read gets one second read of its cases with no outcome, with two times the rounds (`readTwice`).
 */
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { errorMessage } from "@mark1russell7/text";
import { timeArm } from "./arm.ts";
import { type BenchEnv, type FreshRun, type StartChild, checkoutArm, freshRun, repoCommit } from "./fresh.ts";
import { gateLine, jobModels, writeGateLine, writeGateVerdict } from "./gate-line.ts";
import { type GateRecordCase, gateRecord, gateRunPlace, limitRecordCases, writeGateRecord } from "./gate-record.ts";
import { type Gate, type GateCaseOutcome, gateOf } from "./gate.ts";
import { type CaseLimit, type LimitVerdict, limitVerdict } from "./limit.ts";
import type { PairedTime } from "./paired.ts";
import { readTwice } from "./second-read.ts";

/** The default limit of a speed gate: the largest ratio of the head over the base that passes. */
export const SPEED_LIMIT = 1.5;

/** The default slowdown of the flip arm of a speed gate. */
export const SPEED_SLOW = 2;

/**
 * The default count of rounds of a speed gate: two times `balancedRounds` of its four arms, thus the order stays balanced.
 * With 8 rounds, the interval of a median at the level 0.95 goes from the lowest value to the highest value. One child on a
 * busy computer then sets the noise of its case, and the gate gives a no read. With 16 rounds, the interval leaves out the
 * 3 lowest values and the 3 highest values.
 */
export const SPEED_ROUNDS = 16;

/** The default count of the samples of a child. An odd count makes the median one of the samples. */
export const SPEED_SAMPLES = 9;

/** The ids of the arms of a speed gate, and of its A/A pair. */
export const SPEED_ARMS: { readonly base: "base"; readonly head: "head"; readonly flip: "base-slow"; readonly aa: "base~aa" } = { base: "base", head: "head", flip: "base-slow", aa: "base~aa" };

/** The longest time of one child of a speed gate, in milliseconds. */
const CHILD_TIMEOUT_MS = 120_000;

/** The options of `speedGateRead`. */
export interface SpeedReadOptions {
  /** The ids of all the cases of the gate. A case with no time is a no read. */
  readonly cases: readonly string[];
  /** The cases that only the head has. The base gives no time for them, so the gate leaves them out. The default is no case. */
  readonly newCases?: readonly string[];
  /** The largest ratio of the head over the base that passes. The default is `SPEED_LIMIT`. */
  readonly limit?: number;
  /** The slowdown of the flip arm, above `limit`. The default is `SPEED_SLOW`. */
  readonly slow?: number;
}

/** The read of one run of a speed gate. */
export interface SpeedRead {
  /** The limit verdict of the head over the base. */
  readonly head: LimitVerdict;
  /** The limit verdict of the flip arm over the base. */
  readonly flip: LimitVerdict;
  /** The outcomes of the gate: each case that the base has, and a flip case for each case whose flip does not read beyond. */
  readonly cases: readonly GateCaseOutcome[];
  readonly gate: Gate;
  /** The cases of the record of the run, with the ratio and the interval of each case that has them. */
  readonly record: readonly GateRecordCase[];
}

/** This function checks the limit and the slowdown of a speed gate. */
function checkedClaims(name: string, options: { readonly limit?: number | undefined; readonly slow?: number | undefined }): { limit: number; slow: number } {
  const limit = options.limit ?? SPEED_LIMIT;
  const slow = options.slow ?? SPEED_SLOW;
  if (!(limit > 1 && Number.isFinite(limit))) throw new RangeError(`${name}: the limit is a finite number above 1, not ${limit}.`);
  if (!(slow > limit && Number.isFinite(slow))) throw new RangeError(`${name}: the slowdown of the flip is a finite number above the limit ${limit}, not ${slow}.`);
  return { limit, slow };
}

/**
 * This function reads the pairs of a run of a speed gate. The A/A rounds of the base give the noise of each case.
 * - A case is a block when the head is beyond the limit.
 * - A case with no time is a no read. Only a case of `newCases` goes out of the gate.
 * - A case whose flip does not read beyond the limit adds a flip case with no read.
 * - A gate with no case left is a no read.
 */
export function speedGateRead(pairs: Readonly<Record<string, readonly PairedTime[]>>, options: SpeedReadOptions): SpeedRead {
  const { limit, slow } = checkedClaims("speedGateRead", options);
  const aa = pairs[SPEED_ARMS.aa] ?? [];
  const head = limitVerdict(pairs[SPEED_ARMS.head] ?? [], aa, { limit, aaFrom: "rounds" });
  const flip = limitVerdict(pairs[SPEED_ARMS.flip] ?? [], aa, { limit, aaFrom: "rounds" });
  const heads = new Map(limitRecordCases(head).map((c) => [c.case, c]));
  const flips = new Map(flip.cases.map((c) => [c.case, c.outcome]));
  const left = new Set(options.newCases);
  const cases: GateCaseOutcome[] = [];
  const record: GateRecordCase[] = [];
  const add = (outcome: GateCaseOutcome, more: GateRecordCase = outcome): void => {
    cases.push(outcome);
    record.push(more);
  };
  for (const id of options.cases) {
    if (left.has(id)) continue;
    const read = head.cases.find((c) => c.case === id);
    add({ case: id, outcome: read?.outcome ?? "cannot decide" }, heads.get(id));
    if (read !== undefined && flips.get(id) !== "beyond") add({ case: `${id} (flip ${slow}x)`, outcome: "cannot decide" });
  }
  return { head, flip, cases, gate: gateOf(cases), record };
}

/** The options of a speed gate. */
export interface SpeedGateOptions {
  /** The ids of the cases. Each child gets one of them after `--case`. */
  readonly cases: readonly string[];
  /**
   * The command of a child, for example `["node", "/repo/scripts/speed-child.ts"]`, with the absolute path of the script of this checkout.
   * Each arm starts the same script in the folder of its own checkout. The script loads the code to time from its folder (`speedChild`).
   */
  readonly command: readonly string[];
  /** The base commit: a hash, a tag or a branch. */
  readonly base: string;
  /** The new folder for the checkout of the base commit. */
  readonly dir: string;
  /** The folder of the repository. The default is the folder of this process. */
  readonly repo?: string;
  /** The commands that prepare the checkout of the base. The default is `pnpm install --frozen-lockfile`. */
  readonly setup?: readonly (readonly string[])[];
  /** The count of rounds, 2 or more. The default is `SPEED_ROUNDS`. A second read has two times this count. */
  readonly rounds?: number;
  /** The largest ratio of the head over the base that passes. The default is `SPEED_LIMIT`. */
  readonly limit?: number;
  /** The slowdown of the flip arm, above `limit`. The default is `SPEED_SLOW`. */
  readonly slow?: number;
  /** The longest time of one child in milliseconds. The default is 120000 (2 minutes). */
  readonly timeoutMs?: number;
  /** The computer of the run. The default is `benchEnv()`. */
  readonly env?: BenchEnv;
  /** The start of a child. The default starts a process. A test gives its own. */
  readonly start?: StartChild;
}

/** The second read of a speed gate. */
export interface SpeedSecondRead {
  /** The cases of the second read: each case with no outcome in the first read. */
  readonly cases: readonly string[];
  /** The rounds of the second read. */
  readonly rounds: number;
  /** The run of the second read. */
  readonly run: FreshRun;
  /** The gate of the first read, which is a no read. */
  readonly first: Gate;
}

/** The result of a speed gate. */
export interface SpeedGateRun extends SpeedRead {
  /** The run of the first read. */
  readonly run: FreshRun;
  /** The second read. Only a gate whose first read had no outcome has it. The fields of `SpeedRead` then use its times for its cases. */
  readonly second?: SpeedSecondRead;
  /** The cases that only the head has, with the reason of the base. */
  readonly newCases: readonly { readonly case: string; readonly reason: string }[];
}

/**
 * This function starts a speed gate: the base commit, the head and the flip, each child in a fresh process.
 * - It makes a git worktree of the base commit in `dir`, prepares it, and removes it at the end, also after an error.
 * - Each round starts four children for each case: the base, the head, the flip and the A/A copy of the base.
 * - A case that the base skips is new only when the head gives a time for it. A case that the head skips is a no read.
 * - After a no read, each case with no outcome gets one second run with two times the rounds. Its new times replace its first times.
 *   The other cases keep their first times. After a block, or when a case has no time, there is no second run.
 */
export async function speedGate(options: SpeedGateOptions): Promise<SpeedGateRun> {
  const { limit, slow } = checkedClaims("speedGate", options);
  const rounds = options.rounds ?? SPEED_ROUNDS;
  if (!Number.isSafeInteger(rounds) || rounds < 2) throw new RangeError(`speedGate: the rounds are a whole number of 2 or more, not ${rounds}.`);
  const repo = resolve(options.repo ?? ".");
  const command = [...options.command];
  const startOf = options.start === undefined ? {} : { start: options.start };
  const shared = { timeoutMs: options.timeoutMs ?? CHILD_TIMEOUT_MS, ...startOf, ...(options.env === undefined ? {} : { env: options.env }) };
  const base = await checkoutArm({ id: SPEED_ARMS.base, commit: options.base, dir: options.dir, command, repo, setup: options.setup ?? [["pnpm", "install", "--frozen-lockfile"]], ...startOf });
  try {
    const head = { id: SPEED_ARMS.head, command, cwd: repo, commit: await repoCommit("HEAD", { repo, ...startOf }) };
    const flip = { id: SPEED_ARMS.flip, command: [...command, "--slow", String(slow)], cwd: base.cwd, commit: base.commit };
    const runOf = (cases: readonly string[], count: number): Promise<FreshRun> => freshRun({ base, candidates: [head, flip], cases, rounds: count, order: "arms", warmUp: 1, ...shared });
    const run = await runOf(options.cases, rounds);
    const skips = run.skipped.filter((s) => s.arm !== SPEED_ARMS.head);
    let newCases: { case: string; reason: string }[] = [];
    if (skips.length > 0) {
      // A wrong name of a function skips in the two arms. Only a time of the head tells that the case is new.
      const check = await freshRun({ base: head, candidates: [], cases: skips.map((s) => s.case), rounds: 1, order: "arms", ...shared });
      const absent = new Set(check.skipped.map((s) => s.case));
      newCases = skips.filter((s) => !absent.has(s.case)).map((s) => ({ case: s.case, reason: s.reason }));
    }
    const readOf = (pairs: FreshRun["pairs"]): SpeedRead => speedGateRead(pairs, { cases: options.cases, newCases: newCases.map((c) => c.case), limit, slow });
    let second: SpeedSecondRead | undefined;
    const { read } = await readTwice<SpeedRead>(
      async (count, first) => {
        if (first === undefined) return readOf(run.pairs);
        const cases = undecidedCases(first);
        second = { cases, rounds: count, run: await runOf(cases, count), first: first.gate };
        return readOf(replacedPairs(run.pairs, second));
      },
      // A case with no time stays a no read, so a second run cannot decide the gate.
      { rounds, outcomeOf: (r) => r.gate.outcome, canDecide: (first) => first.head.cases.length > 0 && first.head.cases.length + newCases.length === new Set(options.cases).size },
    );
    return { run, newCases, ...read, ...(second === undefined ? {} : { second }) };
  } finally {
    await base.remove();
  }
}

/** This function gives the cases of a read with no outcome: the head cannot decide, or the flip does not read beyond the limit. */
function undecidedCases(read: SpeedRead): string[] {
  const flips = new Map(read.flip.cases.map((c) => [c.case, c.outcome]));
  return read.head.cases.filter((c) => c.outcome === "cannot decide" || flips.get(c.case) !== "beyond").map((c) => c.case);
}

/** This function gives the pairs of the first run, where the cases of the second read have only the times of the second run. */
function replacedPairs(first: FreshRun["pairs"], second: SpeedSecondRead): FreshRun["pairs"] {
  const again = new Set(second.cases);
  return Object.fromEntries(Object.entries(first).map(([pair, records]) => [pair, [...records.filter((r) => !again.has(r.case)), ...(second.run.pairs[pair] ?? [])]]));
}

/** The gate of `speedGateCli`: the options of `speedGate` that do not come from the command line, and the names of the gate. */
export interface SpeedGateCommand extends Omit<SpeedGateOptions, "base" | "dir" | "rounds"> {
  /** The id of the gate in its record. It does not change between runs. */
  readonly gate: string;
  /** The name of the gate for a person. */
  readonly title: string;
}

/** The outputs and the environment of `speedGateCli`. The default is the process. */
export interface SpeedGateCliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The environment. The command reads `GITHUB_STEP_SUMMARY`, `GATE_VERDICT_FILE`, `GATE_RECORD_DIR` and the variables of the run from it. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** This function gives the time of the record. The default is the clock of the process. */
  readonly now?: () => Date;
}

/** The help text of `speedGateCli`. */
export const SPEED_GATE_HELP: string = `The speed gate: the code of the base commit against the code of this checkout, each child in a fresh process.

  --base <commit>  the base commit. The repository needs its history.
  --dir <folder>   the new folder for the checkout of the base commit.
  --rounds <n>     the count of rounds, 2 or more. The default is ${SPEED_ROUNDS}.
                   A case with no outcome gets one second read with two times the rounds.
  --case <id>      a case to run. Give the option again for more cases. The default is each case.
  --help           this text.

  The exit code is 0 for a pass, 1 for a block or a no read, and 2 for a bad argument or a run that fails.
`;

/** This function gives the ratio of a case and its widened interval as text. */
function ratioText(c: CaseLimit): string {
  return `${c.ratio.toFixed(3)} times the base (${c.floor.toFixed(3)} to ${c.bound.toFixed(3)})`;
}

/**
 * This function is the command of a speed gate, for a script of the repository.
 * - It prints the records of each pair as one JSON line, and then one line for each case.
 * - After a second read, it prints the reason of the first read, and the pairs of the second read as records with the name `second-pair`.
 * - It writes the gate line, the verdict and the record of the run, as `rigor-gate-line` does. The gate is enforced.
 *
 * @param argv - The arguments after the name of the script.
 * @param gate - The cases, the command of the child and the names of the gate.
 * @param io - The streams and the environment. The default is the process.
 * @returns The exit code: 0 for a pass, 1 for a block or a no read, and 2 for an error.
 */
export async function speedGateCli(argv: readonly string[], gate: SpeedGateCommand, io: SpeedGateCliIo = { stdout: (text) => process.stdout.write(text), stderr: (text) => process.stderr.write(text), env: process.env }): Promise<number> {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: { base: { type: "string" }, dir: { type: "string" }, rounds: { type: "string" }, case: { type: "string", multiple: true }, help: { type: "boolean" } },
      strict: true,
    });
    if (values.help === true) {
      io.stdout(SPEED_GATE_HELP);
      return 0;
    }
    if (values.base === undefined || values.base === "" || values.dir === undefined || values.dir === "") throw new RangeError("give --base <commit> and --dir <new folder>");
    const unknown = values.case?.filter((id) => !gate.cases.includes(id)) ?? [];
    if (unknown.length > 0) throw new RangeError(`no case has the name ${unknown.map((id) => JSON.stringify(id)).join(", ")}. The cases are ${gate.cases.join(", ")}`);
    const { gate: id, title, ...options } = gate;
    const read = await speedGate({ ...options, cases: values.case ?? gate.cases, base: values.base, dir: values.dir, ...(values.rounds === undefined ? {} : { rounds: Number(values.rounds) }) });
    for (const [pair, records] of Object.entries(read.run.pairs)) io.stdout(`${JSON.stringify({ record: "pair", pair, records })}\n`);
    if (read.second !== undefined) {
      const { cases, rounds, run, first } = read.second;
      io.stdout(`The first read gave no outcome: ${first.reason} The second read has ${rounds} rounds of ${cases.join(", ")}.\n`);
      for (const [pair, records] of Object.entries(run.pairs)) io.stdout(`${JSON.stringify({ record: "second-pair", pair, records })}\n`);
    }
    for (const c of read.newCases) io.stdout(`${c.case}: not in the gate. The base commit does not have it (${c.reason}).\n`);
    for (const c of read.head.cases) {
      const flip = read.flip.cases.find((f) => f.case === c.case);
      const slowed = flip === undefined ? "" : `. The flip: ${flip.outcome}, ${ratioText(flip)}`;
      io.stdout(`${c.case}: ${c.outcome}, ${ratioText(c)}, the limit is ${read.head.limit}${slowed}\n`);
    }
    const { outcome } = read.gate;
    const reason = read.second === undefined ? read.gate.reason : `${read.gate.reason} It is the second read, with ${read.second.rounds} rounds, after a no read.`;
    io.stdout(`${outcome}: ${reason}\n`);
    writeGateLine(gateLine(read.cases, { title, enforced: true, reason, models: jobModels([read.run.env]) }), { log: (text) => io.stdout(`${text}\n`), summary: io.env["GITHUB_STEP_SUMMARY"] });
    writeGateVerdict(outcome, io.env["GATE_VERDICT_FILE"] ?? "");
    const at = (io.now ?? (() => new Date()))();
    writeGateRecord(gateRecord({ gate: id, title, enforced: true, at, ...gateRunPlace(io.env), cases: read.record }), io.env["GATE_RECORD_DIR"] ?? "");
    return outcome === "pass" ? 0 : 1;
  } catch (error) {
    io.stderr(`speed gate: ${errorMessage(error)}\n`);
    return 2;
  }
}

/** The work of one case of a speed child. */
export interface SpeedArm {
  /** One call of the code to time. Its value keeps the work of the call. */
  readonly run: () => unknown;
  /** The hash of the result. Two children of one arm with different hashes stop the run. */
  readonly hash?: string;
}

/**
 * One case of a speed child: it loads the code from the folder `root` and makes the inputs. The value undefined tells that
 * the code of `root` does not have the function, for example when the pull request adds it.
 */
export type SpeedCase = (root: string) => SpeedArm | undefined | Promise<SpeedArm | undefined>;

/** The options of `speedChild`. */
export interface SpeedChildOptions {
  /** The folder of the checkout. The default is the folder of this process, because each arm starts in its own checkout. */
  readonly root?: string;
  /** The count of the samples. The default is `SPEED_SAMPLES`. */
  readonly samples?: number;
  /** The target time of one sample in milliseconds, as in `timeArm`. */
  readonly targetMs?: number;
  /** The warm-up time in milliseconds, as in `timeArm`. */
  readonly warmMs?: number;
}

/**
 * This function is the child of a speed gate. It times one case with `timeArm` and gives the JSON line of the child.
 * - The arguments are `--case <id>`, and `--slow <factor>` for the flip arm.
 * - A case that gives undefined gives a skip line. A case that the record does not have is an error.
 *
 * @param argv - The arguments after the name of the script.
 * @param cases - The cases by id.
 * @returns The line for the standard output, with no line end.
 */
export async function speedChild(argv: readonly string[], cases: Readonly<Record<string, SpeedCase>>, options: SpeedChildOptions = {}): Promise<string> {
  const { values } = parseArgs({ args: [...argv], options: { case: { type: "string" }, slow: { type: "string" } }, strict: true });
  const id = values.case;
  if (id === undefined || !Object.hasOwn(cases, id)) throw new RangeError(`speedChild: --case is one of ${Object.keys(cases).join(", ")}, not ${String(id)}.`);
  const arm = await cases[id]!(options.root ?? process.cwd());
  if (arm === undefined) return JSON.stringify({ skipped: "the code of the checkout does not have the function" });
  const { samples = SPEED_SAMPLES, targetMs, warmMs } = options;
  const time = timeArm(arm.run, { samples, slow: values.slow === undefined ? 1 : Number(values.slow), ...(targetMs === undefined ? {} : { targetMs }), ...(warmMs === undefined ? {} : { warmMs }) });
  return JSON.stringify({ ms: time.ms, calls: time.calls, ...(time.warm === undefined ? {} : { warm: time.warm }), ...(arm.hash === undefined ? {} : { hash: arm.hash }) });
}
