---
"@mark1russell7/rigor-bench": patch
---

`containerStart` has the option `sampleMs`, with `peak: true`. A sampler in the container reads the working set at this interval: `memory.current` minus `inactive_file`. The end of each child has the largest sample in `cgroupWorkingSet`. The working set does not count the inactive page cache, so a memory limit from it can go up. `SAMPLE_SCRIPT` and `SAMPLE_MS` come from `/fresh`.
