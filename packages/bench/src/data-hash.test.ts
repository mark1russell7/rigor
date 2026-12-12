// The tests of the chunked hash of a data file. The hash of the chunks equals the hash of the whole file by the rule of the
// earlier code: with no NUL byte, each CRLF is LF. Chunks end between a CR and its LF, and inside a character.
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { dataFileHash, dataHash } from "./data-hash.ts";

/** The hash of the whole file by the rule of the earlier code, as one buffer and one string. */
function wholeHash(bytes: Uint8Array): string {
  const buffer = Buffer.from(bytes);
  const hashed = buffer.includes(0) ? buffer : Buffer.from(buffer.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
  return createHash("sha256").update(hashed).digest("hex");
}

/** This function cuts the bytes into chunks of the sizes that `size` gives. */
function cut(bytes: Uint8Array, size: () => number): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; ) {
    const to = Math.min(bytes.length, at + size());
    chunks.push(bytes.subarray(at, to));
    at = to;
  }
  return chunks;
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("dataHash", () => {
  it("equals the hash of the whole file for each cut, for each seed", async () => {
    const parts = ["a", "\r", "\n", "\r\n", "\r\r\n", "é", "中", "𝄞", " "];
    for (let seed = 1; seed <= 60; seed++) {
      const r = random(seed);
      const text = Array.from({ length: r.int(0, 80) }, () => parts[r.below(parts.length)]!).join("");
      const bytes = encode(text);
      const binary = r.chance(0.2) && bytes.length > 0 ? Uint8Array.from([...bytes.subarray(0, 3), 0, ...bytes.subarray(3)]) : bytes;
      const chunkBytes = r.int(1, 8);
      expect(await dataHash(cut(binary, () => chunkBytes)), `seed ${seed}`).toBe(wholeHash(binary));
      expect(await dataHash(cut(binary, () => r.int(1, 8))), `seed ${seed}`).toBe(wholeHash(binary));
    }
  });

  it("reads a CRLF that two chunks split as LF, and a CR at the end of the file as CR", async () => {
    const crlf = [encode("a\r"), encode("\nb")];
    expect(await dataHash(crlf)).toBe(wholeHash(encode("a\nb")));
    expect(await dataHash([encode("a\r"), new Uint8Array(0), encode("\nb")])).toBe(wholeHash(encode("a\nb")));
    expect(await dataHash([encode("a\r")])).toBe(wholeHash(encode("a\r")));
    expect(await dataHash([encode("a\r"), encode("b")])).toBe(wholeHash(encode("a\rb")));
    // A NUL byte in a later chunk makes the whole file binary, so each CRLF stays.
    expect(await dataHash([encode("a\r\n"), Uint8Array.of(0)])).toBe(createHash("sha256").update(Buffer.from([97, 13, 10, 0])).digest("hex"));
  });

  it("hashes a file on the disk in chunks that end inside a character", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "data-hash-")), "table.json");
    const bytes = encode('{"name":"café"}\r\n{"name":"Ω"}\r\n');
    writeFileSync(path, bytes);
    expect(await dataFileHash(path, 3)).toBe(wholeHash(bytes));
    expect(await dataFileHash(path)).toBe(wholeHash(bytes));
    await expect(dataFileHash(path, 0)).rejects.toThrow(RangeError);
  });
});
