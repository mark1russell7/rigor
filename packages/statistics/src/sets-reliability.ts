import { type Result, err, ok } from "@mark1russell7/optional";

/**
 * The arithmetic of `setsReliability`: a commutative ring with one, and an order. The JavaScript numbers and the exact
 * fractions are examples. With exact fractions, the result is exact. `NUMBER_RING` of `@mark1russell7/collections` has
 * this shape.
 */
export interface SetsReliabilityRing<N> {
  readonly zero: N;
  readonly one: N;
  readonly add: (a: N, b: N) => N;
  readonly sub: (a: N, b: N) => N;
  readonly mul: (a: N, b: N) => N;
  /** The order of `a` and `b`: below 0, 0 or above 0. It is `NaN` when they have no order. */
  readonly compare: (a: N, b: N) => number;
}

/** The options of `setsReliability`. */
export interface SetsReliabilityOptions {
  /** The fewest sets that work. A whole number from 0. The default is 1. */
  readonly atLeast?: number | undefined;
  /**
   * The largest count of steps. A step is one subproblem of the factoring, or one comparison of two sets. The default
   * is 1000000.
   */
  readonly maxSteps?: number | undefined;
}

/** The exact result of `setsReliability`. */
export interface SetsReliability<N> {
  /** The chance that at least `atLeast` sets work. */
  readonly value: N;
  /** The Birnbaum importance of each part, by index: the value when the part works, minus the value when it fails. */
  readonly importance: readonly N[];
  /** The count of the steps. */
  readonly steps: number;
}

/**
 * The error of `setsReliability` when the factoring passes `maxSteps`. The value is from `low` to `high`, both
 * included. Each subproblem after the budget is open. Its low end is the chance that the likeliest sets all work, and
 * its high end is the noisy-or of its sets (Esary and Proschan, 1963).
 */
export interface SetsReliabilityOverBudget<N> {
  readonly low: N;
  readonly high: N;
  /** The count of the open subproblems. */
  readonly open: number;
  /** The count of the steps. It is equal to `maxSteps`. */
  readonly steps: number;
}

/**
 * This function gives the chance that at least `atLeast` of the sets work. A set works when each of its parts works.
 * Each part works or fails alone, with its chance in `chances`. Two sets can share parts, so they can fail together.
 *
 * - The value is exact in the arithmetic of `ring`. The function factors the sets on their shared parts before it
 *   expands a part. It applies the first step that changes the sets.
 *   1. A part in each set is a factor of the value.
 *   2. Parts in the same sets are one part in series.
 *   3. Sets that are equal but for one part of their own are one set, with those parts in parallel.
 *   4. Groups of sets with no shared part are in parallel.
 *   5. The sets can be the pairs of two lists of sets with no shared part. Then the value is a product.
 *   6. Else, a Shannon expansion on the part of the most sets gives two smaller subproblems.
 * - The steps 3 to 5 need `atLeast` 1. For 2 or more, the expansion takes the smallest group of sets first.
 * - With no shared part, the result is the upper tail of `poissonBinomialTest`, and the steps grow as the count of the
 *   sets times `atLeast`.
 * - The same sets and chances give the same result, bit for bit. The order of the sets and of their parts has no effect.
 * - A part two times in one set counts one time. Two equal sets are two sets: they work together.
 * - A set with no parts always works. When `atLeast` is more than the count of the sets, the value is 0.
 *
 * The function is pure. The work is exponential in the worst case, so `maxSteps` holds it.
 *
 * @param sets - The indices of the parts of each set, in any order.
 * @param chances - The chance that each part works, from zero to one of the ring.
 * @param ring - The arithmetic of the chances.
 * @param options - The count of the sets and the budget.
 * @returns The value in `ok`. When the factoring passes `maxSteps`, `err` holds an interval of the value.
 * @throws RangeError when an index is not in `chances`, a chance is out of its range, or a count is not a whole number.
 */
export function setsReliability<N>(
  sets: readonly (readonly number[])[],
  chances: readonly N[],
  ring: SetsReliabilityRing<N>,
  options: SetsReliabilityOptions = {},
): Result<SetsReliability<N>, SetsReliabilityOverBudget<N>> {
  const { atLeast = 1, maxSteps = 1_000_000 } = options;
  if (!Number.isSafeInteger(atLeast) || atLeast < 0) throw new RangeError(`setsReliability: atLeast is a whole number from 0, not ${atLeast}.`);
  if (!(Number.isInteger(maxSteps) || maxSteps === Number.POSITIVE_INFINITY) || maxSteps < 0) {
    throw new RangeError(`setsReliability: maxSteps is a whole number from 0, or Infinity, not ${maxSteps}.`);
  }
  for (const [index, chance] of chances.entries()) {
    if (!(ring.compare(ring.zero, chance) <= 0 && ring.compare(chance, ring.one) <= 0)) {
      throw new RangeError(`setsReliability: the chance of the part ${index} is not from zero to one of the ring.`);
    }
  }
  const lists = sets.map((list, at) => {
    for (const index of list) {
      if (!Number.isInteger(index) || index < 0 || index >= chances.length) {
        throw new RangeError(`setsReliability: the set ${at} has the part ${index}, which is not an index of the chances.`);
      }
    }
    return [...new Set(list)].sort((a, b) => a - b);
  });
  const factored = factor(lists, atLeast, chances.length, maxSteps);
  const { low, high } = nodeValues(factored, chances, ring);
  const { root, steps, open } = factored;
  if (open > 0) return err({ low: valueOf(ring, low, root), high: valueOf(ring, high, root), open, steps });
  return ok({ value: valueOf(ring, low, root), importance: partImportance(factored, low, chances, ring), steps });
}

// The two ends of the factoring. A subproblem that always works is ONE, and a subproblem that cannot work is ZERO.
const ZERO = -1;
const ONE = -2;

// The kinds of the nodes of a factoring. A node refers only to nodes before it, so one pass in the order of the ids
// gives each value.
const LEAF = 0; // The chance of the part `index`.
const SERIES = 1; // The product of the values of the children.
const PARALLEL = 2; // One minus the product of one minus the values of the children.
const SPLIT = 3; // A Shannon expansion on the node `index` of a variable: the children are the values when it works and when it fails.
const OPEN = 4; // A subproblem after the budget, with its state.

type SetList = readonly (readonly number[])[];

/** A subproblem: at least `need` of the sets work. The sets are sorted, and each set is sorted. */
interface State {
  readonly sets: SetList;
  readonly need: number;
}

interface FactorNode {
  readonly kind: number;
  readonly index: number;
  readonly children: readonly number[];
  readonly state?: State;
}

interface Factored {
  readonly root: number;
  readonly nodes: readonly FactorNode[];
  /** The node of each variable: a part, or a series or parallel group of variables. The parts come first. */
  readonly variables: readonly (number | undefined)[];
  readonly parts: number;
  readonly steps: number;
  readonly open: number;
}

/** One step of the factoring of a subproblem: how its value comes from the values of smaller subproblems. */
interface Plan {
  /**
   * `series`: the product of the variables and the children. `parallel`: the children in parallel. `same`: the one
   * child. `split`: a Shannon expansion on the variable, with the children when it works and when it fails.
   */
  readonly kind: "series" | "parallel" | "same" | "split";
  readonly variables: readonly number[];
  readonly children: readonly State[];
}

interface Frame {
  readonly state: State;
  readonly key: string;
  plan: Plan | undefined;
  readonly results: number[];
}

/** A subproblem that always works: one set with no parts. */
const WORKS: State = { sets: [[]], need: 1 };

function compareLists(a: readonly number[], b: readonly number[]): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) if (a[i] !== b[i]) return (a[i] as number) - (b[i] as number);
  return a.length - b.length;
}

// The normal form of the sets of a subproblem: the sets in order. For one set, a second equal set adds nothing. For
// more, each equal set counts.
function normal(sets: (readonly number[])[], need: number): (readonly number[])[] {
  sets.sort(compareLists);
  return need > 1 ? sets : sets.filter((set, at) => at === 0 || compareLists(sets[at - 1] as readonly number[], set) !== 0);
}

// The sorted set `small` is in the sorted set `large`.
function inside(small: readonly number[], large: readonly number[]): boolean {
  let j = 0;
  for (const value of small) {
    while (j < large.length && (large[j] as number) < value) j += 1;
    if (large[j] !== value) return false;
    j += 1;
  }
  return true;
}

const keyOf = ({ sets, need }: State): string => `${need}|${sets.map((set) => set.join(",")).join(";")}`;

type Occurrences = ReadonlyMap<number, readonly number[]>;

// For each variable of the sets, the positions of the sets that have it, in the order of the sets.
function occurrences(sets: SetList): Occurrences {
  const where = new Map<number, number[]>();
  sets.forEach((set, at) => {
    for (const variable of set) {
      const list = where.get(variable);
      if (list === undefined) where.set(variable, [at]);
      else list.push(at);
    }
  });
  return where;
}

const countOf = (where: Occurrences, variable: number): number => where.get(variable)?.length ?? 0;

// The variable of `set` in the fewest sets. A tie goes to the smallest variable.
function rarest(set: readonly number[], where: Occurrences): number {
  let best = set[0] as number;
  for (const variable of set) if (countOf(where, variable) < countOf(where, best)) best = variable;
  return best;
}

// The variable of `keys` in the most sets. A tie goes to the smallest variable, because the keys are sorted.
function commonest(keys: readonly number[], where: Occurrences): number {
  let best = keys[0] as number;
  for (const variable of keys) if (countOf(where, variable) > countOf(where, best)) best = variable;
  return best;
}

// The groups of the sets with no shared variable, in the order of the first set of each group.
function components(sets: SetList, where: Occurrences): (readonly number[])[][] {
  const parent = sets.map((_, at) => at);
  const find = (at: number): number => {
    let here = at;
    while (parent[here] !== here) {
      parent[here] = parent[parent[here] as number] as number;
      here = parent[here] as number;
    }
    return here;
  };
  for (const list of where.values()) for (const at of list) parent[find(at)] = find(list[0] as number);
  const groups = new Map<number, (readonly number[])[]>();
  sets.forEach((set, at) => {
    const key = find(at);
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [set]);
    else list.push(set);
  });
  return [...groups.values()];
}

// Two lists of sets with no shared variable whose pairs are the sets, or undefined. Two variables of different lists are
// in a set together, so a list is a union of the components of the graph of the pairs of variables in no set together.
// The search keeps a list of the variables not yet found, so its work is the count of the pairs in a set together.
function productSplit(sets: SetList, keys: readonly number[], where: Occurrences): [SetList, SetList] | undefined {
  const found: number[][] = [];
  let left = [...keys];
  while (left.length > 0) {
    const component = [left[0] as number];
    const queue = [left[0] as number];
    left = left.slice(1);
    while (queue.length > 0 && left.length > 0) {
      const variable = queue.pop() as number;
      const together = new Set<number>();
      for (const at of where.get(variable) ?? []) for (const other of sets[at] as readonly number[]) together.add(other);
      const kept: number[] = [];
      for (const other of left) {
        if (together.has(other)) kept.push(other);
        else {
          component.push(other);
          queue.push(other);
        }
      }
      left = kept;
    }
    found.push(component);
  }
  if (found.length < 2) return undefined;
  for (const component of found) {
    const part = new Set(component);
    const inPart = sets.map((set) => set.filter((variable) => part.has(variable)));
    const others = sets.map((set) => set.filter((variable) => !part.has(variable)));
    const count = (lists: SetList): number => new Set(lists.map((list) => list.join(","))).size;
    if (count(inPart) * count(others) === sets.length) return [normal(inPart, 1), normal(others, 1)];
  }
  return undefined;
}

// The factoring of a subproblem into a graph of nodes. The first step that changes the sets of a subproblem is its
// plan, and two equal subproblems are one node. An explicit stack holds the subproblems, so a deep factoring does not
// fill the call stack. Each subproblem and each comparison of two sets is one step. Past the budget, each new
// subproblem is open, and no set is compared.
function factor(lists: number[][], atLeast: number, parts: number, budget: number): Factored {
  const nodes: FactorNode[] = [];
  const variables: (number | undefined)[] = [];
  const groups = new Map<string, number>();
  const memo = new Map<string, number>();
  let steps = 0;
  let open = 0;
  let over = false;
  const take = (): boolean => {
    if (steps >= budget) over = true;
    if (over) return false;
    steps += 1;
    return true;
  };
  const add = (node: FactorNode): number => nodes.push(node) - 1;
  const nodeOf = (variable: number): number => {
    const known = variables[variable];
    if (known !== undefined) return known;
    const node = add({ kind: LEAF, index: variable, children: [] });
    variables[variable] = node;
    return node;
  };
  // One variable for a series or parallel group of variables. The same group gives the same variable in each subproblem.
  const group = (kind: number, list: readonly number[]): number => {
    const members = [...list].sort((a, b) => a - b);
    const key = `${kind}:${members.join(",")}`;
    const known = groups.get(key);
    if (known !== undefined) return known;
    const variable = parts + groups.size;
    groups.set(key, variable);
    variables[variable] = add({ kind, index: -1, children: members.map(nodeOf) });
    return variable;
  };
  // A product or a parallel of children. The child `end` gives the result alone, and the child `none` changes nothing.
  const joined = (kind: number, children: readonly number[], end: number, none: number): number => {
    if (children.includes(end)) return end;
    const kept = children.filter((child) => child !== none);
    return kept.length === 0 ? none : kept.length === 1 ? (kept[0] as number) : add({ kind, index: -1, children: kept });
  };

  // The sets of `large` that hold no other set of `small`. Each set of `small` is under its rarest variable, so a set
  // of `large` meets only the sets of `small` that can be in it. Each comparison is a step.
  const unheld = (small: SetList, large: SetList, where: Occurrences): (readonly number[])[] => {
    const under = new Map<number, (readonly number[])[]>();
    for (const set of small) {
      const key = rarest(set, where);
      const list = under.get(key);
      if (list === undefined) under.set(key, [set]);
      else list.push(set);
    }
    return large.filter((set) => {
      for (const variable of set) {
        for (const other of under.get(variable) ?? []) {
          // A set of the same length is the same set or not in it. The normal form drops a second copy.
          if (other.length >= set.length) continue;
          if (!take()) return true;
          if (inside(other, set)) return false;
        }
      }
      return true;
    });
  };

  // The state of sets that can hold empty sets. An empty set always works, so it lowers the count. A state that needs
  // one set keeps no set that holds another set, so the steps of such a state do not compare all sets again.
  const reduced = (sets: (readonly number[])[], count: number): State => {
    const filled = sets.filter((set) => set.length > 0);
    const need = count - (sets.length - filled.length);
    if (need <= 0) return WORKS;
    const list = normal(filled, need);
    return { sets: need > 1 ? list : unheld(list, list, occurrences(list)), need };
  };

  const plan = ({ sets, need }: State): Plan => {
    const where = occurrences(sets);
    const keys = [...where.keys()].sort((a, b) => a - b);
    // All sets must work, so each variable must work. For one set, the steps below give the same plan.
    if (need > 1 && need === sets.length) return { kind: "series", variables: keys, children: [] };
    // 1. A variable in each set is a factor.
    const common = keys.filter((variable) => countOf(where, variable) === sets.length);
    if (common.length > 0) {
      const drop = new Set(common);
      const rest = sets.map((set) => set.filter((variable) => !drop.has(variable)));
      if (need > 1) return { kind: "series", variables: common, children: [reduced(rest, need)] };
      return { kind: "series", variables: common, children: rest.some((set) => set.length === 0) ? [] : [{ sets: normal(rest, 1), need }] };
    }
    // 2. Variables in the same sets are one variable in series.
    const bySets = new Map<string, number[]>();
    for (const variable of keys) {
      const key = (where.get(variable) ?? []).join(",");
      const list = bySets.get(key);
      if (list === undefined) bySets.set(key, [variable]);
      else list.push(variable);
    }
    const rename = new Map<number, number>();
    for (const members of bySets.values()) {
      if (members.length < 2) continue;
      const variable = group(SERIES, members);
      for (const member of members) rename.set(member, variable);
    }
    if (rename.size > 0) {
      const next = sets.map((set) => [...new Set(set.map((variable) => rename.get(variable) ?? variable))].sort((a, b) => a - b));
      return { kind: "same", variables: [], children: [{ sets: normal(next, need), need }] };
    }
    const apart = components(sets, where);
    if (need > 1) {
      // 6. The expansion ends the smallest group of sets before it starts the next one. Thus the subproblems of two
      // groups add, and they do not multiply.
      const first = apart.reduce((best, sameGroup) => (sameGroup.length < best.length ? sameGroup : best));
      const pick = commonest([...new Set(first.flat())].sort((a, b) => a - b), where);
      const up = reduced(sets.map((set) => set.filter((variable) => variable !== pick)), need);
      return { kind: "split", variables: [pick], children: [up, { sets: sets.filter((set) => !set.includes(pick)), need }] };
    }
    // 3. Sets that are equal but for one variable of their own are one set, with those variables in parallel.
    const byRest = new Map<string, { readonly rest: readonly number[]; readonly own: number[]; readonly at: number[] }>();
    sets.forEach((set, at) => {
      const own = set.filter((variable) => countOf(where, variable) === 1);
      if (own.length !== 1) return;
      const rest = set.filter((variable) => variable !== own[0]);
      const key = rest.join(",");
      const entry = byRest.get(key);
      if (entry === undefined) byRest.set(key, { rest, own: [...own], at: [at] });
      else {
        entry.own.push(...own);
        entry.at.push(at);
      }
    });
    const merged = [...byRest.values()].filter((entry) => entry.at.length > 1);
    if (merged.length > 0) {
      const gone = new Set(merged.flatMap((entry) => entry.at));
      const next = sets.filter((_, at) => !gone.has(at));
      for (const entry of merged) next.push([...entry.rest, group(PARALLEL, entry.own)].sort((a, b) => a - b));
      return { kind: "same", variables: [], children: [{ sets: normal(next, 1), need }] };
    }
    // 4. Groups of sets with no shared variable are in parallel.
    if (apart.length > 1) return { kind: "parallel", variables: [], children: apart.map((list) => ({ sets: list, need })) };
    // 5. The sets are each pair of a set of one list and a set of the other list.
    const product = productSplit(sets, keys, where);
    if (product !== undefined) return { kind: "series", variables: [], children: product.map((list) => ({ sets: list, need })) };
    // 6. A Shannon expansion on the variable of the most sets. When the variable works, a set that holds a shortened set
    // adds nothing. No other set holds another.
    const pick = commonest(keys, where);
    const shortened = sets.filter((set) => set.includes(pick)).map((set) => set.filter((variable) => variable !== pick));
    const without = sets.filter((set) => !set.includes(pick));
    const up = shortened.some((set) => set.length === 0) ? WORKS : { sets: normal([...shortened, ...unheld(shortened, without, where)], 1), need };
    return { kind: "split", variables: [pick], children: [up, { sets: without, need }] };
  };

  const combine = (step: Plan, results: readonly number[]): number => {
    if (step.kind === "series") return joined(SERIES, [...step.variables.map(nodeOf), ...results], ZERO, ONE);
    if (step.kind === "parallel") return joined(PARALLEL, results, ONE, ZERO);
    const [first, second] = results as [number, number | undefined];
    if (second === undefined || first === second) return first;
    return add({ kind: SPLIT, index: nodeOf(step.variables[0] as number), children: [first, second] });
  };

  const frame = (state: State): Frame => ({ state, key: keyOf(state), plan: undefined, results: [] });
  const known = ({ state, key }: Frame): number | undefined => {
    if (state.sets.length < state.need) return ZERO;
    return state.sets[0]?.length === 0 ? ONE : memo.get(key);
  };
  const stack: Frame[] = [frame(reduced(lists, atLeast))];
  let root = ZERO;
  for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
    let result = top.plan === undefined ? known(top) : undefined;
    if (result === undefined && top.plan === undefined) {
      if (take()) top.plan = plan(top.state);
      else {
        result = add({ kind: OPEN, index: -1, children: [], state: top.state });
        open += 1;
        memo.set(top.key, result);
      }
    }
    if (result === undefined) {
      const step = top.plan as Plan;
      const child = step.children[top.results.length];
      if (child !== undefined) {
        stack.push(frame(child));
        continue;
      }
      result = combine(step, top.results);
      memo.set(top.key, result);
    }
    stack.pop();
    const above = stack.at(-1);
    if (above === undefined) root = result;
    else above.results.push(result);
  }
  return { root, nodes, variables, parts, steps, open };
}

const valueOf = <N>(ring: SetsReliabilityRing<N>, values: readonly N[], ref: number): N =>
  ref === ZERO ? ring.zero : ref === ONE ? ring.one : (values[ref] as N);

// The two ends of the value of each node, in the order of the ids. The nodes with children are sums and products with
// coefficients from zero to one, so they keep the order of the two ends. With no open node, the two ends are the same
// array: the value.
function nodeValues<N>(factored: Factored, chances: readonly N[], ring: SetsReliabilityRing<N>): { low: N[]; high: N[] } {
  const { nodes, variables, parts } = factored;
  const low: N[] = [];
  const high: N[] = factored.open > 0 ? [] : low;
  const productOf = (factors: readonly N[]): N => factors.reduce((product, value) => ring.mul(product, value), ring.one);
  const anyOf = (values: readonly N[]): N => ring.sub(ring.one, productOf(values.map((value) => ring.sub(ring.one, value))));
  // A variable has the same value at both ends. A part with no node yet has its chance.
  const chanceOf = (variable: number): N => {
    const node = variables[variable];
    return variable < parts && node === undefined ? (chances[variable] as N) : (low[node as number] as N);
  };
  // An open node has a low end from the likeliest sets, as many as it needs, and a high end from one set or more.
  const openEnd = ({ sets, need }: State, end: "low" | "high"): N => {
    const each = sets.map((set) => ({ set, chance: productOf(set.map(chanceOf)) }));
    if (end === "high") return anyOf(each.map((entry) => entry.chance));
    const likeliest = [...each].sort((a, b) => ring.compare(b.chance, a.chance)).slice(0, need);
    return productOf([...new Set(likeliest.flatMap((entry) => entry.set))].map(chanceOf));
  };
  const pass = (values: N[], end: "low" | "high"): void => {
    for (const node of nodes) {
      const children = node.children.map((child) => valueOf(ring, values, child));
      if (node.kind === LEAF) values.push(chances[node.index] as N);
      else if (node.kind === SERIES) values.push(productOf(children));
      else if (node.kind === PARALLEL) values.push(anyOf(children));
      else if (node.kind === OPEN) values.push(openEnd(node.state as State, end));
      else {
        const chance = values[node.index] as N;
        const [up, down] = children as [N, N];
        values.push(ring.add(ring.mul(chance, up), ring.mul(ring.sub(ring.one, chance), down)));
      }
    }
  };
  pass(low, "low");
  if (high !== low) pass(high, "high");
  return { low, high };
}

// The Birnbaum importance of each part: the derivative of the value by the chance of the part, because the value is
// linear in each chance. The pass goes from the root to the leaves, in the reverse order of the ids. A product gives to
// each child the product of the other children, from the products before and after the child, because the ring has no
// division.
function partImportance<N>(factored: Factored, values: readonly N[], chances: readonly N[], ring: SetsReliabilityRing<N>): N[] {
  const { root, nodes } = factored;
  const importance = chances.map(() => ring.zero);
  const weight = nodes.map(() => ring.zero);
  if (root >= 0) weight[root] = ring.one;
  const give = (child: number, amount: N): void => {
    if (child >= 0) weight[child] = ring.add(weight[child] as N, amount);
  };
  const giveOthers = (here: N, children: readonly number[], factors: readonly N[]): void => {
    const after: N[] = Array.from({ length: factors.length + 1 }, () => ring.one);
    for (let i = factors.length - 1; i >= 0; i -= 1) after[i] = ring.mul(factors[i] as N, after[i + 1] as N);
    let before = ring.one;
    children.forEach((child, i) => {
      give(child, ring.mul(here, ring.mul(before, after[i + 1] as N)));
      before = ring.mul(before, factors[i] as N);
    });
  };
  for (let id = nodes.length - 1; id >= 0; id -= 1) {
    const here = weight[id] as N;
    const { kind, index, children } = nodes[id] as FactorNode;
    if (ring.compare(here, ring.zero) === 0) continue;
    const factors = children.map((child) => valueOf(ring, values, child));
    if (kind === LEAF) importance[index] = ring.add(importance[index] as N, here);
    else if (kind === SERIES) giveOthers(here, children, factors);
    // The value is one minus the product of the failures, so the derivative by a child is the product of the other failures.
    else if (kind === PARALLEL) giveOthers(here, children, factors.map((value) => ring.sub(ring.one, value)));
    else {
      const chance = values[index] as N;
      const [up, down] = children as [number, number];
      give(index, ring.mul(here, ring.sub(factors[0] as N, factors[1] as N)));
      give(up, ring.mul(here, chance));
      give(down, ring.mul(here, ring.sub(ring.one, chance)));
    }
  }
  return importance;
}
