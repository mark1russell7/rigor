import { random } from "@mark1russell7/rigor-generators";
import { type StopTrigger, choiceProblems, planPoints, pointProblem, pointSpecProblems, seedProblem } from "./stops.ts";

/**
 * A disk plan tells a harness which disk fault to apply to the files of a test process, and at which point.
 * An example is a power cut in a transaction: the disk loses each write that no fsync made durable, and the process stops.
 * Then the test examines the files that the disk kept, for example to measure the data loss of a setting of a database.
 *
 * The faults are one family with one shape: a kind and a point. A later kind adds its own fields to this shape. The plan
 * is data, and this module has no I/O. A harness applies a plan. The first harness is the disk tier of
 * `@mark1russell7/harness`, in review in mark1russell7/systems#560. A seed fixes the points of a plan before the run,
 * thus a record keeps the plan, and a later run applies the same faults.
 */

/** This value is the format of a disk plan. */
export const DISK_PLAN_FORMAT = "rigor-disk/1";

/**
 * The kinds of the family of disk faults. Two kinds stop the process at the point, and three kinds let it run on.
 *
 * - `lose-unsynced` is a power cut. The process stops at once, and the disk loses each write of data after the last
 *   fsync of its file. The kind keeps each directory entry: a new file, a rename or an unlink is durable at once.
 * - `torn-write` is a power cut in a write. The disk loses each write after the last fsync, as `lose-unsynced` does.
 *   But it keeps the first part of the write at the point. The field `keep` tells the part.
 * - `fsync-error` makes the fsync at the point fail with `EIO`, and the process runs on. The disk drops the writes of the
 *   file after its last good fsync, as Linux does. With `keepDirty`, the disk keeps them.
 * - `full` makes each write from the point fail with `ENOSPC`, until the end of the run. The process runs on.
 * - `slow` adds `ms` to each write and each fsync from the point, until the end of the run. The process runs on.
 *
 * A later kind loses the directory entries after the last fsync of their directory.
 */
export const DISK_FAULT_KINDS = ["lose-unsynced", "torn-write", "fsync-error", "full", "slow"] as const;

/** A kind of a disk fault. */
export type DiskFaultKind = (typeof DISK_FAULT_KINDS)[number];

/** The kinds of disk faults that stop the process at their point. The other kinds let the process run on. */
export const DISK_STOP_KINDS: readonly DiskFaultKind[] = ["lose-unsynced", "torn-write"];

/**
 * The point of a disk fault has the form of the point of a stop. A step counts the calls of the stop point in the
 * program from 0. A time counts the ms from the start of the process.
 */
export interface DiskFaultAt {
  readonly at: StopTrigger;
}

/** A power cut: the disk loses each write after the last fsync of its file. */
export interface LoseUnsyncedFault extends DiskFaultAt {
  readonly kind: "lose-unsynced";
}

/** A power cut in a write: the disk keeps the part `keep` of the write at the point, and loses the later unsynced writes. */
export interface TornWriteFault extends DiskFaultAt {
  readonly kind: "torn-write";
  /** The part of the bytes of the write that the disk keeps, from 0 to less than 1. A harness rounds it down to whole sectors. */
  readonly keep: number;
}

/** A failed fsync: the fsync at the point gives `EIO`. */
export interface FsyncErrorFault extends DiskFaultAt {
  readonly kind: "fsync-error";
  /** With true, the disk keeps the writes of the file after the error. The default is false: the disk drops them, as Linux does. */
  readonly keepDirty?: boolean;
}

/** A full disk: each write from the point gives `ENOSPC`. */
export interface DiskFullFault extends DiskFaultAt {
  readonly kind: "full";
}

/** A slow disk: each write and each fsync from the point takes `ms` more. */
export interface SlowDiskFault extends DiskFaultAt {
  readonly kind: "slow";
  /** The added time of each write and each fsync, a whole number of ms from 1. */
  readonly ms: number;
}

/** One disk fault: its kind, its point and the fields of its kind. */
export type DiskFault = LoseUnsyncedFault | TornWriteFault | FsyncErrorFault | DiskFullFault | SlowDiskFault;

/** A disk plan is data, thus a record can keep the faults that a harness applied. Each fault is one run of the process. */
export interface DiskPlan {
  /** The name and the version of the format. */
  readonly format: typeof DISK_PLAN_FORMAT;
  /** The seed of a plan from a spec, or `null` for a plan that a person wrote. */
  readonly seed: number | string | null;
  /** The faults, one for each run. In a plan from a spec, the faults are in the order of their points, then of their kinds. */
  readonly faults: readonly DiskFault[];
}

/** A spec tells `diskPlan` the measure of the points, the number of the drawn points and the kinds. */
export interface DiskSpec {
  /**
   * Each point is a whole number from 0 to less than this limit, in the measure of the limit. For steps, the limit is the
   * number of the stop points of a complete run, for example from `countStops` of `@mark1russell7/rigor-testkit`.
   */
  readonly within: StopTrigger;
  /** The number of the seeded points between the edges. */
  readonly draws: number;
  /** The kinds of each point. The default is `["lose-unsynced"]`. */
  readonly kinds?: readonly DiskFaultKind[];
  /** The added time of a `slow` fault. The default is 100 ms. */
  readonly slowMs?: number;
}

/** A drawn `torn-write` fault keeps a whole number of eighths of the write: 0, 1/8 and up to 7/8. */
const TORN_EIGHTHS = 8;
/** The added time of a drawn `slow` fault when the spec gives none. */
const SLOW_MS = 100;

/** This function gives each problem of a disk fault. An empty list means that the fault is valid. */
export function checkDiskFault(fault: DiskFault): readonly string[] {
  if (typeof fault !== "object" || fault === null) return ["A disk fault is an object."];
  const out: string[] = [];
  if (!(DISK_FAULT_KINDS as readonly unknown[]).includes(fault.kind)) out.push(`The kind is one of ${DISK_FAULT_KINDS.join(", ")}, not ${String(fault.kind)}.`);
  const point = pointProblem(fault.at);
  if (point !== undefined) out.push(point);
  if (fault.kind === "torn-write" && !(typeof fault.keep === "number" && fault.keep >= 0 && fault.keep < 1)) {
    out.push(`The part keep of a torn-write is a number from 0 to less than 1, not ${String(fault.keep)}.`);
  }
  if (fault.kind === "fsync-error" && fault.keepDirty !== undefined && typeof fault.keepDirty !== "boolean") {
    out.push(`The field keepDirty of an fsync-error is true or false, not ${String(fault.keepDirty)}.`);
  }
  if (fault.kind === "slow" && !(Number.isSafeInteger(fault.ms) && fault.ms >= 1)) out.push(`The time ms of a slow fault is a whole number from 1, not ${String(fault.ms)}.`);
  return out;
}

/** This function gives each problem of a disk plan. An empty list means that the plan is valid. */
export function checkDiskPlan(plan: DiskPlan): readonly string[] {
  if (typeof plan !== "object" || plan === null) return ["A disk plan is an object."];
  const out: string[] = [];
  if (plan.format !== DISK_PLAN_FORMAT) out.push(`The format is ${DISK_PLAN_FORMAT}, not ${String(plan.format)}.`);
  const seed = seedProblem(plan.seed);
  if (seed !== undefined) out.push(seed);
  if (!Array.isArray(plan.faults)) return [...out, "The faults are a list."];
  plan.faults.forEach((fault, index) => {
    for (const problem of checkDiskFault(fault)) out.push(`The fault ${index}: ${problem}`);
  });
  return out;
}

/** This function gives each problem of a disk spec. An empty list means that the spec is valid. */
export function checkDiskSpec(spec: DiskSpec): readonly string[] {
  const out = [...pointSpecProblems(spec.within, spec.draws), ...choiceProblems(spec.kinds ?? ["lose-unsynced"], DISK_FAULT_KINDS, { one: "kind", many: "kinds" })];
  if (spec.slowMs !== undefined && !(Number.isSafeInteger(spec.slowMs) && spec.slowMs >= 1)) out.push(`The time slowMs is a whole number from 1, not ${String(spec.slowMs)}.`);
  return out;
}

/**
 * This function makes a plan from faults that a person wrote. The faults keep their order. This function throws a
 * `RangeError` for a fault with problems.
 */
export function diskPlanOf(faults: readonly DiskFault[]): DiskPlan {
  const plan: DiskPlan = { format: DISK_PLAN_FORMAT, seed: null, faults: [...faults] };
  const problems = checkDiskPlan(plan);
  if (problems.length > 0) throw new RangeError(`diskPlanOf: ${problems.join(" ")}`);
  return plan;
}

/**
 * This function draws a disk plan from a spec and a seed. The points are those of `stopPlan`: the edges 0, 1 and the
 * limit less 1, and `draws` distinct seeded points between them. Each point has one fault for each kind of the spec.
 * The part of a `torn-write` is a seeded eighth from 0 to 7/8. Its draws do not change the points.
 * This function throws a `RangeError` for a spec with problems.
 */
export function diskPlan(spec: DiskSpec, seed: number | string): DiskPlan {
  const problems = checkDiskSpec(spec);
  if (problems.length > 0) throw new RangeError(`diskPlan: ${problems.join(" ")}`);
  const kinds = spec.kinds ?? (["lose-unsynced"] as const);
  const torn = random(`${String(seed)}:torn-write`);
  const ms = spec.slowMs ?? SLOW_MS;
  const fault = (kind: DiskFaultKind, at: StopTrigger): DiskFault => {
    switch (kind) {
      case "torn-write":
        return { kind, at, keep: torn.int(0, TORN_EIGHTHS - 1) / TORN_EIGHTHS };
      case "slow":
        return { kind, at, ms };
      case "lose-unsynced":
      case "fsync-error":
      case "full":
        return { kind, at };
    }
  };
  const faults = planPoints(spec.within, spec.draws, seed).flatMap((at) => kinds.map((kind) => fault(kind, at)));
  return { format: DISK_PLAN_FORMAT, seed, faults };
}
