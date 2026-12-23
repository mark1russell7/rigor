---
"@mark1russell7/rigor-bench": minor
---

`rigor-gate-line` has the new option `--reads <file>`: one read on each line of a file, which the command reads line by line. Thus the reads can be longer than the longest string of V8. The document of `--from` then has no `"reads"`. MINOR, because one change breaks a caller before 1.0.0: `gateLineCli` now gives a promise of the exit code. Put `await` before the call.
