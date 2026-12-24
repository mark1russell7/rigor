/**
 * The recall of a detector from a labeled sample with strata, with its interval. The strata have different rates of
 * labels, so the pooled counts of the sample do not give the recall of the population.
 */
import { bisect } from "./discrete.ts";
import { type Proportion, Z95, wilson } from "./tests.ts";

/**
 * One stratum of a labeled sample. The sample is uniform in the stratum, without replacement.
 *
 * Leave out `found` or `missed` when the stratum cannot have it. A stratum of only the items that the detector flagged
 * has no `missed`. A stratum of only the other items has no `found`. A count of 0 has a different meaning: the sample
 * shows none, but the stratum can have some. Thus it makes the interval wider.
 */
export interface RecallStratum {
  /** The count of the items of the stratum in the population. */
  readonly population: number;
  /** The count of the labeled items of the stratum. It is 1 or more, and not more than `population`. */
  readonly sample: number;
  /** The count of the labeled items that are positive and that the detector found. */
  readonly found?: number | undefined;
  /** The count of the labeled items that are positive and that the detector missed. */
  readonly missed?: number | undefined;
}

/** The recall of a population from a labeled sample with strata. `low` and `high` are the ends of its interval. */
export interface StratifiedRecall extends Proportion {
  /** The estimate `found / (found + missed)`. It is `undefined` when the sample has no positive item. */
  readonly recall: number | undefined;
  /** The estimated count of the positive items of the population that the detector found. */
  readonly found: number;
  /** The estimated count of the positive items of the population that the detector missed. */
  readonly missed: number;
}

/** The two sums of a population and the squares of their distances to their limits, for one end of the recall. */
interface EndTerms {
  /** The estimated count on the side that gets smaller at this end. */
  down: number;
  /** The estimated count on the other side. */
  up: number;
  /** The sum of the squared distances from `down` to the lower limit of each stratum. */
  downSquares: number;
  /** The sum of the squared distances from `up` to the upper limit of each stratum. */
  upSquares: number;
  /** The sum of the products of the two distances, each times the negative correlation of the two counts. */
  products: number;
}

function check(stratum: RecallStratum, index: number): void {
  const { population, sample, found, missed } = stratum;
  const name = `stratifiedRecall: stratum ${index}`;
  for (const [field, value] of Object.entries({ population, sample, found: found ?? 0, missed: missed ?? 0 })) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name}: ${field} is a whole number of 0 or more, not ${value}.`);
  }
  if (sample < 1) throw new RangeError(`${name} has no labeled item. Label one item or more, or leave out the stratum.`);
  if (sample > population) throw new RangeError(`${name}: the sample ${sample} is more than the population ${population}.`);
  if (found === undefined && missed === undefined) throw new RangeError(`${name} needs found, missed or the two.`);
  if ((found ?? 0) + (missed ?? 0) > sample) throw new RangeError(`${name}: found and missed are more than the sample ${sample}.`);
}

/** This function gives the low end of the share `down / (down + up)`, where the two names select the counts. */
function lowEnd(strata: readonly RecallStratum[], down: "found" | "missed", up: "found" | "missed", z: number): number {
  const terms: EndTerms = { down: 0, up: 0, downSquares: 0, upSquares: 0, products: 0 };
  for (const stratum of strata) {
    const { population, sample } = stratum;
    const shrink = Math.sqrt(1 - sample / population);
    const p = (stratum[down] ?? 0) / sample;
    const q = (stratum[up] ?? 0) / sample;
    const below = stratum[down] === undefined ? 0 : population * shrink * (p - wilson(stratum[down], sample, z).low);
    const above = stratum[up] === undefined ? 0 : population * shrink * (wilson(stratum[up], sample, z).high - q);
    // The two counts of one multinomial sample have a negative correlation. It is -1 when each item is positive.
    const against = p === 1 || q === 1 ? 1 : Math.sqrt((p * q) / ((1 - p) * (1 - q)));
    terms.down += population * p;
    terms.up += population * q;
    terms.downSquares += below * below;
    terms.upSquares += above * above;
    terms.products += Math.min(1, against) * below * above;
  }
  if (terms.down === 0) return 0;
  const estimate = terms.down / (terms.down + terms.up);
  // Each item has a label, so the estimate has no error.
  if (terms.downSquares + terms.upSquares === 0) return estimate;
  // The end is the share r at which the distance from (1 - r) down - r up to 0 is equal to its limit. From 0 to the
  // estimate, the sign changes one time, because the difference of the two squares is a quadratic in r.
  const above = (r: number): boolean => {
    const distance = (1 - r) * terms.down - r * terms.up;
    const limit = (1 - r) ** 2 * terms.downSquares + r ** 2 * terms.upSquares + 2 * r * (1 - r) * terms.products;
    return distance * distance > limit;
  };
  return bisect(above, estimate)[0];
}

/**
 * This function gives the recall of a population from a labeled sample with strata, and its interval. Use it when each
 * stratum has its own rate of labels. An example is many labels near the threshold and few labels far below it.
 *
 * - The estimate weighs each labeled item by `population / sample` of its stratum. It is the share of the found items
 *   in the estimated count of the positive items.
 * - The interval joins the Wilson interval of each count of each stratum (the MOVER method for a ratio: Zou and
 *   Donner, 2008, and Donner and Zou, 2012). It uses no random draws.
 * - A stratum with no missed item in its sample still adds its Wilson limit. Thus a large stratum with few labels gives
 *   a low lower end. A bootstrap of the same sample draws no missed item, and its interval is too narrow.
 * - The distances of a stratum get the finite population correction `sqrt(1 - sample / population)`. When each item has a
 *   label, the interval is the estimate.
 * - In the tests, 1000 samples of each of three designs hold the true recall 952, 969 and 916 times at the level 0.95. The
 *   last design has 8 missed items in 5000, and most of its samples show none.
 * - For one stratum where each item is positive, the interval is `wilson(found, sample, z)` with that correction.
 * - When the sample has no positive item, `recall` is `undefined` and the interval is 0 to 1.
 *
 * @param strata - The strata. They do not overlap, and together they hold each item of the population that can be positive.
 * @param z - The z of the interval. The default is `Z95`.
 * @returns The estimate, its interval and the two estimated counts.
 */
export function stratifiedRecall(strata: readonly RecallStratum[], z: number = Z95): StratifiedRecall {
  if (!(z > 0 && Number.isFinite(z))) throw new RangeError(`stratifiedRecall: z is a finite number more than 0, not ${z}.`);
  strata.forEach(check);
  let found = 0;
  let missed = 0;
  for (const stratum of strata) {
    const weight = stratum.population / stratum.sample;
    found += weight * (stratum.found ?? 0);
    missed += weight * (stratum.missed ?? 0);
  }
  if (found + missed === 0) return { recall: undefined, low: 0, high: 1, found, missed };
  return {
    recall: found / (found + missed),
    low: lowEnd(strata, "found", "missed", z),
    high: 1 - lowEnd(strata, "missed", "found", z),
    found,
    missed,
  };
}
