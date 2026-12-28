/**
 * This module searches for a linearization of the operations of some clients on one shared object. A linearization is an
 * order of the operations that obeys the sequential law of the object. It also keeps the order in time: an operation that
 * ends before the call of a second one comes before it.
 *
 * The search is the algorithm of Wing and Gong with the cache of Lowe. It takes the operations one at a time, and it goes
 * back when a call has no place. The cache holds each pair of a set of placed operations and a state, thus the search
 * examines each pair one time. The module knows nothing of the object: the law is a value.
 */

/** A time on one clock. The unit is free. A `bigint` holds a time that a number cannot hold, for example the nanoseconds of a wall clock. */
export type HistoryTime = number | bigint;

/** One operation with the times of its call and of its response. */
export interface TimedOperation<Operation> {
  readonly call: HistoryTime;
  /** The time of the response. An operation with no response has none: it can take effect at each time after its call, or have no effect. */
  readonly return?: HistoryTime | undefined;
  readonly operation: Operation;
}

/** The sequential law of an object: what each operation does when no other one is in flight. */
export interface SequentialModel<State, Operation> {
  readonly initial: State;
  /** This function gives the state after an operation. It gives undefined when the operation cannot have its result in the state. */
  readonly step: (state: State, operation: Operation) => State | undefined;
  /** This function gives a text that is equal for equal states only. */
  readonly key: (state: State) => string;
}

/** The limits of one search. */
export interface SearchLimits {
  /** The longest search, in milliseconds. The default is 60,000. The value 0 has no limit. */
  readonly timeoutMs?: number;
  /** The largest count of the pairs in the cache. A pair takes more memory when more operations are concurrent. The default is 2,000,000. */
  readonly maxPairs?: number;
  /** The clock of the time limit, in milliseconds. The default is `performance.now`. */
  readonly now?: () => number;
}

/** The answer of a search: `Ok` has a linearization, `Illegal` has none, and `Unknown` met a limit before the answer. */
export type Linearization = "Ok" | "Illegal" | "Unknown";

/** The search reads its clock one time in this count of steps. */
const CLOCK_STEPS = 256;

const byTime = (a: HistoryTime, b: HistoryTime): number => (a < b ? -1 : a > b ? 1 : 0);

/** This function gives the limits with their defaults. It throws a `RangeError` for a limit that is not valid. */
export function searchLimits(limits: SearchLimits): Required<SearchLimits> {
  const { timeoutMs = 60_000, maxPairs = 2_000_000, now = () => performance.now() } = limits;
  if (!(Number.isFinite(timeoutMs) && timeoutMs >= 0)) throw new RangeError(`timeoutMs is a number of 0 or more, not ${timeoutMs}.`);
  if (!(Number.isSafeInteger(maxPairs) && maxPairs >= 1)) throw new RangeError(`maxPairs is a whole number of 1 or more, not ${maxPairs}.`);
  return { timeoutMs, maxPairs, now };
}

/**
 * This function tells if the operations have a linearization. An interval is closed, thus two operations that touch at one
 * time are concurrent. The search is synchronous. Its time is approximately linear in the count of the operations when few
 * of them are concurrent. It is exponential in the count of the concurrent operations in the worst case, thus it has limits.
 * The function throws a `RangeError` for an operation that ends before its call.
 */
export function linearizable<State, Operation>(
  operations: readonly TimedOperation<Operation>[],
  model: SequentialModel<State, Operation>,
  limits: SearchLimits = {},
): Linearization {
  const { timeoutMs, maxPairs, now } = searchLimits(limits);
  const wrong = operations.findIndex((each) => !(each.call <= (each.return ?? each.call)));
  if (wrong !== -1) throw new RangeError(`linearizable: the operation ${wrong} ends before its call.`);
  const sorted = operations.toSorted((a, b) => byTime(a.call, b.call));
  const count = sorted.length;

  // The events are a linked list in time. The event `i` is the call of the operation `i`, and `count + i` is its response.
  // At one time, each call comes before each response. The event `head` is before all events.
  const head = 2 * count;
  const next = new Int32Array(head + 1).fill(-1);
  const previous = new Int32Array(head + 1).fill(-1);
  const responses = sorted.flatMap((each, at) => (each.return === undefined ? [] : [at])).sort((a, b) => byTime(sorted[a]!.return!, sorted[b]!.return!));
  let last = head;
  const append = (event: number): void => {
    next[last] = event;
    previous[event] = last;
    last = event;
  };
  let response = 0;
  for (let at = 0; at < count; at++) {
    while (response < responses.length && sorted[responses[response]!]!.return! < sorted[at]!.call) append(count + responses[response++]!);
    append(at);
  }
  while (response < responses.length) append(count + responses[response++]!);

  const remove = (event: number): void => {
    const before = previous[event]!;
    const after = next[event]!;
    next[before] = after;
    if (after !== -1) previous[after] = before;
  };
  const restore = (event: number): void => {
    next[previous[event]!] = event;
    if (next[event] !== -1) previous[next[event]!] = event;
  };
  // Each state gets a short number, thus a long state is in memory one time and not one time for each pair.
  const numbers = new Map<string, number>();
  const stateNumber = (state: State): number => {
    const key = model.key(state);
    const known = numbers.get(key);
    if (known !== undefined) return known;
    numbers.set(key, numbers.size);
    return numbers.size - 1;
  };
  const hasResponse = (at: number): boolean => sorted[at]!.return !== undefined;

  /**
   * This function names the pair of the placed operations and the state. The placed operations are each operation to `top`,
   * less the calls that are in the list before `top`. Those calls are concurrent with `top`, thus the name is short.
   */
  const nameOf = (top: number, state: State): string => {
    let holes = "";
    for (let event = next[head]!; event !== -1 && event < top; event = next[event]!) holes += `${event},`;
    return `${top}:${holes}:${stateNumber(state)}`;
  };

  const seen = new Set<string>();
  const placed: { readonly at: number; readonly state: State; readonly top: number }[] = [];
  let state = model.initial;
  let top = -1;
  let open = responses.length;
  let event = next[head]!;
  const start = now();
  // The search ends when each operation with a response has its place. An operation with no response can stay out.
  for (let steps = 0; open > 0; steps++) {
    if (timeoutMs > 0 && steps % CLOCK_STEPS === 0 && now() - start > timeoutMs) return "Unknown";
    if (event < count) {
      const after = model.step(state, sorted[event]!.operation);
      if (after !== undefined) {
        const at = event;
        remove(at);
        if (hasResponse(at)) remove(count + at);
        const name = nameOf(Math.max(top, at), after);
        if (!seen.has(name)) {
          if (seen.size >= maxPairs) return "Unknown";
          seen.add(name);
          placed.push({ at, state, top });
          if (hasResponse(at)) open--;
          state = after;
          top = Math.max(top, at);
          event = next[head]!;
          continue;
        }
        if (hasResponse(at)) restore(count + at);
        restore(at);
      }
      event = next[event]!;
      continue;
    }
    // This is the response of an operation with no place yet. The operation cannot come later, thus the last choice was wrong.
    const back = placed.pop();
    if (back === undefined) return "Illegal";
    if (hasResponse(back.at)) {
      restore(count + back.at);
      open++;
    }
    restore(back.at);
    ({ state, top } = back);
    event = next[back.at]!;
  }
  return "Ok";
}
