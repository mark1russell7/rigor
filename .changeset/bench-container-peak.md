---
"@mark1russell7/rigor-bench": patch
---
`containerStart` has the option `peak`. With it, the end of each child has `cgroupPeak`: the memory peak of the cgroup of its container, in bytes. A shell of the image starts the child, and then reads `memory.peak` and the count `oom_kill` of the cgroup. A count above 0 gives `oomKilled: true`, also when the field `OOMKilled` of Docker misses the stop. The entry `/fresh` exports the script of the shell as `PEAK_SCRIPT`. PATCH: a new option and a new export before 1.0.0.
