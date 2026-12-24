---
"@mark1russell7/rigor-mutation": patch
---

`load-check` reads `stryker.inPlace` of the lane. For a run in place it permits a relative path that leaves the folder, and `--collect` starts in the folder itself. `--collect` also fails a Vitest config or project with `isolate: false`, because the coverage of each test is then not complete. The lane check refuses an `inPlace` that is not a boolean. The new functions are `runsInPlace` and `sharedWorkerFaults`. PATCH: a compatible feature before 1.0.0.
