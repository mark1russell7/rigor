/**
 * The entry `@mark1russell7/rigor-bench/allocated`: the bytes that V8 allocated, for the memory laws of a bench. It is for Node.js only.
 *
 * The heap size falls at each garbage collection, so a difference of two heap sizes can be less than 0. The count of the allocated bytes
 * only grows, so its difference is the cost of the work, on a loaded computer too.
 *
 * Node.js gives the count from version 26. An older version gives no value, and a difference of two missing values is `NaN`. A bench then
 * has a wrong record with no fault. So this entry throws there, and `allocatedSkip` gives a test the reason to skip.
 */
import { median } from "@mark1russell7/rigor-statistics";
import { getHeapStatistics } from "node:v8";

/** The count of the empty reads that give the cost of one read. */
const EMPTY_READS = 9;

/** The error of a Node.js that gives no count of the allocated bytes. */
export class NoAllocatedCountError extends Error {
  /** The version of this Node.js. */
  readonly version: string;
  constructor(version: string) {
    super(`Node.js ${version} gives no count of the allocated bytes. Use Node.js 26 or later.`);
    this.name = "NoAllocatedCountError";
    this.version = version;
  }
}

/** The part of the heap statistics of V8 that this entry reads. */
export interface AllocatedStatistics {
  readonly total_allocated_bytes?: number;
}

const statistics = (): AllocatedStatistics => getHeapStatistics() as AllocatedStatistics;

/**
 * This function gives the bytes that V8 allocated on the heap of this thread since its start. It throws a `NoAllocatedCountError` when this
 * Node.js has no count. The count leaves out the memory outside the heap, for example the bytes of a `Buffer`.
 *
 * @param read - The source of the statistics. The default is `getHeapStatistics` of `node:v8`.
 */
export function allocatedTotal(read: () => AllocatedStatistics = statistics): number {
  const total = read().total_allocated_bytes;
  if (total === undefined) throw new NoAllocatedCountError(process.version);
  return total;
}

/**
 * This function gives the reason to skip a test that reads the allocated bytes, or false. In CI it always gives false. There the test runs
 * and fails on a Node.js with no count, so a gate does not go away with no word.
 *
 * @param env - The environment of the run. The variable `CI` tells that the run is in CI.
 * @param read - The source of the statistics.
 */
export function allocatedSkip(env: NodeJS.ProcessEnv = process.env, read: () => AllocatedStatistics = statistics): string | false {
  const inCi = !["", "0", "false"].includes((env["CI"] ?? "").toLowerCase());
  if (inCi || read().total_allocated_bytes !== undefined) return false;
  return `Node.js ${process.version} gives no count of the allocated bytes, so only CI runs this test`;
}

/** The allocated bytes of one piece of work. */
export interface AllocatedRead<T> {
  /** The result of the work. */
  readonly value: T;
  /** The bytes that V8 allocated in the work, with the cost of one read taken off. It is 0 or more. */
  readonly bytes: number;
  /** The median cost of one read in bytes. Work that allocates less than some reads has no safe value: repeat it in `run`. */
  readonly readBytes: number;
}

/** This function gives the median bytes of one read of the count. The read itself allocates. */
function readCost(): number {
  const costs: number[] = [];
  let last = allocatedTotal();
  for (let i = 0; i < EMPTY_READS; i += 1) {
    const next = allocatedTotal();
    costs.push(next - last);
    last = next;
  }
  return median(costs);
}

/**
 * This function runs work one time and gives the bytes that V8 allocated in it. Work that gives a promise ends at its result. Other work of
 * the thread in that time counts too, so do not start two reads at one time.
 */
export function allocatedBy<T>(run: () => Promise<T>): Promise<AllocatedRead<T>>;
export function allocatedBy<T>(run: () => T): AllocatedRead<T>;
export function allocatedBy<T>(run: () => T | Promise<T>): AllocatedRead<T> | Promise<AllocatedRead<T>> {
  const readBytes = readCost();
  const before = allocatedTotal();
  const readOf = (value: T): AllocatedRead<T> => ({ value, bytes: Math.max(0, allocatedTotal() - before - readBytes), readBytes });
  const value = run();
  return value instanceof Promise ? value.then(readOf) : readOf(value);
}
