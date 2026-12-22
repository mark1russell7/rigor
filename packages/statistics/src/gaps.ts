/**
 * The gap reading of a list of times. It gives the shortest gap between the times in order, and the count of the gaps
 * under a limit. A gate that holds a minimum gap between starts uses it.
 */

/** The reading of the gaps between the sorted times of a list. */
export interface GapReading {
  /** The count of the gaps: one less than the count of the times. */
  readonly gaps: number;
  /** The shortest gap. */
  readonly least: number;
  /** The count of the gaps that are shorter than the limit. A gap equal to the limit is not short. */
  readonly under: number;
}

/**
 * This function reads the gaps between the times of a list. It sorts a copy of the times from the smallest to the
 * largest, and takes the difference of each two next times. It gives the count of the gaps, the shortest gap and the
 * count of the gaps that are shorter than `limit`. Two equal times make a gap of 0. The function throws a RangeError for
 * fewer than 2 times, for a time that is not finite, and for a limit that is NaN.
 */
export function gapReading(times: readonly number[], limit: number): GapReading {
  if (times.length < 2) throw new RangeError("gapReading: the list needs 2 times or more.");
  if (Number.isNaN(limit)) throw new RangeError("gapReading: the limit is NaN.");
  for (const t of times) if (!Number.isFinite(t)) throw new RangeError("gapReading: each time must be a finite number.");
  const s = [...times].sort((a, b) => a - b);
  let least = Number.POSITIVE_INFINITY;
  let under = 0;
  for (let i = 1; i < s.length; i++) {
    const gap = (s[i] as number) - (s[i - 1] as number);
    if (gap < least) least = gap;
    if (gap < limit) under++;
  }
  return { gaps: s.length - 1, least, under };
}
