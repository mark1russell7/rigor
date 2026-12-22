/**
 * The bytes of a file in chunks, with synchronous reads. Thus a reader with no `await` also has no limit on the size of a file.
 * `readFileSync` fails for a file of 2 GiB or more.
 */
import { closeSync, openSync, readSync } from "node:fs";

/** The count of bytes of one read of a file. */
export const FILE_CHUNK_BYTES = 65_536;

/**
 * This function gives the bytes of a file in chunks of at most `chunkBytes` bytes. A chunk can end inside a character or inside a line.
 *
 * - The source is a path, or the number of an open file, for example 0 for the standard input.
 * - The function opens a path at the first chunk, and closes it at the end, at an error and at a `break`. It does not close an open file of the caller.
 */
export function* fileChunks(source: string | number, chunkBytes: number = FILE_CHUNK_BYTES): Generator<Uint8Array, void, undefined> {
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1) throw new RangeError(`The chunk size is ${String(chunkBytes)}, not a positive integer.`);
  const fd = typeof source === "number" ? source : openSync(source, "r");
  try {
    for (;;) {
      // A new array for each chunk: a caller can keep a chunk after the next read.
      const bytes = new Uint8Array(chunkBytes);
      const count = readSync(fd, bytes, 0, chunkBytes, null);
      if (count === 0) return;
      yield bytes.subarray(0, count);
    }
  } finally {
    if (typeof source !== "number") closeSync(fd);
  }
}
