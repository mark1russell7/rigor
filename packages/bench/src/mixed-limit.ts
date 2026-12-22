/** The limit of an entry that mixes the jobs of several groups, for example several CPU models. */
import { median } from "@mark1russell7/rigor-statistics";
import { type RunLimit, runLimit } from "./run-limit.ts";

/**
 * The spread that a mixed entry adds to the worst job median of all groups.
 *
 * - `range`: max - min over all the jobs. This is the rule of an entry with no groups.
 * - `within`: the largest range within one group. It is right only for a group that is already in the entry.
 * - `between`: the range of the group medians.
 * - `between-and-within`: the sum of the two. A new group can be away from the others, and its jobs have a spread of their own.
 */
export type MixedRule = "range" | "within" | "between" | "between-and-within";

/** The rules of a mixed entry, in the order of `MixedRule`. */
export const MIXED_RULES: readonly MixedRule[] = ["range", "within", "between", "between-and-within"];

const rangeOf = (values: readonly number[]): number => Math.max(...values) - Math.min(...values);

/** This function collects the values of each group, in the order of the first value of the group. */
export function byGroup<T>(items: readonly T[], groupOf: (item: T, index: number) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const [i, item] of items.entries()) {
    const name = groupOf(item, i);
    const own = groups.get(name);
    if (own === undefined) groups.set(name, [item]);
    else own.push(item);
  }
  return groups;
}

/** This function gives the largest range within one group. A group with one value has the range 0. */
export function largestRange(groups: Iterable<readonly number[]>): number {
  return Math.max(0, ...[...groups].map(rangeOf));
}

/** This function gives the worst value plus a spread, rounded up to `digits` decimals. */
export function limitWithSpread(values: readonly number[], spread: number, digits: number): RunLimit {
  const worst = Math.max(...values);
  // One value has no range, so `runLimit` gives the rounding alone.
  return { ...runLimit([worst + spread], { minimum: 1, digits }), worst, spread, values: [...values] };
}

/** This function gives the limit of a mixed entry from the job medians and the group of each job. */
export function mixedLimit(medians: readonly number[], groups: readonly string[], rule: MixedRule, digits: number): RunLimit {
  const own = [...byGroup(medians, (_, i) => groups[i]!).values()];
  const within = largestRange(own);
  const between = rangeOf(own.map((group) => median(group)));
  const spread = { range: rangeOf(medians), within, between, "between-and-within": between + within }[rule];
  return limitWithSpread(medians, spread, digits);
}
