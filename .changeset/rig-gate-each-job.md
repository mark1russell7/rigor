---
"@mark1russell7/rigor-testkit": patch
---

The gate probe of a rig map reads the action `changes` for each job. Before, one job with this action gated each job of its workflow, so a gate that starts on each pull request looked like no gate.
