---
"@mark1russell7/rigor-bench": patch
---

`falseFailLimit`, `falseFailLimits` and `falseFailReads`: the limit of a gate from a stated false-fail rate on A/A reads, with a bound on that rate. The limit is an order statistic, so it converges as the reads grow. `falseFailLimits` also tests each CPU model against the limit of the pool.
