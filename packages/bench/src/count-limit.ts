/** The largest count of a kind of read in k processes, from its share in earlier jobs. */
import { type Proportion, binomialTest, wilson } from "@mark1russell7/rigor-statistics";

/** The derivation of the largest count of slow processes. */
export interface SlowCount {
  /** The count of used reads above the limit, in all jobs. */
  readonly above: number;
  /** The count of used reads in all jobs. */
  readonly reads: number;
  /** The Wilson interval of the share of used reads above the limit. Its upper end is the slow rate. */
  readonly rate: Proportion;
  readonly maxSlow: number;
  /** P(Binomial(k, slow rate) > maxSlow): the chance that a job at the slow rate fails check (b). It is under `risk`. */
  readonly chance: number;
}

/** This function gives the smallest count with P(Binomial(k, upper end of the rate) > count) under `risk`. */
export function countLimit(above: number, reads: number, options: { readonly k: number; readonly z: number; readonly risk: number }): SlowCount {
  const { k, z, risk } = options;
  const rate = wilson(above, reads, z);
  // P(X > count) is P(X >= count + 1). The count k always passes, because no job has more than k used reads.
  for (let count = 0; count < k; count++) {
    const p = binomialTest(count + 1, k, rate.high, "greater");
    if (p < risk) return { above, reads, rate, maxSlow: count, chance: p };
  }
  return { above, reads, rate, maxSlow: k, chance: 0 };
}
