---
"@mark1russell7/rigor-bench": patch
---

`placeNoise(candidate, base, options)` tells if the A/A noise of one place is less than the noise of another place, for example a quiet computer against the shared runners of a CI service. The unit is the job, and only the cases that each job has count. The outcome is `narrower`, `wider` or `no read`.
