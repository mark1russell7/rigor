---
"@mark1russell7/rigor-bench": patch
---

Add `benchOptions` and `reportReads`, the reader of the options of a bench program and the check of its report. PATCH: new exports before 1.0.0.

- `benchOptions` reads `--name value` and `--name=value` from a description of the options as data. An unknown name, a wrong number or a missing value is an error with a clear text. It is not a silent default.
- `reportReads` gives the reads of a report with no speed claim, for `gateLine` and `gateRecord`. It gives the path of each fault of the report.
