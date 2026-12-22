---
"@mark1russell7/rigor-statistics": patch
---

`setsReliability(sets, chances, ring, options)` gives the chance that at least `atLeast` sets of parts work, when the sets share parts. It also gives the Birnbaum importance of each part. The arithmetic is a parameter, so exact fractions give an exact result. The result is a `Result` of `@mark1russell7/optional`: past `maxSteps`, the error holds an interval of the value. PATCH: a new feature before 1.0.0.
