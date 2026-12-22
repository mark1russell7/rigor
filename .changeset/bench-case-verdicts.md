---
"@mark1russell7/rigor-bench": patch
---

New functions `pairedCaseVerdicts` and `jobCaseVerdicts` give a verdict for each case of a bench. The first pairs the candidate and the A/A arm by round. The second has the variance between jobs in its interval, and it names each biased case. New functions `aaBias` and `caseBias` test the A/A records for a bias, over the pool of earlier runs and for each case. `timeVerdict` has the new option `bias`. PATCH: new exports and a new option that is off by default.
