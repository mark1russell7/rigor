---
"@mark1russell7/rigor-testkit": patch
---

The reporter of `/test-cpu` gets the option `wallShare`. With it, the reporter compares the wall time of each test that passed with a part of its timeout, for example 0.5. A test needs no CPU record for it, so a test that waits on a child process gets a verdict. The option `wallOut` writes the wall verdicts to a JSONL file, and `fail` also makes the run fail on a test over its limit share. `wallVerdicts` and `wallReport` give the verdicts and the lines with no vitest. PATCH: a new option with a default that keeps the old behavior, before 1.0.0.
