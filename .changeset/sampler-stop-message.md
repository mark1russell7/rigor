---
"@mark1russell7/rigor-bench": patch
---

The sampler of `SAMPLE_SCRIPT` writes no job message of the shell to the stderr of the child. A child that ends at once can stop the sampler before the sampler sets its trap, and dash then wrote `Terminated`.
