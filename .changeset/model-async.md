---
"@mark1russell7/rigor-testkit": patch
---

The entry `./model` gets `runModelAsync` and `asyncStep`: model-based tests with steps that wait, for example the calls of a network client. The runner waits for each step, each check and each dispose. `runModel` does not change. PATCH: a new feature before 1.0.0.
