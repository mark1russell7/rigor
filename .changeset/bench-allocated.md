---
"@mark1russell7/rigor-bench": patch
---

New entry `/allocated`: `allocatedBy` gives the bytes that V8 allocated in a piece of work, with the cost of its own read taken off. On a Node.js with no count, it throws. `allocatedSkip` gives a test the reason to skip there, and never in CI.
