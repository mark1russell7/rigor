/**
 * The determinism gate: one input gives one output on each run, each process and each platform. Each job hashes the output of each
 * input into one record, `output-hashes/1`. The gate then compares the records of all the jobs.
 */
import { canonicalHash, sha256Hex } from "@mark1russell7/rigor-generators/hash";
import { isRecord } from "@mark1russell7/optional/read";
import { type Gate, type GateCaseOutcome, gateOf } from "./gate.ts";

/** The schema of a record of output hashes. */
export const OUTPUT_HASHES_SCHEMA = "output-hashes/1";

/** The record of the output hashes of one process. */
export interface OutputHashes {
  readonly schema: typeof OUTPUT_HASHES_SCHEMA;
  /** The name of the process or the job. Each record of a gate has its own name. */
  readonly run: string;
  /** The platform, for example `linux-x64-node24`. */
  readonly platform: string;
  /** The SHA-256 of the output of each input, by the name of the input. */
  readonly hashes: Readonly<Record<string, string>>;
  /** The inputs with two different outputs in this one process. */
  readonly unstable: readonly string[];
}

/** The options of `outputHashes`. */
export interface OutputHashesOptions {
  readonly run: string;
  /** The platform of the record. The default is `platformName()`. */
  readonly platform?: string;
  /** The count of runs of each input in this process: a whole number of 1 or more. The default is 2. A state that stays between two runs shows here. */
  readonly repeats?: number;
}

/** This function gives the name of the platform of this process: the system, the processor and the major version of Node.js. */
export function platformName(host: { readonly platform: string; readonly arch: string; readonly versions: { readonly node: string } } = process): string {
  return `${host.platform}-${host.arch}-node${host.versions.node.split(".")[0]}`;
}

/**
 * This function gives the hash of one output. A text and bytes hash as they are. Each other value hashes as its canonical JSON
 * (RFC 8785), so the order of the keys does not count.
 */
export function outputHash(output: unknown): string {
  return typeof output === "string" || output instanceof Uint8Array ? sha256Hex(output) : canonicalHash(output);
}

/**
 * This function runs each input and gives the record of the output hashes.
 * - Each input runs `repeats` times. The rounds go over all the inputs, so the work on one input can change the state of the next one.
 * - The second round goes in the reverse order. Thus an output that depends on the order of the inputs also shows.
 *
 * @param inputs - The inputs, by their names
 * @param run - The code of the gate. It gets one input and gives its output
 */
export async function outputHashes<T>(inputs: ReadonlyMap<string, T> | Readonly<Record<string, T>>, run: (input: T, name: string) => unknown, options: OutputHashesOptions): Promise<OutputHashes> {
  const repeats = options.repeats ?? 2;
  if (!(Number.isSafeInteger(repeats) && repeats >= 1)) throw new RangeError(`outputHashes: the repeats are a whole number of 1 or more, not ${repeats}.`);
  const list = inputs instanceof Map ? [...(inputs as ReadonlyMap<string, T>)] : Object.entries(inputs as Readonly<Record<string, T>>);
  if (list.length === 0) throw new RangeError("outputHashes: the list of inputs is empty.");
  const hashes = new Map<string, string>();
  const unstable = new Set<string>();
  for (let round = 0; round < repeats; round++) {
    for (const [name, input] of round % 2 === 0 ? list : [...list].reverse()) {
      const hash = outputHash(await run(input, name));
      const first = hashes.get(name);
      if (first === undefined) hashes.set(name, hash);
      else if (first !== hash) unstable.add(name);
    }
  }
  return {
    schema: OUTPUT_HASHES_SCHEMA,
    run: options.run,
    platform: options.platform ?? platformName(),
    hashes: Object.fromEntries(hashes),
    unstable: list.flatMap(([name]) => (unstable.has(name) ? [name] : [])),
  };
}

/**
 * This function reads a record of output hashes from a parsed JSON value.
 *
 * @throws RangeError when the value is not a record of `output-hashes/1`
 */
export function readOutputHashes(value: unknown): OutputHashes {
  const fail = (what: string): never => {
    throw new RangeError(`readOutputHashes: ${what}.`);
  };
  if (!isRecord(value)) return fail("the record is not an object");
  const { schema, run, platform, hashes, unstable } = value;
  if (schema !== OUTPUT_HASHES_SCHEMA) return fail(`the schema is not ${OUTPUT_HASHES_SCHEMA}`);
  if (typeof run !== "string" || run === "") return fail("the field run is not a text");
  if (typeof platform !== "string" || platform === "") return fail("the field platform is not a text");
  if (!isRecord(hashes)) return fail("the field hashes is not an object");
  for (const [name, hash] of Object.entries(hashes)) if (typeof hash !== "string" || !/^[0-9a-f]{64}$/u.test(hash)) fail(`the hash of ${JSON.stringify(name)} is not a SHA-256`);
  if (!Array.isArray(unstable) || unstable.some((name) => typeof name !== "string" || !Object.hasOwn(hashes, name))) return fail("the field unstable is not a list of inputs of the record");
  return { schema, run, platform, hashes: hashes as Record<string, string>, unstable: unstable as string[] };
}

/** The options of `determinismGate`. */
export interface DeterminismOptions {
  /** The platforms that the claim names. A platform with no record gives `cannot decide`. The default is the platforms of the records. */
  readonly platforms?: readonly string[];
  /** The fewest records of each input. The default is 2, because one process cannot show a difference between two processes. */
  readonly minimum?: number;
  /** The expected hash of an input, for example from a file of golden hashes. A different hash is `beyond`. The default is no expected hash. */
  readonly expect?: Readonly<Record<string, string>>;
}

/** One hash of an input, with the records that have it. */
export interface HashRuns {
  readonly hash: string;
  readonly runs: readonly string[];
  readonly platforms: readonly string[];
}

/** The verdict of one input. */
export interface DeterminismCase extends GateCaseOutcome {
  /** The hashes of the input, with the hash of the most records first. */
  readonly hashes: readonly HashRuns[];
  /** The reason of the outcome, in one sentence. */
  readonly reason: string;
}

/** The result of the determinism gate. */
export interface DeterminismGate extends Gate {
  readonly platforms: readonly string[];
  readonly cases: readonly DeterminismCase[];
}

const listOf = (names: readonly string[]): string => names.join(", ");

/**
 * This function gives the determinism gate over the records of all the jobs. Each input is one case.
 * - An input is `beyond` when two records have different hashes, when one process gave two outputs, or when its hash is not the expected hash.
 * - An input is `cannot decide` when a record does not have it, when a stated platform has no record, or with fewer than `minimum` records.
 * - Each other input is `within`. The gate is "pass" only when each input is `within`.
 */
export function determinismGate(records: readonly OutputHashes[], options: DeterminismOptions = {}): DeterminismGate {
  const minimum = options.minimum ?? 2;
  if (!(Number.isSafeInteger(minimum) && minimum >= 1)) throw new RangeError(`determinismGate: the minimum is a whole number of 1 or more, not ${minimum}.`);
  const runs = new Set<string>();
  for (const record of records) {
    if (runs.has(record.run)) throw new RangeError(`determinismGate: two records have the name ${JSON.stringify(record.run)}.`);
    runs.add(record.run);
  }
  const seen = [...new Set(records.map((record) => record.platform))];
  const platforms = options.platforms ?? seen;
  const absent = platforms.filter((platform) => !seen.includes(platform));
  const names = [...new Set([...records.flatMap((record) => Object.keys(record.hashes)), ...Object.keys(options.expect ?? {})])];
  const cases = names.map((name): DeterminismCase => {
    const own = records.filter((record) => Object.hasOwn(record.hashes, name));
    const byHash = new Map<string, OutputHashes[]>();
    for (const record of own) byHash.set(record.hashes[name]!, [...(byHash.get(record.hashes[name]!) ?? []), record]);
    const hashes = [...byHash]
      .map(([hash, list]): HashRuns => ({ hash, runs: list.map((r) => r.run), platforms: [...new Set(list.map((r) => r.platform))] }))
      .sort((a, b) => b.runs.length - a.runs.length);
    const give = (outcome: DeterminismCase["outcome"], reason: string): DeterminismCase => ({ case: name, outcome, hashes, reason });
    const unstable = own.filter((record) => record.unstable.includes(name)).map((record) => record.run);
    if (unstable.length > 0) return give("beyond", `One process gave two outputs, in ${listOf(unstable)}.`);
    if (hashes.length > 1) return give("beyond", `The input has ${hashes.length} outputs: ${hashes.map((h) => `${h.hash.slice(0, 12)} on ${listOf(h.platforms)} (${listOf(h.runs)})`).join(", and ")}.`);
    const wanted = options.expect !== undefined && Object.hasOwn(options.expect, name) ? options.expect[name] : undefined;
    const hash = hashes[0]?.hash;
    if (wanted !== undefined && hash !== undefined && hash !== wanted) return give("beyond", `The hash is ${hash.slice(0, 12)}, and the expected hash is ${wanted.slice(0, 12)}.`);
    const without = records.filter((record) => !Object.hasOwn(record.hashes, name)).map((record) => record.run);
    if (without.length > 0) return give("cannot decide", `The input has no output in ${listOf(without)}.`);
    if (absent.length > 0) return give("cannot decide", `No record comes from ${listOf(absent)}.`);
    if (own.length < minimum) return give("cannot decide", `The input has ${own.length} records, and the gate needs ${minimum}.`);
    return give("within", `The ${own.length} records have one hash on ${platforms.length} platforms.`);
  });
  return { ...gateOf(cases), platforms, cases };
}

/** This function gives one line of an input: its outcome and the reason. */
export function determinismCaseLine(c: DeterminismCase): string {
  return `${c.outcome} ${c.case}: ${c.reason}`;
}
