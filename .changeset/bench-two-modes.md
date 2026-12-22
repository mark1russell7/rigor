---
"@mark1russell7/rigor-bench": patch
---

`processLimits` takes the option `modes`, which searches the earlier jobs for two modes of quiet reads. With two modes, `processVerdict` decides each mode against its own limit and reports the share of each mode. Reason: a new optional option and new optional fields, compatible with the older versions.
