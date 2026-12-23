---
"@mark1russell7/rigor-testkit": patch
---

`planTests` places the tests by their work. The work of a test that runs alone is its time multiplied by the workers of the job. Before, the order counted only the time, so a plan with such tests could have a slowest job that was too long.
