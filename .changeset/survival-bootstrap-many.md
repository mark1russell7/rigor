---
"@mark1russell7/rigor-statistics": patch
---

Add `survivalBootstrapMany`. It gives the percentile bootstrap intervals of some statistics of Kaplan-Meier curves from the same runs. Interval `j` is equal to the interval of `survivalBootstrap` with the statistic `j` and the same options. One call costs the draws of one `survivalBootstrap`. The other exports do not change.
