---
"@mark1russell7/rigor-bench": patch
---

`freshRun` takes `stopAt`: the planned looks of a run and a rule. The run stops after the first look that decides each case, and `stop` of the result gives the look. `noiseModel` gives the A/A noise of a gate on a CPU model from the earlier runs, `startChoice` gives the rounds of the first run from its upper bound, and `noiseModelCheck` examines the model on held-out runs. Reason: new exports and a new optional option, compatible with the older versions.
