/**
 * The reader of the progress file of a supervised run. The file grows while the child runs.
 * Each call reads only the bytes after the last whole line, in chunks. Thus the size of the file does not limit the read.
 */
import { closeSync, openSync, readSync } from "node:fs";
import { textLines } from "@mark1russell7/text/lines";

/** The count of bytes of one read of a progress file. */
export const PROGRESS_CHUNK_BYTES = 65_536;

/** The longest start of a line in a `ProgressLineError`, in UTF-16 code units. */
const PREVIEW = 200;

/** One line of a progress file. */
export interface ProgressEvent {
  readonly event: "start" | "end";
  readonly id: string;
  readonly stage?: string;
  readonly at?: number;
}

/** A file that only grows. A read gives at most `length` bytes from `position`, and no bytes at the end of the file. */
export interface GrowingFile {
  read(position: number, length: number): Uint8Array;
}

/** This function gives the file at `path` as a `GrowingFile`. Each read opens the file, reads one chunk and closes the file. */
export function growingFile(path: string): GrowingFile {
  return {
    read: (position, length) => {
      const fd = openSync(path, "r");
      try {
        const bytes = new Uint8Array(length);
        return bytes.subarray(0, readSync(fd, bytes, 0, length, position));
      } finally {
        closeSync(fd);
      }
    },
  };
}

/** The fault of a progress line: no JSON, JSON that is not an event, or a line that is longer than the limit. */
export type ProgressLineFault = "not-json" | "not-event" | "too-long";

/** The error of a line of a progress file that is not an event. It is a `SyntaxError`, and its fields give the file, the line and the fault. */
export class ProgressLineError extends SyntaxError {
  override readonly name: string = "ProgressLineError";
  /** The path of the progress file. */
  readonly file: string;
  /** The number of the line in the file, from 1. */
  readonly line: number;
  readonly fault: ProgressLineFault;
  /** The start of the line, at most 200 code units. A line that is longer than the limit gives no start. */
  readonly start: string;

  constructor(file: string, line: number, fault: ProgressLineFault, text: string, cause?: unknown) {
    const start = text.length > PREVIEW ? `${text.slice(0, PREVIEW)}...` : text;
    super(`The line ${line} of the progress file ${file} is not a progress event (${fault})${start === "" ? "." : `: ${start}`}`, cause === undefined ? undefined : { cause });
    this.file = file;
    this.line = line;
    this.fault = fault;
    this.start = start;
  }
}

/** The options of `progressReader`. */
export interface ProgressReadOptions {
  /** The count of bytes of one read. The default is `PROGRESS_CHUNK_BYTES`. */
  readonly chunkBytes?: number;
  /** The longest line, in UTF-16 code units. A longer line stops the read. The default is the default of `textLines`, 1,048,576. */
  readonly maxLineLength?: number;
}

function isEvent(value: unknown): value is ProgressEvent {
  if (typeof value !== "object" || value === null) return false;
  const event = value as Record<string, unknown>;
  const stage = event["stage"];
  const at = event["at"];
  return (event["event"] === "start" || event["event"] === "end") && typeof event["id"] === "string" && (stage === undefined || typeof stage === "string") && (at === undefined || typeof at === "number");
}

function parseEvent(file: string, line: number, text: string): ProgressEvent {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new ProgressLineError(file, line, "not-json", text, error);
  }
  if (!isEvent(value)) throw new ProgressLineError(file, line, "not-event", text);
  return value;
}

/**
 * This function gives the reader of a progress file. Each call gives the events of the whole lines that the earlier calls did not read.
 *
 * - A call reads from the end of the last whole line of the earlier call. Each read is at most `chunkBytes` bytes.
 * - A chunk can end inside a character or inside a line. A line with no line end stays for the next call.
 * - An empty line gives no event. A line that is not an event, or that is longer than the limit, stops the call with a `ProgressLineError`.
 *
 * @param path - The path of the file, for the errors.
 * @param file - The bytes of the file.
 */
export function progressReader(path: string, file: GrowingFile, options: ProgressReadOptions = {}): () => AsyncGenerator<ProgressEvent, void, undefined> {
  const chunkBytes = options.chunkBytes ?? PROGRESS_CHUNK_BYTES;
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1) throw new RangeError(`The chunk size is ${String(chunkBytes)}, not a positive integer.`);
  const lineOptions = options.maxLineLength === undefined ? {} : { maxLineLength: options.maxLineLength };
  // The byte after the last whole line that a call read, and the count of the lines before that byte.
  let read = 0;
  let lines = 0;
  return async function* events(): AsyncGenerator<ProgressEvent, void, undefined> {
    let at = read;
    let end = read;
    let readFault: unknown;
    function* chunks(): Generator<Uint8Array, void, undefined> {
      // The flip: each call reads the whole file again, as one buffer.
      const parts: Uint8Array[] = [];
      try {
        for (let position = 0; ; ) {
          const part = file.read(position, chunkBytes);
          if (part.length === 0) break;
          parts.push(part);
          position += part.length;
        }
      } catch (error) {
        readFault = error;
        throw error;
      }
      const bytes = Buffer.concat(parts).subarray(at);
      if (bytes.length === 0) return;
      const last = bytes.lastIndexOf(10);
      if (last >= 0) end = at + last + 1;
      at += bytes.length;
      yield bytes;
    }
    let count = lines;
    // The newest line waits for the next one, because the last line of the bytes can have no line end.
    let held: string | undefined;
    try {
      for await (const line of textLines(chunks(), lineOptions)) {
        if (held !== undefined) {
          count += 1;
          if (held !== "") yield parseEvent(path, count, held);
        }
        held = line;
      }
    } catch (error) {
      if (error !== readFault && error instanceof RangeError) throw new ProgressLineError(path, count + (held === undefined ? 1 : 2), "too-long", "", error);
      throw error;
    }
    // A line end at the end of the bytes gives no empty line. Thus the held line is whole only when the bytes end with a line end.
    if (held !== undefined && at === end) {
      count += 1;
      if (held !== "") yield parseEvent(path, count, held);
    }
    read = end;
    lines = count;
  };
}
