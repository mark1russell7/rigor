// The tests of the chunked read of a progress file. A file in memory grows between the calls, and each chunk is small,
// so a chunk ends inside a character and inside a line. A reader that reads the whole file again fails these tests.
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type GrowingFile, type ProgressEvent, ProgressLineError, growingFile, progressReader } from "./progress-read.ts";

interface Read {
  readonly position: number;
  readonly length: number;
  readonly got: number;
}

/** A file in memory that the test grows. It records each read. */
function memoryFile(): { readonly file: GrowingFile; readonly reads: Read[]; append(part: string | Uint8Array): void; size(): number } {
  let bytes = new Uint8Array(0);
  const reads: Read[] = [];
  return {
    reads,
    append(part) {
      const add = typeof part === "string" ? new TextEncoder().encode(part) : part;
      const next = new Uint8Array(bytes.length + add.length);
      next.set(bytes);
      next.set(add, bytes.length);
      bytes = next;
    },
    size: () => bytes.length,
    file: {
      read(position, length) {
        const got = bytes.slice(position, position + length);
        reads.push({ position, length, got: got.length });
        return got;
      },
    },
  };
}

async function all(events: AsyncIterable<ProgressEvent>): Promise<ProgressEvent[]> {
  const out: ProgressEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

/** This function gives the error of a call, or `undefined` when the call gives its events. */
async function failure(events: AsyncIterable<ProgressEvent>): Promise<unknown> {
  try {
    await all(events);
  } catch (error) {
    return error;
  }
  return undefined;
}

/** The fields of the record of an error of the reader. */
function record(error: unknown): { name: string; file: string; line: number; fault: string; start: string } {
  expect(error).toBeInstanceOf(ProgressLineError);
  const e = error as ProgressLineError;
  return { name: e.name, file: e.file, line: e.line, fault: e.fault, start: e.start };
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("progressReader", () => {
  it("joins a line that a chunk cuts inside a character and inside the line", async () => {
    const memory = memoryFile();
    const read = progressReader("progress.ndjson", memory.file, { chunkBytes: 3 });
    const first: ProgressEvent = { event: "start", id: "café-Ω-𝄞", stage: "pack", at: 5 };
    const second: ProgressEvent = { event: "end", id: "café-Ω-𝄞" };
    const line = encode(`${JSON.stringify(first)}\n`);
    // The cut is after the first byte of "é", so the first part ends inside the character.
    const cut = line.indexOf(0xc3) + 1;
    memory.append(line.subarray(0, cut));
    expect(await all(read())).toEqual([]);
    memory.append(line.subarray(cut));
    // The second line stops after `{"event":`, so the file ends inside the line.
    const rest = JSON.stringify(second);
    memory.append(rest.slice(0, 9));
    const secondCall = memory.reads.length;
    expect(await all(read())).toEqual([first]);
    // The first call found no whole line, so the second call starts at the start of the file.
    expect(memory.reads[secondCall]?.position).toBe(0);
    memory.append(`${rest.slice(9)}\n`);
    const thirdCall = memory.reads.length;
    expect(await all(read())).toEqual([second]);
    // The third call starts after the first line, and does not read it again.
    expect(memory.reads[thirdCall]?.position).toBe(line.length);
    for (const r of memory.reads) expect(r.length).toBe(3);
  });

  it("reads only the bytes after the last whole line at each call, for each seed", async () => {
    const letters = ["a", "z", "-", "é", "Ω", "中", "𝄞"];
    for (let seed = 1; seed <= 40; seed++) {
      const r = random(seed);
      const chunkBytes = r.int(1, 9);
      const events: ProgressEvent[] = [];
      let text = "";
      for (let i = 0; i < 30; i++) {
        const id = Array.from({ length: r.int(1, 6) }, () => letters[r.below(letters.length)]!).join("");
        const event: ProgressEvent = r.chance(0.5) ? { event: "start", id, stage: r.chance(0.5) ? "" : "route", at: r.int(0, 1e6) } : { event: "end", id };
        events.push(event);
        if (r.chance(0.1)) text += "\n";
        text += `${JSON.stringify(event)}${r.chance(0.3) ? "\r\n" : "\n"}`;
      }
      const bytes = encode(text);
      const memory = memoryFile();
      const read = progressReader("p", memory.file, { chunkBytes });
      const got: ProgressEvent[] = [];
      // The size of the file at the earlier call.
      let seen = 0;
      while (memory.size() < bytes.length) {
        memory.append(bytes.subarray(memory.size(), Math.min(bytes.length, memory.size() + r.int(1, 40))));
        const start = memory.reads.length;
        got.push(...(await all(read())));
        const calls = memory.reads.slice(start);
        // The call starts after the whole lines of the earlier call, and each read starts where the read before it ended.
        expect(calls[0]?.position, `seed ${seed}`).toBe(bytes.subarray(0, seen).lastIndexOf(10) + 1);
        for (const [k, c] of calls.entries()) {
          expect(c.length, `seed ${seed}`).toBe(chunkBytes);
          if (k > 0) expect(c.position, `seed ${seed}`).toBe(calls[k - 1]!.position + calls[k - 1]!.got);
        }
        seen = memory.size();
      }
      expect(got, `seed ${seed}`).toEqual(events);
    }
  });

  it("stops at a line that is longer than the limit, before it reads the rest of the file", async () => {
    const memory = memoryFile();
    const read = progressReader("progress.ndjson", memory.file, { chunkBytes: 8, maxLineLength: 50 });
    memory.append(`${JSON.stringify({ event: "start", id: "a" })}\n`);
    memory.append("x".repeat(100_000));
    const error = await failure(read());
    expect(error).toBeInstanceOf(SyntaxError);
    expect(record(error)).toEqual({ name: "ProgressLineError", file: "progress.ndjson", line: 2, fault: "too-long", start: "" });
    expect((error as Error).cause).toBeInstanceOf(RangeError);
    const bytes = memory.reads.reduce((sum, r) => sum + r.got, 0);
    expect(bytes).toBeLessThan(200);
  });

  it("gives a record with the file, the line and the fault for a line that is not an event", async () => {
    const memory = memoryFile();
    memory.append(`${JSON.stringify({ event: "end", id: "a" })}\n\nnot json\n`);
    const notJson = await failure(progressReader("progress.ndjson", memory.file)());
    expect(record(notJson)).toEqual({ name: "ProgressLineError", file: "progress.ndjson", line: 3, fault: "not-json", start: "not json" });
    expect((notJson as Error).cause).toBeInstanceOf(SyntaxError);

    const other = memoryFile();
    other.append(`${JSON.stringify({ event: "stop", id: "a" })}\n`);
    const notEvent = await failure(progressReader("other.ndjson", other.file)());
    expect(record(notEvent)).toMatchObject({ file: "other.ndjson", line: 1, fault: "not-event" });
    expect((notEvent as Error).message).toContain('{"event":"stop","id":"a"}');
  });

  it("refuses a chunk size that is not a positive integer", () => {
    const memory = memoryFile();
    expect(() => progressReader("p", memory.file, { chunkBytes: 0 })).toThrow(RangeError);
    expect(() => progressReader("p", memory.file, { chunkBytes: 1.5 })).toThrow(RangeError);
  });

  it("reads a file on the disk that grows between the calls", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "progress-read-")), "progress.ndjson");
    writeFileSync(path, "");
    const read = progressReader(path, growingFile(path), { chunkBytes: 5 });
    appendFileSync(path, `${JSON.stringify({ event: "start", id: "ü", stage: "", at: 1 })}\n{"event":"end",`);
    expect(await all(read())).toEqual([{ event: "start", id: "ü", stage: "", at: 1 }]);
    appendFileSync(path, '"id":"ü"}\n');
    expect(await all(read())).toEqual([{ event: "end", id: "ü" }]);
    expect(await all(read())).toEqual([]);
  });
});
