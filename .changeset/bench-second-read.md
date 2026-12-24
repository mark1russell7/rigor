---
"@mark1russell7/rigor-bench": patch
---

A speed gate with no read gets one second read. `speedGate` and `speedGateCli` read each case with no outcome one more time, with two times the rounds. A block starts no second read, so a failure stays a failure, and a second no read is not a pass. The result has the second read in `second`. The new functions `readTwice` and `secondRounds` give the same rule to a gate with its own run. PATCH: a compatible feature before 1.0.0.
