# @mark1russell7/rigor-bench

## 0.5.14

### Patch Changes

- b305cb5: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.5.13

### Patch Changes

- 41a887f: The entry `/file-budget` takes the load of a run off the time of a test file. `FileBudgetReporter` has two new options: `usual` gives the usual times of the files, and `nearShare` prints each file near its budget. The functions are `loadVerdicts`, `fileRunLoad` and `usualFileSeconds`. `overBudgetFile` reads the file from the line that tells why a run fails. A run with no `fail` now starts that line with `OVER, and this run does not fail for it`, so the two lines differ. PATCH: new exports and options before 1.0.0, and each default keeps its verdicts.

## 0.5.12

### Patch Changes

- 4d6c119: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.5.11

### Patch Changes

- e96e2e3: Add `benchOptions` and `reportReads`, the reader of the options of a bench program and the check of its report. PATCH: new exports before 1.0.0.
  
  - `benchOptions` reads `--name value` and `--name=value` from a description of the options as data. An unknown name, a wrong number or a missing value is an error with a clear text. It is not a silent default.
  - `reportReads` gives the reads of a report with no speed claim, for `gateLine` and `gateRecord`. It gives the path of each fault of the report.

## 0.5.10

### Patch Changes

- Updated dependencies [43be5d7]
- Updated dependencies [43be5d7]
  - @mark1russell7/rigor-generators@0.3.0
  - @mark1russell7/rigor-statistics@0.2.53

## 0.5.9

### Patch Changes

- 665190d: The README tells when to use the two modes of a case, and why the noise cap needs no bound from them, with the numbers of 15 later jobs. PATCH: only the documentation changes.

## 0.5.8

### Patch Changes

- fa8dc36: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.5.7

### Patch Changes

- b643655: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.5.6

### Patch Changes

- 1791ce8: New entry `/allocated`: `allocatedBy` gives the bytes that V8 allocated in a piece of work, with the cost of its own read taken off. On a Node.js with no count, it throws. `allocatedSkip` gives a test the reason to skip there, and never in CI.

## 0.5.5

### Patch Changes

- 65eddea: New entry `/cpu-profile`: `readCpuProfile` reads a CPU profile of V8, and `profileCosts` gives the cost of each function in a window of it. The time of a native frame, for example `structuredClone`, goes to the function that calls it. So a list of your functions does not hide that cost.
- 65eddea: New exports for the readers of CI runs. `cpuModelLine`, `cpuFactsOfLog` and `cpuModelOfLog` write and read the CPU line of a job log. `speedsOfModels` tells if one CPU model name has two speeds, with the facts that tell the speeds apart. `measuredRows` divides the rows of a probe into gate rows and catch rows, and `ratioRead` reads a ratio against its A/A ratios. The option `target` of `runLimit` keeps a limit at a target.
  
  The new entry `/test-failures` has a reporter for `node --test` and one for vitest. Each writes the time window of each failed test, so a runner can tell a paused test from a real failure.
- Updated dependencies [65eddea]
- Updated dependencies [65eddea]
  - @mark1russell7/rigor-statistics@0.2.50

## 0.5.4

### Patch Changes

- 5457322: `notSlowerVerdict` counts only the jobs with candidate records of a case for that case. Before, each job of other cases added a p of 1, so a bench with its cases divided over jobs read `no read` for a case with an outcome. The field `more` also reads only the jobs of the case. The documentation of `slopeVerdict` now tells which interval a gate uses. PATCH: a bug fix.
- 5457322: A speed gate with no read gets one second read. `speedGate` and `speedGateCli` read each case with no outcome one more time, with two times the rounds. A block starts no second read, so a failure stays a failure, and a second no read is not a pass. The result has the second read in `second`. The new functions `readTwice` and `secondRounds` give the same rule to a gate with its own run. PATCH: a compatible feature before 1.0.0.
- Updated dependencies [5457322]
- Updated dependencies [5457322]
  - @mark1russell7/rigor-statistics@0.2.49

## 0.5.3

### Patch Changes

- ea13d85: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.5.2

### Patch Changes

- efb988a: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.5.1

### Patch Changes

- 6556c10: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.5.0

### Minor Changes

- dfb79a0: `rigor-gate-line` has the new option `--reads <file>`: one read on each line of a file, which the command reads line by line. Thus the reads can be longer than the longest string of V8. The document of `--from` then has no `"reads"`. MINOR, because one change breaks a caller before 1.0.0: `gateLineCli` now gives a promise of the exit code. Put `await` before the call.

### Patch Changes

- dfb79a0: feat: `cpuName(model, machine)` gives an ARM CPU a name from its part number, for example `Neoverse-N2`. `benchEnv` uses it. Before, a runner with an ARM CPU that Node does not know gave the name `unknown`.
- dfb79a0: The new entry `/file-budget` holds each test file to a time budget. `FileBudgetReporter` is a reporter of vitest that fails
  the run on a file over its budget. `fileReadings` and `fileBudgetsOf` make the budgets from the logs of old runs.
- dfb79a0: The new entry `/speed-gate` has the whole speed gate of a repository. `speedGate` times the code of the base commit against the head, each child in a fresh process, and `speedGateCli` is its command. A flip arm shows in each run that the gate can see a slowdown. `speedChild` times one case with the code of its checkout. PATCH: a new entry, before 1.0.0.

## 0.4.3

### Patch Changes

- b527ceb: A row of a gate record can name its `kind`: `gate` or `catch`. A catch row holds a known injected loss, so its block is a good result: it gives no block, no gate line and no margin. A catch row that does not block makes the run a no read. The new function `gateRows` gives the rows to compare between runs. The command `rigor-gate-line` takes the field `kind` of each read. An older version of the reader refuses a record with the field. PATCH: a new optional field and a new export, before 1.0.0.
- b527ceb: New function `speedProbe`: the time of one small fixed job on this computer. Two CI jobs on one CPU model name can have two speeds, and the name does not show it. `benchEnv({ speed: true })` keeps the probe beside the CPU facts, and a gate record has the new optional field `env` for them. An older version of the reader refuses a record with the field. PATCH: new exports, a new option that is off by default and a new optional field, before 1.0.0.

## 0.4.2

### Patch Changes

- f5cae2e: The package comes from a build with newer versions of the build tools. Its API does not change.

## 0.4.1

### Patch Changes

- 10bd5d5: `heapAfterGc()` starts full garbage collections until one of them frees nothing, with a cap of 10 (`maxGcs`). One collection left some KiB of garbage, and that rest moved with the modules of the child, so it added noise to a memory gate. A read is some KiB lower than before in each arm, and a watch that is open counts the added collections in its GC time. PATCH: a fix, and an optional parameter, before 1.0.0.

## 0.4.0

### Minor Changes

- 79fa792: `modelTest` counts a case with exactly 2 models as one test in the Holm family. Before, each of the 2 rows was a test, but they were one split seen from each side, so the level was half of its right size. Both rows still print, with the same `p` and the same status. This changes verdicts: a case of 2 models can now read `differs` where it read `no read`. A case with 3 models or more is not changed.

### Patch Changes

- 79fa792: New functions `pairedCaseVerdicts` and `jobCaseVerdicts` give a verdict for each case of a bench. The first pairs the candidate and the A/A arm by round. The second has the variance between jobs in its interval, and it names each biased case. New functions `aaBias` and `caseBias` test the A/A records for a bias, over the pool of earlier runs and for each case. `timeVerdict` has the new option `bias`. PATCH: new exports and a new option that is off by default.
- 79fa792: `falseFailLimit`, `falseFailLimits` and `falseFailReads`: the limit of a gate from a stated false-fail rate on A/A reads, with a bound on that rate. The limit is an order statistic, so it converges as the reads grow. `falseFailLimits` also tests each CPU model against the limit of the pool.
- 79fa792: Three gates: `determinismGate` (one input gives one output in each process and on each platform), `promotionTest` (the win test as code) and `evidenceGate` (each speed claim of release notes has a measurement). Reason: new exports, compatible with the older versions.
- 1a29271: A record can hold many measures. A child line has the optional field `measures`: names, each with a value and a unit. `watchProcess()` of the entry `/fresh` gives the CPU time, the GC time, the heap and the memory peak of a child. `measureFloors` gives the noise floor of each measure from the A/A records, and `measureReads` reads each measure of a candidate against its floor. `childLine` refuses a field `measures` that is not valid. PATCH: new exports and a new optional field, before 1.0.0.
- bf68799: `pairedChart` gives the chart data of a paired bench as one JSON document (`paired-chart/1`): a row for each case with its interval and its rounds, the verdict, the A/A band, the `same` zone, a limit line and the range of the axis. The verdict comes from `timeVerdict` with the same options, so a chart agrees with its gate.
- 79fa792: The new entry `/pinned` and the new bin `rigor-pinned` keep the input files of a gate in a release of its repository. A gate restores its files from the release and checks each SHA-256, so a mirror that is down does not stop it. `refresh` uploads the missing files, and `refresh --all` also names each mirror that no longer gives the pinned bytes. Reason: a new entry and a new command, compatible with the older versions.
- 79fa792: `processLimits` takes a `group` of each job and a rule for the spread of a mixed entry. `processEntries` gives the limits of each group, and `heldOutCheck` reads the false fails of a limit rule on held-out groups or jobs. Reason: new exports and new optional options, compatible with the older versions.
- 79fa792: `checkFixtures` and `freshArms` read each fixture file in chunks, so a file of 2 GiB or more does not fail. The option `read` can also give chunks. `codeStamp` reads the lock file line by line. `rigor-gate-line` reads its document in chunks, and `maxLength` sets its limit. PATCH: wider options and a new optional option, before 1.0.0.
- 79fa792: The hash of a data file of `codeStamp` comes from `createSha256` of `@mark1russell7/rigor-generators`. Each stamp stays the same. PATCH: an internal change.
- 79fa792: `freshRun` takes `stopAt`: the planned looks of a run and a rule. The run stops after the first look that decides each case, and `stop` of the result gives the look. `noiseModel` gives the A/A noise of a gate on a CPU model from the earlier runs, `startChoice` gives the rounds of the first run from its upper bound, and `noiseModelCheck` examines the model on held-out runs. Reason: new exports and a new optional option, compatible with the older versions.
- 79fa792: `processLimits` takes the option `modes`, which searches the earlier jobs for two modes of quiet reads. With two modes, `processVerdict` decides each mode against its own limit and reports the share of each mode. Reason: a new optional option and new optional fields, compatible with the older versions.
- bf68799: `placeNoise(candidate, base, options)` tells if the A/A noise of one place is less than the noise of another place, for example a quiet computer against the shared runners of a CI service. The unit is the job, and only the cases that each job has count. The outcome is `narrower`, `wider` or `no read`.
- 7be8529: The release train: the ranges of @mark1russell7/text change to a version outside the old range.
- 66cb853: `stalenessSample` and `stalenessVerdict` tell if a full run still stands after a new version of an engine. A small fixed grid of cases runs again, and the verdict compares the hash of each result with the full run.
- 79fa792: The option `calibrated` of a time verdict gives the interval of the rule `difference`, and its `pSlower` and `pFaster`, the factor `medianDifferenceShrink` of rigor-statistics. The per-job interval of a median of 12 rounds is approximately 6 % too wide, and a side reads `slower` in approximately 2 % of the equal-arm cases against the nominal 2.5 %. The option is off by default, so each result stays the same. The README states the new power table of `familyPower`. PATCH: a new optional field, before 1.0.0.
- Updated dependencies [c5cc743]
- Updated dependencies [79fa792]
- Updated dependencies [79fa792]
- Updated dependencies [dbf46f6]
- Updated dependencies [99dd050]
- Updated dependencies [bf68799]
- Updated dependencies [79fa792]
- Updated dependencies [bf68799]
- Updated dependencies [79fa792]
- Updated dependencies [1a29271]
- Updated dependencies [79fa792]
- Updated dependencies [79fa792]
  - @mark1russell7/rigor-statistics@0.2.46
  - @mark1russell7/rigor-generators@0.2.11

## 0.3.38

### Patch Changes

- c9cf238: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.37

### Patch Changes

- 769927c: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.36

### Patch Changes

- eaf9370: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.35

### Patch Changes

- e90be08: Read each output that grows in chunks. `superviseCases` reads only the new bytes of the progress file at each poll, and a bad line gives a `SyntaxError` with the file, the line, the fault and the start of the line. The deopt count of `eventProbe` reads only the new bytes of the trace. `codeStamp` hashes each data file in chunks, with the same hash as before. The READMEs give the size where each reader fails.
- f2ac7ed: The shells of `PEAK_SCRIPT` and `SAMPLE_SCRIPT` give the child the `oom_score_adj` 1000. The sampler gets the middle value between the value of the shell and 1000.
  
  The memory limit of a container can stop one more process after the child. This occurs when the sampler starts a `sleep` before the kernel frees the memory of the child. The limit then stopped the shell or the init at times, and a child at the limit got the code 137 with no `cgroupPeak`. With this change, the limit stops the sampler or its `sleep`, and the shell writes the line.
  
  The stop of the sampler sends `KILL` to its last `sleep`, not `TERM`. A `TERM` immediately after the fork of a `sleep` had no effect. The `sleep` then kept the output of the child open to the end of its interval.
- 846e11c: The sampler of `SAMPLE_SCRIPT` writes no job message of the shell to the stderr of the child. A child that ends at once can stop the sampler before the sampler sets its trap, and dash then wrote `Terminated`.
  
  The stop of the sampler also stops a `sleep` that started just before the stop. The trap stops `$!`, not a copy of the number of the previous `sleep`. Thus no `sleep` keeps the output of the child open to the end of its interval.

## 0.3.34

### Patch Changes

- 3bc97d4: Add the record of a gate run (`gate-run/1`): `gateRecord`, `readGateRecord`, `writeGateRecord`, the record cases of a limit verdict and of a budget verdict, and the margin of each case to its limit. The bin `rigor-gate-line` writes the record with `--record-dir` or the variable `GATE_RECORD_DIR`.

## 0.3.33

### Patch Changes

- 83023dd: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.32

### Patch Changes

- 5617ea4: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.31

### Patch Changes

- d3a7095: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.3.30

### Patch Changes

- 1c00910: The entry `/fresh` exports `limitStopOf`, `LimitStop` and `HEAP_OUT`. The function `limitStopOf` gives the limit that stopped a child: `time`, `memory` or `heap`. A heap stop is the fatal error of V8 at its heap limit, in `stderr` or in `stdout`. V8 sets this limit from the memory of the container, so it can stop a child below the memory limit of the container. The fresh runner uses the function for its skips.

## 0.3.29

### Patch Changes

- c1ac6c1: `containerStart` has the option `sampleMs`, with `peak: true`. A sampler in the container reads the working set at this interval: `memory.current` minus `inactive_file`. The end of each child has the largest sample in `cgroupWorkingSet`. The working set does not count the inactive page cache, so a memory limit from it can go up. `SAMPLE_SCRIPT` and `SAMPLE_MS` come from `/fresh`.
- 51b9b1f: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.3.28

### Patch Changes

- 5125826: The limits of a child have the option `input`: the bytes that the child reads on its standard input. `startProcess` writes them to a pipe, and then closes the pipe. A child that ends before it reads each byte is not a fault. `containerStart` gives a child with an `input` the flag `docker run --interactive`, so the child in the container reads the input. `containerArgv` has the new parameter `interactive`. PATCH: a new option and a new optional parameter before 1.0.0.

## 0.3.27

### Patch Changes

- 79e5ee4: `containerStart` has the option `peak`. With it, the end of each child has `cgroupPeak`: the memory peak of the cgroup of its container, in bytes. A shell of the image starts the child, and then reads `memory.peak` and the count `oom_kill` of the cgroup. A count above 0 gives `oomKilled: true`, also when the field `OOMKilled` of Docker misses the stop. The entry `/fresh` exports the script of the shell as `PEAK_SCRIPT`. PATCH: a new option and a new export before 1.0.0.

## 0.3.26

### Patch Changes

- f07c56f: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.25

### Patch Changes

- 5747b3c: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.24

### Patch Changes

- e156d84: The release train: the ranges of @mark1russell7/text change to a version outside the old range.
- 26f9982: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.23

### Patch Changes

- a781632: The child types of the fresh-process runner are in the leaf module child-types.ts. The modules of the runner have no import cycle. The root entry exports the same names.
