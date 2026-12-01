---
"@mark1russell7/rigor-testkit": patch
---

Add the entry `/rigs`: the map of the rigs of a test program as data, and its gap query. `traitRules` changes the traits of the values of a space into exact `forbid` rules. `rigCoverage` gives the state of each feasible combination of `t` values: `gated`, `ungated`, `planned` or `gap`. It also gives the combinations that only one gated rig holds, and the problems of the map (`rigProblems`). `rigMatrix` gives the states of two dimensions as a grid. The entry needs `rigor-generators` 0.2.10 or later.
