---
"@mark1russell7/rigor-bench": patch
---

A record can hold many measures. A child line has the optional field `measures`: names, each with a value and a unit. `watchProcess()` of the entry `/fresh` gives the CPU time, the GC time, the heap and the memory peak of a child. `measureFloors` gives the noise floor of each measure from the A/A records, and `measureReads` reads each measure of a candidate against its floor. `childLine` refuses a field `measures` that is not valid. PATCH: new exports and a new optional field, before 1.0.0.
