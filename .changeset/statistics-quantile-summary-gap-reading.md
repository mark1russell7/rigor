---
"@mark1russell7/rigor-statistics": patch
---

The quantile summary and the gap reading. `quantileSummary(values, method)` gives min, p25, median, p75, p90 and max of a list, with the nearest rank as the default method. `gapReading(times, limit)` gives the count of the gaps between sorted times, the shortest gap and the count of the gaps under a limit. A gate of the start gap of jobs and a report of counts use them. PATCH: a new feature before 1.0.0.
