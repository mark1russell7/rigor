---
"@mark1russell7/rigor-generators": patch
---

`remainderQuantile` keeps its digits far in the tail of a law. Before, it worked on `1 - cdf(done)`, and that difference rounds to 0. For a Pareto law with the scale 1 and the shape 3, the median rest after 100,000 was 31,072 in place of 25,992. After 200,000 it was `Infinity`, and after 1,000,000 it was 0. `distributionOf` now gives a `TailDistribution`, a `Distribution` with two more functions: `survival(x)` gives the probability above `x`, and `survivalQuantile(s)` gives the smallest value with a survival of `s` or less. Where the probability above the result is 0.001 or more, the results do not change. The interface `Distribution` does not change, and `remainderQuantile` still takes a law of your own with no `survival`. The level is PATCH: a fix and a feature before 1.0.0.
