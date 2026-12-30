---
"@mark1russell7/rigor-statistics": patch
---

The level is PATCH: the API and each digit of the output stay the same.

- `sobolIndices` makes its matrices `AB_i` with `mixColumn` of `@mark1russell7/rigor-generators`, which `saltelliDesign` also uses. Before, each package had its own code for this step.
