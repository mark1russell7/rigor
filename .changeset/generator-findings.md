---
"@mark1russell7/rigor-generators": minor
---

The level is MINOR: before 1.0.0, a change of the output of a present seed or of a hash raises MINOR.

- `canonicalJson` writes a hole of an array as `null`, as `JSON.stringify` does. Before, `[1, , 3]` gave `[1,,3]`, which is not JSON, and an array of one hole had the text and the hash of the empty array. The hash of an array with a hole changes. The text and the hash of each other value stay the same. The function also reads an array subclass with no call of its constructor.
