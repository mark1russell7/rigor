---
"@mark1russell7/rigor-testkit": patch
---

`runToStop` reads the progress file of its child line by line, so the count of the stop points has no limit. The bin `rigor-rigs` takes files of up to 128 MiB, and an output over the limit gives an error that names the limit. `@mark1russell7/text` is a new dependency. PATCH: a backward-compatible fix with no change of the API.
