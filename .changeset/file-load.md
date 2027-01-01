---
"@mark1russell7/rigor-bench": patch
---

The entry `/file-budget` takes the load of a run off the time of a test file. `FileBudgetReporter` has two new options: `usual` gives the usual times of the files, and `nearShare` prints each file near its budget. The functions are `loadVerdicts`, `fileRunLoad` and `usualFileSeconds`. `overBudgetFile` reads the file from the line that tells why a run fails. A run with no `fail` now starts that line with `OVER, and this run does not fail for it`, so the two lines differ. PATCH: new exports and options before 1.0.0, and each default keeps its verdicts.
