---
"@mark1russell7/rigor-generators": minor
---

The level is MINOR: before 1.0.0, a change of the output of a present seed or of a hash raises MINOR.

- `canonicalJson` writes a hole of an array as `null`, as `JSON.stringify` does. Before, `[1, , 3]` gave `[1,,3]`, which is not JSON, and an array of one hole had the text and the hash of the empty array. The hash of an array with a hole changes. The text and the hash of each other value stay the same. The function also reads an array subclass with no call of its constructor.
- `coveringRows`, `matrixRows`, `tupleCoverage`, `coveringSubset` and `breaksRule` keep two levels with the same text apart, for example `1` and `"1"`, or two objects. Before, a rule on one level also forbade the other level, and a row covered both. A value that is not a level itself still names the one level with its text. A text of two levels is now a `RangeError`, and an object names a level only by identity. `breaksRule` has the new optional argument `dimensions`.
- `tupleCoverage` gives each missing combination its own key. Only levels with the same text, a name with `=` or `&` and a value with `&` get another key. A row with no field for a dimension no longer covers the level `undefined`.
- The rules search only the dimensions that a rule names. Before, each free dimension of 4 levels between two rules made the search about 4 times longer.
- The count of the combinations comes before the list of the sets of dimensions. Before, a space far above `COVERING_LIMIT` ended the process with no memory in place of the `RangeError`. `coveringSubset` also uses much less memory, and `productRows` returns at once when a dimension is empty.
- The rows and the draws of `coveringArray` and `coveringRows` stay the same.
