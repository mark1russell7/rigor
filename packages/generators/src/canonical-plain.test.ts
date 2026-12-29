import { createHash } from "node:crypto";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonicalJson, sha256Hex } from "./hash.ts";

// A small canonical JSON, as programs write one by hand to sign a document: the keys in the order of their UTF-16 code units,
// no white space, and an error for a value with no JSON text. A program with such a copy can move to `canonicalJson` only when
// each text stays the same, because a signature reads the text. This file holds the two equal.
function plainCanonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("a number that is not finite has no JSON text");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item: unknown) => (item === undefined ? "null" : plainCanonicalJson(item))).join(",")}]`;
  if (typeof value !== "object") throw new TypeError(`a ${typeof value} has no JSON text`);
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${keys.map((key) => `${JSON.stringify(key)}:${plainCanonicalJson(record[key])}`).join(",")}}`;
}

/** This function gives documents of JSON values and `undefined`. `unit` is the unit of their strings. */
function documents(unit: "grapheme" | "binary"): fc.Arbitrary<unknown> {
  const text = fc.string({ unit, maxLength: 6 });
  const keys = fc.oneof(text, fc.constantFrom("", "__proto__", "constructor", "10", "9", "a", "A", "é", "\u{1f600}", "\ufb01"));
  return fc.letrec<{ value: unknown }>((tie) => ({
    value: fc.oneof(
      { maxDepth: 5, withCrossShrink: true },
      fc.oneof(text, fc.boolean(), fc.constant(null), fc.integer(), fc.double({ noNaN: true, noDefaultInfinity: true }), fc.constantFrom(-0, 1e21, 1e-7, 5e-324)),
      fc.array(fc.oneof({ weight: 5, arbitrary: tie("value") }, { weight: 1, arbitrary: fc.constant(undefined) }), { maxLength: 5 }),
      fc.dictionary(keys, fc.oneof({ weight: 5, arbitrary: tie("value") }, { weight: 1, arbitrary: fc.constant(undefined) }), { maxKeys: 6 }),
    ),
  })).value;
}

describe("canonicalJson against a plain canonical JSON of a signed document", () => {
  it("gives the same text for each document", async () => {
    await fc.assert(
      fc.property(documents("grapheme"), (document) => {
        const text = plainCanonicalJson(document);
        expect(canonicalJson(document)).toBe(text);
        expect(canonicalJson(document, { form: "json" })).toBe(text);
        // The digest that a signature covers: the SHA-256 of the UTF-8 bytes.
        expect(sha256Hex(canonicalJson(document))).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
      }),
      { numRuns: 2000, seed: 20_261_224 },
    );
  });

  it("gives the same text after the document goes over the wire", async () => {
    await fc.assert(
      fc.property(documents("grapheme"), (document) => {
        // JSON.stringify writes -0 as 0, and it leaves out a key with the value undefined.
        expect(canonicalJson(JSON.parse(JSON.stringify(document)))).toBe(plainCanonicalJson(document));
      }),
      { numRuns: 500, seed: 20_261_225 },
    );
  });

  it("gives the same text for a lone surrogate only in the form json", () => {
    for (const document of ["\ud800", { "\udc00": 1 }, ["a\ud83d"]]) {
      expect(canonicalJson(document, { form: "json" })).toBe(plainCanonicalJson(document));
      expect(() => canonicalJson(document)).toThrow(RangeError);
    }
  });

  it("refuses the same values, but not undefined as the document", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, () => 1, Symbol("a"), 1n, { a: Number.NaN }, [() => 1]]) {
      expect(() => plainCanonicalJson(value)).toThrow(TypeError);
      expect(() => canonicalJson(value)).toThrow();
    }
    expect(() => plainCanonicalJson(undefined)).toThrow(TypeError);
    expect(canonicalJson(undefined)).toBe("null");
  });
});
