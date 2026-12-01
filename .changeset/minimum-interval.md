---
"@mark1russell7/rigor-statistics": patch
---

Add `minimumInterval` and its type `MinimumTerm`: the interval of the minimum of some statistics from the intervals of the statistics. A percentile interval of a minimum is too low where two terms tie, for example `min(1, sum)` near the cap of 1. The new interval uses the wide high end of each term at a tie (Bonferroni). Also rename a test of `survivalBootstrap`. With the bias correction, the maximum of two equal chances is closer to 95%, but less than 95%.
