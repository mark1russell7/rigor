---
"@mark1russell7/rigor-statistics": patch
---

Add the option `rescale` to `survivalBootstrap` and `survivalBootstrapMany` (type `SurvivalBootstrapOptions`). With a factor `s` of 1 or more, the interval comes from the numerical delta method (Hong and Li, 2018). This interval holds its level at a kink of the statistic. An example is the maximum of two equal chances. Without the option, the intervals do not change.
