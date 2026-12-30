---
"@mark1russell7/rigor-generators": patch
---

Repair the edges and the texts of the package. No value of a seeded stream and no hash changes for a call that gave a correct result before. PATCH: before 1.0.0, a fix and a new export raise PATCH.

Repairs:

- `canonicalJson` writes a value of each depth. Before, some thousands of levels filled the stack. Each error now ends with the place of the value as a JSON Pointer, and the text of a string with a lone surrogate is no longer in the error.
- `tupleCoverage`, `coveringSubset` and `breaksRule` no longer read a name of `Object.prototype`, for example `toString`, as a field of a row.
- `sampler` and `distributionOf` accept the same specs. An unknown family, a `zipf` with more than 100,000,000 ranks and a parameter that is not finite are a `RangeError`. Beta samples with small shapes stay from 0 to 1.
- The quantile of a `mixture` with a part that has no finite end is a number of the law, not `Infinity`.
- A dimension with a distribution far in its upper tail gives values of the law. Before, it gave a false error. A log dimension with a wide range gives finite values below its maximum.
- `shrinkPoint` finds the edge on a wide log range.
- `chance`, `weighted`, `range`, `normal` and `gumbel` refuse arguments that gave `NaN` or a wrong law. `seedsFrom` refuses two seeds of one stream and more than 1,000,000 seeds.
- `matrixRows` checks its options for each count of combinations.
- `sample` of few items reads only those items of the list. `coveringArray` and `fnv1a32` do less work for the same result.

New:

- The entry `/recorded` has the recorded tables. The names stay in the root entry as deprecated exports. The table of file sizes has its MIT notice.
- `combinations(k, t)` gives the sets of `t` of `k` numbers.
- `tupleCoverage` and `coveringSubset` take `strength` in their options. The strength as a number before the options is deprecated.
- `stablePick` takes a string as its seed.
