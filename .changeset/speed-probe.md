---
"@mark1russell7/rigor-bench": patch
---

New function `speedProbe`: the time of one small fixed job on this computer. Two CI jobs on one CPU model name can have two speeds, and the name does not show it. `benchEnv({ speed: true })` keeps the probe beside the CPU facts, and a gate record has the new optional field `env` for them. An older version of the reader refuses a record with the field. PATCH: new exports, a new option that is off by default and a new optional field, before 1.0.0.
