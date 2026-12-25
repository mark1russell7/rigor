/**
 * The entry `@mark1russell7/rigor-bench/cpu-profile`: the cost of each function from a CPU profile of V8.
 *
 * `node --cpu-prof` and the profiler of a browser write the profile. A native function and a function of Node.js have
 * their own frames. So a report of the self time of the own functions hides their cost. Thus a function that calls `structuredClone` on a
 * large value looks cheap. Here, each own function also gets the time of the frames below it that are not own code.
 *
 * - The time of a sample is the time to the next sample, so a late sample counts with its true length.
 * - The parts add up to the time of the window: the own functions, the garbage collector, the program, the idle time and the rest.
 * - A window of the profile leaves out the start of the process. A short window has few samples, so each cost has its count of samples.
 *
 * A profile tells where the time goes. It does not judge a change of the speed: the paired runs of this package do.
 */
import { isRecord } from "@mark1russell7/optional/read";

/** One frame of a profile: a function, and its place in a file. */
export interface ProfileFrame {
  /** The name of the function. An anonymous function has the empty name. */
  readonly name: string;
  /** The address of the file. A native frame has the empty address. */
  readonly url: string;
  /** The line of the function, from 1. A native frame has 0. */
  readonly line: number;
}

/** One sample of a profile. */
export interface ProfileSample {
  /** The time from the start of the profile, in milliseconds. */
  readonly atMs: number;
  /** The time to the next sample, or to the end of the profile, in milliseconds. */
  readonly ms: number;
  /** The frames at that time. The running function is the first, and its callers follow. The root is not in the list. */
  readonly stack: readonly ProfileFrame[];
}

/** A CPU profile. */
export interface CpuProfile {
  /** The time from the start to the end, in milliseconds. */
  readonly ms: number;
  readonly samples: readonly ProfileSample[];
}

/** The time of one frame that is not own code, below an own function. */
export interface HiddenCost {
  readonly name: string;
  readonly url: string;
  readonly ms: number;
}

/** The cost of one own function. */
export interface FunctionCost extends ProfileFrame {
  /** The time in the code of the function. */
  readonly selfMs: number;
  /** The time in the frames that are not own code, and whose nearest own caller is this function. */
  readonly hiddenMs: number;
  /** The frames of `hiddenMs`, the largest first. The frame that the function calls gives the name. */
  readonly hidden: readonly HiddenCost[];
  /** The time in which the function is on the stack. A function that calls itself counts one time. */
  readonly totalMs: number;
  /** The count of the samples of `selfMs` and `hiddenMs`. */
  readonly samples: number;
}

/** The costs of one window of a profile. */
export interface ProfileCosts {
  /** The time of the window. The sum of all parts gives it. */
  readonly ms: number;
  readonly samples: number;
  /** The own functions. The function with the largest `selfMs + hiddenMs` is the first. */
  readonly functions: readonly FunctionCost[];
  /** The time of the garbage collector. V8 names no function for it. */
  readonly gcMs: number;
  /** The time of the program outside each function, for example the compiler. */
  readonly programMs: number;
  readonly idleMs: number;
  /** The time of frames that are not own code and that no own function called. */
  readonly restMs: number;
}

/** The options of `profileCosts`. */
export interface ProfileCostOptions {
  /** This function tells if a file is own code. The default takes each file that is not native and not a module of Node.js. */
  readonly own?: (url: string) => boolean;
  /** The start of the window in milliseconds. The default is 0. */
  readonly fromMs?: number;
  /** The end of the window in milliseconds. The default is the end of the profile. */
  readonly untilMs?: number;
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every(isNumber);

/**
 * This function reads the text of a `.cpuprofile` file.
 *
 * @throws TypeError with the name of the bad field when the text is not a CPU profile with samples
 */
export function readCpuProfile(text: string): CpuProfile {
  const bad = (what: string): never => {
    throw new TypeError(`the CPU profile: ${what}`);
  };
  const data: unknown = JSON.parse(text);
  if (!isRecord(data) || !Array.isArray(data["nodes"])) return bad("nodes is not a list");
  const { startTime, endTime, samples, timeDeltas } = data;
  if (!isNumber(startTime) || !isNumber(endTime) || endTime < startTime) return bad("startTime and endTime are not a window");
  if (!isNumbers(samples) || !isNumbers(timeDeltas) || samples.length !== timeDeltas.length || samples.length === 0) return bad("samples and timeDeltas are not two lists of one length");

  const frames = new Map<number, ProfileFrame>();
  const parents = new Map<number, number>();
  for (const node of data["nodes"] as unknown[]) {
    if (!isRecord(node) || !isNumber(node["id"]) || !isRecord(node["callFrame"])) return bad("a node has no id or no callFrame");
    const { functionName, url, lineNumber } = node["callFrame"];
    if (typeof functionName !== "string" || typeof url !== "string" || !isNumber(lineNumber)) return bad(`the callFrame of the node ${String(node["id"])} is not complete`);
    frames.set(node["id"], { name: functionName, url, line: lineNumber + 1 });
    if (isNumber(node["parent"])) parents.set(node["id"], node["parent"]);
    if (isNumbers(node["children"])) for (const child of node["children"]) parents.set(child, node["id"]);
  }

  // One node has one stack, so the samples share it. A node that has no parent is the root.
  const stacks = new Map<number, readonly ProfileFrame[]>();
  const stackOf = (id: number): readonly ProfileFrame[] => {
    const known = stacks.get(id);
    if (known !== undefined) return known;
    const stack: ProfileFrame[] = [];
    const seen = new Set<number>();
    for (let at = id; parents.has(at); at = parents.get(at) as number) {
      const frame = frames.get(at);
      if (frame === undefined || seen.has(at)) return bad(`the node ${String(at)} is not in the tree`);
      seen.add(at);
      stack.push(frame);
    }
    if (!frames.has(id)) return bad(`a sample names the node ${String(id)}, and the profile does not have it`);
    stacks.set(id, stack);
    return stack;
  };

  // V8 can give a sample late, with a delta below zero. The order by time puts it back.
  let clock = 0;
  const times = samples.map((id, i) => ({ id, at: (clock += timeDeltas[i] as number) })).sort((a, b) => a.at - b.at);
  const end = Math.max(endTime - startTime, (times.at(-1) as { at: number }).at);
  return {
    ms: end / 1000,
    samples: times.map(({ id, at }, i) => ({ atMs: at / 1000, ms: ((times[i + 1]?.at ?? end) - at) / 1000, stack: stackOf(id) })),
  };
}

const isOwnFile = (url: string): boolean => url !== "" && !url.startsWith("node:");
const keyOf = (frame: ProfileFrame): string => `${frame.url}:${String(frame.line)}:${frame.name}`;

interface Sum {
  readonly frame: ProfileFrame;
  selfMs: number;
  hiddenMs: number;
  totalMs: number;
  samples: number;
  readonly hidden: Map<string, { readonly name: string; readonly url: string; ms: number }>;
}

/** This function gives the cost of each own function in a window of a profile, with the time that a native frame hides. */
export function profileCosts(profile: CpuProfile, options: ProfileCostOptions = {}): ProfileCosts {
  const { own = isOwnFile, fromMs = 0, untilMs = profile.ms } = options;
  if (!(fromMs < untilMs)) throw new RangeError(`profileCosts: the window from ${String(fromMs)} to ${String(untilMs)} ms is empty`);
  const sums = new Map<string, Sum>();
  const sumOf = (frame: ProfileFrame): Sum => {
    const key = keyOf(frame);
    const sum = sums.get(key) ?? { frame, selfMs: 0, hiddenMs: 0, totalMs: 0, samples: 0, hidden: new Map() };
    sums.set(key, sum);
    return sum;
  };
  const parts = { ms: 0, samples: 0, gcMs: 0, programMs: 0, idleMs: 0, restMs: 0 };
  for (const { atMs, ms: length, stack } of profile.samples) {
    // A sample at the edge counts with its part in the window.
    const ms = Math.min(atMs + length, untilMs) - Math.max(atMs, fromMs);
    if (ms <= 0) continue;
    parts.ms += ms;
    parts.samples += 1;
    for (const key of new Set(stack.filter((frame) => own(frame.url)).map(keyOf))) (sums.get(key) ?? sumOf(stack.find((frame) => keyOf(frame) === key) as ProfileFrame)).totalMs += ms;
    const top = stack[0];
    const nearest = stack.findIndex((frame) => own(frame.url));
    if (top?.name === "(garbage collector)" && top.url === "") parts.gcMs += ms;
    else if (top?.name === "(idle)" && top.url === "") parts.idleMs += ms;
    else if (top === undefined || (top.name === "(program)" && top.url === "")) parts.programMs += ms;
    else if (nearest === -1) parts.restMs += ms;
    else {
      const sum = sumOf(stack[nearest] as ProfileFrame);
      sum.samples += 1;
      if (nearest === 0) sum.selfMs += ms;
      else {
        const callee = stack[nearest - 1] as ProfileFrame;
        const hidden = sum.hidden.get(keyOf(callee)) ?? { name: callee.name, url: callee.url, ms: 0 };
        hidden.ms += ms;
        sum.hiddenMs += ms;
        sum.hidden.set(keyOf(callee), hidden);
      }
    }
  }
  const functions = [...sums.values()]
    .map(({ frame, hidden, ...sum }): FunctionCost => ({ ...frame, ...sum, hidden: [...hidden.values()].sort((a, b) => b.ms - a.ms) }))
    .sort((a, b) => b.selfMs + b.hiddenMs - (a.selfMs + a.hiddenMs) || b.totalMs - a.totalMs);
  return { ...parts, functions };
}

/** This function gives the lines of a report: the parts of the window, then the `top` functions with the largest cost. The default of `top` is 10. */
export function profileCostLines(costs: ProfileCosts, top = 10): string[] {
  const share = (ms: number): string => `${((100 * ms) / costs.ms).toFixed(1)}%`;
  const place = ({ name, url, line }: ProfileFrame): string => `${name === "" ? "(anonymous)" : name} ${url.slice(url.lastIndexOf("/") + 1)}:${String(line)}`;
  return [
    `cpu-profile: ${costs.ms.toFixed(1)} ms, samples ${String(costs.samples)}, gc ${share(costs.gcMs)}, program ${share(costs.programMs)}, idle ${share(costs.idleMs)}, rest ${share(costs.restMs)}`,
    ...costs.functions
      .slice(0, top)
      .filter((one) => one.samples > 0)
      .map((one) => {
        const hidden = one.hidden.slice(0, 3).map((frame) => `${frame.name === "" ? "(anonymous)" : frame.name} ${frame.ms.toFixed(1)} ms`);
        return `cpu-profile: ${share(one.selfMs + one.hiddenMs).padStart(6)}  self ${one.selfMs.toFixed(1)} ms, hidden ${one.hiddenMs.toFixed(1)} ms${hidden.length === 0 ? "" : ` (${hidden.join(", ")})`}, samples ${String(one.samples)}  ${place(one)}`;
      }),
  ];
}
