/**
 * The linear histogram: the counts of values in equal parts of a fixed range. A chart draws the shape of a sample with
 * it, for example a ridge or a bar of each part.
 *
 * - The part `i` holds the values in `[lo + i × w, lo + (i + 1) × w)`, with `w = (hi - lo) / bins`. The last part holds `hi` too.
 * - The index of a value is `floor((value - lo) / (hi - lo) × bins)`. It is the share of the range times the count of
 *   parts. Thus a local loop of that form gives the same counts.
 * - A value outside the range goes to `below` or `above`. With `clamp`, it goes to the first or the last part.
 * - The histogram of a stream with a bounded relative error of each quantile is `histogramOf` (DDSketch).
 */

/** The range and the parts of a linear histogram. */
export interface LinearHistogramOptions {
  /** The start of the range. It is a finite number. */
  readonly lo: number;
  /** The end of the range. It is a finite number above `lo`. */
  readonly hi: number;
  /** The count of the parts. It is a whole number of 1 or more. */
  readonly bins: number;
  /** With true, a value below `lo` counts in the first part, and a value above `hi` counts in the last part. The default is false. */
  readonly clamp?: boolean;
}

/** The counts of a linear histogram. */
export interface LinearHistogram {
  /** The low end of the range. */
  readonly lo: number;
  /** The high end of the range. */
  readonly hi: number;
  /** The width of each part: `(hi - lo) / bins`. */
  readonly width: number;
  /** The count of the values in each part, from the part at `lo`. */
  readonly counts: readonly number[];
  /** The count of the values below `lo` that are not in `counts`. With `clamp`, it is 0. */
  readonly below: number;
  /** The count of the values above `hi` that are not in `counts`. With `clamp`, it is 0. */
  readonly above: number;
  /** The count of all the values. */
  readonly n: number;
}

/**
 * This function gives the linear histogram of the values of a list or another iterable. It throws a RangeError for a
 * bad range or a bad count of parts. It also throws a RangeError for a value that is not a finite number.
 */
export function linearHistogram(values: Iterable<number>, options: LinearHistogramOptions): LinearHistogram {
  const { lo, hi, bins, clamp = false } = options;
  if (!(Number.isFinite(lo) && Number.isFinite(hi) && hi > lo)) {
    throw new RangeError(`linearHistogram: the range is two finite numbers with hi above lo, not ${lo} and ${hi}.`);
  }
  if (!(Number.isInteger(bins) && bins >= 1)) throw new RangeError(`linearHistogram: bins is a whole number of 1 or more, not ${bins}.`);
  const span = hi - lo;
  const counts = new Array<number>(bins).fill(0);
  let below = 0;
  let above = 0;
  let n = 0;
  for (const value of values) {
    if (!Number.isFinite(value)) throw new RangeError(`linearHistogram: the value is a finite number, not ${value}.`);
    n++;
    let index: number;
    if (value < lo) {
      if (!clamp) {
        below++;
        continue;
      }
      index = 0;
    } else if (value > hi) {
      if (!clamp) {
        above++;
        continue;
      }
      index = bins - 1;
    } else index = Math.min(bins - 1, Math.floor(((value - lo) / span) * bins));
    counts[index] = (counts[index] ?? 0) + 1;
  }
  return { lo, hi, width: span / bins, counts, below, above, n };
}
