---
"@mark1russell7/rigor-testkit": patch
---

The new entry `/test-cpu` compares the CPU time of each test, times a slow-computer factor, with the timeout of the test. The entry `/test-cpu/setup` is a setup file of vitest. It writes the CPU time of the thread of each test into the meta data of the test.

`TestCpuReporter` prints the tests with the largest share of their timeout, and each test over it. The option `fail` makes the run fail. The option `out` writes a JSONL file. `cpuVerdicts` gives the verdicts on plain records. PATCH: a new entry before 1.0.0.
