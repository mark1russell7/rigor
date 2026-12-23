---
"@mark1russell7/rigor-bench": patch
---

A row of a gate record can name its `kind`: `gate` or `catch`. A catch row holds a known injected loss, so its block is a good result: it gives no block, no gate line and no margin. A catch row that does not block makes the run a no read. The new function `gateRows` gives the rows to compare between runs. The command `rigor-gate-line` takes the field `kind` of each read. An older version of the reader refuses a record with the field. PATCH: a new optional field and a new export, before 1.0.0.
