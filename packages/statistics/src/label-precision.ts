/**
 * The precision of the findings of a detector or of a review, from the verdicts of a person.
 *
 * A finding can have no verdict yet, and a verdict can be undecided. Both stay out of the precision, and the counts name them.
 * So a high precision from few verdicts is visible as such. The counts of some periods add up, and the precision of the sum weighs
 * each verdict the same. `precisionOrder` tests the claim that the findings with the higher rank are at least as precise as the others.
 */
import { type Proportion, Z95, wilson } from "./tests.ts";

/** The verdict of one finding. `undecided` is a finding that a person read with no clear answer. Undefined is a finding with no verdict. */
export type FindingVerdict = "real" | "false" | "undecided" | undefined;

/** The counts of the verdicts of a group of findings. */
export interface VerdictCounts {
  readonly real: number;
  readonly false: number;
  readonly undecided: number;
  /** The findings with no verdict. */
  readonly unchecked: number;
}

/** The precision of a group of findings. */
export interface LabelPrecision extends VerdictCounts {
  /** All findings of the group. */
  readonly findings: number;
  /** The findings with the verdict `real` or `false`. */
  readonly checked: number;
  /** `real / checked`. It is undefined when no finding is checked. */
  readonly precision: number | undefined;
  /** The Wilson interval of the precision. It is undefined when no finding is checked. */
  readonly interval: Proportion | undefined;
}

/** This function counts the verdicts of a group of findings. */
export function verdictCounts(verdicts: Iterable<FindingVerdict>): VerdictCounts {
  const counts = { real: 0, false: 0, undecided: 0, unchecked: 0 };
  for (const verdict of verdicts) counts[verdict ?? "unchecked"]++;
  return counts;
}

/** This function gives the precision over the sum of the counts of some groups or periods, with its Wilson interval at `z`. */
export function labelPrecision(groups: Iterable<VerdictCounts>, z: number = Z95): LabelPrecision {
  const sum = { real: 0, false: 0, undecided: 0, unchecked: 0 };
  for (const group of groups) {
    for (const key of ["real", "false", "undecided", "unchecked"] as const) {
      const count = group[key];
      if (!(Number.isSafeInteger(count) && count >= 0)) throw new RangeError(`labelPrecision: the count ${key} is a whole number of 0 or more, not ${count}.`);
      sum[key] += count;
    }
  }
  const checked = sum.real + sum.false;
  const read = checked === 0 ? { precision: undefined, interval: undefined } : { precision: sum.real / checked, interval: wilson(sum.real, checked, z) };
  return { ...sum, findings: checked + sum.undecided + sum.unchecked, checked, ...read };
}

/** The counts of the two groups in one period. */
export interface PrecisionPeriod {
  /** The name of the period, for example its date. */
  readonly id: string;
  /** The group that claims to be the more precise one. */
  readonly high: VerdictCounts;
  readonly low: VerdictCounts;
}

/** The options of `precisionOrder`. */
export interface PrecisionOrderOptions {
  /** The count of the periods that must hold. The default is 5. */
  readonly need?: number;
  /** The z value of the intervals. The default is the 95 % level. */
  readonly z?: number;
}

/** The read of the claim that one group is at least as precise as the other. */
export interface PrecisionOrder {
  readonly need: number;
  /** The periods with a checked finding in each group. Only these count. */
  readonly periods: readonly string[];
  /** The periods where the precision of `high` is at least the precision of `low`. */
  readonly held: readonly string[];
  /** The precision of each group over the counted periods together. */
  readonly high: LabelPrecision;
  readonly low: LabelPrecision;
  /** True when `need` periods hold, and the pooled precision of `high` is at least that of `low`. */
  readonly holds: boolean;
}

/**
 * This function tests the claim over some periods. The count of the periods alone can pass with a small sample in each one. The
 * pooled precision alone can pass from one large period. So the claim needs both.
 */
export function precisionOrder(periods: Iterable<PrecisionPeriod>, options: PrecisionOrderOptions = {}): PrecisionOrder {
  const { need = 5, z = Z95 } = options;
  if (!(Number.isSafeInteger(need) && need >= 1)) throw new RangeError(`precisionOrder: need is a whole number of 1 or more, not ${need}.`);
  const reads = [...periods].map((period) => ({ period, high: labelPrecision([period.high], z), low: labelPrecision([period.low], z) }));
  const counted = reads.filter((read) => read.high.checked > 0 && read.low.checked > 0);
  // The products of whole numbers compare the two fractions with no rounding.
  const atLeast = (a: LabelPrecision, b: LabelPrecision): boolean => a.real * b.checked >= b.real * a.checked;
  const held = counted.filter((read) => atLeast(read.high, read.low)).map((read) => read.period.id);
  const high = labelPrecision(counted.map((read) => read.high), z);
  const low = labelPrecision(counted.map((read) => read.low), z);
  return { need, periods: counted.map((read) => read.period.id), held, high, low, holds: held.length >= need && atLeast(high, low) };
}
