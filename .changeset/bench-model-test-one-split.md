---
"@mark1russell7/rigor-bench": minor
---

`modelTest` counts a case with exactly 2 models as one test in the Holm family. Before, each of the 2 rows was a test, but they were one split seen from each side, so the level was half of its right size. Both rows still print, with the same `p` and the same status. This changes verdicts: a case of 2 models can now read `differs` where it read `no read`. A case with 3 models or more is not changed.
