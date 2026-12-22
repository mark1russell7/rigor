/**
 * The types of one child process of a bench: its limits, its end, its fields and its arm. Each module of the runner imports
 * them from this module, and this module imports no module of the package. Thus the modules of the runner have no import cycle.
 */

/** Two counts of events: in the first half and in the last half of the counted samples of a child. */
export type HalfCounts = readonly [early: number, late: number];

/** Two times in milliseconds: in the first half and in the last half of the counted samples of a child. */
export type HalfTimes = readonly [early: number, late: number];

/** The events of a child in its counted samples. `eventProbe` gives them. */
export interface ChildEvents {
  /** The GC events of each half. */
  readonly gc: HalfCounts;
  /** The GC time of each half: the sum of the durations of its GC events. A line of an older probe has no `gcMs`. */
  readonly gcMs?: HalfTimes;
  /**
   * The longest GC event of each half: the duration of one event, in milliseconds. A half with no GC event has 0.
   * A line of an older probe has no `gcMaxMs`.
   */
  readonly gcMaxMs?: HalfTimes;
  /** The deopts of each half. Only a probe with `deopt: true` counts them. */
  readonly deopt?: HalfCounts;
}

/** The value of one measure of a child, with its unit, for example `{ value: 12.5, unit: "ms" }`. */
export interface ChildMeasure {
  readonly value: number;
  readonly unit: string;
}

/** The measures of a child by name, for example its CPU time and its heap. */
export type ChildMeasures = Readonly<Record<string, ChildMeasure>>;

/** The fields of a child line in addition to its time. Each field is optional. */
export interface ChildFields {
  /** The memory peak of the child process in bytes. `peakRss()` gives it. */
  readonly peakRss?: number;
  /** The warm check of `timeArm`: the median of the last half of the samples over the median of the first half. */
  readonly warm?: number;
  /** The events of the counted samples. */
  readonly events?: ChildEvents;
  /** The other measures of the child. `watchProcess` gives the measures of its process. `measureFloors` and `measureReads` read them. */
  readonly measures?: ChildMeasures;
  /**
   * The other fields of the child line, with their JSON values, for example the samples of a child.
   * The runner keeps them in the record, and it does not examine them. Only a line with another field has `extra`.
   */
  readonly extra?: Readonly<Record<string, unknown>>;
}

/** One arm of a run: its id and the argv of its child. The first item of `command` is the program. */
export interface FreshArm {
  readonly id: string;
  readonly command: readonly string[];
  /** The folder where each child of the arm starts. The default is the folder of this process. */
  readonly cwd?: string;
  /** The commit of the build of the arm. Each record of a pair with this arm names it in `commits`. */
  readonly commit?: string;
}

/** The limits of one child. */
export interface StartOptions {
  /** The longest time of the child in milliseconds. */
  readonly timeoutMs: number;
  /** The most bytes of `stdout` or `stderr`. */
  readonly maxBuffer: number;
  /** The folder where the child starts. The default is the folder of this process. */
  readonly cwd?: string;
  /**
   * The bytes that the child reads on its standard input. The pipe closes after the last byte, so the child then reads
   * the end of its input. The default is no input: the child reads the end at once.
   */
  readonly input?: string | Uint8Array;
}

/** The end of one child. */
export interface ChildExit {
  readonly stdout: string;
  readonly stderr: string;
  /** The exit code, or `null` when a signal stopped the child. */
  readonly code: number | null;
  /** The value is `true` when the child took more time than the limit. */
  readonly timedOut?: boolean;
  /** The reason of a fault outside the child, for example a program that does not exist or too much output. */
  readonly error?: string;
  /**
   * The value is `true` when the memory limit of the container of the child stopped the child. `containerStart` gives it.
   * Without the option `peak`, it comes only from the field `OOMKilled` of Docker, which can miss a stop.
   */
  readonly oomKilled?: boolean;
  /**
   * The memory peak of the cgroup of the container of the child, in bytes: its file `memory.peak`. `containerStart` gives
   * it with the option `peak`. The peak counts the page cache of the container too.
   */
  readonly cgroupPeak?: number;
  /**
   * The largest sample of the working set of the cgroup of the container of the child, in bytes: `memory.current` minus
   * the inactive page cache. `containerStart` gives it with the options `peak` and `sampleMs`. It is not more than `cgroupPeak`.
   */
  readonly cgroupWorkingSet?: number;
  /** The output of each sidecar of the child, in the order of the sidecars. `containerStart` gives it for a child with sidecars. */
  readonly sidecars?: readonly SidecarEnd[];
}

/** The output of a sidecar at the end of its child, from `docker logs`. */
export interface SidecarEnd {
  readonly stdout: string;
  readonly stderr: string;
}

/** The start of one child: it gives the end of the child. The default starts a process with `spawn`, without a shell. */
export type StartChild = (argv: readonly string[], options: StartOptions) => Promise<ChildExit>;
