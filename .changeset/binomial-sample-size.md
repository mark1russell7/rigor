---
"@mark1russell7/rigor-statistics": patch
---

New function `binomialSampleSize({ claim, actual, alpha, power })`. It gives the smallest count of cases for an exact one-sided binomial test of two shares, with the count of successes that rejects the claim and the two chances. It uses no normal approximation, and the tests hold it against three published designs.
