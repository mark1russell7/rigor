---
"@mark1russell7/rigor-bench": patch
---

New exports for the readers of CI runs. `cpuModelLine`, `cpuFactsOfLog` and `cpuModelOfLog` write and read the CPU line of a job log. `speedsOfModels` tells if one CPU model name has two speeds, with the facts that tell the speeds apart. `measuredRows` divides the rows of a probe into gate rows and catch rows, and `ratioRead` reads a ratio against its A/A ratios. The option `target` of `runLimit` keeps a limit at a target.

The new entry `/test-failures` has a reporter for `node --test` and one for vitest. Each writes the time window of each failed test, so a runner can tell a paused test from a real failure.
