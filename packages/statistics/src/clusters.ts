/**
 * The clusters of a list of positive numbers, by the steps between the sorted values. It fits values that come in
 * separate groups with a small spread, for example the clock rates of one CPU model.
 */

/**
 * This function sorts a copy of the values and starts a new cluster at each step that is larger than `step`. A step is the
 * next value divided by the value before it, minus 1. Thus 0.1 is a step of 10 %. A step equal to `step` is in the cluster.
 *
 * A fixed grid can split a cluster at an edge. This function has no grid, so the place of a cluster has no effect. A
 * chain of small steps stays in one cluster, so the function does not fit values with no gap.
 *
 * @param values - The values, each a finite number more than 0. The order is free
 * @param step - The largest step in a cluster, a finite number of 0 or more
 * @returns The clusters from the smallest value to the largest value, each with its sorted values
 */
export function splitAtSteps(values: readonly number[], step: number): number[][] {
  if (!(Number.isFinite(step) && step >= 0)) throw new RangeError("splitAtSteps: the step is not a finite number of 0 or more.");
  for (const value of values) if (!(Number.isFinite(value) && value > 0)) throw new RangeError("splitAtSteps: a value is not a finite number more than 0.");
  const clusters: number[][] = [];
  let last: number[] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    const before = last.at(-1);
    if (before === undefined || value > before * (1 + step)) {
      last = [];
      clusters.push(last);
    }
    last.push(value);
  }
  return clusters;
}
