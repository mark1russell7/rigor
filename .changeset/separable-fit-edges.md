---
"@mark1russell7/rigor-statistics": patch
---

`fitSeparable` and `bootstrapSeparable` tell each shape at an end of its search in the field `edges`. A shape at an edge is a limit of the search, not a measured value. PATCH before 1.0.0: a new field, with no change of the other fields.
