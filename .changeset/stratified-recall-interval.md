---
"@mark1russell7/rigor-statistics": patch
---

`stratifiedRecall(strata, z)` gives the recall of a detector from a labeled sample with strata, with its interval. Each label counts with the rate of its stratum. The interval joins the Wilson interval of each count, so a large stratum with few labels and no missed item still makes it wide. PATCH: a new export, before 1.0.0.
