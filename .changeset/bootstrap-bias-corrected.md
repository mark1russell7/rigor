---
"@mark1russell7/rigor-statistics": patch
---

Add the option `biasCorrected` to `BootstrapOptions`. With true, each percentile bootstrap gives the bias-corrected percentile interval (Efron, 1981). At the kink of the maximum of two equal chances, `survivalBootstrap` then holds the true value in 277 of 300 intervals, not 266. Without the option, the intervals do not change.
