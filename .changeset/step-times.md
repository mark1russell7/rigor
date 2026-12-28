---
"@mark1russell7/rigor-testkit": patch
---

The entry `/run-guards` has the new function `stepTimes`, and `limitedTry` has the new optional field `times`. They sum the time of each step over the tries of a test file, and `line()` gives the sums for a log, the longest first.
