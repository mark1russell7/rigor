---
"@mark1russell7/rigor-bench": patch
---

The shells of `PEAK_SCRIPT` and `SAMPLE_SCRIPT` give the child the `oom_score_adj` 1000. The sampler gets the middle value between the value of the shell and 1000.

The memory limit of a container can stop one more process after the child. This occurs when the sampler starts a `sleep` before the kernel frees the memory of the child. The limit then stopped the shell or the init at times, and a child at the limit got the code 137 with no `cgroupPeak`. With this change, the limit stops the sampler or its `sleep`, and the shell writes the line.

The stop of the sampler sends `KILL` to its last `sleep`, not `TERM`. A `TERM` immediately after the fork of a `sleep` had no effect. The `sleep` then kept the output of the child open to the end of its interval.
