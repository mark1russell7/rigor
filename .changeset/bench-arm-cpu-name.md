---
"@mark1russell7/rigor-bench": patch
---

feat: `cpuName(model, machine)` gives an ARM CPU a name from its part number, for example `Neoverse-N2`. `benchEnv` uses it. Before, a runner with an ARM CPU that Node does not know gave the name `unknown`.
