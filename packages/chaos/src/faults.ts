import { random } from "@mark1russell7/rigor-generators";

/**
 * A fault plan tells a proxy which faults to put into which connections, and at which points. A seed fixes the plan
 * before the run, as it fixes a schedule. Thus a record keeps the plan, and a later run applies the same faults.
 *
 * The plan is data, and this module has no I/O. The proxy that applies a plan is the package `@mark1russell7/rigor-proxy`.
 * Each draw of a plan is an integer from `mulberry32`, thus the same seed gives the same plan on each platform.
 */

/** This value is the format of a fault plan with no windows. */
export const FAULT_PLAN_FORMAT = "rigor-faults/1";

/**
 * This value is the format of a fault plan with windows. A reader of the format `rigor-faults/1` refuses it. Thus an old
 * proxy does not drop the faults of the windows with no word.
 */
export const WINDOW_PLAN_FORMAT = "rigor-faults/2";

/** The formats of a fault plan. */
export type FaultPlanFormat = typeof FAULT_PLAN_FORMAT | typeof WINDOW_PLAN_FORMAT;

/**
 * These are the kinds of faults that a spec draws, in the order that a weight list of a spec uses. The kind `answer` is
 * not in this list, because its parameters are the decision of a person. Only a written plan has it.
 */
export const FAULT_KINDS = ["delay", "stall", "cut", "reset", "split", "reorder", "duplicate", "drop"] as const;

/** A kind of fault that a spec draws. */
export type FaultKind = (typeof FAULT_KINDS)[number];

/** These field names are not fields of an `answer`, because the proxy writes them. */
export const ANSWER_RESERVED_FIELDS = ["connection", "content-length", "transfer-encoding"] as const;

/** The direction of a stream. `up` goes from the client to the server, and `down` goes from the server to the client. */
export type Direction = "up" | "down";

/**
 * The point of a fault in the stream of its direction. `ms` counts from the start of the connection. `byte` counts the
 * bytes of the direction before the fault. `frame` counts the frames of the direction before the fault. The framer of
 * the proxy sets what a frame is: a WebSocket frame, a part of an HTTP message or a TCP read.
 */
export type Trigger = { readonly ms: number } | { readonly byte: number } | { readonly frame: number };

/** These fields tell where a fault occurs. Connection `i` is the connection that the proxy accepts as number `i`, from 0. */
export interface FaultPoint {
  readonly connection: number;
  readonly direction: Direction;
  readonly at: Trigger;
}

/**
 * The kind and the parameters of a fault.
 *
 * - `delay`: each frame that the proxy reads in the next `forMs` goes out `ms` later. The proxy does not stop its reads.
 * - `stall`: the proxy stops reading the direction for `ms`. Thus the sender sees back pressure.
 * - `cut`: the proxy ends both directions with a FIN, as a clean close of TCP.
 * - `reset`: the proxy destroys both directions with a TCP reset (RST).
 * - `split`: the frame goes out in `pieces` writes, with `gapMs` between two writes.
 * - `reorder`: the next `count` frames go out in the reverse order. After `holdMs`, the proxy sends the frames that it holds.
 * - `duplicate`: the frame goes out `1 + copies` times.
 * - `drop`: the next `count` frames do not go out, as the loss of `count` datagrams in a burst. With a point in bytes, the
 *   rest of the frame at the point is the first of the frames. The stream stays open.
 * - `answer`: the proxy writes an HTTP/1.1 response to the client, and ends both directions with a FIN, as a `cut`.
 *   The bytes of both directions after the point do not go through. On `up` at frame 0, the server does not get the
 *   request. On `down` at frame 0, the answer replaces the response of the server. A spec does not draw an answer.
 */
export type FaultAction =
  | { readonly kind: "delay"; readonly ms: number; readonly forMs: number }
  | { readonly kind: "stall"; readonly ms: number }
  | { readonly kind: "cut" }
  | { readonly kind: "reset" }
  | { readonly kind: "split"; readonly pieces: number; readonly gapMs: number }
  | { readonly kind: "reorder"; readonly count: number; readonly holdMs: number }
  | { readonly kind: "duplicate"; readonly copies: number }
  | { readonly kind: "drop"; readonly count: number }
  | AnswerFault;

/** One fault of a plan, at a point of one connection. */
export type Fault = FaultPoint & FaultAction;

/**
 * A window of the time of a run, in ms from the start of the plan. The proxy sets the start of the plan. The window
 * has its start and does not have its end.
 */
export interface FaultWindow {
  readonly from: number;
  readonly to: number;
}

/**
 * A fault of a window applies to each connection that is open at a time in the window. Thus a window can make an
 * outage. For example, a `reset` at `byte: 0` of `up` stops each request of the window. This includes a connection
 * that opened before the window.
 *
 * The point counts from the later of the start of the connection and the start of the window. `ms: 0` is the start of
 * the window, or the start of a connection that opens in the window. `byte: 0` and `frame: 0` are the first byte and
 * the first frame of the direction in the window. A fault that is not due before the end of the window does not occur.
 */
export type WindowFault = { readonly window: FaultWindow; readonly direction: Direction; readonly at: Trigger } & FaultAction;

/**
 * The parameters of an `answer`. The proxy writes the status line, the fields in their order, `content-length` and
 * `connection: close`. A response with the status 204 or 304 has no body and no `content-length`.
 */
export interface AnswerFault {
  readonly kind: "answer";
  /** The status of the response, from 200 to 599. */
  readonly status: number;
  /** The fields of the response, for example `retry-after` or `etag`. The names of `ANSWER_RESERVED_FIELDS` are not fields. */
  readonly fields?: Readonly<Record<string, string>>;
  /** The body of the response, as text. The proxy writes it in UTF-8. */
  readonly body?: string;
}

/** A fault plan is data, thus a record can keep the plan that a proxy applied. */
export interface FaultPlan {
  /** The format is `rigor-faults/2` when the plan has windows, and `rigor-faults/1` when it does not. */
  readonly format: FaultPlanFormat;
  /** The seed of a plan from a spec, or `null` for a plan that a person wrote. */
  readonly seed: number | string | null;
  /** The faults, in the order of their connections. In a plan from a spec, the faults of a connection are in the order of their points. */
  readonly faults: readonly Fault[];
  /** The faults of windows, in the order that a person wrote them. Only a plan of the format `rigor-faults/2` has them. */
  readonly windows?: readonly WindowFault[];
}

/** An interval of whole numbers. Both ends are included, and the low end comes first. */
export type Interval = readonly [number, number];

/** These intervals hold the parameters of the faults of a spec. */
export interface FaultRanges {
  readonly delayMs: Interval;
  readonly delayForMs: Interval;
  readonly stallMs: Interval;
  readonly splitPieces: Interval;
  readonly splitGapMs: Interval;
  readonly reorderCount: Interval;
  readonly reorderHoldMs: Interval;
  readonly duplicateCopies: Interval;
  /** The burst length of a `drop`: the count of the frames that do not go out. */
  readonly dropCount: Interval;
}

/** These intervals are the default parameters of a spec. */
export const DEFAULT_FAULT_RANGES: FaultRanges = {
  delayMs: [50, 2000],
  delayForMs: [100, 5000],
  stallMs: [100, 10_000],
  splitPieces: [2, 8],
  splitGapMs: [0, 50],
  reorderCount: [2, 4],
  reorderHoldMs: [100, 1000],
  duplicateCopies: [1, 2],
  dropCount: [1, 3],
};

/** A spec tells `faultPlan` how many faults to draw, of which kinds, and in which part of each stream. */
export interface FaultSpec {
  /** The number of connections that the plan covers. */
  readonly connections: number;
  /** The number of faults of each connection. */
  readonly perConnection: number;
  /** The weight of each kind. A kind without a weight, or with the weight 0, does not occur. */
  readonly kinds: Partial<Readonly<Record<FaultKind, number>>>;
  /** Each point is a whole number from 0 to less than this limit, in the measure of the limit. */
  readonly within: Trigger;
  /** The directions to draw from. The default is both directions. */
  readonly directions?: readonly Direction[];
  /** The intervals of the parameters. Each interval that the spec does not give comes from `DEFAULT_FAULT_RANGES`. */
  readonly ranges?: Partial<FaultRanges>;
}

const isWhole = (value: unknown, least: number): boolean => typeof value === "number" && Number.isSafeInteger(value) && value >= least;
const isTime = (value: unknown, least: number): boolean => typeof value === "number" && Number.isFinite(value) && value >= least;

/** This function gives the measure and the value of a point, or `undefined` when the point is not valid. */
export function triggerOf(at: Trigger): { readonly measure: "ms" | "byte" | "frame"; readonly value: number } | undefined {
  if (typeof at !== "object" || at === null) return undefined;
  const keys = Object.keys(at);
  if (keys.length !== 1) return undefined;
  const measure = keys[0];
  const value = (at as Record<string, unknown>)[measure as string];
  if (measure === "ms" && isTime(value, 0)) return { measure, value: value as number };
  if ((measure === "byte" || measure === "frame") && isWhole(value, 0)) return { measure, value: value as number };
  return undefined;
}

const PARAMETERS: Readonly<Record<FaultKind, readonly (readonly [string, "time" | "whole", number])[]>> = {
  delay: [
    ["ms", "time", 1],
    ["forMs", "time", 1],
  ],
  stall: [["ms", "time", 1]],
  cut: [],
  reset: [],
  split: [
    ["pieces", "whole", 2],
    ["gapMs", "time", 0],
  ],
  reorder: [
    ["count", "whole", 2],
    ["holdMs", "time", 1],
  ],
  duplicate: [["copies", "whole", 1]],
  drop: [["count", "whole", 1]],
};

/** A token of HTTP: the characters of a field name. */
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/** The value of a field: visible ASCII characters, spaces and tabs, with no space or tab at the ends. */
const FIELD_VALUE = /^(?:[\x21-\x7e](?:[\x20\x09\x21-\x7e]*[\x21-\x7e])?)?$/;

/** This function gives each problem of the parameters of an `answer`. */
function answerProblems(fault: AnswerFault): string[] {
  const out: string[] = [];
  if (!isWhole(fault.status, 200) || fault.status > 599) out.push(`The answer field status is a whole number from 200 to 599, not ${String(fault.status)}.`);
  const fields: unknown = fault.fields ?? {};
  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) out.push("The answer field fields is an object of names and values.");
  else {
    for (const [name, value] of Object.entries(fields)) {
      if (!TOKEN.test(name)) out.push(`The answer field name ${JSON.stringify(name)} is not a token of HTTP.`);
      else if ((ANSWER_RESERVED_FIELDS as readonly string[]).includes(name.toLowerCase())) out.push(`The answer does not set the field ${name}, because the proxy writes it.`);
      if (typeof value !== "string" || !FIELD_VALUE.test(value)) out.push(`The value of the answer field ${name} is text with no line end and no space at the ends, not ${JSON.stringify(value)}.`);
    }
  }
  if (fault.body !== undefined && typeof fault.body !== "string") out.push("The answer field body is text.");
  else if ((fault.status === 204 || fault.status === 304) && (fault.body ?? "") !== "") out.push(`A response with the status ${fault.status} has no body.`);
  return out;
}

/** This function gives each problem of one fault. An empty list means that the fault is valid. */
export function checkFault(fault: Fault): readonly string[] {
  const out: string[] = [];
  if (!isWhole(fault.connection, 0)) out.push(`The connection is a whole number of 0 or more, not ${String(fault.connection)}.`);
  return [...out, ...actionProblems(fault)];
}

/** This function gives each problem of the direction, the point, the kind and the parameters of a fault. */
function actionProblems(fault: Omit<FaultPoint, "connection"> & FaultAction): string[] {
  const out: string[] = [];
  if (fault.direction !== "up" && fault.direction !== "down") out.push(`The direction is up or down, not ${String(fault.direction)}.`);
  if (triggerOf(fault.at) === undefined) out.push(`The point has one key of ms, byte or frame, with a value of 0 or more, not ${JSON.stringify(fault.at)}.`);
  if (fault.kind === "answer") return [...out, ...answerProblems(fault)];
  if (!(FAULT_KINDS as readonly string[]).includes(fault.kind)) {
    out.push(`The kind is one of ${FAULT_KINDS.join(", ")} or answer, not ${String(fault.kind)}.`);
    return out;
  }
  for (const [name, type, least] of PARAMETERS[fault.kind]) {
    const value = (fault as unknown as Record<string, unknown>)[name];
    const valid = type === "whole" ? isWhole(value, least) : isTime(value, least);
    if (!valid) out.push(`The ${fault.kind} field ${name} is a ${type === "whole" ? "whole number" : "time"} of ${least} or more, not ${String(value)}.`);
  }
  return out;
}

/** This function gives each problem of one fault of a window. An empty list means that the fault is valid. */
export function checkWindowFault(fault: WindowFault): readonly string[] {
  const out: string[] = [];
  const window: unknown = fault.window;
  if (typeof window !== "object" || window === null) out.push("The window is an object with the times from and to.");
  else {
    const { from, to } = window as Record<string, unknown>;
    if (!isTime(from, 0) || !isTime(to, 0) || (to as number) <= (from as number)) {
      out.push(`The window has two finite times of 0 or more, from before to, not ${JSON.stringify(window)}.`);
    }
  }
  return [...out, ...actionProblems(fault)];
}

/** This function gives each problem of a plan. An empty list means that the plan is valid. */
export function checkFaultPlan(plan: FaultPlan): readonly string[] {
  const out: string[] = [];
  const windows: unknown = plan.windows;
  if (plan.format === FAULT_PLAN_FORMAT) {
    if (windows !== undefined) out.push(`A plan with windows has the format ${WINDOW_PLAN_FORMAT}, not ${FAULT_PLAN_FORMAT}.`);
  } else if (plan.format !== WINDOW_PLAN_FORMAT) out.push(`The format is ${FAULT_PLAN_FORMAT} or ${WINDOW_PLAN_FORMAT}, not ${String(plan.format)}.`);
  if (!Array.isArray(plan.faults)) return [...out, "The faults are a list."];
  plan.faults.forEach((fault, index) => {
    for (const problem of checkFault(fault)) out.push(`The fault ${index}: ${problem}`);
  });
  if (plan.format !== WINDOW_PLAN_FORMAT) return out;
  if (!Array.isArray(windows)) return [...out, "The windows are a list."];
  (windows as readonly WindowFault[]).forEach((fault, index) => {
    for (const problem of checkWindowFault(fault)) out.push(`The window fault ${index}: ${problem}`);
  });
  return out;
}

/**
 * This function makes a plan from faults that a person wrote. The faults go into the order of their connections, and the
 * faults of one connection keep their order. The faults of windows keep their order. With one window fault or more,
 * the plan has the format `rigor-faults/2`. This function throws a `RangeError` for a fault with problems.
 */
export function faultPlanOf(faults: readonly Fault[], windows: readonly WindowFault[] = []): FaultPlan {
  const sorted = [...faults].sort((a, b) => a.connection - b.connection);
  const plan: FaultPlan =
    windows.length === 0 ? { format: FAULT_PLAN_FORMAT, seed: null, faults: sorted } : { format: WINDOW_PLAN_FORMAT, seed: null, faults: sorted, windows: [...windows] };
  const problems = checkFaultPlan(plan);
  if (problems.length > 0) throw new RangeError(`faultPlanOf: ${problems.join(" ")}`);
  return plan;
}

/** This function gives the faults of one connection, in the order of the plan. */
export function faultsOf(plan: FaultPlan, connection: number): readonly Fault[] {
  return plan.faults.filter((fault) => fault.connection === connection);
}

/**
 * This function gives the points of a sweep of one fault over a stream of `length` units, in order. The points are
 * the edges 0, 1 and `length - 1`, and `draws` distinct seeded points from 2 to `length - 2`. A sweep puts the fault
 * at one point in each run. The unit is the measure of the point: bytes, frames or ms. This function throws a
 * `RangeError` when `length` is less than `draws + 3`.
 */
export function sweepPoints(length: number, draws: number, seed: number | string): number[] {
  if (!Number.isSafeInteger(length) || !Number.isSafeInteger(draws) || draws < 0 || length < draws + 3) {
    throw new RangeError(`sweepPoints: ${String(draws)} draws need a length of ${String(draws + 3)} or more, not ${String(length)}.`);
  }
  const rng = random(seed);
  const points = new Set<number>([0, 1, length - 1]);
  while (points.size < draws + 3) points.add(rng.int(2, length - 2));
  return [...points].sort((a, b) => a - b);
}

/** The least value of each interval. A split has 2 pieces or more, and a reorder has 2 frames or more. */
const RANGE_LEAST: Readonly<Record<keyof FaultRanges, number>> = {
  delayMs: 1,
  delayForMs: 1,
  stallMs: 1,
  splitPieces: 2,
  splitGapMs: 0,
  reorderCount: 2,
  reorderHoldMs: 1,
  duplicateCopies: 1,
  dropCount: 1,
};

/** This function gives each problem of a spec. An empty list means that the spec is valid. */
export function checkFaultSpec(spec: FaultSpec): readonly string[] {
  const out: string[] = [];
  if (!isWhole(spec.connections, 1)) out.push(`The connections are a whole number of 1 or more, not ${String(spec.connections)}.`);
  if (!isWhole(spec.perConnection, 0)) out.push(`The faults of each connection are a whole number of 0 or more, not ${String(spec.perConnection)}.`);
  const weights = Object.entries(spec.kinds ?? {});
  for (const [kind, weight] of weights) {
    if (kind === "answer") out.push("A spec does not draw an answer. Write each answer in a plan with faultPlanOf.");
    else if (!(FAULT_KINDS as readonly string[]).includes(kind)) out.push(`The kind ${kind} is not a kind of fault.`);
    else if (!isTime(weight, 0)) out.push(`The weight of ${kind} is a number of 0 or more, not ${String(weight)}.`);
  }
  const known = weights.filter(([kind]) => (FAULT_KINDS as readonly string[]).includes(kind));
  if (!known.some(([, weight]) => typeof weight === "number" && weight > 0)) out.push("At least one kind of fault has a weight more than 0.");
  const within = triggerOf(spec.within);
  if (within === undefined || !Number.isSafeInteger(within.value) || within.value < 1) {
    out.push(`The limit of the points has one key of ms, byte or frame, with a whole value of 1 or more, not ${JSON.stringify(spec.within)}.`);
  }
  const directions = spec.directions ?? ["up", "down"];
  if (directions.length === 0 || directions.some((d) => d !== "up" && d !== "down")) out.push(`The directions are up or down, not ${JSON.stringify(spec.directions)}.`);
  for (const [name, interval] of Object.entries(spec.ranges ?? {})) {
    if (!Object.hasOwn(RANGE_LEAST, name)) {
      out.push(`The range ${name} is not a range of a fault parameter.`);
      continue;
    }
    const [low, high] = Array.isArray(interval) ? interval : [];
    const least = RANGE_LEAST[name as keyof FaultRanges];
    if (!isWhole(low, least) || !isWhole(high, least) || (high as number) < (low as number)) {
      out.push(`The range ${name} has two whole numbers of ${least} or more, the low one first, not ${JSON.stringify(interval)}.`);
    }
  }
  return out;
}

/**
 * This function draws a fault plan from a spec and a seed. Each connection draws from its own stream, `fork` of the seed.
 * Thus a spec with more connections keeps the faults of the first connections. The faults of a connection are in the
 * order of their points. This function throws a `RangeError` for a spec with problems.
 */
export function faultPlan(spec: FaultSpec, seed: number | string): FaultPlan {
  const problems = checkFaultSpec(spec);
  if (problems.length > 0) throw new RangeError(`faultPlan: ${problems.join(" ")}`);
  const ranges: FaultRanges = { ...DEFAULT_FAULT_RANGES, ...spec.ranges };
  const kinds = FAULT_KINDS.filter((kind) => (spec.kinds[kind] ?? 0) > 0);
  const weights = kinds.map((kind) => spec.kinds[kind] as number);
  const directions = spec.directions ?? (["up", "down"] as const);
  const within = triggerOf(spec.within) as { readonly measure: "ms" | "byte" | "frame"; readonly value: number };
  const root = random(seed);
  const faults: Fault[] = [];
  for (let connection = 0; connection < spec.connections; connection += 1) {
    const rng = root.fork(`connection ${connection}`);
    const draw = (interval: Interval): number => rng.int(interval[0], interval[1]);
    const drawn: { readonly point: number; readonly fault: Fault }[] = [];
    for (let index = 0; index < spec.perConnection; index += 1) {
      const kind = kinds[rng.weighted(weights)] as FaultKind;
      const direction = rng.pick(directions);
      const point = rng.int(0, within.value - 1);
      const base = { connection, direction, at: { [within.measure]: point } as Trigger };
      const fault: Fault =
        kind === "delay"
          ? { ...base, kind, ms: draw(ranges.delayMs), forMs: draw(ranges.delayForMs) }
          : kind === "stall"
            ? { ...base, kind, ms: draw(ranges.stallMs) }
            : kind === "split"
              ? { ...base, kind, pieces: draw(ranges.splitPieces), gapMs: draw(ranges.splitGapMs) }
              : kind === "reorder"
                ? { ...base, kind, count: draw(ranges.reorderCount), holdMs: draw(ranges.reorderHoldMs) }
                : kind === "duplicate"
                  ? { ...base, kind, copies: draw(ranges.duplicateCopies) }
                  : kind === "drop"
                    ? { ...base, kind, count: draw(ranges.dropCount) }
                    : { ...base, kind };
      drawn.push({ point, fault });
    }
    drawn.sort((a, b) => a.point - b.point);
    faults.push(...drawn.map((entry) => entry.fault));
  }
  return { format: FAULT_PLAN_FORMAT, seed, faults };
}
