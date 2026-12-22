import { textLines } from "@mark1russell7/text/lines";
import { parseProgress, type ProgressLine } from "./stop-point.ts";

/** The longest line of a progress file, in UTF-16 code units. A longer label stops the read with a `RangeError`. */
export const PROGRESS_LINE_LENGTH: number = 1 << 26;

/** The parts of a progress file that a run needs. Their size does not grow with the file. */
export interface ProgressSummary {
  /** The count of the progress lines. */
  readonly steps: number;
  readonly last: ProgressLine | undefined;
  /** The first line of a stop, or `undefined` when the child stopped at no step. */
  readonly stop: ProgressLine | undefined;
}

/**
 * This function reads a progress file in chunks. It uses the rules of `parseProgress` on each line, and it keeps only the
 * summary. A chunk can end inside a character or inside a line.
 */
export async function progressSummary(chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, maxLineLength: number = PROGRESS_LINE_LENGTH): Promise<ProgressSummary> {
  let steps = 0;
  let last: ProgressLine | undefined;
  let stop: ProgressLine | undefined;
  for await (const text of textLines(chunks, { maxLineLength })) {
    const line = parseProgress(text)[0];
    if (line === undefined) continue;
    steps += 1;
    last = line;
    if (line.stop === true) stop ??= line;
  }
  return { steps, last, stop };
}
