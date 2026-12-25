---
"@mark1russell7/rigor-testkit": patch
---

New entries for the runs of a test program:

- `/clock-shift` moves all clocks of a process by some days: `Date`, the file times and the dates of git. The preload `/clock-shift/setup` does it in each Node.js process of a command, so a run finds a test that depends on the day.
- `/run-guards` refuses the fetches that a test must not start, counts the flushes to the disk, removes the export settings of OpenTelemetry, and limits a try with no answer.
- `/program-faults` applies a fault plan of rigor-chaos to a fake program.

New functions of other entries: `importCommits`, `remoteOf` and the option `config` of `/git-fixture`, `traceGitStarts` and `startListProblems` of `/process-starts`, and `shardFromEnv` and `markedCaseShare` of `/test-plan`. `commitOf` of `/git-fixture` also reads a packed ref with no git start.
