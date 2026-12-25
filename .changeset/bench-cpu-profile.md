---
"@mark1russell7/rigor-bench": patch
---

New entry `/cpu-profile`: `readCpuProfile` reads a CPU profile of V8, and `profileCosts` gives the cost of each function in a window of it. The time of a native frame, for example `structuredClone`, goes to the function that calls it. So a list of your functions does not hide that cost.
