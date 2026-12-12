/**
 * The count of the lines of a growing file that hold a marker, for the deopt trace of V8.
 * Each call reads only the bytes after the earlier call, in chunks. Thus each count costs the same, also when the trace is large.
 */
import { closeSync, openSync, readSync } from "node:fs";

/** The count of bytes of one read of a trace file. */
export const MARKER_CHUNK_BYTES = 65_536;

/**
 * This function gives a counter of the lines of the file at `path` that hold `marker`. Each call gives the count of all the lines until that call.
 *
 * - A line with the marker two times counts one time. A line with no line end counts when its marker is in the file.
 * - A chunk can end inside the marker. The counter keeps the end of the line, so it finds the marker in the next chunk.
 * - The marker is ASCII, so the bytes of a character of more than one byte do not match it.
 * - A file that does not exist has no line. V8 makes the trace file at the first deopt.
 */
export function markedLines(path: string, marker: string, chunkBytes: number = MARKER_CHUNK_BYTES): () => number {
  if (!/^[\x20-\x7e]+$/.test(marker)) throw new RangeError(`The marker ${JSON.stringify(marker)} is not printable ASCII.`);
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1) throw new RangeError(`The chunk size is ${String(chunkBytes)}, not a positive integer.`);
  const keep = marker.length - 1;
  const buffer = Buffer.alloc(chunkBytes);
  let position = 0;
  let count = 0;
  // The end of the current line when it has no marker yet, at most `keep` characters, and whether the current line has the marker.
  let tail = "";
  let counted = false;
  const scan = (text: string): void => {
    let start = 0;
    for (;;) {
      const end = text.indexOf("\n", start);
      const part = tail + text.slice(start, end < 0 ? text.length : end);
      if (!counted && part.includes(marker)) {
        count += 1;
        counted = true;
      }
      if (end < 0) {
        tail = counted ? "" : part.slice(Math.max(0, part.length - keep));
        return;
      }
      tail = "";
      counted = false;
      start = end + 1;
    }
  };
  return () => {
    let fd: number;
    try {
      fd = openSync(path, "r");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return count;
      throw error;
    }
    try {
      for (;;) {
        const n = readSync(fd, buffer, 0, chunkBytes, position);
        if (n === 0) return count;
        position += n;
        // One byte is one character in latin1, so a byte of a character of more than one byte cannot match the ASCII marker.
        scan(buffer.toString("latin1", 0, n));
      }
    } finally {
      closeSync(fd);
    }
  };
}
