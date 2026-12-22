---
"@mark1russell7/rigor-mutation": minor
---

`scores` reads `partial.jsonl` one line at a time. `load-check --collect` reads the output of Vitest as a stream, so an output of more than 64 MiB does not stop it. `readPartial` is a new export. **Breaking:** `runCli` gives a promise of the exit code. MINOR: a breaking change of the public API before 1.0.0.
