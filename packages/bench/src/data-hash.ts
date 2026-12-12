/**
 * The hash of a data file of a code stamp. The hash reads the file in chunks. Thus the size of the file does not limit the stamp.
 * The hash of a text file reads each CRLF line end as LF. A file with a NUL byte hashes as its bytes, as in the test of git for a binary file.
 */
// A shortcut: the job Stamp compare imports code-stamp.ts with no install, so this hash uses node:crypto, not createSha256 of rigor-generators.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

/** The count of bytes of one read of a data file. */
export const DATA_CHUNK_BYTES = 65_536;

const CR = 13;
const LF = 10;

/**
 * This function gives the bytes of a chunk with each CRLF as LF. A CR at the end of the chunk waits for the next chunk.
 * `held` tells that a CR of the chunk before waits.
 */
function lineEnds(chunk: Uint8Array, held: boolean): { readonly bytes: Uint8Array; readonly held: boolean } {
  if (chunk.length === 0) return { bytes: chunk, held };
  const out = new Uint8Array(chunk.length + 1);
  let n = 0;
  if (held && chunk[0] !== LF) out[n++] = CR;
  let from = 0;
  let last = false;
  for (let cr = chunk.indexOf(CR); cr >= 0; cr = chunk.indexOf(CR, cr + 1)) {
    if (cr === chunk.length - 1) {
      last = true;
      break;
    }
    if (chunk[cr + 1] !== LF) continue;
    out.set(chunk.subarray(from, cr), n);
    n += cr - from;
    from = cr + 1;
  }
  const to = last ? chunk.length - 1 : chunk.length;
  out.set(chunk.subarray(from, to), n);
  n += to - from;
  return { bytes: out.subarray(0, n), held: last };
}

/**
 * This function gives the SHA-256 of the bytes of the chunks, as 64 lowercase hex characters.
 * With no NUL byte, each CRLF counts as LF, also when a chunk ends between the CR and the LF.
 */
export async function dataHash(chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>): Promise<string> {
  const raw = createHash("sha256");
  const text = createHash("sha256");
  let binary = false;
  let held = false;
  for await (const chunk of chunks) {
    raw.update(chunk);
    if (binary) continue;
    if (chunk.includes(0)) {
      binary = true;
      continue;
    }
    const part = lineEnds(chunk, held);
    held = part.held;
    text.update(part.bytes);
  }
  if (binary) return raw.digest("hex");
  if (held) text.update(Uint8Array.of(CR));
  return text.digest("hex");
}

/** This function gives the hash of `dataHash` for the file at `path`, with reads of `chunkBytes` bytes. */
export async function dataFileHash(path: string, chunkBytes: number = DATA_CHUNK_BYTES): Promise<string> {
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1) throw new RangeError(`The chunk size is ${String(chunkBytes)}, not a positive integer.`);
  return dataHash(createReadStream(path, { highWaterMark: chunkBytes }) as AsyncIterable<Buffer>);
}
