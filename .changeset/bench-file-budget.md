---
"@mark1russell7/rigor-bench": patch
---

The new entry `/file-budget` holds each test file to a time budget. `FileBudgetReporter` is a reporter of vitest that fails
the run on a file over its budget. `fileReadings` and `fileBudgetsOf` make the budgets from the logs of old runs.
