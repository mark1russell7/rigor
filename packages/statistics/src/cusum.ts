/**
 * The CUSUM detector of a change of the chance of a failure (Page, 1954).
 *
 * The sum starts at 0, and it does not go below 0. Each try adds the log of a ratio: its chance in the fault state,
 * divided by its chance in the healthy state. The alarm comes when the sum gets to the threshold.
 */

/** A plan of a CUSUM detector, and the counts of the tries that get to its threshold first. */
export interface CusumPlan {
  /** The step of a failure: ln(faulty / healthy). */
  readonly failureStep: number;
  /** The step of a success, a negative number: ln((1 - faulty) / (1 - healthy)). */
  readonly successStep: number;
  /** The level of the sum that gives the alarm: ln(runLength). */
  readonly threshold: number;
  /** A lower bound of the mean count of tries between two false alarms (Lorden, 1971). */
  readonly runLength: number;
  /** The fewest failures that get to the threshold. */
  readonly failures: number;
  /** The most successes among those failures that still get to the threshold. */
  readonly successes: number;
}

/**
 * This function plans a CUSUM detector. No rule with the same rate of false alarms has a smaller delay in the worst
 * case (Moustakides, 1986).
 *
 * @param healthy - the chance that a try fails in the healthy state
 * @param faulty - the smallest chance of a failure that the detector finds with this delay
 * @param runLength - the fewest tries between two false alarms, as a mean. The threshold is its log.
 * @throws RangeError when the chances are not in the order 0 < healthy < faulty < 1, or `runLength` is not a finite number of more than 1
 */
export function cusumPlan(healthy: number, faulty: number, runLength: number): CusumPlan {
  if (!(healthy > 0 && healthy < faulty && faulty < 1)) throw new RangeError(`cusumPlan: the plan needs 0 < healthy < faulty < 1, not ${healthy} and ${faulty}.`);
  if (!(runLength > 1 && Number.isFinite(runLength))) throw new RangeError(`cusumPlan: the run length is ${runLength}. It is a finite number of more than 1.`);
  const failureStep = Math.log(faulty / healthy);
  const successStep = Math.log1p(-faulty) - Math.log1p(-healthy);
  const threshold = Math.log(runLength);
  const failures = Math.ceil(threshold / failureStep);
  const successes = Math.floor((failures * failureStep - threshold) / -successStep);
  return { failureStep, successStep, threshold, runLength, failures, successes };
}

/**
 * This function applies a CUSUM plan to the results of tries. It stops at the first alarm, so `failed` can be a stream
 * with no end.
 *
 * @param failed - the result of each try in the order of time: `true` for a failure
 * @returns the index of the try that gives the first alarm, or -1 when no alarm comes
 */
export function cusumAlarm(failed: Iterable<boolean>, plan: Pick<CusumPlan, "failureStep" | "successStep" | "threshold">): number {
  let sum = 0;
  let index = 0;
  for (const failure of failed) {
    sum = Math.max(0, sum + (failure ? plan.failureStep : plan.successStep));
    if (sum >= plan.threshold) return index;
    index += 1;
  }
  return -1;
}
