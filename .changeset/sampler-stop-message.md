---
"@mark1russell7/rigor-bench": patch
---

The sampler of `SAMPLE_SCRIPT` writes no job message of the shell to the stderr of the child. A child that ends at once can stop the sampler before the sampler sets its trap, and dash then wrote `Terminated`.

The stop of the sampler also stops a `sleep` that started just before the stop. The trap stops `$!`, not a copy of the number of the previous `sleep`. Thus no `sleep` keeps the output of the child open to the end of its interval.
