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
- `below` and `int` of `Random` give each integer of a large range the same probability. Up to 2^20 integers, the draws and the numbers stay the same. From 2^20 to 2^32 integers, an accepted number stays the same, and an uneven draw is rejected, so the later numbers of the stream can move. Above 2^32 integers, each number takes two draws, so the numbers change. Before, `int(0, Number.MAX_SAFE_INTEGER)` never gave an odd number.
- `wideRandom(seed)` gives the draws of `random` from sfc32, a source with 128 bits of state and numbers of 53 bits. The README now has the limits of the default source.
- The quantile of a recorded table and of a `zipf` law gives the smallest value whose `cdf` is the probability or more, also when a product rounds. Thus `quantile(cdf(x))` is `x` for each value of the law. Before, it was one value too high for some probabilities. For example, `quantile(0.07)` of the values 1 to 100 gave 8, not 7. A point of a design changes only when its probability is at such an edge.
- `shrinkPoint` and `shrinkTarget` give values of the distribution of a dimension. Before, a shrink of a `zipf` law gave 36.5, and a shrink of a recorded table gave numbers between its values. A distribution with a range for a parameter needs the new option `random`, and without it the call is a `RangeError`. A dimension with no distribution shrinks as before.
- A dimension of a family can have a list of `levels` of each type. `familyMap`, `familyPoints`, `oneAtATimePoints` and `shrinkPoint` take it, and the new `familyLevels` gives the levels of a family to `coveringRows`. The points of a dimension with a range stay the same.
- The new `saltelliOutputs` joins `saltelliDesign` to `saltelliIndices` of `@mark1russell7/rigor-statistics`. The new `mixColumn` gives one matrix `AB_i`.
