---
"@mark1russell7/rigor-statistics": patch
---

`quantile` has the option `nan` for a list with NaN: `"raise"` (the default, as before), `"propagate"` or `"omit"`. PATCH before 1.0.0: a new optional parameter, and the default keeps the behavior.
