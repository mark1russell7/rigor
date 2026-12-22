---
"@mark1russell7/rigor-statistics": patch
---

Two measures of the effect of a factor. `correlationRatio(values, labels)` gives the part of the variance that the groups explain (`eta2`) and its bias-corrected form (`eps2`). `saltelliIndices(rows)` gives the first-order and the total Sobol index of each factor from the outputs of a Saltelli design, with the estimators of `sobolIndices` and no fitted model. PATCH: new features before 1.0.0.
