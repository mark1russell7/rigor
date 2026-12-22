---
"@mark1russell7/rigor-statistics": patch
"@mark1russell7/rigor-generators": patch
---

The statistics package has two new features. `timeWeightedMean(times, values)` gives the mean over time of a level from its readings, so a burst of readings does not pull the mean. The option `atLeast` of `fitSeparable`, `bootstrapSeparable`, `heldOutSeparable` and `rankSeparable` tells which values are lower bounds, for example the memory of a process that stopped at its limit. The fit is then the maximum likelihood of normal errors. The generators package exports `millsRatio`. PATCH: new features and a new option before 1.0.0.
