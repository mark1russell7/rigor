import { mean } from "./describe.ts";

/** The correlation ratio of values in groups. */
export interface CorrelationRatio {
  /** The correlation ratio η²: the part of the variance of the values that lies between the groups, from 0 to 1. */
  readonly eta2: number;
  /**
   * This field is the bias-corrected form ε² of Kelley (1935).
   *
   * - Chance alone puts `eta2` above 0, and more groups raise it.
   * - The correction removes that part. Thus the value is approximately 0 when the groups have no effect, and it can be below 0.
   */
  readonly eps2: number;
}

/**
 * This function gives the correlation ratio of the values with their group labels, and its bias-corrected form.
 * It tells how much of the spread of the values the group explains, for example the option of one stage of a config.
 *
 * - `eta2` is `SSB / SST`: the sum of squares between the groups, divided by the total sum of squares.
 * - `eps2` is `(SSB - (k - 1) * SSW / (n - k)) / SST` for `n` values in `k` groups. SSW is the sum of squares in the groups.
 *
 * Equal values have no variance to explain. Values with one value or fewer in each group give no variance in a group.
 * In these two cases both results are 0, not NaN.
 *
 * @param values - The values, all finite. There is one value or more.
 * @param labels - The group of each value, in the order of the values. Two labels are the same group when they are `===`.
 */
export function correlationRatio<T>(values: readonly number[], labels: readonly T[]): CorrelationRatio {
  const n = values.length;
  if (n === 0) throw new RangeError("correlationRatio: there are no values.");
  if (labels.length !== n) throw new RangeError(`correlationRatio: there are ${labels.length} labels for ${n} values.`);
  const groups = new Map<T, number[]>();
  values.forEach((value, i) => {
    if (!Number.isFinite(value)) throw new RangeError(`correlationRatio: each value is a finite number, not ${value}.`);
    const label = labels[i] as T;
    const group = groups.get(label);
    if (group === undefined) groups.set(label, [value]);
    else group.push(value);
  });
  const k = groups.size;
  // The rounding of a mean can give equal values a small variance, so the function tests them directly.
  if (n <= k || values.every((value) => value === values[0])) return { eta2: 0, eps2: 0 };
  const center = mean(values);
  let between = 0;
  let within = 0;
  for (const group of groups.values()) {
    const m = mean(group);
    between += group.length * (m - center) ** 2;
    for (const value of group) within += (value - m) ** 2;
  }
  const all = between + within;
  return { eta2: between / all, eps2: (between - (k - 1) * (within / (n - k))) / all };
}
