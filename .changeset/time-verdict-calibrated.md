---
"@mark1russell7/rigor-bench": patch
---

The option `calibrated` of a time verdict gives the interval of the rule `difference`, and its `pSlower` and `pFaster`, the factor `medianDifferenceShrink` of rigor-statistics. The per-job interval of a median of 12 rounds is approximately 6 % too wide, and a side reads `slower` in approximately 2 % of the equal-arm cases against the nominal 2.5 %. The option is off by default, so each result stays the same. The README states the new power table of `familyPower`. PATCH: a new optional field, before 1.0.0.
