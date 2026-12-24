---
"@mark1russell7/rigor-bench": patch
---

`notSlowerVerdict` counts only the jobs with candidate records of a case for that case. Before, each job of other cases added a p of 1, so a bench with its cases divided over jobs read `no read` for a case with an outcome. The field `more` also reads only the jobs of the case. The documentation of `slopeVerdict` now tells which interval a gate uses. PATCH: a bug fix.
