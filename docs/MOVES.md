# Moves to rigor-generators

This file lists each hand-written copy of mulberry32 in the public repositories, and the steps of a move. The list comes from the duplication atlas of 2026-10-29 (classes with the topic "generators") and from a search for the constant `0x6D2B79F5`. The search also finds the copies that are too small for the atlas.

## The steps of one move

1. Add `@mark1russell7/rigor-generators` (its last version on npm, with a caret range) to the package of the copy. A site or a bench adds it to its own `package.json`, and a published package does not get a new dependency for one function.
2. Replace the copy with the import. Use the table of the package README for the helpers (`int`, `below`, `chance`, `pick`, `normal`, `fork`).
3. Before the change, write the records of one run (a bench, a fixture or a snapshot). After the change, write them again and compare the bytes. They must be equal.
4. Remove the copy, and its tests that test only the generator.
5. One pull request for each repository.
6. The statistics functions throw a `RangeError` for an empty list and for a NaN. Examine each caller for such a list, and keep the value that the copy gave there.

A copy with a different algorithm, or with different constants, is not a move. Keep it, and write it in the table below as "different".

## The copies

The states come from a search of the main branch of each repository on 2026-12-25. Each row is done. The constant `0x6D2B79F5` is now only in this repository and in tests that keep the old code as a reference.

| Repository | Files | State |
| --- | --- | --- |
| AsyncBrowserContext | `test/interleave/order-variation.test.ts` | done |
| client | `packages/client/test/faults/random.ts` | done. `faults-random.test.ts` keeps the old code as a reference |
| coeval | `packages/core/src/generate.ts` | done |
| crawler | `packages/polite-crawler/bench/find.mts`, `packages/site/src/lib/daemon-sim.ts`, `pace-compare.ts`, `site-visit.ts` | done (crawler#356) |
| grafana-infra | `scripts/send-sample-data.mjs` | the file is not in the repository any more |
| highways | `packages/core/src/fixtures.ts`, `src/highways/search/index.ts`, `src/plugs/assign/index.test.ts`, `src/routers/frames.test.ts`, `scripts/queue.ts`, `packages/site/src/boards.ts` | done. `homes.test.ts` keeps the old code as a reference |
| ireko | `packages/site/src/playground/fuzz.ts` | done (metrograph-labs/ireko#215) |
| lag | `packages/load/src/rng.ts`, `packages/site/src/fixtures/sample-results.ts` | done. `rng.test.ts` and `sample-results.test.ts` keep the old code as a reference |
| lag | `packages/site/build/og-image.ts` (also `hashText`: `fnv1a32` with the input `utf16`) | done (lag#276) |
| layout-contract | `packages/layout-contract/src/random.ts` and the tests of the package | done |
| packing | `packages/packing/src/free.test.ts`, `pack.test.ts`, `shelf.test.ts`, `bench/coverage.ts`, `packages/site/src/model.ts` | done (metrograph-labs/packing#620) |
| systems | `packages/service/src/fakes.ts` | done |
| vex | `packages/testkit/src/fc-budget.test.ts` | done (metrograph-labs/vex#572) |

The repository Jqy is now ireko. Each row is done, so the next run of the atlas shows no class of mulberry32 across the repositories.

## The coverage copies

| Copy | Move |
| --- | --- |
| `pairwise(dimensions, seed)` of `packages/joint` in `layout-contract` | `coveringRows(dimensions, random(seed).fork("pairwise"))` gives the same rows. A test holds a record of the copy. One dimension gives a row for each value, not no rows. |
| `coverage(cells, dimensions)` of `packages/joint` in `layout-contract` | `tupleCoverage(cells, dimensions)`. The field `pairs` becomes `tuples`. A missing pair has the same key. |
| `allPairs` and `pairsOf` of `bench/law-cover.ts` in `packing` | `tupleCoverage`. The key of a pair changes from `area:x+aspect:y` to `area=x&aspect=y`. |

## The statistics copies (rigor-statistics)

The package README has the function for each copy, and the tests prove the numbers are equal to the bit. The steps of a move are the same as above.

| Repository | Files | State |
| --- | --- | --- |
| AsyncBrowserContext | `bench/run.ts` (`median`) | done (AsyncBrowserContext#173) |
| coeval | `packages/core/bench/cases.ts` (`median`) | done |
| crawler | `packages/site/src/lib/eval-b.ts`, `packages/polite-crawler/bench/find.mts`, `eval/measure.mts`, `eval/session-result.mts` (`median`) | done (crawler#356) |
| highways | `src/bench/measures/stats.ts` (`kendallTau`), `src/bench/screen/gap.ts` (`bootstrapMedian`), `src/bench/screen/set.ts` (`signTestPower`), `scripts/search-objective.ts` (`spearman`) | done |
| lag | `packages/experiments/src/e8-async-context/runner/stats.ts` (`median`, `quantile`), `packages/site/src/lib/stats.ts` (`percentile`) | done |
| lag-hud | `packages/hud/src/meter.ts` (`quantile`) | done |
| layout-contract | `packages/joint/src/joint-measures.ts` (`spearman`), `packages/layout-contract/src/verdict.ts` (the bootstraps, the permutation test, the sign test) | done |
| packing | `bench/coverage.ts`, `portfolio.ts`, `sample-space.ts`, `snapshot.ts` (`medianOf`) | done (metrograph-labs/packing#620) |
| rigor | `scripts/bench-arms.ts` (`median`), `scripts/recorded-tables.ts` (`medianOf`), `packages/bench/src/run-cost.ts` (`mean`) | done. The benches gave the higher of the two middle times for an even count of rounds, and now they give the midpoint |
| vex | `packages/core/bench/measure.ts` (`median`, `quantile`) | done (vex#414) |

Some copies stay, each for the reason in this table:

| Repository | Files | Reason |
| --- | --- | --- |
| client | `scripts/lib/paired-time.ts` (`quantileOf`, `meanOf`, `sampleSD`) | a child process imports the module in a checkout with no install. A test compares the copies with the package |
| client | `packages/site/src/pages/Lab.tsx` (`percentile`) | it gives the value at the rank `floor(p * n)`. The package has no method with that rank |
| highways | `src/bench/measures/stats.ts` (`quantile`), `src/bench/screen/screen.ts` (`median`), `scripts/gates/paired.ts` (`quantileOf`) | they give NaN for an empty list, and the records keep it |
| highways | `src/highways/areas/index.ts` (`quantileOf`) | it mixes two values with another formula, so the last bit can differ and a route can change |
| lag | `packages/lag/src/drift-baseline.ts` (`median`) | the published browser package does not depend on the statistics package |
| packing | `src/measures.ts` (`quantile`) | the values are equal, but the one entry of the package adds 7 KB (gzip) to the home page. It moves when the package has a small entry |
| packing | `bench/coverage.ts` (`wilson`), `bench/promote.ts` (`bootstrapMedian`) | `wilson` takes the effective count of a weighted share, and the package refuses it. `bootstrapMedian` keeps a run with the median `Infinity`, and the package leaves it out |
| packing | `bench/promote.ts` (`signTestP`) | the verdicts are equal, but the p differs after the 12th digit, and a test replays a stored verdict |

Three copies are not equal to the package. Keep the call as it is, or accept the change in a separate commit with the records:
- The sign test of `verdict` of layout-contract gives a p that is closer to the exact p than `signTest`. For 80 counts or fewer, the error of `signTest` is at most 2.5e-14 of the p (#158). The p is a report only, so layout-contract accepts the change.
- The backtest `bootstrap` of highways does not skip a run with a NaN statistic. The package skips it.
- `summarize` of highways gives the 0.5 quantile as the median. The package gives the midpoint, which can differ in the last bit.
