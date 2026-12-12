---
"@mark1russell7/rigor-statistics": patch
---

The ratchet of a measure over time: `ratchet(readings, options)`. It gives a level that moves only in the direction of a gain, and the band of the noise of one reading. It also gives the state of the newest readings: `gain`, `hold`, `loss` or `too-few`. A gate holds a gain with it. `robustScale(values)` gives the robust standard deviation of a sample, which `modifiedZ` uses too. PATCH: a new feature before 1.0.0.
