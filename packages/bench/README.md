# @mark1russell7/rigor-bench

The paired-time records of a bench, and the time verdict against an A/A arm. This package is the first part of the shared bench harness of rigor.

```sh
npm install @mark1russell7/rigor-bench
```

## The method

- Each round runs the two arms of a pair on one case, one after the other. Arm `a` is the baseline, and arm `b` is the candidate.
- The order turns each round (`firstArm`). Thus a warm cache or a slow start does not always help the same arm.
- A run with three or more arms in one child order uses `armOrder`. A plain turn of the arms does not turn each pair evenly.
- An A/A pair runs the same code in its two arms. Its ratios show how far apart two equal arms come on the machine.
- The ratio of a case is `b / a` over its rounds (`caseRatios`).
- The default rule `difference` gives the bootstrap interval of the candidate median over the A/A median. The verdict compares it with 1.

## Give a verdict

```ts
import { firstArm, timeVerdict, type PairedTime } from "@mark1russell7/rigor-bench";

const first = firstArm(round, caseIndex);         // "a" or "b": run this arm first
const records: PairedTime[] = [{ case: "board-1", round: 0, first: "a", a: 12.1, b: 10.4 }];
const v = timeVerdict(records, aaRecords);

v.outcome;                                        // "faster", "slower", "same" or "cannot decide"
v.reason;                                         // one sentence with the interval and the band
v.comparison;                                     // the cases that gain and drop beyond the band
```

## The functions

| Function | What it gives |
| --- | --- |
| `growthVerdict(rounds, options)` | The growth of a cost for each step of size, from a ratio inside each job, against a limit, for example 15 times for each 10 times. |
| `runCost(cells, probes, options)` | The minutes of a bench run before it starts, on each CPU model: the cells times the calls times the time of one call. |
| `firstArm(round, offset)` | The arm that runs first. The order turns each round, and an odd offset starts with arm `b`. |
| `armOrder(arms, round)` | The order of any count of arms in a round. Each pair of arms has each order within 1 after each count of rounds. A report that keeps no `first` for each pair states the order that it used, so that a reader can make `first` again. |
| `balancedRounds(arms)` | The count of rounds that balances `armOrder`: 2 times the count of arms. Each arm is then at each position 2 times. |
| `mergeCaseModules(modules)` | The cases of a list of modules in one record, and the module of each case. Two cases with one name are an error. |
| `moduleListGaps(files, listed)` | The modules of a folder that are not in the list, and the listed modules that are not in the folder. |
| `checkPairedTime(record)` | The record, or a `RangeError` for a time that is not a finite number above 0. |
| `caseRatios(records)` | The ratio of each case. It refuses 2 records of one round, and an order that did not turn. |
| `orderSize(records)` | The count of records per first arm, the order effect, and the amount that unequal counts can move a mean. This size is a guide, because a verdict reads a median. |
| `aaBand(aa, options)` | The band of the A/A arm, symmetric on a log scale. The kind `median` (the default) holds the A/A median, and the kind `case` holds one A/A case. It needs 5 cases or more. |
| `timeVerdict(candidate, aa, options)` | The outcome of the rule `difference` (the default) or `band`. |
| `verdictMargin(options)` | The margin of the rule `difference` on a log scale: the larger of `margin` and the noise of the pooled band. An interval in `[exp(-margin), exp(margin)]` is `same`. |
| `pairedCaseVerdicts(candidate, aa, options)` | The verdict of each case from its own rounds. The candidate pair and the A/A pair are paired by round. |
| `jobCaseVerdicts(jobs, options)` | The verdict of each case over many jobs, with the variance between the jobs and the names of the biased cases. |
| `aaBias(margin, options)` | The bias test of the pooled A/A cases of earlier runs. `timeVerdict` uses it with the option `bias`. |
| `caseBias(jobs, options)` | The bias test of each case: the jobs in which the A/A pair of the case is off 1. |
| `aaSpread(aa, level)` | The A/A spread: the `level` quantile of `abs(log(ratio))` over the A/A cases. The default level is 0.9. |
| `pooledBand(pool, level)` | The pooled band: the larger of the floor and the A/A spread of the records of earlier runs. |
| `caseIntervals(records, level)` | The ratio of each case with a distribution-free interval of its median over the rounds. The level 0.95 needs 6 rounds or more. |
| `limitVerdict(candidate, aa, options)` | The verdict of the claim "the ratio of each case is at most `limit`": `within`, `beyond` or `cannot decide`. `aaFrom: "rounds"` takes the A/A noise from the rounds of each case. `noiseCap` stops a pass on a noisy run. |
| `tailLimitVerdict(candidate, aa, options)` | The verdict of the claim "the median and a high value of each case are at most their limits", for a bench with few rounds. |
| `caseTails(records, rank)` | The value at one rank of the ratios of each case, from the largest. |
| `processVerdict(reads, options)` | The verdict of each case over its first k valid processes: the median against a limit, and the count above a slow line. |
| `processCaseLine(case)` | One line of a case of `processVerdict`: the outcome, the median, the slow count and the ratio of each process. |
| `isValidRead(read, noiseCap?)` | True when the A/A band of a process read contains 1 and its noise is at most `noiseCap`. Without a cap, a read with no band is valid. |
| `readNoise(read)` | The A/A noise of a process read on a log scale: the larger distance from 0 of the logs of the ends of its band. |
| `processNoiseCap(jobs, options)` | The noise cap of one case from the reads of earlier quiet jobs: a quantile of the read noise, its interval and the decide rate at the cap. |
| `processLimits(jobs, options)` | The limits of `processVerdict` for one case from the reads of earlier jobs: the limit, the slow line and `maxSlow`, with their derivation. With `modes`, a case with two modes gets a limit for each mode. |
| `processEntries(jobs, { k, group, own, mixed })` | The entries of one case: the limits of each group with enough jobs, for example of each CPU model, and one mixed entry for the other groups. |
| `heldOutCheck(jobs, groupOf, rule, { k, hold })` | The false fails of a limit rule on held-out groups or jobs, and the smallest change that the limits catch. |
| `heldOutRowText(row)` | One line of a held-out group of `heldOutCheck`. |
| `outputHashes(inputs, run, { run })` | The record `output-hashes/1` of one process: the SHA-256 of the output of each input, and the inputs with two outputs. |
| `determinismGate(records, { platforms, expect })` | The gate "one input gives one output" over the records of all the jobs and platforms. |
| `promotionTest(facts, rules)` | The decision that a candidate replaces the default, with one outcome for each line of the win test. |
| `speedClaims(notes)` | The sentences of release notes that claim speed. |
| `evidenceGate(release, evidence)` | The gate of the speed claims of a release: each claim has a measurement that supports it. |
| `modelTest(reads, options)` | The read of each CPU model against the rest, for each case: `differs`, `no read`, `too-few` or `not asked`. |
| `visibleShift(values, rest, level, direction, options)` | The smallest shift in one direction that a test can see at this count and level, and the smallest p of this count. |
| `modelRowText(row, family)` | The words of one row. No word says that a model is the same as the rest. |
| `limitOnModel(limits, model)` | The limit of a gain on one CPU model: the gain limit, or the ceiling with its words. |
| `cpuEntry(table, cpu)` | The entry of a table whose key is a part of the CPU name, with the case ignored, or the entry `other`. |
| `modelRuns(values, options)` | The values of each CPU model grouped by CI run, for each model with `minimumRuns` runs or more. Since 0.3.6. |
| `modelTable(values, limit, options)` | A limit for each CPU model with `minimumRuns` runs or more, and the pooled limit `other`. Since 0.3.6. |
| `recentRuns(items, read, options)` | The items of the last `perModel` CI runs of each CPU model. A limit from a window of recent runs can go down again, and a limit from all the runs can only grow. Since 0.3.7. |
| `armModels(pairs)` | The CPU models of each arm of a set of pairs, and if all the reads come from one known model. |
| `candidateLimits(reads, rule)` | The candidate limit of each case on each CPU model: the mean plus k standard deviations, from 5 reads or more. |
| `freezeLimits(measure, candidates, stamp, rule)` | A file of frozen limits, with the values, the commit and the date of each limit. |
| `runLimit(values, options)` | The limit of the rule of the gate limits: the worst value of 5 runs or more plus their spread, rounded away from the values. A `target` keeps the limit at a target. |
| `measuredRows(rows, rule)`, `rowKind(row, rule)` | The gate rows and the catch rows of a probe, with the count of each kind and the refused rows. |
| `ratioRead(ratios, aaRatios)` | The read of a ratio against its A/A ratios: an effect, an error of the measure, or no read. |
| `falseFailLimit(values, options)` | The smallest limit whose false-fail rate on A/A reads is a stated rate or less, with a bound on that rate. |
| `falseFailLimits(reads, options)` | The false-fail limit of each case from the pool of its reads, and a test of each CPU model against it. |
| `falseFailReads(rate, level)` | The fewest A/A reads that give a stated false-fail rate at a stated confidence: 59 for 0.05 at 0.95. |
| `aaStats(aa, level)` | The A/A statistics of each case of one job: the median log ratio and the spread of the rounds. |
| `placeNoise(candidate, base, options)` | The A/A noise of one place against another place, over their jobs: `narrower`, `wider` or `no read`. |
| `aaOrders(aa, level)` | The A/A ratio of each case over all rounds and over the rounds of each order, with the interval of each median. |
| `aaLimits(jobs, options)` | The margin and the noise cap of each family of cases from the A/A statistics of the jobs, and the jobs that went out. |
| `aaLimitOf(limits, family)` | The options `margin` and `noiseCap` of `timeVerdict` for a family, or the fallback limits. |
| `checkModelLimits(file)` | The faults of a file of frozen limits. The function computes each limit again from its values. |
| `modelLimitRead(file, read)` | The read of one value against the frozen limit of its CPU model: `within`, `beyond` or `no read`. |
| `limitChanges(before, after)` | The change of each limit between two files, and each looser limit that has no new reason. |
| `tailFalseFails(aa, options)` | The cases of an A/A arm that the rule of `tailLimitVerdict` fails, and apart from these the cases with a limit under 1. |
| `gateOf(cases)` | The gate of a list of case outcomes: `pass`, `block` or `no read`. |
| `readTwice(read, options)` | A read of a gate, and one second read with two times the rounds, only after a no read. |
| `secondRounds(outcome, rounds)` | The rounds of the second read after a no read, and undefined after a pass or a block. |
| `gateLine(cases, options)` | The check line of a read: the blocks and the no-reads with each case, the reason and the CPU models, or undefined when each case passed. |
| `jobModels(envs, options)` | The count of the jobs on each CPU model, sorted by model, for the job form of the models of `gateLine`. The option `cores` keeps the cores. |
| `writeGateLine(line, outputs)` | The line as an annotation of GitHub Actions, an error for an enforced gate or a warning, and as a line of the step summary. |
| `gateLineCli(argv, io)` | The command of the bin `rigor-gate-line`: a gate line from a JSON document of a shell step. It gives a promise of the exit code. |
| `gateVerdictWord(outcome)` | The word of a gate outcome in the verdict file of a gate job: `pass`, `block` or `no-read`. |
| `writeGateVerdict(outcome, file)` | The word of a gate outcome as one line of the verdict file. The default file is the variable `GATE_VERDICT_FILE`. |
| `gateRecord(input)`, `readGateRecord(value)` | The record of one gate run (`gate-run/1`): the outcome, the value, the interval and the limit of each case. The reader refuses a bad record. |
| `gateRows(record)` | The rows of the kind `gate`, with no catch row. Use them to compare runs. |
| `benchOptions(argv, program)` | The options of a bench program from its command line, with their types, or each fault and the usage text. |
| `reportReads(rows, options)` | The reads of a report with no speed claim, for `gateLine` and `gateRecord`. A report with a hole gives the path of each fault. |
| `limitRecordCases(verdict)`, `budgetRecordCases(verdict, unit)` | The record cases of a limit verdict or of a budget verdict. |
| `gateCaseMargin(c)`, `gateRecordMargin(record)` | The margin of a case to its limit as a share of the limit, and the smallest margin of a record. |
| `writeGateRecord(record, dir)`, `gateRunPlace(env)` | The record as `<gate>.json` in the folder `GATE_RECORD_DIR`, and the repository, commit and run of a job. |
| `pairedChart(candidate, aa, options)` | The chart data of a paired bench (`paired-chart/1`): the rows, the verdict, the band, the `same` zone and the range of the axis. |
| `holdGate(gate, heads, read)` | The hold of a gate: `pass`, `held`, `accepted` or `no read`. A record accepts the cost of a slower case on one head arm. |
| `noiseModel(runs, { roundsPower })` | The A/A noise of each gate on each CPU model, from the earlier runs of all gates, by partial pooling. |
| `startChoice(model, { gate, cpu, cap, rounds, quiet })` | The rounds of the first run of a gate: the smallest count whose upper bound of the A/A spread is at most the noise cap. |
| `noiseModelCheck(runs, { level })` | The check of the noise model on held-out runs: the coverage of its intervals, and its error against one mean of all runs. |
| `holdAcceptances(files)`, `readHoldAcceptances(dir)` | The records that accept the cost of a hold, and the faults of the files that are not correct. |
| `holdPasses(outcome)`, `holdVerdictWord(outcome)` | Only `pass` and `accepted` pass. The verdict word of `accepted` is `pass`, and of `held` is `block`. |
| `notSlowerVerdict(jobs, options)` | The gate of the claim "not slower by more than the margin", with looks and a family level. |
| `budgetVerdict(rounds, aa, options)` | The verdict of the claim "the median of each case is at most `limit`", for one build: `within`, `beyond` or `cannot decide`. |
| `budgetLooksVerdict(rounds, aa, options)` | The budget verdict of a run that adds rounds to the cases with no outcome, up to a stated budget. |
| `budgetLookSpend(looks)` | The chance of error that a list of looks spends. |
| `overLimit(firstMs, limitMs)` | True when a first run is over the limit. With no limit, no run is over it. |
| `runMethod(firstMs, options)` | The method of one case: `two runs`, `sentinel` or `one run`. |
| `sameResult(method, firstHash, secondHash)` | The claim that the result stays the same: `true`, `false`, or `null` for one run. |
| `sentinelCases(cases, options)` | The cases that keep their second run over the limit: the smallest one, and one rotating case of each group. |
| `firstAgainstSecond(rows)` | The ratio of the second time over the first time of each group, with `firstAgainstSecondLine` for its text. |
| `timeRounds(arms, options)` | The timed rounds of one case in one process: a warm-up, a batch of at least the target time, and the order of `firstArm`. |
| `slopeVerdict(rounds, options)` | The verdict of a slope claim from a ladder on a log-log scale, with the A/A check of each run: `within`, `beyond` or `cannot decide`. |
| `roundSlope(rungs)` | The least-squares slope of `log value` against `log size` of one round of 3 rungs or more. |
| `timeArmRounds(options)` | The timed rounds of one case in one process for a base and 1 or more candidates, with the order of `armOrder`, an A/A pair and the span of each timed batch. |
| `verdictPower(options)` | The share of each outcome over seeded benches with a known ratio: the power test of a rule. |
| `familyRead(items, level)` | The reads of a family of cases as a report: Holm over the cases, each job alone, and both. Each read changes only `slower` and `faster`. |
| `familyPower(options)` | The false-slower share of a family and the share of a slow case read, for each read, over seeded families. |
| `balanceOrders(records)` | The records of each case with a turned order. It removes the extra records of the larger order, with the highest rounds first. |
| `poolRecords(jobs)` | The pool of the jobs: the merged and balanced records, the records of each job, and the skipped cases. |
| `pooledVerdict(jobs, options)` | The verdict of the merged records of all jobs, with the verdict of each job alone as a guard. |
| `pooledLimitVerdict(jobs, options)` | The limit verdict of the merged records of all jobs, with the limit verdict of each job alone as a guard. |
| `armVerdicts(run, aaPair, options)` | The verdict of each candidate pair of a run against its A/A pair. |
| `benchEnv(options)` | From `/fresh`: the computer of this process, with the CPU model, the runner and the kind of the machine (`machine`, on Linux). With `{ speed: true }`, it also has the time of the speed probe. |
| `speedProbe(options)` | The time of one small fixed job on this computer: the median, the fastest round and each round. Two computers with one CPU name can have two speeds, and this time tells them apart. Compare only probes of one `format`. |
| `cpuInfoMachine(text)` | The kind of the machine from the text of `/proc/cpuinfo`: the family, the model number, the stepping, the microcode and the cache size of the first processor. For an ARM CPU, it gives the implementer, the part, the variant and the revision. Two levels of time on one CPU model can come from two kinds of machine. The record has no clock speed, because the speed of the file changes in one job. |
| `cpuName(model, machine)` | The name of a CPU: the model of the system, or the name of the part of an ARM CPU, for example `Neoverse-N2`. `benchEnv` gives this name. |
| `cpuModelLine(text, cores)`, `cpuFactsOfLog(log)`, `cpuModelOfLog(log)` | The line of a job log with the CPU model and its facts, and the readers of that line. |
| `speedsOfModels(rows, options)`, `speedsOfModel(model, rows, options)`, `modelSpeedsText(read)` | The speeds of each CPU model name: one speed, two speeds or no read, with the bands and the facts that tell them apart. |
| `childLine(stdout)` | From `/fresh`: the last JSON line of a child, with its time `ms`, its `hash` and the reason of a skip. |
| `pairOrder(pairs, round, caseIndex)` | From `/fresh`: the order of the pairs of one case in one round, and the first arm of each pair. |
| `startProcess(argv, options)` | From `/fresh`: the default start of a child, with no shell, and a stop at the time limit or the output limit. The option `input` gives the standard input of the child. |
| `freshRun(options)` | From `/fresh`: the records of each pair, with each arm in its own fresh child process. With `order: "arms"`, the pairs of a round share one base child. |
| `freshArms(options)` | From `/fresh`: one fresh child for each arm in each round, in the order of `armOrder`, with A/A records and fixture hashes. |
| `armTimes(processes)` | From `/fresh`: the median, the 10th and the 90th percentiles, their ratio, and the least and the greatest time of each arm over its children. |
| `checkFixtures(folder, files, options)` | From `/fresh`: the hash and the size of each fixture file, or an error that names each file that is not the pinned file. |
| `fixtureDifferences(a, b)` | From `/fresh`: the fixture files that two records do not share with the same hash. |
| `timeArm(run, options)` | The child side of `freshRun`: the median time of one call of one arm, over calibrated samples. |
| `peakRss()` | From `/fresh`: the memory peak of this process in bytes, for the child line. |
| `processMemory(options)` | From `/fresh`: the memory of this process at the time of the call: the resident set, its peak, its anonymous part and its file part from `/proc/self/status`, and the heap. |
| `statusMemory(text)` | From `/fresh`: the fields of the resident set in bytes from the text of `/proc/<pid>/status`, or `null`. |
| `heapAfterGc(options)` | From `/fresh`: the used heap after full garbage collections, in a child with the Node flag `--expose-gc`. The collections stop when one frees nothing, or at `maxGcs` (10). |
| `HEAP_READ_FLAGS` | From `/fresh`: the Node flags of a child that reads its heap, `--expose-gc` and `--single-threaded`. With background threads, the heap of equal children can differ by some KiB. `freshArms` warns on an arm with `--expose-gc` only. |
| `memoryPeak(a, b)` | From `/fresh`: the larger value of each field of two memory readings. |
| `watchProcess()` | From `/fresh`: the CPU time, the GC time, the peak and live heap, and the memory peak of this process, for the field `measures` of the child line. |
| `measureFloors(aa, k)` | The noise floor of each measure on each case, from the A/A records of one job: `k` standard deviations of the differences. |
| `measureReads(records, floors)` | The read of each measure of a candidate pair: the two medians, their difference, and the state against the floor. |
| `watchMemory(options)` | From `/fresh`: a reading of the memory at an interval, with the peak of each field. |
| `watchHeap(options)` | From `/fresh`: the peaks of the used heap and of the live heap, and the GC time, over the GC events of a watch. |
| `containerStart(options)` | From `/fresh`: a start of each child in a Docker container with the image, the memory, the swap and the CPUs of a target machine, and its sidecars. |
| `containerArgv(options, name, argv, cwd, interactive)` | From `/fresh`: the argv of `docker run` for one child of `containerStart`. With `interactive`, the child reads the standard input of `docker run`. |
| `PEAK_SCRIPT` | From `/fresh`: the script of `/bin/sh` that starts a child of `containerStart` with the option `peak`, and then reads the memory peak and the count `oom_kill` of its container. |
| `SAMPLE_SCRIPT` | From `/fresh`: the script of `/bin/sh` for the option `sampleMs`. It also samples the working set of the container during the child. |
| `SAMPLE_MS` | From `/fresh`: the least and the largest interval of the option `sampleMs`, 10 and 60000 milliseconds. |
| `diskOf(path, read)` | From `/fresh`: the whole disk of the host that holds a path, as `/dev/<name>`, for the disk limits of a container. |
| `dropPageCache(start)` | From `/fresh`: a drop of the page cache of the host with `PAGE_CACHE_DROP`. A failure is an error. |
| `startBallast(bytes, options)` | From `/fresh`: a second Node process that holds a resident set of a given size, and stops with its parent. |
| `processIo(options)` | From `/fresh`: one read of the disk counters, the major faults, the resident set and the cgroup counters of this process. |
| `watchIo(intervalMs, options)` | From `/fresh`: the samples of `processIo` at an interval, from a worker thread. |
| `speedGate(options)` | From `/speed-gate`: the base commit against the head, each child in a fresh process, with a flip arm and a limit for each case. |
| `speedGateRead(pairs, options)` | From `/speed-gate`: the gate of the pairs of a run, with the outcome and the ratio of each case. |
| `speedGateCli(argv, gate, io)` | From `/speed-gate`: the command of a speed gate, for a script of a repository. |
| `speedChild(argv, cases, options)` | From `/speed-gate`: the child of a speed gate. It times one case with the code of its checkout. |
| `checkoutArm(options)` | From `/fresh`: an arm on a git worktree of a commit, built by its setup commands. |
| `repoCommit(ref, options)` | From `/fresh`: the full hash of the commit of a ref, for the arm of the job. |
| `eventProbe(options)` | From `/fresh`: the GC events, the GC time and the deopts of a child in each half of its counted samples. |
| `caseWarms(records, arm)` | The median warm check of each case over its rounds, for one arm of the records. |
| `warmVerdict(pairs, options)` | The warm rule of a fresh run: each pair against the A/A pair, and the steady cases. |
| `pairedChild(options)` | The samples of one paired child: the base, the candidate and a copy of the base in one process, in turn. |
| `pairedChildOrder(round, offset, steps)` | The order of the samples of a paired child: a block A B B A for each pair at each step. |
| `childRecords(case, round, offset, order, times)` | The `PairedTime` of the candidate pair and of the A/A pair of a paired child, from the medians. |
| `codeStamp(options)` | From `/code-stamp`: the stamp of the code of a run, from the code that its entries reach, the lock closure of its engines and its data files. |
| `lockClosure(text, importer, names)` | From `/code-stamp`: each package that an engine pulls in, from a pnpm lock file. |
| `configStamp(root, config)` | From `/stamp-gate`: the stamp of the timed code of a bench in a checkout, from a config file. |
| `stampChanges(base, head)` | From `/stamp-gate`: the parts of two stamp records that differ. No part means the same timed code. |
| `stampCli(argv, io)` | From `/stamp-gate`: the command of the bin `rigor-stamp`. |
| `readPinnedManifest(text)` | From `/pinned`: the checked manifest of the pinned input files of a repository. |
| `restorePinned(manifest, groups, folder, store)` | From `/pinned`: the files of the groups from the store, each with a checked hash. It reads no mirror. |
| `refreshPinned(manifest, folder, store, options)` | From `/pinned`: the upload of each missing file, and the mirrors that do not give the pinned bytes. |
| `pinnedAsset(file)`, `pinnedGroups(manifest, groups)` | From `/pinned`: the name of the asset of a file, and the files of some groups. |
| `ghReleaseStore({ repository, store })` | From `/pinned`: the store of a GitHub release, through the command `gh`. |
| `pinnedCli(argv, io)` | From `/pinned`: the command of the bin `rigor-pinned`. |
| `failureReporter(env, options)`, `nodeFailureReporter(variable, env)` | From `/test-failures`: the reporters of vitest and of `node --test` that write the time window of each failed test. |
| `readFailureReport(path, processes)`, `ranEach(named, passed)` | From `/test-failures`: the joined report of a run, and the check that a second run ran each named test. |
| `FileBudgetReporter` | From `/file-budget`: a reporter of vitest that holds each test file to a time budget. |
| `loadVerdicts(times, budgets, usual)`, `fileRunLoad(file, times, usual)`, `usualFileSeconds(runs)` | From `/file-budget`: the verdicts with the load of the run taken off, the load beside a file, and the usual time of each file. |
| `overBudgetFile(line)` | From `/file-budget`: the file that a line of the report names as the cause of a red run. |
| `readFileBudgets(text)`, `staleFileBudgets(budgets, files)` | From `/file-budget`: the checked budgets of a package, and the entries with no test file. |
| `fileReadings(log, prefix)`, `fileBudgetsOf(runs, defaultSeconds)` | From `/file-budget`: the time of each passed file in the log of a run, and the budgets of the logs of some runs. |
| `readCpuProfile(text)`, `profileCosts(profile, options)`, `profileCostLines(costs, top)` | From `/cpu-profile`: the cost of each function in a CPU profile, with the time that a native frame hides. |
| `superviseCases(options)` | From `/supervise`: each case in a child process, held to a time budget, with a hard stop and a resume. |
| `caseProgress(file)` | From `/supervise`: the writer of the progress file of a child. |
| `startSupervisedProcess(argv, options)` | From `/supervise`: a child process that `superviseCases` can stop with its tree. |

## A claim with a limit

`timeVerdict` compares the ratio with 1. A claim with a limit needs `limitVerdict`. An example is "the new code takes at most 2 times the time of the old code":

```ts
const v = limitVerdict(records, aaRecords, { limit: 2 });

v.outcome;                                        // "within", "beyond" or "cannot decide"
v.cases;                                          // the interval, the bound and the outcome of each case
```

- The A/A band widens the interval of each case. The bound is the high end of the interval times the high end of the band.
- A case is `within` when its bound is at most the limit. It is `beyond` when its low end times the low end of the band is above the limit.
- The verdict is `beyond` when a case is `beyond`, and `within` when each case is `within`.
- The option `share` permits some cases out of the limit. With `share: 0.95` and 20 cases, 1 case can be other than `within`. The verdict is `within` when that number of cases or fewer are other than `within`. It is `beyond` when more cases are `beyond`. The field `allowed` gives the number.

The band of the A/A arm needs 5 A/A cases or more. A bench with fewer cases gives `aaFrom: "rounds"`:

```ts
const v = limitVerdict(records, aaRecords, { limit: 1.1, aaFrom: "rounds" });
```

- The A/A rounds of each case give the noise of that case. The noise is the larger distance from 0 of an end of the interval of the A/A median, on a log scale.
- A case with no A/A rounds cannot decide. The verdict has no `band`, and the field `noise` of each case gives its noise.

A wide A/A arm widens each bound, but a case far below the limit can still pass on a noisy run. The option `noiseCap` stops this:

```ts
const v = limitVerdict(records, aaRecords, { limit: 1.1, aaFrom: "rounds", noiseCap: 0.05 });
v.cases.map((c) => c.noiseCheck);                 // the spread, the A/A median and the flags of each case
```

- With `aaFrom: "rounds"`, the spread of a case is the `spreadLevel` quantile of `abs(log(b / a))` over its A/A rounds, as `aaStats` gives it.
- With the A/A noise of the cases, each case has the spread of the A/A arm, as `aaSpread` gives it.
- A spread above the cap makes the case `cannot decide`. An A/A median ratio out of `[exp(-noiseCap), exp(noiseCap)]` does too.
- Take the cap from the A/A spreads of earlier quiet runs, for example with `aaLimits`.

The verdict has no correction for many cases. Each case has its own interval at the level `caseLevel`. Thus with many cases, a verdict `beyond` can come from noise only. Set `caseLevel` higher when a bench has many cases. A correction of Holm is an option for a later version.

## A claim on a slope

A claim, for example "the walk takes time linear in the size", needs a ladder of sizes. One ratio of two sizes cannot tell a constant factor from a power. `slopeVerdict` reads rounds of 3 rungs or more:

```ts
const rounds = [{ run: "job-0", rungs: [{ size: 1000, value: 2.1 }, { size: 2000, value: 4.3 }, { size: 4000, value: 8.4 }], aa: 1.01 }];
const v = slopeVerdict(rounds, { limit: 1.2, holds: 1, band: 0.05 });
```

- `roundSlope` fits the slope of `log value` against `log size` in each round. A linear cost gives 1, and a square cost gives 2.
- `aa` is the ratio of a second copy of one rung to the first copy, in the same passes. A run counts only when its A/A band contains 1.
- The interval of the slopes reads the rounds of the counted runs. The default `"spread"` is the 5th to the 95th percentile. `interval: "median"` gives the interval of the median slope.
- Use `interval: "median"` in a gate that blocks a merge. More rounds make this interval narrower. They do not make `"spread"` narrower than the noise of one round. Thus with a limit near the true slope, `"spread"` reads `cannot decide` with each count of rounds.
- The outcome is `within` when the high end is at most `limit`. With `holds`, the interval must also meet the band `holds` plus or minus `band`.
- The outcome is `beyond` when the low end is above `limit`, or when the interval is outside that band. `gateOf` reads the outcome.
- The claim "at most linear" gives only `limit`. Then a slope well under 1, from a large fixed part of a call, also passes.
- `growthVerdict` reads the growth of each step of size in each job, with no A/A check. Use it when one step can grow faster than the others. `slopeVerdict` fits one power over all rungs.

## A claim with a limit on a tail

`limitVerdict` needs an interval of the median, and a few rounds give a wide interval. `tailLimitVerdict` reads each value as it is. An example is a gate with 7 rounds and one limit for each module:

```ts
const v = tailLimitVerdict(records, aaRecords, {
  limit: (name) => limits[name],
  aaCap: 1.3,
});
v.outcome;                                        // "within", "beyond" or "cannot decide"
v.aaTail;                                         // the largest tail of the A/A arm
```

The rule of the verdict:

- The tail of a case is the value at `rank` of its ratios, from the largest. The default rank is 2, so one slow process cannot move it.
- A case is `beyond` when its median is over `limit.median`.
- A case is also `beyond` when its tail is over `limit.tail` and over the largest tail of the A/A arm of the run.
- Each case is `cannot decide` when the largest tail of the A/A arm is over `aaCap`. A loud run has no power, and this is not a pass. The caller takes another read.
- The option `aaCap` has no default, because a run with no cap passes each row when it is loud.
- The option `expected` names the cases that the run must have. A case of that list with no record reads `cannot decide`. Without this option, a run that loses a case reads the other cases only.
- `gateOf(v.cases)` gives the gate of the verdict: `pass`, `block` or `no read`.

With the default rank, a real cost in 1 round cannot fail the tail limit. This is by design: of 7 rounds, 1 round passes the tail, because 1 round cannot be told from noise. A cost in 2 rounds or more can fail it.

The verdict has no interval, so a limit needs a margin from the spread of earlier runs. `tailFalseFails` applies the rule to each case of an A/A arm. Each case reads the tail of the other cases. Print the count of `fails` on the gate, to state what the rule costs on noise.

A limit under 1 states a gain, and an A/A pair shows no gain. So the A/A arm has no read of that case, and the case goes in `gains` with that reason. The false fails of a gain limit come from repeat reads of an unchanged tree against its fixed base.

## A verdict over k processes

Each fresh process of Node.js is one sample, because each user gets one process. A gate script can time each case in a process. It gives one ratio and the A/A band of the process. `processVerdict` decides each case over its first k valid processes:

```ts
const limits = cpuEntry({ "7763": { limit: 1.1, slow: 1.2, maxSlow: 2 }, other: { limit: 1.2, slow: 1.3, maxSlow: 2 } }, cpu);
const v = processVerdict(reads, { k: 7, limits: limits.value });
v.outcome;                                        // "pass", "block" or "no read"
v.more;                                           // the processes to start before the next read
v.cases.map(processCaseLine);                     // one line for each case
```

The rule of the verdict:

- A read is `{ process, case, ratio, aa, fault }`. A process counts for a case only when its A/A band contains 1.
- With `noiseCap` in the limits, a process counts only when `readNoise` of its band is at most the cap. Else it is noisy. A read with no band is then noisy too.
- A noisy run cannot decide. A case with too many noisy processes is `cannot decide`, and the gate gives `no read`. Take the cap from the A/A noise of earlier quiet runs.
- Check (a): the median of the first k valid ratios is at most `limit`.
- Check (b): the count of these ratios above `slow` is at most `maxSlow`. Without `maxSlow`, the count is a record only.
- A case with a fault is `beyond`. A case with no read from a process of the option `processes` is `cannot decide`.
- With fewer than k valid processes, a case is `cannot decide`. Then `more` gives the count that it needs.
- A case that fails a check for each value of the other processes is `beyond` at once.

Check (b) is the tail rule of `tailLimitVerdict` with the rank `maxSlow + 1`. With `slow` equal to `limit` and `maxSlow` 0, check (b) is "the worst ratio is at most the limit". Thus a read can also be the median ratio of one job, and the verdict reads k jobs. Take each limit from earlier runs with `runLimit`.

### The noise cap from earlier jobs

`processNoiseCap` gives the cap of one case from the reads of 5 or more earlier jobs. The noise of a case changes with the CPU model. So give it the reads of one case on one model:

```ts
const c = processNoiseCap(jobs, { k: 11 });       // jobs: [{ job: "134957202670", reads: [...] }, ...]
if (c.source === "jobs") {
  c.cap;                                          // the noiseCap of the limits
  c.quantile;                                     // the 0.95 quantile of the read noise, with its interval
  c.decideRate;                                   // the chance that a quiet run decides at the cap
}
```

- A job whose median read noise has a robust z-score above 3.5 is not quiet. The result names it in `dropped`.
- The cap is the 0.95 quantile of the read noise of the quiet jobs, rounded up. So a quiet read passes the cap 95% of the time.
- The decide rate is the chance of at least k valid reads in 2k processes, for each quiet job. A gate test can refuse a cap with a decide rate under 0.95.
- The reads of one job share one runner. So the bootstrap interval draws whole jobs.
- With fewer than 5 quiet jobs, the result has no cap: its `source` is `too few`.

### The limits from earlier jobs

`processLimits` gives the limits of one case from the reads of 5 or more earlier jobs. Keep the limits of a gate as data, and let a test give them again from the jobs:

```ts
const fit = processLimits(jobs, { k: 11, digits: 2 }); // jobs: the reads of one case on one CPU model
if (fit.source === "jobs") {
  fit.limits;                                          // { limit, slow, maxSlow }: the limits of processVerdict
  fit.median;                                          // runLimit of the job medians: the worst, the spread, the values
  fit.slow;                                            // the slow reads, their Wilson interval and the chance at maxSlow
}
```

- The median of a job is the median of its first k valid reads, as `processVerdict` takes them. With `noiseCap`, a noisy read is not valid.
- The limit is `runLimit` of the job medians: the worst median plus their spread, rounded up. The slow line is the limit.
- The slow rate is the upper end of the Wilson interval of the share of the used reads above the limit.
- `maxSlow` is the smallest count with P(Binomial(k, slow rate) > count) under `risk`. The default `risk` is 0.01.
- With fewer than 5 jobs, the result has no limits: its `source` is `too few`.

### An entry for each CPU model

The ratio of a case changes with the CPU model, so a gate has one entry for each model. `processEntries` gives them from the jobs of all the models:

```ts
const e = processEntries(jobs, { k: 11, digits: 2, group: (job) => cpuOfJob.get(job.job) });
e.groups;                                              // the limits of each model with 3 jobs or more
e.few;                                                 // the models with fewer jobs: they use e.other
e.other;                                               // the mixed entry, for each other model
```

- A model with `minimum` jobs or more (default 5) has the limits of its own jobs.
- A model with `own` jobs or more (default 3) has the worst of its own medians plus the largest range within one model. Its own range is too narrow.
- The mixed entry has the worst median of all jobs plus a spread. The option `mixed` gives the rule of that spread.

`heldOutCheck` compares the rules on jobs that they did not see. It holds out each model in turn. Each held-out job is a good run, so each fail is a false fail:

```ts
const check = heldOutCheck(jobs, cpuOf, (rest) => limitsOf(processLimits(rest, { k: 11, group: cpuOf, mixed: "within" })), { k: 11 });
check.falseFails;                                      // choose the rule with the fewest false fails first
check.caught;                                          // then the rule that catches the smallest change
```

The table has the read of 7 cases of a real gate: 20 jobs on 5 CPU models. The change caught is the median over the cases and the models.

| Entry | Held out | False fails | Change caught |
| --- | --- | --- | --- |
| mixed, `range` | each model | 2 of 140 | 13.2% |
| mixed, `within` | each model | 13 of 140 | 8.6% |
| mixed, `between` | each model | 4 of 140 | 11.7% |
| mixed, `between-and-within` | each model | 1 of 140 | 15.4% |
| own entry from 2 jobs | each job | 1 of 133 | 3.4% |

No mixed rule passes each held-out job. The one false fail of the default is a model with one job. An own entry catches much smaller changes. For one case on a model with 3 jobs, the smallest change caught went from 42% to 3.5%. So get 3 jobs of a model before you make its mixed entry tighter.

### A case with two modes

In some cases, the engine takes one of two paths in each process. The quiet reads then show two groups. The median goes from one group to the other by chance, so one limit on the median must hold the distance of the groups. The option `modes` searches the earlier jobs for two groups:

```ts
const fit = processLimits(jobs, { k: 11, digits: 2, modes: true });
if (fit.source === "jobs") {
  fit.modes.reason;                                    // why the reads show two modes, or why not
  fit.limits.modes;                                    // { cut, lower, maxUpper }, only with two modes
}
```

- The search is `twoModesTest` of rigor-statistics over the logs of the ratios, with one group for each job. A wide or skew law is not two modes.
- With two modes, each mode has its own limit: `runLimit` of the job medians in the mode. The field `limit` is the limit of the upper mode.
- `processVerdict` then reads the median of each mode against its own limit. The field `modes` of a case has the count, the share and the median of each mode.
- The count of reads in the upper mode is at most `maxUpper`. A change that moves reads from the lower mode to the upper mode fails this check.
- A mode with no read does not decide.
- Without two modes, the limits are the limits of one mode.

The search ran over 7 cases of a real gate on 4 CPU models. It found two modes in 1 of these 28 groups, with medians near 1.72 and 1.82. With one limit, a change of 7.5% failed in each of the 5 jobs. With two limits, a change of 5.5% was enough. The unchanged jobs all passed.

15 later jobs of that group did not give the limits. All 15 passed with the two limits. With a change of 5%, 14 of them failed, and only 5 failed with one limit.

A second mode can also come from a few jobs. In another group of the same gate, the search found two modes in 8 jobs. Without one of 3 of these jobs, it found one mode. The limits from 7 of the jobs failed the job that was left out in 1 of 8 tries. So use the modes of a case only when a second set of jobs shows them and passes the limits.

#### The noise cap of a case with two modes

The noise cap needs no bound from the two modes. The records of the same gate decided this. They are the file `limit-jobs.json` and the nightly `bench-report` artifacts of metrograph-labs/vex, from 2026-11-18 to 2026-12-28:

- **A wide cap is not a sign of two modes.** One case had a noise cap of 0.65. Its reads were one wide law in 5 jobs and in 14 jobs: the held-out gain was at most 0.5, and two modes need 3.0.
- **A smaller cap did not make its limit better.** With the caps 0.45, 0.5, 0.55 and 0.65, the largest median of a job was 1.58, 1.64, 1.58 and 1.59. With no cap, it was 1.60. With the cap 0.4, it was 1.73, because fewer reads were valid.
- **A smaller cap took away the decision.** The chance that a run decides was 1.00 at the cap 0.65, 0.93 at 0.5 and 0.86 at 0.4. A cap needs 0.95.
- **With two real modes, noisy reads did not change a verdict.** The first group above has no cap. In 19 of its jobs, 14 of the 104 noisy reads were near the cut. Of the 105 quiet reads, 4 were near it. But no unchanged job failed.

`processNoiseCap` thus stays the one source of the cap, for a case with one mode and for a case with two.

## A read of each CPU model

Runners of one label have different CPU models. A check of the pool passes when most reads come from the other models, so it can hide a model that reads apart. `modelTest` reads each model against the rest of its case. It uses a two-sample permutation test of the median, with one Holm family over all the rows. A case with exactly 2 models in the family is one test. Its 2 rows are one split seen from each side. The family counts it once, and both rows print with the same `p`.

- `differs`: the adjusted p is under `alpha`, and the shift is at `resolution` or more, when the caller gives one.
- `no read`: the test finds no difference. Few reads have little power, so this does not say that the model is the same. The row gives `floor`, the smallest p of that count, and `level`, the first level of Holm in the family. When `floor` is over `level`, the words of `modelRowText` say that this size cannot reach the level, with no flip. A row of that size reads `differs` only if other rows read `differs` before it, because each of those rows raises the level. When the level is in reach, `visible` gives the smallest shift that this test can see at that count and family. The option `searchVisible` set to false stops only that search.
- `too-few`: the model has under `minReads` reads, or the case has no other model. The row keeps its facts, and it stays out of the family.
- `not asked`: the option `asked` leaves the row out of the question. State the question before the reads, because a family that is chosen after a read has no valid p.

A read of `differs` tells where to look. It does not name a cause, because the reads of one model can share a runner image and a date.

`limitOnModel` gives the limit of a gain that reads on some models only. A model with no earlier reads gets the ceiling, and its read carries the words of `CEILING_ONLY`. A pass at the ceiling stops a loss, and it does not hold the gain.

`cpuEntry` gives the entry of a table for a CPU name, for example the limits of each model. The key is a part of the name, and the case of the letters does not count. A name with no key gets the entry `other`.

`armModels` reads the models of the two arms of a set of pairs. When the arms come from different computers, a ratio compares the computers. A record with no model reads as `unknown`, and `unknown` is not one known model.

### Two speeds of one CPU model name

One model name can hide two speeds: two microcodes, or two kinds of virtual machine. Then a control that is the median of the model is wrong for both. `speedsOfModels` reads this from figures of a fixed work:

```ts
import { cpuFactsOfLog, cpuModelLine, modelSpeedsText, speedsOfModels } from "@mark1russell7/rigor-bench";

// In the job, on Linux: print the CPU line first.
console.log(cpuModelLine(readFileSync("/proc/cpuinfo", "utf8"), cpus()));

// Later, with the logs of the jobs:
const rows = jobs.flatMap((job) => {
  const cpu = cpuFactsOfLog(job.log);
  return cpu === null ? [] : [{ ...cpu, value: job.controlMs }];
});
for (const read of speedsOfModels(rows)) console.log(modelSpeedsText(read));
```

- The rule sorts the figures and cuts them at the widest ratio. The two bands are two speeds when three conditions are true.
- Each band has 3 rows or more, the medians are a factor of 1.15 apart, and the gap is wider than each band.
- A model with fewer than 6 rows gives `no read`. Its `referenceHolds` is `null`.
- `factsDiffer` names each fact that has no value in both bands, for example `microcode`. A reference then needs that fact in its key.

## A frozen limit on each CPU model

A measure, for example a p99 time, has no base arm in a PR job. So its gate compares the read with a limit from earlier reads on the same CPU model.

- `candidateLimits` gives the mean of the reads of each model plus `noiseFloor` of `@mark1russell7/rigor-statistics`. The default rule `MODEL_LIMIT_RULE` is 3 standard deviations from 5 reads or more.
- A model with too few reads, with equal reads or with no known model gets no limit.
- `freezeLimits` writes the limits as data, with their values, the commit and the date. `checkModelLimits` computes each limit again, so the next reader can verify it.
- `modelLimitRead` gives `no read` for a model with no frozen limit. A `no read` is not a pass.

A limit does not move by itself. When new reads go straight into the limit, a slow regression raises its own limit. So a nightly run gives only a candidate, and a change of the file goes through a pull request. `limitChanges` accepts a tighter limit, a new model and a removed model. It refuses a looser limit that has no new `reason`, for example a change of the runner image. It also refuses a change of the rule or of the measure with no new `ruleReason`.

## The limits of a gate from earlier runs

The rule of the gate limits: a limit is the worst value of 5 or more CI runs plus their spread (max - min), with no factor. `runLimit` gives it:

```ts
import { aaLimitOf, aaLimits, aaStats, runLimit, timeVerdict } from "@mark1russell7/rigor-bench";

runLimit([1.31, 1.38, 1.37, 1.38, 1.31]).limit; // 1.45: the worst value 1.38 plus the spread 0.07

const limits = aaLimits(
  jobs.map((job) => ({ job: job.job, cases: aaStats(job.aa) })),
  { family: familyOf, marginFloor: Math.log(1.015) },
);
const { margin, noiseCap } = aaLimitOf(limits, familyOf(name));
const verdict = timeVerdict(candidate, aa, { margin, noiseCap });
```

- A target that a person feels takes `target`. The limit is then not worse than the target, for example 200 ms for an event.
- The limit goes away from the values at its last digit, so each run of the limit stays inside it. A measure where higher is better takes `better: "higher"`.
- `aaStats` gives the A/A statistics of each case in one job: the median of `log(b / a)` over the rounds, and the 0.9 quantile of `abs(log(b / a))`.
- For each family, each job gives its worst `abs(median)` and its worst spread over the cases of the family. The margin and the noise cap are `runLimit` over the jobs.
- A job whose worst spread is far above the other jobs goes out. The test is the robust z-score of `rigor-statistics` above 3.5, on the high side. The result names each job that went out.
- A family with fewer than 5 jobs uses the fallback limits of all cases. Fewer than 5 jobs for the fallback limits is an error.
- Keep the A/A statistics of the jobs next to the limits. A later run then gives the limits again and compares them.

### Rows with a known loss

A gate that can fail has runs with a loss on purpose. Such a row must not be in the values of a limit. So a probe writes a `format` and a `kind` in each row, and `measuredRows` divides the rows:

```ts
import { measuredRows, ratioRead, runLimit } from "@mark1russell7/rigor-bench";

const rows = measuredRows(records, { format: 1, words: { gate: "gate", leak: "catch" } });
runLimit(rows.gate.map((row) => row.ms)).limit; // a catch row and a refused row do not move it
rows.problems; // one line for each distinct problem, for example an unknown kind

ratioRead([1.5, 1.4, 1.6], [1, 0.9, 1.1, 1.05, 1]).reading; // "effect": the median is above each A/A ratio
```

A row from before the `kind` field needs the function `old` of the rule. The `tally` tells how many kinds came from it.

### A limit from a stated false-fail rate

The limit of `runLimit` grows with the count of runs: the worst value and the spread both grow. So 26 runs can give a limit that holds less than 6 runs. `falseFailLimit` gives a limit that converges. State the false-fail rate first, then read the limit:

```ts
import { falseFailLimit, falseFailLimits } from "@mark1russell7/rigor-bench";

const fit = falseFailLimit(jobMedians, { rate: 0.05, level: 0.95 });
fit.status; // "holds", or "too-few" with fewer than fit.needed reads
fit.limit;  // the read of rank fit.rank, rounded away from the reads
fit.bound;  // the upper bound of the false-fail rate of the limit, at the level

const rows = falseFailLimits(reads, { rate: 0.05, better: "higher" });
rows[0].split; // true when the pool limit fails on one CPU model
```

- The limit is the read of rank `k`: the smallest rank with a bound on the false-fail rate at the stated rate or less.
- The share of the population past x_(k) has the law Beta(n - k + 1, k). So the bound needs no shape of the distribution.
- The reads must be exchangeable. Rows of one job share the noise of that job, so give one read for each job.
- With fewer reads than `falseFailReads(rate, level)`, the status is `too-few`, and `bound` gives the real rate of the worst read. 5 reads give 0.45 at the level 0.95.
- `falseFailLimits` reads each CPU model against the pool limit with an exact one-sided binomial test, and Holm over the models of a case. A model that reads `over` sets `split`. Then the gate needs a limit for each model: `own` has it.

## The noise of two places

A speed gate can go from the shared runners of a CI service to one quiet computer. The move helps only when the A/A noise is less there. `placeNoise` gives that answer from the A/A statistics of the jobs of each place:

```ts
import { aaStats, placeNoise } from "@mark1russell7/rigor-bench";

const stats = (jobs) => jobs.map((job) => ({ job: job.job, cases: aaStats(job.aa) }));
const read = placeNoise(stats(quietJobs), stats(sharedJobs));

read.outcome; // "narrower", "wider" or "no read"
read.ratio;   // the median noise of the quiet place over the noise of the shared place, with its interval
```

- The unit is the job. The rounds of one job share one computer and one load, so more rounds do not replace more jobs.
- The noise of a job is the median of the spreads of its cases. Only the cases that each job of the two places has count.
- The outcome is `narrower` when the full interval of the ratio is below 1, and `wider` when it is above 1. Each other result is `no read`, with its reason.
- Each place needs 5 jobs or more. Start the jobs of the two places on the same commits and at different hours. The load of a shared runner changes over the day.
- The test of the function has 200 pairs of equal places with 8 jobs each. The share of false answers stays below 0.096: the level 0.05 plus 3 standard errors.

## A gate that can fail

A check that blocks a merge needs a result that can fail. `gateOf` reads the case outcomes of a verdict, and `notSlowerVerdict` gives the claim of a speed gate. Only the jobs that ran a case count for it, so a job can run a part of the cases.

```ts
const gate = notSlowerVerdict(jobs, { margin: Math.log(1.015) });

gate.outcome;                                     // "pass", "block" or "no read"
gate.cases;                                       // "not slower", "slower" or "no read" for each case, with the facts of each job
gate.more;                                        // the next look of each case with no outcome
```

- The claim is "not slower by more than the margin". A one-sided bound answers it, thus a case can read `not slower` when its interval holds 1. The word `same` of `timeVerdict` asks for more.
- The outcome of each case uses the words of `LimitOutcome`: `within` is `not slower`, `beyond` is `slower`, and `cannot decide` is `no read`. Thus `gateOf` also reads `limitVerdict` and `budgetVerdict`.
- A case needs its bound in each of `jobs` jobs, by default 2. More rounds do not remove a difference between jobs.
- The claim "the bound holds in at least `r` of `J` jobs" is a partial conjunction. Its p is `(J - r + 1)` times the `r`-th smallest p of the jobs (Benjamini and Heller, 2008). With 2 jobs of 2, this p is the larger p.
- The sign test compares the median difference with the margin in each job. It uses no random numbers.
- A pair holds two records with the same first arm. A runner can give the two arms opposite orders in one round, and a difference of two orders holds the effect of the order.
- The `level` is for the family. `holm` corrects each look over all cases. Each look has an equal share of the level.
- The first look with an outcome decides a case. `GATE_LOOKS` is 12, 24 and 48 rounds.
- Take 16 cases and the default looks. The first test of a family at 12 rounds needs 12 of 12 pairs below the margin in both jobs. Thus a noisy case needs more rounds, or it stays `no read`.
- `no read` is not a pass. A caller adds the rounds of `more`, then more jobs. A job that it adds after the last look is one more look, and the level does not count it.

The level needs independent rounds. Rounds with a shared cause, for example a slow computer for one job, do not have it.

## A hold that a record accepts

A gate that blocks a merge holds it. The summary check fails under the hold, unless the pull request has a record that accepts the cost of each slower case.

```ts
const hold = holdGate(gate, heads, readHoldAcceptances("bench/accepted"));

hold.outcome;                                     // "pass", "held", "accepted" or "no read"
hold.lines;                                       // one line for each slower case, and one for each fault of the records
holdVerdictWord(hold.outcome);                    // "pass", "block" or "no-read" for the verdict file
```

- A record is `{ "case", "head", "cost", "reason", "owner" }`, in a JSON list. Each field is a text that is not empty.
- The field `head` has 12 to 64 characters of the hash of the head arm, in lower case. `heads` gives the hash of the head arm of each run.
- A record matches only when each run has the same head arm, and its hash starts with the hash of the record. Thus a record accepts nothing after the code changes, and runs of two heads accept nothing.
- Each slower case needs its own record. A record for another case or another head does not count.
- A file with one record that is not valid gives `no read`, also when the gate passes. `no read` is not a pass.
- The first form of this gate is K239 of coeval.

## The rounds of the first run

A run with too few rounds on a noisy computer cannot decide, and its minutes have no use. `startChoice` gives the rounds of the first run from the earlier runs of the gates:

```ts
const model = noiseModel(runs);                   // runs: { gate, cpu, rounds, spread }, the spread from aaSpread
const choice = startChoice(model, { gate: "sections", cpu: env.cpu, cap: Math.log(1.06), rounds: [10, 20, 40] });

choice.rounds;                                    // 40
choice.reason;                                    // "At 40 rounds, the A/A spread is below 5.4 % at the chance 80 %, ..."
noiseModelCheck(runs).covers;                     // a gate of the model: false when the intervals do not hold their level
```

- One CPU model can be noisy for one gate and quiet for another. So the model has an effect of the CPU model that the gates share, an effect of the gate, and an effect of each pair.
- A pair with few runs reads the runs of its gate and of its CPU model too. A new gate or a new CPU model starts from the mean of all runs, with a wider interval.
- The choice reads the upper bound of the spread at the chance `quiet`, and not its middle. Thus a pair with few runs starts with more rounds.
- The model takes a spread that falls with the root of the rounds. `roundsPower` changes this law.
- `enough` is `false` when no count gives a quiet run. Then the gate needs more rounds, or another computer.

## Show a gate read on the check

A block or a no-read that shows only in a table of the summary is easy to miss. A no-read is not a pass. `gateLine` gives one line for the check of the run, and `writeGateLine` writes it.

```ts
const line = gateLine(cases, { title: "evaluator bench", enforced: false, models: armModels(pairs) });
writeGateLine(line);   // a ::warning annotation (::error when enforced), and a line of the file of GITHUB_STEP_SUMMARY
```

- The input is a list of `{ case, outcome }`. The cases of `limitVerdict` and `budgetVerdict` have this form. Give one entry for each `timeVerdict`.
- The outcomes `cannot decide` and `no read` are no-reads, and `isNoRead` tells them. The outcomes `beyond` and `slower` are blocks, and `isBlock` tells them.
- When each case passed, the line is undefined and `writeGateLine` writes nothing.
- An empty list gives a line, because `gateOf` gives `no read` for it.
- One line names the blocks and the no-reads, each with its count and the names of its cases.
  - The line names at most `GATE_LINE_NAMES` (10) cases of each kind, then "and 15 more". The counts are exact.
  - `blocks.cases` and `noReads.cases` keep each case. Only the text names fewer cases.
  - The text has at most `GATE_LINE_LIMIT` (4096) characters. A case name of more than 120 characters ends with an ellipsis in the text.
  - The Checks API of GitHub limits the message of an annotation to 64 KB and its title to 255 characters. The documents of the workflow commands give no limit. Thus 4096 is a conservative limit.
- The outcome of the line is `block` when a case blocks, else `no read`, as in `gateOf`.
- The level is `error` when `enforced` is `true`. The default is `warning`, for a read that only reports. The title of a read that only reports says so.
- With `reason`, the line tells the reason after the counts, for example "a decision needs 3 jobs, not 2".
- With `models`, the line names the CPU models. Give one of two forms, not both.
  - An `ArmModels` of `armModels` names the models of the two arms. The line tells a mixed pair, because a ratio can then compare two computers.
  - A list of `{ model, jobs }` names each model and its count of jobs, for a time budget with its ratios inside one job. The line makes no claim about the ratios. The line is `mixed` when the jobs are on more than one model.
  - `jobModels(envs)` gives this list from the computer of each job: the count of the jobs on each CPU model, sorted by model.
  - `jobModels(envs, { cores: true })` also keeps the count of the cores. Each model and count of cores has an entry, and the line names the cores: "AMD EPYC 7763 with 4 cores (2 jobs)".
  - Without the option `cores`, the entries and the text do not change.
  - An empty list gives the sentence "The jobs have no CPU model".
- Write the line also when the run is report only, so its check shows the read.
- `writeGateLine` writes the annotation to the standard output. With `stream: "stderr"`, it writes to the standard error. GitHub Actions reads the annotation from the two streams.

### A gate line from a shell step

The bin `rigor-gate-line` writes a gate line from a JSON document. A shell step uses it when the reads are in a file.

```sh
rigor-gate-line --from gate.json                  # the annotation on stdout, and a line of GITHUB_STEP_SUMMARY
rigor-gate-line --stream stderr < gate.json        # the document from stdin, the annotation on stderr
rigor-gate-line --from gate.json --summary own.md  # a summary file that is not GITHUB_STEP_SUMMARY
rigor-gate-line --from gate.json --reads reads.ndjson  # the reads from a file with one JSON object on each line
```

```json
{
  "reads": [{ "case": "read-1", "outcome": "beyond" }, { "case": "read-10", "outcome": "cannot decide" }],
  "options": { "title": "store gate", "enforced": false, "reason": "too few rounds" },
  "jobs": [{ "cpu": "AMD EPYC 7763", "cores": 4 }],
  "cores": true
}
```

- `reads` and `options` are the two arguments of `gateLine`. `options.models` takes the two forms of `models`.
- With `--reads <file>`, each line of the file is one read, and the document has no `reads`. The command reads this file line by line, so its size has no limit.
- An error in this file names its line. An empty file is a no read.
- `jobs` gives the models with `jobModels` when `options` has no `models`. With `"cores": true`, the line names the cores.
- The exit code is 0 for a line and for no line. The line informs, and the step decides its own exit.
- An enforced read adds its verdict to the verdict file of the job: `--verdict <file>`, or the variable `GATE_VERDICT_FILE`. A read that only reports adds no verdict.
- A bad argument or a bad document gives the exit code 2, with the reason on stderr.
- With `--record-dir <dir>` or the variable `GATE_RECORD_DIR`, each read writes its gate record. A read with no line also writes it.
- `await gateLineCli(argv, io)` is the same command as a function, for a test or a script of its own.

### The verdict file of a gate job

The reusable gate workflow of `mark1russell7/template` gives a gate job a second try on a fresh runner after a no read. It reads one verdict line for each gate from the file `GATE_VERDICT_FILE`.

```ts
const gate = gateOf(cases);
writeGateLine(gateLine(cases, { title: "compiler gate", enforced: true }));
writeGateVerdict(gate.outcome); // "pass", "block" or "no-read" as one line of GATE_VERDICT_FILE
```

- The word of `no read` is `no-read`. The other words are the outcomes of `gateOf`.
- Each gate of the job adds its own line. The workflow reads all the lines: a block decides first, then a no read.
- Without the variable, `writeGateVerdict` writes nothing and gives undefined. A local run then has no file.
- Write the verdict of each gate that decides the check. A read that only reports writes no verdict.

### The chart data of a paired bench

A page draws a bench from one JSON document (`paired-chart/1`), and it does no statistics. The function calls `timeVerdict` with the same options. So the chart shows the outcome of the gate.

```ts
const chart = pairedChart(candidate, aa, { noiseCap: 0.05, limit: 1.1 });
writeFileSync("chart.json", JSON.stringify(chart));
```

- Each row of `candidate` and `aa` is one case: its ratio, its interval, the median time of each arm and one point for each round.
- The field `coverage` of a row tells how sure its interval is. With 5 rounds or fewer, it is below 0.95.
- The field `same` is the zone where the rule gives `same`. The field `band` is the A/A band.
- Draw the ratios on a log scale over `domain`. The range holds each value, and 1 is at its centre.
- An absent fact has no field. For example, a run with too few A/A cases has no `band`.

### The record of a gate run

A gate line and a verdict stay in the log of one job. A gate record (`gate-run/1`) keeps the result of each case as data. Thus a reader outside the job can get the newest run of each gate, with its margin to the limit.

```ts
const v = budgetVerdict(rounds, aaRounds, { limit: 450, maxDifference: 200 });
const record = gateRecord({ gate: "page-blocking", enforced: true, at: new Date(), ...gateRunPlace(process.env), env: benchEnv({ speed: true }), cases: budgetRecordCases(v, "ms") });
writeGateRecord(record); // <GATE_RECORD_DIR>/page-blocking.json
gateRecordMargin(record); // the smallest (limit - high) / limit of the cases
```

- The id `gate` does not change between runs. The file name is the id, with each other character as `-`.
- The claim of each case is "the measure is at most the limit". The high end of the interval decides the margin. Without it, the value decides.
- The outcome is the outcome of the words of the cases: a block decides first, then a no read. A record with no cases is a no read.
- The field `env` keeps the computer of the run and its speed probe. Compare the values of two runs only when the two probes agree. One CPU name can hide two speeds.
- A row can name its `kind`: `gate` (the default) or `catch`. A catch row holds a known injected loss, and shows that the gate sees it. It is not a move of the change, so `gateRows` and the margin leave it out.
- A catch row that blocks does not change the outcome. A catch row that does not block makes the run a no read. So does a run with only catch rows.
- `readGateRecord` refuses a field that the schema does not know, and an outcome that is not the outcome of the cases.
- Upload the folder as an artifact with a name that starts with `gate-run` (`GATE_RECORD_ARTIFACT`). A reader lists these artifacts of each repository.

```yaml
- uses: actions/upload-artifact@v4
  if: always()
  with:
    name: gate-run-${{ github.job }}
    path: ${{ env.GATE_RECORD_DIR }}
    if-no-files-found: ignore
```

### The options and the report of a bench program

A bench program tells its options as data. `benchOptions` reads the words of the command, and gives each value with its type. An option takes the form `--name value` or the form `--name=value`.

```ts
const read = benchOptions(process.argv.slice(2), {
  command: "node dist/bench.js",
  options: {
    out: { type: "text", required: true, placeholder: "file", text: "The file of the report." },
    rounds: { type: "integer", default: 31, min: 2, text: "The rounds of each pair." },
    cases: { type: "texts", choices: ["small", "large"], text: "The cases of the run." },
  },
});
if (read.tag === "err") {
  process.stderr.write(`${read.error.message}\n`); // each fault and the usage text
  process.exit(2);
}
const { out, rounds, cases } = read.value.values; // string, number, ("small" | "large")[] | undefined
```

- An unknown name, a name given two times, a missing value and a value of a wrong type are faults. No fault gives a default without a word.
- An error has all the faults of the command, not only the first one.
- An empty value is a fault. With `emptyIsDefault`, it is the same as no option. Use it for an input of a workflow that can stay empty.
- The field `words` permits words with no name, for example the files of a comparison. Without it, such a word is a fault.
- Do not use this reader for a command-line tool that measures nothing. It has no subcommands and no short names.

`reportReads` checks the rows of a report and gives the reads of its gate line. A row has a `name`, the fields of its time verdict and its `families`.

```ts
const reads = reportReads(report.pairs.map((p) => ({ ...p, name: p.pair })), { path: "pairs" });
gateLine(reads, { title: "evaluator bench", enforced: false }); // cannot decide stays a no-read, each other outcome is "within"
```

- The report has no speed claim. Thus `slower` is not a block. For a claim, use `limitVerdict` or `checkBaselines`.
- A row with no ratio in its place gives a fault, for example `pairs[2].families[0].medianRatio is not a finite number above 0: null`.
- A decided row with no `medianRatio` and no `interval` is a fault. Only `cannot decide` can have neither of them.
- A report with no rows and two reads with one name are faults too.

## A claim with a budget

`limitVerdict` judges a ratio of two arms. A budget is an absolute limit on one build. An example is "the median blocking time of this page is at most 450 ms". A budget needs `budgetVerdict`:

```ts
const v = budgetVerdict(rounds, aaRounds, { limit: 450, maxDifference: 200 });

v.outcome;                                        // "within", "beyond" or "cannot decide"
v.cases;                                          // the medians, the interval, the outcome and the reason of each case
```

- Each round has the fields `case`, `round` and `value`. A value of 0 is valid, so a case with no blocking time has a verdict.
- The arm `aa` is a second arm of the same build. When the two medians differ by more than `maxDifference`, the run is too noisy, and the case is `cannot decide`.
- This check uses a difference, not a ratio. Two medians of 249 and 102 are a healthy run with a ratio of 2.4.
- The level 0.95 needs 6 rounds or more in each arm. With fewer rounds, the case is `cannot decide`.
- A case is `within` when the high end of the interval of its median is at most the limit. A case is `beyond` when the low end is above the limit.

### Add rounds up to a budget

Six rounds give an interval from the lowest to the highest value. One slow load makes the case `cannot decide`, and a rerun hides this. `budgetLooksVerdict` adds rounds to the cases with no outcome:

```ts
let v = budgetLooksVerdict(rounds, aaRounds, { limit: 450, maxDifference: 200 });
while (v.more.length > 0) {
  // Add rounds to both arms, so each case in v.more has its v.more[i].rounds.
  v = budgetLooksVerdict(rounds, aaRounds, { limit: 450, maxDifference: 200 });
}

v.fails;                                          // true only when an interval is above the limit
```

- `BUDGET_LOOKS` has looks at 6, 12 and 24 rounds. The interval of 6 rounds is the same as in `budgetVerdict`.
- Each extra look at the data adds a chance of error. The levels of the looks are high, so the sum of the chances is 0.0442, under the overall 0.05.
- The sum comes from the real coverage of each interval, not from the nominal level. A list that spends more than the overall level gives a `RangeError`.
- Each coverage needs independent rounds. This limit stays: a slow computer for one whole run moves all its rounds.
- The first look with an outcome decides a case. Later rounds of the case do not change it.
- A final `cannot decide` does not fail. Show it to the reader of the run. A median near the limit can have this outcome.

We tested the default looks by resampling 48 blocking times of a noisy web page, with the median moved. Each row has 20000 seeded runs, and the limit is 450.

| True median | Six rounds: outcome `beyond` | Looks: outcome `beyond` | Looks: final `cannot decide` | Mean rounds |
| ---: | ---: | ---: | ---: | ---: |
| 300 | 0% | 0% | 0% | 6.9 |
| 376 | 0% | 0% | 2.8% | 12.4 |
| 450 | 1.5% | 2.0% | 96.1% | 23.4 |
| 500 | 38.6% | 89.0% | 11.0% | 15.1 |
| 550 | 44.6% | 93.9% | 6.1% | 13.8 |

## A claim at each size: the ladder

A ladder is the scale plan of a product, as data. It has rungs at sizes that grow, for example 1, 10 and 100 tenants. Each rung has budgets, and it names the test that holds it. A number in a document is not a rung: a rung is held only when a record of its test shows each budget `within`.

```ts
const ladder: Ladder = {
  format: LADDER_FORMAT,
  subject: "reference service",
  dimensions: [{ name: "tenants", describe: "one customer" }],
  rungs: [{
    name: "1,000 tenants",
    at: { tenants: 1000 },
    test: "load-1000",
    locked: true,
    budgets: [
      { kind: "median", measure: "read", unit: "ms", limit: 50, maxDifference: 20 },
      { kind: "rate", measure: "failed requests", limit: 0.0001 },
      { kind: "worst", measure: "lost writes", unit: "writes", limit: 0, minDrills: 3 },
    ],
  }],
};

const v = ladderVerdict(ladder, records, { now: new Date().toISOString(), maxAgeDays: 8 });

v.held;                                           // the highest rung with each rung up to it within
v.next;                                           // the first rung that is not within
v.failed;                                         // true when a locked rung is not within
```

There are four kinds of budget:

| Kind | Evidence | The verdict |
| --- | --- | --- |
| `median` | Rounds and an A/A arm | `budgetVerdict`, so the rules of a budget apply. |
| `quantile` | The values, and optional `censored` bounds | The distribution-free interval of the quantile at 95 % against the limit. |
| `rate` | Failures and trials | The Wilson interval at 95 % against the limit. |
| `worst` | The value of each drill | The largest value against the limit. One bad drill is `beyond`. |

- A p99 needs 368 independent values for an upper bound at 95 %. A p95 needs 72 and a p99.9 needs 3,688. `quantileSamples` gives the count. With fewer values, the verdict is `cannot decide` or `beyond`. It is not `within`. Latencies of one run can follow each other: space the samples apart, or give one value for each run.
- An arrival with no reply goes in `censored`, and an arrival that was not sent goes there too. Each value is a lower bound: the time that the arrival waited. The low end of the interval reads the bounds, and the high end reads each censored value as `Infinity`. Thus a `beyond` can come from the bounds alone, and a `within` needs real replies up to the upper rank. Do not put a censored value in `values`: its bound is low, and the verdict can be a false `within`.
- A failed rate of 0 of 38,500 holds a limit of 0.01 %. A failed rate of 0 of 30,000 is `cannot decide`, because the Wilson bound of that run is 0.0128 %.
- A locked rung fails when it is `beyond` and when it is `cannot decide`. A skipped test is not a pass.
- The verdict reads the newest record of each rung, so an old pass does not hide a new failure. With `maxAgeDays`, an older record gives `cannot decide`.
- A high rung does not count over a gap: `held` stops at the first rung that is not `within`.
- A record states what was real and what was synthetic. A record with no entry in `real` gives `cannot decide`.
- `checkLadder` gives each problem of a ladder as data. `ladderVerdict` throws a `RangeError` for a ladder with problems.

## A claim on the growth of a cost

A ladder holds each size to a limit. A growth claim holds the step between sizes, for example "the time of one publish grows less than 15 times for each 10 times more subscribers". A cost that grows as n x n grows 100 times for each 10 times. A linear cost grows 10 times.

```ts
const v = growthVerdict(
  [
    { job: "job-1", size: 1_000, value: 9.0 },
    { job: "job-1", size: 10_000, value: 51.8 },
    { job: "job-1", size: 100_000, value: 590 },
    // ... the same sizes for each other job
  ],
  { maxGrowth: 15 },
);

v.outcome;                  // "within", "beyond" or "cannot decide"
v.steps[0].median;          // the median growth of the jobs from 1,000 to 10,000, for a step of 10 times
v.steps[0].exponent;        // the cost grows as the size to this power
```

- The verdict reads a ratio inside each job: the cost at the larger size over the cost at the smaller size. Each job runs on one runner, so a slow runner changes both values and the ratio keeps its value. The verdict needs no A/A arm.
- A step that is not `per` times in size is scaled to `per` times, with the exponent of the step. The default of `per` is 10.
- The interval of each step is the distribution-free interval of the median of the jobs. With 5 jobs it is the full range, with the coverage 0.94. A step is `within` when the high end is less than `maxGrowth`.
- A job that gives more than one value at a size gives their median.
- The flip test of a growth gate is the old code: it must give `beyond`.

## The cost of a run before it starts

A run with a time budget stops a case when the budget ends. A plan of a run needs its cost before the start. `runCost` gives this cost from the cells that the run measures and from probes of one call.

```ts
const cost = runCost(
  [
    { job: "shelf", size: 100, cells: 40 },   // only the cells that the run measures
    { job: "shelf", size: 1_000, cells: 40 },
  ],
  [
    { job: "shelf", size: 100, model: "cpu-a", ms: 2 },     // probes of the same inputs
    { job: "shelf", size: 1_000, model: "cpu-a", ms: 30 },
  ],
  { calls: 7, overhead: 1.45, budgets: [{ upTo: 10_000, ms: 60_000 }] },
);

cost.models[0].minutes;              // the minutes of the bench step on cpu-a
cost.models[0].jobs[0].stopsAt;      // the size where the job stops on its overruns, or undefined
cost.low; cost.high;                 // the range over the CPU models
```

- Give only the cells that the run measures. A cell that a job does not support at its size is not a cell. A count of all the cells of a corpus can be 4 times too large.
- Probe the same inputs that the run measures, on each CPU model. Times of other inputs can be 1.6 to 28 times off, also on one model.
- A size between two probe sizes gets a time on the line of the log scales. `extrapolated` names each size outside the probe sizes.
- More probes of one size give their mean, because a sum over cells follows the mean. The size 0 is not on the line.
- `calls` is the count of the warmup starts and the timed starts of one cell. `slow` gives a slow cell its own count.
- The probes of the nearest probe size give the spread of the times at a size. A cell over its budget costs the budget.
- When the expected count of the cells over budget at a size gets to `overruns`, the job stops. The counts of cells are expected counts.
- `overhead` is the bench step minutes over the call minutes of an earlier run. `jobMinutes` adds the fixed minutes of each job.

## Time the rounds

`timeRounds` times one case in one process. Start a fresh process for each case and each pair, and give the index of the case as `offset`:

```ts
const { records } = timeRounds({ a: () => oldCode(input), b: () => newCode(input) }, { case: "board-1", rounds: 31, offset: 0 });
```

Each arm gives a number. The engine cannot remove the work of a call, because the sum of these numbers uses it.

### More than two arms in one process

`timeArmRounds` times a base and 1 or more candidates of one case in one process. The records have the form of a fresh run:

```ts
const run = timeArmRounds({
  case: "board-1",
  base: { id: "loops", run: () => loops(input) },
  candidates: [{ id: "engine", run: () => engine(input) }],
  rounds: 16,
});
const verdicts = armVerdicts(run, "loops~aa");
```

- Each candidate makes a pair with the base. The id of the pair is the id of the candidate.
- The A/A pair `<base>~aa` times the base a second time in each round. `aa: false` removes it.
- A function in `aa` is the second arm of the A/A pair. Give it a second copy of the code of the base.
- Two builds in one process are two modules. Two modules of the same code can differ in time, and the base a second time does not show it.
- In ESM, a query on the URL of a file gives a second module of the file: `import(new URL("?copy=aa", url).href)`. Its imports stay shared.
- Each round times one batch of each arm in the order of `armOrder`. Thus each pair has each order one time in each two rounds.
- `offset` turns the arms before `armOrder`. Give the index of the case, so the cases start with different arms.
- Each pair of a round uses the one base batch of that round. `orders` has the order of the batches of each round.
- The count of calls of a batch grows until a batch of the base takes `targetMs`. Each arm uses that count.
- `warmBatches` adds untimed batches of each arm before its timed batch, in each round. No batch of another arm comes between them. The default is 0.
- `spans` keeps the start and the end of each timed batch, in the layout of `orders`. The clock `now` also times the warm-up and the calibration. Thus a record of the marks of the clock uses `spans` to find the timed batches.

## Time one arm in a child

`timeArm` is the child side of `freshRun`. Each child times only its own arm, and prints one JSON line:

```ts
import { timeArm } from "@mark1russell7/rigor-bench";

const time = timeArm(() => kernel(input), { samples: 15 });
console.log(JSON.stringify({ ms: time.ms, calls: time.calls }));
```

- The arm first operates for the warm-up time `warmMs`. Then the calls of one sample double until a sample takes `targetMs`.
- After `warmSamples` samples that do not count, the function times `samples` samples. `ms` is the median time of one call.
- Give `calls` of an earlier process. Then the function does not calibrate, and each process does the same work.
- A flip test gives `slow`, for example 1.05. Each sample then waits in the timed part, so the timer reads a real slowdown of 5 %.
- The module keeps the value of each call. Thus the engine cannot remove the work of a call.
- With 2 samples or more, `warm` is the median of the last half of the samples over the median of the first half. A value near 1 tells that the arm was warm.

A child line can also give its memory peak, its warm check and its events. `freshRun` keeps them in the field `fields` of each record:

```ts
import { timeArm } from "@mark1russell7/rigor-bench";
import { eventProbe, peakRss } from "@mark1russell7/rigor-bench/fresh";

const probe = eventProbe({ deopt: true });
const time = timeArm(() => kernel(input), { samples: 16, mark: probe.mark });
console.log(JSON.stringify({ ms: time.ms, warm: time.warm, peakRss: peakRss(), events: await probe.events(16) }));
```

- `events.gc` and `events.deopt` each have two counts: the first half and the last half of the counted samples.
- `events.gcMs` has the GC time of each half in milliseconds: the sum of the durations of the GC events that start in the half.
- `events.gcMaxMs` has the longest GC event of each half in milliseconds. A half with no GC event has 0.
- A long block of the event loop can be one GC event. Compare the block with `gcMaxMs`, not with the mean of `gcMs`.
- The probe counts the deopts only with `deopt: true`. Then the V8 flag `--trace-deopt` writes them to a temporary file.
- `childLine` refuses a field that is not valid. A record has `fields` only when a child of the record gives a field.
- A time line keeps each other field in `fields.extra`, with its JSON value. An example is the samples of a child, or its batch. The runner does not examine them.

### Many measures of one child

A child line can give a list of named values with units in its field `measures`. `watchProcess` of the entry `/fresh` gives the measures of the process:

```ts
import { measureFloors, measureReads, timeArm } from "@mark1russell7/rigor-bench";
import { watchProcess } from "@mark1russell7/rigor-bench/fresh";

// The child: the watch is around the work.
const watch = watchProcess();
const time = timeArm(() => kernel(input), { samples: 16 });
console.log(JSON.stringify({ ms: time.ms, measures: { ...watch.stop(), "cache.misses": { value: misses, unit: "{miss}" } } }));

// The report: the A/A pair gives the floor of each measure, and the candidate pair reads against it.
const floors = measureFloors(run.pairs["base~aa"]!);
measureReads(run.pairs["candidate"]!, floors); // [{ case, measure: "cpu.time", unit: "ms", a, b, difference, floor, state: "less" }, ...]
```

- `watchProcess` gives `cpu.time`, `gc.time`, `heap.peak`, `heap.live` and `memory.peak`. With no full garbage collection, `heap.live` is absent.
- A floor is 2 standard deviations of the differences `b - a` of the A/A rounds. It needs 5 rounds or more. With fewer rounds, the state is `"no-floor"`.
- A state is `"less"` or `"more"` only when the median difference is past the floor. The other differences are `"noise"`.
- A measure can be 0, thus a read uses differences and not ratios. For a claim on a time, use `timeVerdict`, because it gives an interval.
- Give the records of one job. Two jobs can run on two CPU models, and then their levels differ.
- `childLine` refuses a measure with no finite value or no unit. Two units of one measure are an error.

### The warm rule

A child whose time goes down while it counts was not warm. `warmVerdict` compares the warm checks of each pair with the A/A pair:

```ts
import { aaBand, warmVerdict } from "@mark1russell7/rigor-bench";

const aa = "base~aa";
const band = aaBand(run.pairs[aa], { kind: "case", level: 0.8 });
const warm = warmVerdict(run.pairs, { aa, band });
warm.arms.next; // { cases: 40, median: 1.0, p10: 0.97, p90: 1.04, outside: 0.15, ok: true }
```

- The warm value of a case is the median warm check of the arm b of the pair over the rounds of the case.
- A pair is warm when its share of cases outside the band is at most the share of the A/A pair plus `slack`. Its median warm value must also be in `median`.
- The defaults are `slack: 0.1` and `median: [0.97, 1.03]`. A fixed limit on the share fails, because the A/A pair also has cases outside.
- `steady` lists the cases with each pair and the A/A pair in the band. A time gate can read only these cases.
- A pair with no warm check is an error. Thus a rule that cannot read a pair does not pass.

## Drop the second run of a slow case

A bench can run each case two times. The second run tells if the result stays the same. A slow case can drop its second run to save time. Then that case has no read of the same result. Each bench states if it keeps the second run.

```ts
const sentinels = new Set(sentinelCases(lastTimes, { limitMs: 60_000, seed: "2026-11-15" }).map((s) => s.key));
const method = runMethod(first.ms, { limitMs: 60_000, sentinel: sentinels.has(key) });
const second = method === "one run" ? undefined : run(key);
const same = sameResult(method, first.hash, second?.hash);
```

- `overLimit` reads a time over the limit, not equal to it. With no limit, each case keeps its second run.
- Each record states its method. A case with `one run` has `null` as its claim of the same result. It is not `true`.
- `sentinelCases` keeps the check live on the slow cases. The case over the limit with the smallest time keeps its second run.
- Each group with a case over the limit also gets one rotating sentinel, chosen with `stablePick` under the seed and the name of the group. A new seed for each run turns it.
- The times of `sentinelCases` can come from an earlier run, because the choice comes before the first run.
- `firstAgainstSecond` gives the ratio of the second time over the first time for each group, from the cases with two runs.
- A median under 1 tells that the second run is faster. Then a time of the first run alone is another measure, and a page that quotes it says so.

## Read the load of a run from a control

Runs on shared machines differ by load. A control is a case that a change does not touch, so its time measures the machine. `controlFactor` gives the load factor of each group of rows.

```ts
import { controlFactor } from "@mark1russell7/rigor-bench";

// Two runs: the median ratio of the keys that both runs have.
const two = controlFactor(rows, { base: "run-1" });
two.factors[0]; // { group: "run-2", factor: 1.35, pairs: 200, low: 1.2, high: 1.5, censored: 3 }

// One run, grouped by shard: each time against the median of its key over the shards.
const shards = controlFactor(shardRows);
```

- A key names a class of work, so equal keys in two groups mean equal work. Thus a shard with a different mix of work does not read as load. Each group has at most one row for a key.
- A key in one group has nothing to compare with, so no factor reads it. The field `unshared` counts those keys.
- Without `base`, a factor reads against the other groups. Thus a load that all groups share does not show.
- A group with too few usable keys gets an entry with `factor` undefined and a `reason`, so the other groups keep their factors. The function refuses a result where no group has a factor.
- A censored time is only a lower limit, so no ratio reads it. The field `censored` counts those keys. A run stops its slowest cases, so a factor reads low when `censored` is not 0.
- The fields `low` and `high` are the quartiles of the ratios. A wide spread means that one factor does not explain the load.
- The function refuses a group with fewer usable keys than `minPairs`. The default is 5.

## Check that a trick does not buy a measure

A control is a strategy made to win one measure and nothing else. A real entry can win that measure by the same trick. So `checkMeasures` reads the controls of a bench, and `winClaim` tells a page what to show beside a win. Each project keeps its own controls.

```ts
import { checkMeasures, winClaim } from "@mark1russell7/rigor-bench";

const check = checkMeasures(rows, {
  asOf: "2026-11-05",
  controls: ["only-fill"],
  rules: [
    { measure: "fill", sense: "higher", controls: ["only-fill"], partners: ["order"] },
    { measure: "order", sense: "lower", controls: [], partners: [], noControl: { because: "The control has no code yet.", until: "2026-11-20" } },
  ],
});
if (check.findings.length > 0) process.exitCode = 1;
const claim = winClaim(check, "fill", "my-entry");
```

Each row has a `measure`, a `group`, a `key` and a `value`. The optional fields are `censored`, `method` and `stratum`. The function throws a `RangeError` for a repeat of a measure, a group and a key. The caller states how repeats reduce to one row.

- **Beats:** the Holm-corrected sign test passes. With a `resolution`, the median paired difference is also over it. Without one, the output says `test only`.
- **Floors:** a rule can state `floors`, one number for each group. The noise of a measure can differ by group, so one number for all groups removes real gains or passes noise. A comparison then needs a size over the larger floor of its two groups, and `floor` gives that size. A group with no floor reads `resolution`. A group with neither makes the check throw.
- **A control wins** when no real entry beats it. A tie counts for the control.
- **A control loses a partner** when one real entry beats it on that partner, at the level divided by the count of partners. One passed partner clears `uncaught`, so each partner is one more chance.
- **The median of a partner:** each partner read also gives `beatenBy` of `of`. `beatenBy` counts the real entries that beat the control on that partner at the same level. `of` counts the real entries with a read. `excluded` counts the real entries with too few untied keys for a read. A small `of` with a large `excluded` reads few entries, so read the two counts together. `caught` is true only when `beatenBy` is over half of `of`, so the median real entry beats the control. One outlier entry can make the status `lost`, but it cannot make `caught` true. No finding reads `caught`.
- **Families:** one Holm family holds one control on one measure, over all real entries and all strata. A second family holds the same tests in the other direction, and `beatsEntries` of `of` gives its count. One family holds the spread of one measure.
- **Too few:** the need comes from `signTestPower` at the level of that family, over the untied keys. So 31 real entries need 10 untied keys at the level 0.05. A test under the need beats nothing. A pair with enough keys that ties reads as equal.
- **Strata:** the keys of one stratum come from one family of inputs, so they are not independent draws. A result is about these keys.

Strata make a family larger, so each stratum needs more keys:

| The family | Tests | Sides | Untied keys for each test |
| --- | --- | --- | --- |
| 31 entries, no strata | 31 | 1 | 10 |
| 14 entries, 15 strata | 210 | 1 | 13 |
| 30 entries, 20 strata | 600 | 1 | 14 |
| The spread of 31 entries, 20 strata | 9,300 | 2 | 19 |

So a stratum of 10 keys reads `too-few` by construction. That result is true, and the check keeps it. A caller gets the pooled read when the rows have no `stratum`. A sign test needs independent signs and not equal distributions, so a read can pool the keys of different families. A bench reads pooled for its gate, and by stratum where the keys are sufficient.

Each finding fails a gate, and each one carries its tests with `n`, `ties`, `p` and the Holm result.

| Finding | Meaning |
| --- | --- |
| `uncaught` | A control wins the measure and loses no partner. The trick pays. |
| `weak-control` | A control with power beats no real entry on its measure, in any stratum. The trick buys nothing. A control in second place that beats other entries is not weak. |
| `censored-win` | A control wins with more censored keys than an entry it is read against. |
| `no-spread` | No pair of real entries separates on the measure. |
| `too-few` | No read of the controls or of the spread has enough keys. A control that wins and has a partner with too few keys also gives it. A small stratum alone gives only a row. |
| `mixed-method` | The rows mix methods, or a method and no method. The check has no read of the measure. |
| `no-rule` | The rows hold a measure with no rule. |
| `no-rows` | A rule names a measure or a control with no rows. This does not read as "not beaten". |
| `no-control` | A rule has no control and no `noControl`. |
| `control-late` | The date of `noControl` is before `asOf`. |

### A narrow spread

The finding `no-spread` reads "no pair separates". One entry far from the others stops that finding, but the measure does not separate the others. Each row of `spread` in a `MeasureCheck` thus has a report of how many entries carry the separated pairs.

| Field | Meaning |
| --- | --- |
| `entries` | The real entries with at least one pair that has a read. |
| `share` | The median, over these entries, of the share of the other entries that a test separates from the entry. A pair with no read does not count. |
| `apart` | The entries that a test separates from more than half of the others that they have a read with. |
| `narrow` | Some pair separates and `share` is under `NARROW_SPREAD_SHARE`. |

- `narrow` is a report. It gives no finding, and it fails no gate.
- `NARROW_SPREAD_SHARE` is 0.1. This value is a fitted default from a gap in the rows of one project, and it is not a gate limit.
- One Holm family holds all pairs of all strata. Thus more strata in one call give fewer separated pairs and a lower `share`. Compare a `share` only with a `share` from the same strata.

`winClaim(check, measure, entry, stratum)` gives `alone`, `show`, `likeControl`, `censored` and `open`. The fields are about this entry. The field `likeControl` is true when this entry does not beat a control on the measure and beats it on no partner. A win by another entry clears nothing. The field `alone` is true only when this entry itself beats each control on the measure, so a measure with no control is not `alone`.

`jointClaim(check, measures, entry, stratum)` reads a set of measures together, because one measure cannot call a win when each control wins a measure and loses a partner:

```ts
const joint = jointClaim(check, ["fill", "order"], "my-entry");
joint.verdict; // "survives", "dominated", "not-ahead" or "no-read"
```

| Verdict | Meaning |
| --- | --- |
| `survives` | No control dominates the entry, and the entry beats at least one control on each measure. |
| `dominated` | A control beats the entry on at least one measure, and the entry beats that control on none. The field `dominatedBy` names it. |
| `not-ahead` | The entry beats no control on a measure with each read made. The field `notAhead` names it. |
| `no-read` | A test with too few keys, or a measure with no control, decides the claim. This verdict is not a pass. |

A tie does not clear a control, and the win of another entry gives this entry no credit. The function adds no test: it reads the tests of `checkMeasures`, with their Holm families.

## The fresh runner

The entry `@mark1russell7/rigor-bench/fresh` starts child processes, so it is for Node only. The root entry stays free of `node:child_process`.

`freshRun` starts each arm of each pair, case and round in a fresh child. The child prints one JSON line, for example `{"ms": 12.5, "hash": "9f3a"}`:

```ts
import { freshRun } from "@mark1russell7/rigor-bench/fresh";

const run = await freshRun({
  base: { id: "old", command: ["node", "bench/arm.js", "--entry", "old"] },
  candidates: [{ id: "new", command: ["node", "bench/arm.js", "--entry", "new"] }],
  cases: ["board-1", "board-2"],
  rounds: 5,
  roundOffset: job * 5,                           // global rounds over the jobs
  job: String(job),
});

run.pairs["new"];                                 // the records of the pair (old, new)
run.pairs["old~aa"];                              // the records of the A/A pair (old, old)
```

- Each candidate is a pair (base, candidate) with its own base child. The A/A pair is (base, base).
- `pairOrder` gives the order. Pair `p` starts with `firstArm(round, caseIndex + p)`, and the pair that starts first turns each second round.
- The arguments of a case come after the command. The default is `--case <id>`.
- A child that exits with an error, takes too long or prints no JSON line stops the run with an error. The error names the arm, the case, the round and the tail of `stderr`.
- A line with `skipped` skips a case. A skip line does not need a time.
- With `overLimit: "skip"`, a child over `timeoutMs` in the first round skips its case with the reason `took more than <timeoutMs> ms`. A case that does not end is then a result with a reason, and the job ends in time. The gate of the run decides what such a skip means. For a gate on a cost, it is a block.
- A skip in the first round of the job removes the case from each pair, and the run starts no more children for it. A skip after the first round stops the run with an error, because the child is not deterministic.
- A child that does not stop at the time limit gets SIGTERM, and SIGKILL after 1 second. The signals go to its process group. On Windows, `taskkill /T /F` stops its tree.
- A child must stop each process that it starts before it exits. On Windows, the runner cannot find a process that a child leaves after a normal exit.
- Two different hashes of one arm on one case stop the run with an error.
- Each record keeps its job and the computer of its job (`benchEnv`).

A run of many jobs sets `roundOffset` to `job * rounds`. Then the merged records have one record of each case and round. Without it, each job repeats the first orders, and the merge removes more records.

### Stop at a planned look

A verdict with planned looks, for example `notSlowerVerdict`, often has its outcome before the last look. The option `stopAt` then stops the run, and the job does not pay for the other rounds:

```ts
const verdict = (pairs) => notSlowerVerdict([{ job: "0", candidate: pairs.head, aa: pairs["main~aa"] }], { margin: 0.05, looks: [24, 36, 48], jobs: 1 });

const run = await freshRun({
  // The arms and the cases of the run come here.
  rounds: 48,
  stopAt: { looks: [24, 36, 48], decide: (pairs) => verdict(pairs).cases.every((c) => c.outcome !== "cannot decide") },
});
run.stop;                                         // { looks: [24, 36, 48], planned: 48, rounds: 24, look: 24 }
```

- The stopped run and the full run give the same verdict. Each look has its own share of the level, and the first look with an outcome decides a case.
- Do not use a verdict with no planned looks as the rule. A stop at the first good read of such a verdict makes its level false.
- The rule reads the records of its own job only. For a verdict that needs the bound in 2 jobs, a job that stops has no reads at the later looks.
- A run in which no look decides each case does all rounds. Its `stop` has no field `look`.

### Warm-up children

The first child of a job can start with a cold file cache and a cold compile cache. Then its time is high, and the A/A spread of the rounds can go above the noise cap. `warmUp` starts untimed children before the first round:

```ts
const run = await freshRun({ base, candidates: [next], cases, rounds: 6, order: "arms", warmUp: 1 });

run.warmUp;                                       // [{ arm: "base", case, ms: 42300 }, { arm: "next", case, ms: 34100 }]
```

- Each arm starts `warmUp` children on the first case of the job, through `start`, with the limits of a timed child. The default is 0.
- In each pass, the base starts first, then each candidate. An A/A copy has the child of its arm, so it gets no warm-up child.
- The pairs do not include a warm-up child. `run.warmUp` lists the time of each warm-up child for the log.
- A warm-up child that fails stops the run with an error. Its hash and each later hash of its arm on the case must agree.
- A skip line of a warm-up child, or a warm-up child over the limit with `overLimit: "skip"`, removes no case. The timed rounds decide the skip.
- `freshArms` takes `warmUp` too. There, each different child of the arms starts `warmUp` times, and a skip stops the run.

### One base child for each round

A gate that compares each candidate with one time of the base in the same round uses `order: "arms"`:

```ts
const run = await freshRun({
  base: { id: "portfolio", command: ["node", "bench/arm.js", "--entry", "portfolio"] },
  candidates: [rows, maxrects],
  cases: inputs,
  rounds: 8,                                      // balancedRounds(4): the base, 2 candidates and the A/A copy
  order: "arms",
});

run.pairs["rows"];                                // (portfolio, rows), with the base child of each round
run.orders;                                      // the order of the children of each case and round
run.children;                                    // the time and the fields of each child, in the order of the starts
```

- The arms are the base, each candidate and each A/A copy. Each arm starts one child for each case and round.
- The order is `armOrder` of the arms, after a turn by the index of the case. Thus each pair of arms has each order one time in each two rounds.
- Each pair gets the time of the one base child of its round. So the records of two candidates in one round share the base time, and a gate can add the times of two candidates.
- A round of k pairs has k + 1 children. The default order `"pairs"` has 2 k children.
- A multiple of `balancedRounds(k + 1)` rounds balances the order. A skip removes a case as in the default order.
- `orders` keeps the order of each case and round. The field `first` of each record tells which arm of its pair started first.
- `firstCase` turns the order of the cases in each round. Global round `r` starts with the case `(firstCase + r * max(1, floor(cases / rounds))) % cases`.
- The first place of a round can cost more. With `firstCase`, this cost does not stay on one case. The turn of the arms keeps the index of each case.
- The default start pipes the `stderr` of each child, and shows its tail in the error of a failed child. To write each `stderr` to the log, wrap `startProcess` in `start`.

### Children on a target machine

A memory bench on a large host can measure a child as it runs on a small machine. `containerStart` starts each child in a Docker container with the limits of that machine:

```ts
const child = containerStart({
  image: "node:24.21.0-bookworm-slim",            // the Node of the target
  memory: 1_011_425_280,                          // the memory of the target, in bytes
  swap: 2 * 1024 ** 3,                            // the swap of the target
  cpuset: "0-1",                                  // 2 CPUs of the host
  mounts: [work, repo],                           // the folders of the arms, at the same paths
});

const run = await freshRun({ base, candidates, cases, rounds: 2, order: "arms", start: child, overLimit: "skip", skipScope: "child" });

run.skipped;                                     // [{ arm: "base", case: "log-196", round: 0, kind: "memory", reason }]
```

- The memory limit is the field `memory.max` of the cgroup of the container. Node sizes the heap of V8 from it. Thus the heap size limit is the limit of the target, with no Node flag.
- The first item of the command of an arm is the program in the image, for example `node`.
- The container has no network by default, and the user of this process. `--pull never` refuses an image that is not on the host. Pull the image before the run.
- After each child, the start reads `OOMKilled` and removes the container. A removal also stops a container after the time limit.
- With `peak: true`, the end of each child has `cgroupPeak`: the memory peak of the cgroup of its container, in bytes. The image needs `/bin/sh`.
- The shell of `PEAK_SCRIPT` starts the child. Then it reads `memory.peak` and the count `oom_kill` of `memory.events`. It writes the two to `stderr`. The start takes this line out of `stderr`.
- With `peak: true`, a count above 0 gives `oomKilled: true`. Without it, `oomKilled` comes only from the field `OOMKilled` of Docker. Docker can set that field after the end of the child, so a read can miss a stop.
- The peak counts the page cache of the container too. The kernel can free the page cache, so a child can pass with a smaller limit.
- With `sampleMs` too, a sampler reads the working set of the container at this interval: `memory.current` minus `inactive_file`. cAdvisor and the kubelet use this measure. The end of each child has the largest sample in `cgroupWorkingSet`.
- The working set does not count the inactive page cache. Thus a memory limit from it can go up, and a limit from `cgroupPeak` can only go down.
- A sample is a lower bound: a peak between two samples is not in it. A child that ends before the first sample has no working set. Each sample starts one `sleep` in the container.
- A child that passes the memory limit has a peak at the limit. A child that passes its time limit has no peak.
- The shell gives the child the `oom_score_adj` 1000, and the sampler the middle value between the value of the shell and 1000. Thus the memory limit stops the child first, then the sampler, and the shell last. A stop of the shell loses the line.
- A child with an `input` in its limits gets `docker run --interactive`. The child reads the input, and then the end of its input. A server of the MCP stdio transport is such a child.
- A child with no `input` reads the end of its input at once.
- `watchHeap` gives the peaks of the heap of a child from the GC profiler of V8. A reading at an interval needs a free event loop. The profiler sees each GC event.

### Cold starts on a slow disk

The start of an app on a small cloud machine reads its files from a slow disk with a cold page cache. A bench of such a start needs three parts. These are disk limits for the container, a fresh state for each child, and a cold cache:

```ts
const disk = diskOf(work);                        // the whole disk of the folder, for example /dev/nvme0n1

const child = containerStart({
  image: "node:24.21.0-bookworm-slim",
  memory: 1_011_425_280,
  cpuset: "0-1",
  mounts: [work, repo],
  disks: [{ device: disk, readBytes: 10 * 1024 ** 2, readOps: 1500, writeBytes: 10 * 1024 ** 2, writeOps: 1500 }],
});

const before = async (turn: ChildTurn): Promise<void> => {
  copyState(turn.arm, turn.case);                 // a fresh copy of the state of the child
  await dropPageCache();                          // the child reads its files from the disk
};

const run = await freshRun({ base, candidates, cases, rounds: 4, order: "arms", start: child, before });
```

- `disks` adds `--device-read-bps`, `--device-read-iops`, `--device-write-bps` and `--device-write-iops` to `docker run`. Each rate is for each second.
- Docker sets the limits of a whole disk, not of a partition. `diskOf` gives the whole disk of a folder from `/sys/dev/block`. A tmpfs or an overlay has no disk, and `diskOf` gives an error.
- A read that the page cache serves does not go to the disk. Thus the limits apply only to a cold read.
- The step `before` operates before each child, warm-up children included. The run waits for it, and then the child and its time limit start.
- The turn names the arm whose command starts, the case and the global round. A warm-up child has the round 0 and `warmUp: true`.
- A step that throws stops the run with an error of its child. `freshArms` takes `before` too.
- `dropPageCache` starts `sudo -n sh -c "sync && echo 3 > /proc/sys/vm/drop_caches"`. The user needs `sudo` with no password for it.
- A failed drop is an error with the tail of `stderr`. A child that needs a cold cache must not start on a warm cache.

In the child, `startBallast` holds a part of the memory of the container, so less memory is free for the page cache. `processIo` and `watchIo` read the disk work of the start:

```ts
const ballast = await startBallast(512 * 1024 ** 2); // a resident set of 512 MiB or more
const watch = watchIo(50);                        // a sample each 50 ms, from a worker thread
const from = performance.now();
await startApp();
const ms = performance.now() - from;
const ready = processIo();                        // the totals at ready
const samples = await watch.stop();
await ballast.stop();
console.log(JSON.stringify({ ms, ballast: ballast.rss, readBytes: ready.readBytes, majorFaults: ready.majorFaults, samples }));
```

- The ballast is a second Node process with an inline program. It fills chunks of 1 MiB until its resident set is the target or more.
- The ballast exits when the `stdin` pipe from its parent closes. Thus it does not live after the child, and it does not keep the child alive.
- A sample has the disk reads and writes of `/proc/self/io`, the major faults, the resident set and the counters of the cgroup. A file that a read cannot get gives `null`.
- The worker of `watchIo` takes its samples while the main thread waits in a page fault or a synchronous read. The worker adds approximately a few MiB to the resident set.
- `processIo` and the worker of `watchIo` run one reader. Thus their fields agree.

### Fake servers in sidecars

A child that calls a server needs that server in each bench. A fake server in the container of the child adds its memory to the cgroup of the child. A sidecar is a second container that starts before each child, with its own limits. The child joins the network of the sidecar:

```ts
const child = containerStart({
  image: "node:24.21.0-bookworm-slim",
  memory: 1_011_425_280,
  cpuset: "0-1",
  mounts: [work, repo],
  sidecars: [
    {
      argv: ["node", `${repo}/fakes.ts`, "--port", "4100"],  // the fake of the server, on 127.0.0.1:4100
      memory: 256 * 1024 ** 2,                               // the memory of the sidecar, not of the child
      cpuset: "2",                                           // a CPU that the child does not use
      mounts: [repo],
      ready: ["node", `${repo}/ready.ts`, "4100"],           // exits with the code 0 when the fake answers
    },
  ],
});

const run = await freshRun({ base, candidates, cases, rounds: 4, order: "arms", start: child });
```

- Each sidecar starts with `docker run --detach` before each child. Thus each child gets a fresh fake.
- The command `ready` starts in the sidecar with `docker exec`. The child starts after it exits with the code 0. The default time limit of `ready` is 60 s.
- The first sidecar has the network of the options, by default `none`. The child and the other sidecars join it with `--network container:<name>`. Thus the child reaches each fake on `127.0.0.1`, and no other host.
- A sidecar that does not start, is not ready or stops before the end of the child gives the field `error` of the end. `freshRun` then fails, because a child with no server gives no good reading.
- The end of the child has the output of each sidecar in the field `sidecars`, from `docker logs`. A fake can write its counts there.
- After the child, the start removes the child and each sidecar.

### Children that pass a limit

With `overLimit: "skip"`, a child that passes a limit skips its case. Each skip has a `kind`:

| Kind | The cause |
| --- | --- |
| `line` | The child printed a skip line. |
| `time` | The child took more time than `timeoutMs`. |
| `memory` | The memory limit of the container stopped the child (`oomKilled`). |
| `heap` | V8 stopped the child at the heap limit. The reason has the tail of `stderr`. |

- With the default `skipScope: "case"`, a skip removes the case from each pair. A skip after the first round is an error.
- With `skipScope: "child"` and `order: "arms"`, a skip removes only its child. The other arms start, and each round starts each arm again.
- Thus a bench can find the case where one arm does not fit and another arm fits. A pair gets a record only when its two children give a time.
- `run.children` has each child that gave a time, also a child whose pair has no record. Read the result of each arm there.
- In the order `"arms"`, the arm of a skip of the A/A copy is the id of its pair, as in `orders`.
- `poolRecords` removes each case with a skip from the pool of the jobs. Thus a time verdict reads only the cases that each child timed.

### Why pairs, and not a plain rotation of all arms

A plain rotation of N arms turns the order of two arms only when they are N/2 apart in the rotation. For 4 arms, two arms 1 apart come in the order 3:1 over 4 rounds. Thus each pair of the default order has its own two children, and the order of each pair turns each round. The order `"arms"` uses `armOrder`, a mirrored rotation, and it does not have this fault.

### Two commits in one job

A claim of a change compares two commits. Two jobs can have an offset between them, so the bench measures the two builds in one job. `checkoutArm` makes the arm of the base commit, and `repoCommit` gives the commit of the job:

```ts
import { checkoutArm, freshRun, repoCommit } from "@mark1russell7/rigor-bench/fresh";

const command = ["node", "bench/arm.js"];
const base = await checkoutArm({
  id: "base",
  commit: process.env["BASE_SHA"]!,               // the base commit of the pull request
  dir: "../base",                                 // a new folder
  command,
  setup: [["pnpm", "install", "--frozen-lockfile"], ["pnpm", "build"]],
});
try {
  const head = { id: "head", command, commit: await repoCommit("HEAD") };
  const run = await freshRun({ base, candidates: [head], cases, rounds: 5, aa: "each" });
  run.pairs["head"];                              // the pair (base, head)
  run.pairs["base~aa"];                           // the A/A pair of the base build
  run.pairs["head~aa"];                           // the A/A pair of the build of the job
} finally {
  await base.remove();
}
```

- `checkoutArm` adds a detached git worktree of the commit in `dir`, and starts each setup command in it, in order. A setup command that fails removes the worktree.
- Each child of an arm starts in the folder `cwd` of the arm. The arm of `checkoutArm` has the folder of its checkout.
- Each record names the commits of its arms in the field `commits`.
- With `aa: "each"`, the run has an A/A pair of each build, because the two builds can have different noise. A gate gives `timeVerdict` the A/A records of each build. When one of the two verdicts is noisy, the run cannot decide.
- A checkout in CI needs the history of the base commit, for example `fetch-depth: 0` of `actions/checkout`.

### The speed gate of a repository

The entry `@mark1russell7/rigor-bench/speed-gate` has the whole speed gate of a repository: the arms, the read, the command and the child. It is for Node only. A repository gives its cases in two small scripts. The child times one case:

```ts
// scripts/speed-child.ts
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { speedChild } from "@mark1russell7/rigor-bench/speed-gate";
import { CASES } from "./speed-cases.ts";

process.stdout.write(`${await speedChild(process.argv.slice(2), CASES)}\n`);

// scripts/speed-cases.ts
export const CASES = {
  "wrap of 100 lines": async (root: string) => {
    const { wrap } = await import(pathToFileURL(join(root, "src/index.ts")).href);
    if (wrap === undefined) return undefined;    // the base commit does not have the function yet
    return { run: () => wrap(TEXT, 80), hash: sha256Hex(wrap(TEXT, 80)) };
  },
};
```

The runner starts it in the two checkouts:

```ts
// scripts/speed-gate.ts: node scripts/speed-gate.ts --base "$BASE" --dir "$RUNNER_TEMP/speed-base"
import { fileURLToPath } from "node:url";
import { speedGateCli } from "@mark1russell7/rigor-bench/speed-gate";
import { CASES } from "./speed-cases.ts";

process.exitCode = await speedGateCli(process.argv.slice(2), {
  gate: "speed",                                 // the id of the record
  title: "Speed gate",
  cases: Object.keys(CASES),
  command: [process.execPath, fileURLToPath(new URL("speed-child.ts", import.meta.url))],
});
```

- The base arm runs the code of the base commit in its own git worktree. The two arms start the script of the head, so the base commit does not need the script.
- The head passes when it takes at most `limit` times the time of the base. The default is 1.5.
- The flip arm is the base with each sample `slow` times slower, by default 2. The gate must read it beyond the limit. Else the run cannot see such a slowdown, and the case is a no read.
- The default is 16 rounds. The interval of each median then leaves out the 3 lowest and the 3 highest rounds. Thus one child on a busy computer does not decide a case.
- The flip uses the base, not the head. Thus a head that is much faster than the base still passes.
- After a no read, each case with no outcome gets one second read with two times the rounds. The other cases keep their first times. A block is final, and so is the second read.
- A second read makes the run longer. With each case loud, the run takes 3 times the time of the first read. Set the time limit of the job for this.
- A case that only the head has goes out of the gate, with a line in the log. A case that the head does not have is a no read.
- The command writes the gate line, the verdict file and the gate record. The exit code is 0 for a pass, 1 for a block or a no read, and 2 for an error.
- A job in CI needs the history of the base commit, for example `fetch-depth: 0` of `actions/checkout`. The default setup of the base is `pnpm install --frozen-lockfile`.

### One second read after a no read

One child on a busy computer can leave a case with no outcome. `speedGate` then reads the case one more time. A gate with its own run gets the same rule from `readTwice`:

```ts
import { readTwice } from "@mark1russell7/rigor-bench";

const { read, rounds, first } = await readTwice(
  async (rounds) => verdictOf(await freshRun({ ...run, rounds })),
  { rounds: 12, outcomeOf: (verdict) => verdict.outcome },   // "pass", "block" or "no read"
);
if (first !== undefined) console.log(`The first read gave no outcome. The second read has ${rounds} rounds.`);
```

- A pass or a block of the first read is final. Thus a second read does not turn a failure into a pass.
- The second read is final too, and a second no read is not a pass.
- `canDecide` stops a second read that cannot help, for example when the code does not have a case.
- A case with a second read had two looks. The chance of a false outcome is then at most two times the chance of one read.

### Many arms, one child each

A bench of absolute times has one arm for each case, and one A/A pair. `freshArms` starts one fresh child for each arm in each round:

```ts
import { aaOrders, mergeCaseModules } from "@mark1russell7/rigor-bench";
import { armTimes, freshArms } from "@mark1russell7/rigor-bench/fresh";

const { cases } = mergeCaseModules(modules);      // the cases of each module of the list
const arms = [...Object.keys(cases).map((id) => ({ id, case: id })), { id: "corpus#aa", case: "corpus" }];
const run = await freshArms({
  arms,
  command: ["node", "bench/child.js"],
  aa: ["corpus", "corpus#aa"],
  fixtures: { folder: process.env["FONTS"]!, files: pinnedFonts }, // [{ file, sha256 }] of each font
});

armTimes(run.processes);                          // the median and the spread of each arm
aaOrders(run.aa);                                 // the A/A ratio of all rounds and of each order
run.fixtures;                                     // the hash of each fixture file, for the record
```

- The arms of a round come in the order of `armOrder`, not in a plain rotation. Thus each pair of arms has each order one time in each two rounds.
- The default count of rounds is `balancedRounds` of the count of arms: 2 times the count of arms. Then each arm is at each position 2 times.
- Another count of rounds gives a warning in `warnings`, and `balanced` is `false`. Rounds that are not balanced can give the A/A pair a bias of order.
- Each record has the arm, the case, the round, the position in the round and the time. `onProcess` gets each record when its child ends.
- With `aa`, each round gives one A/A record. Arm `a` is the first id of `aa`. The two arms of `aa` have the same case, command and folder.
- `aaOrders` gives the A/A ratio of all rounds and of each order, with the interval of each median. A bias of order shows as two orders on the two sides of 1.
- With `fixtures`, the run compares the SHA-256 of each fixture file with its pinned hash before the first child. A bad file stops the run, and the error names each bad file.
- The result keeps the hashes. `fixtureDifferences` gives the files that two records do not share, so a comparison of two records can refuse different fixtures.
- The fetch of the fixture files is a step of the job before the run. The owner of the files fetches them with its own tool.
- A child that fails, takes too long, prints no JSON line or skips its case stops the run with an error. Two different hashes from children with the same argv stop it too.
- With `warmUp`, each different child of the arms starts that count of times before the first round. The two arms of `aa` share their warm-up children. `onProcess` does not get them, and `run.warmUp` lists them.

### A list of case modules

A bench with cases in several modules keeps a list of the modules. `mergeCaseModules` merges their cases into one record, and it refuses two cases with one name. `moduleListGaps` compares the list with the folder. The test of the bench expects no gap, because a case that no run starts is not measured:

```ts
import { readdirSync } from "node:fs";
import { moduleListGaps } from "@mark1russell7/rigor-bench";
import { modules } from "./cases/index.ts";

it("lists each module of the folder", () => {
  const files = readdirSync(new URL("./cases/", import.meta.url)).filter((f) => f.endsWith(".ts") && f !== "index.ts" && !f.endsWith(".test.ts"));
  expect(moduleListGaps(files, Object.keys(modules))).toEqual({ unlisted: [], missing: [] });
});
```

## The paired child

Two fresh children of a pair start at different times. A slow period of the runner can fall on one child and not on the other. A paired child is one process that loads the three sources of a pair: the base, the candidate and a second copy of the base. It takes their samples in turn, so a slow period falls on each source of a pair.

```ts
import { pairedChild } from "@mark1russell7/rigor-bench";

// The caller loads each source. The copy of the base comes from a second folder, so it has its own module state.
const child = await pairedChild({
  case: "one-10",
  round,
  offset: caseIndex,
  steps: 4,
  sample: { base: base.burst, candidate: candidate.burst, copy: copy.burst },
});
console.log(JSON.stringify(child.records)); // { candidate: PairedTime, aa: PairedTime }
```

- Each source gives one warm sample first. The child does not count it.
- Each step has a block A B B A for the candidate pair and for the A/A pair. `firstArm(round, offset)` gives A.
- The two blocks change places at each step, and the first block turns each round.
- The record of each pair is one `PairedTime`, with the median of the samples of each source in that pair.
- The cost is 3 warm samples and 8 counted samples for each step.

The A/A pair is the base and its copy in the same child. Its spread is the noise of the order alone, so it gives the band of the candidate pair.

## A result that changes on purpose

A bench compares two arms, and two arms with different results do not do the same work. So a difference stops the merge. A pull request can change a result on purpose. Without a stated path, its author edits the case, and no gate reads that edit. A row in the diff gives that path, and it names the exact change.

```ts
import { resultRows, resultVerdict } from "@mark1russell7/rigor-bench";

const verdict = resultVerdict(
  [{ case: "facts of a tree", base: "9f3a", head: "c81e" }],            // the hash of the result of each case in the two arms
  { base: resultRows(rowsOfTheBase), head: resultRows(rowsOfTheHead) }, // the parsed file of rows in each arm
);

verdict.outcome;                                  // "pass" or "fail"
verdict.lines;                                    // the lines that the check prints
```

A row has four fields: `case`, `base`, `head` and `reason`. The fields `base` and `head` are hashes that the caller makes, so a large result stays out of the file. A reviewer can read a row against the run. A refused line prints the row to add. These rules stop the reuse of a row:

- **The hashes bind the row to one change.** The same row against one other result reads `refused`, and the line says which side moved: the base, the head or both. The fields have an order, so a row of a change does not accept its revert.
- **A row counts only if it is new.** A row that the base also has is spent and accepts nothing, even on the same change. The verdict keeps the array `spent`, and it prints one line with the count.
- **A new row that accepts nothing fails the verdict.** A row of a case with one result reads `unused`. Otherwise it merges and is spent, and a later true change is refused.
- **A row of a case with no result fails the verdict.** It reads `absent`, because a missing read is no pass. The case can be skipped or filtered out, so the line does not tell the author to delete the row.
- **A change that comes again needs two pull requests.** The first one deletes the spent row, and the second one adds it. A revert can delete the row in the same pull request.

**Time.** The verdict reads results only. An accepted result buys no time reading. Keep the accepted case in `freshRun`, so it gets its head and A/A pairs and its normal time verdict. The time of the new result counts. The hash rule of `freshRun` is per arm, so two arms with different hashes run. The test "refuses two hashes of one arm on one case, and permits other hashes for other arms" pins this rule.

## The age of a full run

A full run of a bench is expensive. After a new version of an engine, a small sample can tell if the full run still stands.

`stalenessSample` gives the sample: one case for each row with each column, for example each packer with each router. A seed selects the input of each case across the families. A new row or a new column adds cases and changes no other case.

Run each case two times on the new engine, and hash each result without its times. Then `stalenessVerdict` compares the hashes with the hashes of the full run.

```ts
import { stalenessSample, stalenessVerdict } from "@mark1russell7/rigor-bench";

const sample = stalenessSample({ rows: ["rows", "shelf"], columns: ["corners"], families: { cards: ["cards/s1", "cards/s2"] }, seed: "staleness/1" });

const verdict = stalenessVerdict(
  sample,
  sample.map((item) => ({ case: item.case, base: "h1", runs: ["h1", "h1"] })),
);

console.log(verdict.outcome); // "same"
```

- `same`: each compared case has the hash of the full run, so the full run stands for the sample.
- `changed`: `moved` names the cases with another hash. `movedRows` and `movedColumns` give the count of each row and column.
- `no read`: a case has two hashes on the same engine, a case has no result, or the full run lost a record. `lines` gives the reason.

A case over your time limit has `over: true`. The verdict counts it and does not compare it. A row that the full run does not have is in `fresh`. Give the names of the engine as `axes`. Then `uncovered` has each name that the sample does not have.

The grid is fixed, so it is not a random draw. The verdict gives no rate for the cases outside the sample. The last line of `lines` states this limit, and a page that shows the verdict also shows it.

## The stamp of the code of a run

The entry `@mark1russell7/rigor-bench/code-stamp` is for Node only. It uses the optional peer `esbuild`. Add `esbuild` to the dependencies of the caller, so that its lock file pins the version.

A run keeps a saved record when the stamp of the record equals the stamp of the run. A version number is a poor stamp. A release that changes no result throws away each record, and a change with no release keeps wrong records. The function `codeStamp` hashes what can change a result.

```ts
import { codeStamp } from "@mark1russell7/rigor-bench/code-stamp";

const stamp = await codeStamp({
  cwd: "packages/bench-of-my-repo",
  entries: ["src/runner.ts", "src/cover.ts"],
  engines: { names: ["my-engine"], lockFile: "../../pnpm-lock.yaml", importer: "packages/bench-of-my-repo" },
  dataFiles: ["corpus/corpus.json"],
  reads: ["readFileSync"],
});
```

| Part of `stamp.parts` | What it reads | A change that moves it |
| --- | --- | --- |
| `code` | The bundle of the entries after a tree shake, with the engines outside | A token that the entries reach, a new export of an entry, a rename |
| `engines` | The version and the integrity of each package in the lock closure of each engine | An engine version, a transitive package of an engine |
| `data` | The name and the hash of each file in `dataFiles` | A byte or the name of such a file |
| `bundler` | The version of `esbuild`. This part is not in the hash | A new version in the lock file of the caller |
| `node` | The Node major | Another major, which can change a float or a sort |

These changes keep the stamp: a comment, blank space, line ends, a type and a version in a package file. An export that the entries do not reach and another folder for the same files also keep it.

The same tree gives the same stamp on Linux and on Windows. A slash in an option can have either direction. The hash of a text data file reads each line end as LF, and a file with a NUL byte hashes as its bytes. So a parser that reads a line end as data can read another result with an equal stamp.

The stamp holds no computer. Each record keeps the computer as a field, because a time depends on it and a result does not.

### What a bundle cannot see

- **A file that the code reads when it runs.** The bundle holds no such file. So the function looks for the words of `CODE_STAMP_READ_WORDS` in the bundle, for example `readFileSync`, `fetch` and `process.env`. A word that the option `reads` does not state refuses the stamp, and so does a stated word that the bundle does not hold. List each file that such a read opens in `dataFiles`.
- **The name of a file that a program makes at run time.** A word tells that a read exists, not which file it opens. The list in `dataFiles` is the statement of the caller.
- **The code below an engine.** An engine stays outside the bundle, so `lockClosure` hashes the resolved closure of the engine from the lock file. The name of the engine alone is not sufficient. It reads pnpm lock files of version 9 and refuses another version.

A workspace package is not an engine: `lockClosure` refuses it, because its code enters the bundle.

### The limits of the stamp

- A rename of an identifier moves the stamp, and so does the rename of an entry file. This gives a false rerun, not a false keep.
- A top-level statement with an effect stays in the bundle when its module has no `"sideEffects": false`. A change of that statement moves the stamp, also when no result depends on it.
- A new version of the bundler that gives an equal bundle keeps the stamp and the records. A new version that gives another bundle moves `code`, so it keeps no record, also when no result can change. This gives a false rerun, not a false keep. The field `bundler` of `parts` tells the cause. A caller with long runs holds automatic updates of the bundler in its own update settings. It merges an update when its next full run starts. The read of 2026-11-05 stamped 2 real entries (17 inputs) with 8 versions of the bundler, 0.27.2 to 0.28.2. Each of the 7 steps gave an equal bundle, so 0 of 7 steps gave a false rerun. The true rate is at most approximately 35 % at 95 %, and this read is of one tree only. Also, esbuild 0.27.4 crashed on a failed build of an entry in that read. That version is outside the peer range, so the read does not count it as a false rerun.

## The stamp gate of a bench

The entry `@mark1russell7/rigor-bench/stamp-gate` and the bin `rigor-stamp` start the bench of a pull request only when the timed code changes. They are for Node only, and they use the optional peer `esbuild`, as `/code-stamp` does.

A config file names the timed code of a bench. Each path uses forward slashes. `package` starts at the root of the checkout, and `entries` and `dataFiles` start at the package folder.

```json
{ "schema": "stamp-config/1", "package": "packages/joint", "entries": ["bench/child.ts"], "reads": [], "dataFiles": [] }
```

The fields `lockFile` (the default is `pnpm-lock.yaml` at the root) and `importer` (the default is the package folder) are optional.

`configStamp` makes the stamp in two passes. The first pass keeps each dependency of the package outside the bundle, and it gives the source files of the bundle. The second pass keeps only the packages that these files import. So a lock change of a package that the timed code does not import keeps the stamp. A workspace package enters the bundle, and its code is in the stamp.

```sh
rigor-stamp stamp --config bench/stamp.json --out head.json
rigor-stamp stamp --config bench/stamp.json --root ../base --out base.json   # the merge base, installed in ../base
rigor-stamp changed --base base.json --head head.json                         # match=true or match=false to GITHUB_OUTPUT
```

A record that `changed` cannot read gives `match=true`, so the bench runs. A stamp that fails gives the exit code 1. The workflow then runs the bench too. Thus a fault can skip no bench. The action `stamp-gate` of the shared CI actions runs these steps for a pull request.

## The determinism gate

One input gives one output, on each run, in each process and on each platform. Each job hashes its outputs into one record:

```ts
const record = await outputHashes({ small: [3, 1, 2], large: rows }, layoutOf, { run: "linux-1" });
```

- Each input runs 2 times in the process, and the second round goes in the reverse order. Thus a state that stays between two runs shows in `unstable`.
- A text and bytes hash as they are. Each other output hashes as its canonical JSON, so the order of the keys does not count.

One last job reads the records of all the jobs with `readOutputHashes` and gives the gate:

```ts
const gate = determinismGate(records, { platforms: ["linux-x64-node24", "darwin-arm64-node24"] });
for (const c of gate.cases) print(determinismCaseLine(c));
```

| Outcome of an input | The rule |
| --- | --- |
| `within` | Each record has the same hash. |
| `beyond` | Two records have different hashes, one process gave two outputs, or the hash is not the hash of `expect`. |
| `cannot decide` | A record does not have the input, a stated platform has no record, or the input has fewer than 2 records. |

## The promotion test

`promotionTest` is the code of the [win test](https://github.com/mark1russell7/rigor/blob/main/docs/WIN-TEST.md): the decision that a candidate replaces the default. The default and the candidate run on each input of one corpus, so each measure gives one pair for each input:

```ts
const test = promotionTest(
  { rows, determinism: determinismGate(records), time: timeVerdict(times), timeTail: "no large input" },
  { hard: ["overlaps"], guards: [{ measure: "area" }], wins: [{ measure: "fill", better: "higher" }], medianWorse: 0.02, tailWorse: 0.1, tailShare: 0.05, gainMin: 0.05 },
);
test.decision; // "promote", "keep" or "cannot decide"
```

- The candidate promotes only when each line is `within`. One line `beyond` keeps the default.
- A fact that is not there gives `cannot decide`. Thus a time test that did not run does not promote a candidate.
- The gain needs three things: the median ratio, the sign test and the bootstrap interval. The Holm correction covers the win measures, so a long list of win measures does not make a false gain easier.
- Each input needs a value for each measure. A measure with a hole gives `cannot decide`, and the line names the first input.
- The function does not make the time verdict. The caller gives it the pooled verdict of `timeVerdict` or `pooledVerdict`, with the noise cap and the guard of the jobs.

## The evidence of a speed claim

Release notes that say "2 times as fast" need a measurement. One record `speed-evidence/1` holds the claim, the largest ratio that it permits, and the measured ratio with its interval. It also holds the A/A spread, the jobs, the CPU models and the run:

```ts
const gate = evidenceGate({ package: "@scope/scan", version: "1.4.0", notes }, files.map(readSpeedEvidence), { noiseCap: 0.1 });
```

| Outcome of a claim | The rule |
| --- | --- |
| `within` | The whole interval is at the claimed ratio or below it. |
| `beyond` | The whole interval is above the claimed ratio. |
| `cannot decide` | The claim has no evidence for this version, the measurement has fewer than 2 jobs or too much noise, or the interval holds the claimed ratio. |

Notes with no speed claim pass. `speedClaims` reads words and not the meaning, so the sentence "this is not faster" is also a claim. Write such a sentence with other words.

## The pinned input files of a gate

A gate that fetches a font or a word list from a mirror fails when the mirror is down. The entry `@mark1russell7/rigor-bench/pinned` and the bin `rigor-pinned` keep a copy of each file in a release of the repository. They are for Node only.

A manifest, for example `pinned.json`, lists the files:

```json
{
  "schema": "pinned/1",
  "repository": "owner/name",
  "store": "pinned-files",
  "files": [
    { "name": "words.txt", "url": "https://example.org/words.txt", "sha256": "<64 hex characters>", "bytes": 51200, "group": "words" }
  ]
}
```

```sh
rigor-pinned restore --group words --folder inputs     # in a gate: from the release, with no read of a mirror
rigor-pinned refresh --folder .pinned                  # after a change of the manifest: uploads the missing files
rigor-pinned refresh --folder .pinned --all            # each week: also checks each mirror
```

- `restore` checks the SHA-256 and the size of each file. A changed or missing asset is an error.
- The name of an asset starts with the hash of its bytes. Thus a new version of a file is a new asset, and an old commit restores its old file.
- `refresh` uploads only bytes with the hash of the manifest. Each bad mirror gives one error annotation and one row in the step summary, and the exit code is 1.
- `restorePinned` gives the hash and the size of each file. Keep them in the record of the run, and compare two runs with `fixtureDifferences`.
- A cache of the folder, with the hash of the manifest in its key, saves the download in the next run.

A workflow for the refresh starts on a change of the manifest and each week. The job needs `contents: write`, and only the refresh needs it:

```yaml
on:
  push: { branches: [main], paths: [pinned.json] }
  schedule: [{ cron: "17 5 * * 1" }]
  workflow_dispatch:
jobs:
  refresh:
    runs-on: ubuntu-latest
    permissions: { contents: write }
    steps:
      # The checkout and the install of the repository come first.
      - run: pnpm exec rigor-pinned refresh --folder .pinned --all
        env: { GH_TOKEN: "${{ github.token }}" }
```

## A time budget for each test file

A slow test file adds minutes to each CI run, and no test fails. The entry `@mark1russell7/rigor-bench/file-budget` holds each test file of a package to a budget in seconds. It is for Node only.

The file `test-budgets.json` of a package has the budgets. Each path is relative to the package:

```json
{
  "defaultSeconds": 60,
  "files": {
    "src/editor-browser.test.ts": { "seconds": 80, "basis": "5 CI runs: 40.0 to 60.0 s" }
  }
}
```

```ts
// vitest.config.ts
import { readFileSync } from "node:fs";
import { FileBudgetReporter, readFileBudgets } from "@mark1russell7/rigor-bench/file-budget";
import { defineConfig } from "vitest/config";

const root = import.meta.dirname;
const budgets = readFileBudgets(readFileSync(`${root}/test-budgets.json`, "utf8"));

export default defineConfig({
  test: { reporters: ["default", new FileBudgetReporter({ root, budgets, fail: process.env["CI"] === "true" })] },
});
```

- The time of a file is the time of its tests and hooks. The time of its import is in the line too, but the budget does not hold it.
- A file with no entry has the budget `defaultSeconds`. Thus a new slow file fails in the run that adds it.
- A file with a failed test is not over its budget. Its failure stops the run, and its time holds the time limits of its tests.
- Give `fail` only in CI. The load of a shared computer makes a local time unreliable.

`fileReadings` reads the times from the log of an old run, and `fileBudgetsOf` makes the budgets. A budget is the worst reading plus the spread of the readings. A budget from fewer than 5 runs has `provisional: true`.

```ts
import { fileBudgetsOf, fileReadings } from "@mark1russell7/rigor-bench/file-budget";

declare const logs: readonly string[]; // the log of each CI run

// The second argument keeps one package of a log of `pnpm -r run test`.
const budgets = fileBudgetsOf(logs.map((log) => fileReadings(log, "packages/web test:")), 60);
```

A busy computer makes each file slower, so a file can go over its budget with no new work. Give the reporter the usual times of the files, and it takes the load of the run off the time:

```ts
import { FileBudgetReporter, type FileBudgets, type UsualFileSeconds, usualFileSeconds } from "@mark1russell7/rigor-bench/file-budget";

declare const root: string;
declare const budgets: FileBudgets;
declare const lastRuns: readonly UsualFileSeconds[]; // the seconds of each file, one record for each run

const reporter = new FileBudgetReporter({ root, budgets, fail: true, usual: () => usualFileSeconds(lastRuns), nearShare: 0.75 });
```

- The load is the median of the time of each other passed file against its usual time. The file itself does not count.
- The load is from 1 to 1.6. Thus a fast run makes no budget smaller, and a change that makes each file much slower still fails.
- The load needs 8 other files with a usual time of 2 s or more. With fewer files it is 1. A usual time needs 3 runs.
- When the reader of the usual times throws, the report says so, and each time counts in full.
- `nearShare` prints a line for each file above that share of its budget. The run passes.
- `overBudgetFile` reads the file from a line of the report, also with the prefix and the colors of a log. It gives nothing for a run that only prints, because that line is not the cause of a red run.

`staleFileBudgets` gives each entry whose test file is not there. Give it the test files of the package in a unit test, so an old entry fails.

## The cost that a native frame hides

A CPU profile has a frame for each native function and for each function of Node.js. A list of the self times of your functions leaves these frames out. So a function that calls `structuredClone` on a large value looks cheap. The entry `@mark1russell7/rigor-bench/cpu-profile` gives that time to the function that calls it:

```sh
node --cpu-prof --cpu-prof-name=run.cpuprofile --cpu-prof-interval=500 work.mjs
```

```ts
import { readFileSync } from "node:fs";
import { profileCostLines, profileCosts, readCpuProfile } from "@mark1russell7/rigor-bench/cpu-profile";

const costs = profileCosts(readCpuProfile(readFileSync("run.cpuprofile", "utf8")), { fromMs: 40 });
for (const line of profileCostLines(costs)) process.stdout.write(`${line}\n`);
// cpu-profile:  41.4%  self 0.6 ms, hidden 174.4 ms (structuredClone 174.4 ms), samples 299  copyAll work.mjs:3
```

- `selfMs` is the time in the code of the function. `hiddenMs` is the time below it in frames that are not your code, and `hidden` names them.
- The option `own` tells which files are your code. With a rule that refuses `node_modules`, a function also gets the time of the packages that it calls.
- The parts of a window add up to its time: the functions, the garbage collector, the program, the idle time and the rest.
- `fromMs` and `untilMs` select a window. A process has a start that is not the work under test.
- Read `samples` before you compare two profiles. A window of 10 ms with a sample for each millisecond has approximately 10 samples, so one sample is 10% of it.
- A profile tells where the time goes. A paired run tells if a change made the code faster.

## The bytes that a piece of work allocates

The heap size falls at each garbage collection, so two heap sizes do not give the cost of a piece of work. V8 also counts each byte that it allocates, and that count only grows. The entry `@mark1russell7/rigor-bench/allocated` reads it, for Node only:

```ts no-run
import { allocatedBy, allocatedSkip } from "@mark1russell7/rigor-bench/allocated";

test("a row costs 200 bytes or less", { skip: allocatedSkip() }, () => {
  const { bytes } = allocatedBy(() => parseRows(text));
  assert.ok(bytes / 100_000 <= 200);
});
```

- Node.js gives the count from version 26. On an older version, `allocatedTotal` and `allocatedBy` throw a `NoAllocatedCountError`. Without this check, the difference is `NaN`, and a record is wrong with no fault.
- `allocatedSkip()` gives the reason to skip a test on an older version. In CI it gives false, so the gate fails there and does not go away.
- A read allocates some tens of kilobytes, and `readBytes` gives that cost. `allocatedBy` takes it off. Repeat small work, so that its bytes are much more than `readBytes`.
- The count leaves out the memory outside the heap, for example the bytes of a `Buffer`. It is the count of one thread.
- Other work of the thread counts too. Do not start two reads at one time.

## The time window of each failed test

A runner of suites can pause a job on a shared computer. A test that a pause cuts can pass its time limit with no fault of its own. The entry `@mark1russell7/rigor-bench/test-failures` gives the window of each failed test, so the runner can compare it with the pauses. It is for Node only.

The environment variable `RIGOR_TEST_FAILURES` gives the path of the report. With no variable, a reporter writes nothing.

```sh
node --test --test-reporter=@mark1russell7/rigor-bench/test-failures --test-reporter-destination=stdout
```

```ts
// vitest.config.ts
import { failureReporter } from "@mark1russell7/rigor-bench/test-failures";
import { defineConfig } from "vitest/config";

export default defineConfig({ test: { reporters: ["default", failureReporter()] } });
```

- Each vitest process writes its own file. `readFailureReport(path, processes)` joins them, and removes them.
- The read is `undefined` when a file is missing, and when a run did not end. Such a run settles nothing.
- A time-out has the kind `testTimeoutFailure`. A failed import and an error outside each test are failures too.
- A run with a name filter exits with 0 when the filter matches no test. So use `ranEach(named, passed)` for a second run, not the exit code.

## Run cases with a time budget

The entry `@mark1russell7/rigor-bench/supervise` starts child processes, so it is for Node only.

The function `superviseCases` holds each case to a time budget. Code that does not return cannot stop itself, so the cases run in a child process and a hard stop ends the child.

```ts
import { startSupervisedProcess, superviseCases } from "@mark1russell7/rigor-bench/supervise";

const result = await superviseCases({
  cases: [{ id: "a", budgetMs: 300_000, groups: { "": "router-1" } }],
  progressFile: "out/progress.ndjson",
  start: (left) => startSupervisedProcess([process.execPath, "run-cases.js", ...left]),
  onEnd: (end) => writeRecord(end),
});
```

The child calls `caseProgress(file).start(id, stage)` before each stage, and `end(id)` after the result is on the disk.

- A stage over its budget gives `over-budget`. This time is a lower bound, so a statistic treats it as censored, not as a value. The next child runs the cases that are left.
- After 2 overruns in one group (the option `overruns`), each other case of the group gives `not-run`, with the ids of the 2 overruns. When cases have a `rank`, for example an input size, the count is for each rank. The stop is for that rank and above, and a smaller rank goes on. An overrun is measured, and a skip is not. Keep these tags different.
- An overrun counts for the group of its stage only. A slow router thus does not count against the packer of its cases.
- A case in `done` does not run, so a resume runs no case two times.
- The option `earlier` takes the ends of a stopped run. Its overruns count for their groups, so a stop and a resume give the same ends as a run with no stop. Keep each case in `cases`, and put the ids of the finished cases in `done`.
- Only an overrun starts a new child, so the other cases keep the process and the caches of a normal run.
- A case can end between a read of the file and the stop. That case has its result, so it does not get a tag.
- Each poll reads only the new bytes of the progress file, in chunks of 65,536 bytes. A line with no line end waits for the next poll.
- A line that is not an event stops the child. The error is a `SyntaxError` with the fields `file`, `line`, `fault` and `start`. The fault is `not-json`, `not-event` or `too-long`, for a line of more than 1,048,576 code units.

The callback `onEnd` writes the record of each tag. The callback `start` can also repair a file that a stop cut.

## The size rung of each reader

A reader of an output that grows reads it in chunks. Thus the size of the output does not stop the reader. The table gives the size where each reader of this package fails, and the limit that a test sets small.

| Reader | Input | The read | The size where it fails | The limit of a test |
| --- | --- | --- | --- | --- |
| `superviseCases` | The progress file of the child | The new bytes of each poll, in chunks of 65,536 bytes | A line of more than 1,048,576 code units gives `too-long`. The size of the file has no limit. | The chunk size and the longest line of the reader |
| `startProcess`, thus each child of `/fresh` | The standard output and the standard error of a child | Each chunk of the pipe, then one text at the end | More than `maxBuffer` bytes in one stream stops the tree of the child, and `error` tells the limit. The default of `/fresh` is 16 MiB. | `maxBuffer` |
| `eventProbe` with `deopt: true` | The deopt trace of V8 | The new bytes of each mark, in chunks of 65,536 bytes | The size of the trace has no limit. | The chunk size of the counter |
| `codeStamp` and `rigor-stamp` | Each file of `dataFiles` | Chunks of 65,536 bytes into an incremental SHA-256 | The size of a file has no limit. | The chunk size of the hash |
| `codeStamp` and `rigor-stamp` | The lock file | Chunks of 65,536 bytes, one line at a time | A line of more than 1,048,576 code units. The size of the file has no limit. | The chunks of the reader |
| `checkFixtures`, and `freshArms` with `fixtures` | Each fixture file | Chunks of 65,536 bytes into an incremental SHA-256 | The size of a file has no limit. | The option `read`, which can give chunks of any size |
| `rigor-gate-line` | The JSON document of the reads | Chunks of 65,536 bytes, then one text for `JSON.parse` | More than `GATE_LINE_MAX_LENGTH` UTF-16 code units, the string limit of V8: 536,870,888. The exit code is 2, and the reason tells the limit. | `maxLength` |
| `rigor-gate-line --reads` | The reads, one JSON object on each line | One line as text, and each read as an object | A line of more than 1,048,576 UTF-16 code units. The exit code is 2, and the reason tells the limit. | None. The record file is still one JSON text. |

The tests feed each chunked reader chunks that end inside a character and inside a line. A procedure does not wrap these readers. They are plain functions and bins.

## The pooled verdict

`pooledVerdict` gives the verdict of the records of all jobs together:

```ts
const v = pooledVerdict(
  jobs.map((j) => ({ job: j.job, candidate: j.pairs["new"], aa: j.pairs["old~aa"] })),
  { margin: 0.05 },
);

v.outcome;                                        // the pooled outcome, or "cannot decide" when a job decides the opposite direction
v.jobs;                                           // the verdict of each job alone
v.opposed;                                        // the jobs against the pooled direction
v.trimmed;                                        // the records that balanceOrders removed
```

- The function merges the records, and balances the merged records with `balanceOrders`. A caller cannot pool records without a turned order.
- The verdict of each job uses the same options as the pooled verdict.
- A job with `cannot decide` or `same` does not change the outcome. Only a job with `faster` against a pooled `slower`, or the reverse, makes the outcome `cannot decide`.
- A pooled `same` stays `same`, also with a job that gives `slower` or `faster`. Only the opposite direction opposes.
- Each record with a field `job` has the label of its job, or `pooledVerdict` stops with an error.
- A job can give its `skipped` list from `freshRun`. `pooledVerdict` then removes each skipped case from all jobs, and `dropped` lists these cases.
- Two jobs with a record of one case and one round are an error. Set `roundOffset` of each job.
- `armVerdicts` gives the verdict of each candidate pair of one run against its A/A pair.

`poolRecords` makes the pool. It does the checks, the removal of the skipped cases and the balance of the list above. `pooledVerdict` and `pooledLimitVerdict` use it, so the two verdicts have one pool.

### The pooled limit verdict

A speed gate on limits over a CI matrix needs `pooledLimitVerdict`:

```ts
const v = pooledLimitVerdict(jobs, { limit: 2 });

v.outcome;                                        // the pooled outcome, or "cannot decide" when a job gives the opposite outcome
v.pooled;                                         // the limitVerdict of the merged records
v.jobs;                                           // the limitVerdict of each job alone
v.opposed;                                        // the jobs against the pooled outcome
```

- The pool of one job gives the `limitVerdict` of that job.
- A job with `beyond` against a pooled `within`, or the reverse, makes the outcome `cannot decide`. Thus a job past the limit stops a gate that needs `within`.
- A job with `cannot decide` does not change the outcome.

## The noise cap and the pooled band

Two options of `timeVerdict` keep a noisy run from a decision. Both are off by default, so the output stays the same as in 0.1.0.

The option `noiseCap` caps the A/A spread of the run. The spread is the quantile `spreadLevel` (default 0.9) of `abs(log(ratio))` over the A/A cases. Above the cap, the outcome is `cannot decide`:

```ts
const v = timeVerdict(records, aaRecords, { noiseCap: 0.06 });

v.noise;                                          // { spread, cap, noisy, aaMedian, biased }
v.reason;                                         // the spread, the cap and the outcome without the cap
```

Since 0.2.0, the noise cap also examines the bias of the A/A arm. An A/A median ratio out of `[exp(-noiseCap), exp(noiseCap)]` gives `cannot decide`. A bias of this size comes from the order or from the arm slots, not from the candidate. With a `spreadLevel` of 0.5 or more, a biased run is also noisy. More than half of its A/A cases are out of the cap. Thus the bias check decides alone only below the level 0.5. The fields `aaMedian` and `biased` keep the facts of the check.

The option `pool` gives a band from the A/A records of earlier quiet runs, with a floor. The caller keeps the pool, for example in a file of the repository:

```ts
const pool = { records: quietAaRecords, floor: Math.log(1.05) };   // each run has its own case names
const v = timeVerdict(records, aaRecords, { noiseCap: 0.06, pool });

v.band;                                           // the pooled band: its noise is at least the floor
v.pool;                                           // { cases, runs, spread, floor, pooled }
```

- The noise of the pooled band is the larger of the floor and the spread of the pooled cases. The floor and the noise are on a log scale.
- With fewer pooled cases than `minimum` (default 5), the band uses the floor alone.
- The option `run` gives the run of each record, so `v.pool.runs` counts the runs. The cases of one run share one runner, so they are not independent.
- The pooled band replaces the band of the run in the rule `band` and in `comparison`.
- The rule `difference` uses the larger of `margin` and the noise of the pooled band as its margin.
- The run still needs its own A/A arm of 5 cases or more. The noise cap uses that arm.

For a fixed limit, for example 1.10 against a fixed base, use `limitVerdict`. With few rounds and a limit on a high value of each case, use `tailLimitVerdict`.

## A verdict for each case

`timeVerdict` gives one verdict over all cases. A change can make one case slower and another case faster. `pairedCaseVerdicts` then gives a verdict for each case from its rounds:

```ts
const cases = pairedCaseVerdicts(records, aaRecords, { margin: 0.05 });

cases[0].outcome;                                 // "faster", "slower", "same" or "cannot decide"
cases[0].low;                                     // the ends of the interval of the ratio
```

- In a round, the two pairs share the process of the base. The value of a round is `log(b / a)` of the candidate minus `log(b / a)` of the A/A pair. Thus the noise of the base goes out.
- The interval is the order-statistic interval of the median, with no random numbers. The level 0.95 needs 6 rounds or more.
- A round that only one pair has gives no value. The field `pairs` counts the values.
- The level is for one case. For a family of cases, give the level `1 - 0.05 / cases`.

Rounds of one job share one computer. More rounds do not make a difference between jobs smaller. For records of many jobs, use `jobCaseVerdicts(jobs)`:

- Each job gives one value for each case: the median of its paired rounds. The interval is the t interval over the jobs, so it holds the variance between jobs. It needs 2 jobs or more.
- `biased` names each case whose A/A pair is off 1 in most jobs. The verdict keeps such a case, and its reason tells the bias.

In 100 seeded benches of 6 jobs, one of the 3 cases had an A/A copy with a shift that changed from job to job. The test `case-verdicts.test.ts` holds that `jobCaseVerdicts` gives less than half of the false decisions of the pooled rounds. It names the case in more than 90 benches.

## The bias of the A/A arm

One run cannot show a small bias. At a noise of 0.1 in 5 rounds, the A/A median of 20 cases has an sd of approximately 0.022. The option `bias` tests the pooled A/A records of earlier runs:

```ts
const v = timeVerdict(records, aaRecords, { bias: { records: earlierAaRecords } });

v.bias;                                           // { outcome, cases, minimum, limit, shift, low, high }
```

- The limit is `biasShare` (default 0.5) times the margin of the verdict. The interval is the order-statistic interval of the pooled A/A median.
- The pool is `biased` when the interval does not hold 0 and an end of it is past the limit. The verdict is then `cannot decide`.
- The pool needs 400 cases (`BIAS_POOL_CASES`), for example 20 runs of 20 cases. A smaller pool gives `no bias verdict`, and the outcome does not change.
- At this size, the test flags a shift of 0.6 of the margin in 0.8 or more of 200 seeded pools. It refuses an honest pool at most at the miss rate of the interval, also at the margin 0.

`caseBias` tests each case over the jobs. A job is off when the interval of its A/A rounds is wholly out of `band` (default 0). A case is `biased` when more than half of 3 jobs or more are off. The two sides count together, because a bias can change its sign from job to job.

## The outcomes

| Outcome | The rule `difference` (the default) | The rule `band` |
| --- | --- | --- |
| `same` | The interval is in `[exp(-margin), exp(margin)]`. The default margin is 0.05. The rule examines this outcome first. | The interval is in the band. |
| `faster` | The whole interval is below 1, and it is not in the margin. | The interval of the median ratio is below the band. |
| `slower` | The whole interval is above 1, and it is not in the margin. | The interval is above the band. |
| `cannot decide` | The interval holds 1 and crosses the margin. | The interval crosses an end of the band. |

Both rules give `cannot decide` when the A/A arm has fewer than 5 cases, or when the candidate has no cases. With `noiseCap`, an A/A spread of the run above the cap also gives `cannot decide`. So does an A/A median ratio of the run out of the cap.

Since 0.2.0, the rule `difference` examines the margin before 1. An interval in the margin is `same`, also when it is wholly below 1. An example is the interval `[0.96, 0.98]` with the margin 0.05: it is `same`, and 0.1.2 gave `faster`. An interval below 1 that crosses `exp(-margin)` is still `faster`. With the margin 0, each outcome stays the same.

## The power test

`verdictPower` drew 200 seeded benches for each cell. Each case had 5 rounds. The log time of each arm in each round had a normal noise of 0.1. The bootstrap had 1000 runs.

| Rule | Cases | Finds a true speedup of 7% | Calls that speedup `same` | False `faster` or `slower` on equal arms |
| --- | --- | --- | --- | --- |
| `band`, kind `case` | 5 | 0.025 | 0.185 | 0 |
| `band`, kind `case` | 10 | 0 | 0.515 | 0 |
| `band`, kind `case` | 20 | 0 | 0.755 | 0 |
| `band`, kind `median` | 5 | 0.025 | 0.22 | 0 |
| `band`, kind `median` | 10 | 0.045 | 0.1 | 0 |
| `band`, kind `median` | 20 | 0.22 | 0.035 | 0 |
| `difference` | 5 | 0.235 | 0 | 0.04 |
| `difference` | 10 | 0.44 | 0 | 0.045 |
| `difference` | 20 | 0.71 | 0 | 0.04 |

The rule `band` compares an interval with a band of the same noise, so it needs a change of approximately twice that noise. With the kind `case`, it also calls a real speedup `same`. Thus `difference` is the default. Its false rate is near the 5% of a two-sided interval of level 0.95. A change of 7% needs approximately 20 cases for a power of 0.7.

Since 0.2.0, `verdictPower` takes `same` as the true outcome of a ratio in the margin of the rule `difference`. The cells of the table stay, because the ratio 0.93 is out of the margin 0.05.

## A family of cases

A run reads many cases, and each case has its own interval. With no correction, the chance of one false `slower` case grows with the count of cases. At 16 cases and 0.025 for each side, this chance can be 1 - 0.975^16, approximately 0.33. With the option `pValues`, a time verdict of the rule `difference` gives `pSlower` and `pFaster` from the draws of its interval. Its outcome does not change, and the option is off by default. `familyRead` reads a family as a report:

- **Holm** (Holm, 1979) keeps a `slower` case only when the Holm correction over the cases rejects its side at `level` (default 0.025).
- **Each job** keeps a `slower` case of a pooled verdict only when each job gives `slower` alone.
- **Each job and Holm** keeps a case only when both reads keep it.

The per-job interval of the rule `difference` is a percentile bootstrap of the difference of two medians. On equal arms with 12 rounds, it holds the true value in 0.96 to 0.97 of the samples at the level 0.95. A side reads `slower` in approximately 2 % of the cases, not the nominal 2.5 %. The interval is approximately 6 % too wide. The option `calibrated` of a time verdict applies `medianDifferenceShrink` (0.93) of rigor-statistics to the interval and to `pSlower` and `pFaster`. The option is off by default, so each result stays the same. It does not change the rule `band`. The A/A coverage flip is in `median-difference-coverage.test.ts` of rigor-statistics.

`familyPower` with `calibrated: true` and the settings of the table below (100 families for each row, 2000 runs) gave these shares. The first case read `slower`:

| Ratio of the first case | Read | No `calibrated` | `calibrated` |
| --- | --- | --- | --- |
| 1.015 | no correction | 0.8 | 0.84 |
| 1.015 | Holm | 0.34 | 0.44 |
| 1.015 | each job | 0.28 | 0.34 |
| 1.02 | no correction | 0.97 | 0.99 |
| 1.02 | Holm | 0.77 | 0.85 |
| 1.02 | each job | 0.59 | 0.66 |
| 1.025 | Holm | 0.95 | 0.97 |
| 1.025 | each job | 0.87 | 0.91 |

At the ratio 1, the shares of families with a false `slower` are 0.29 with no correction and 0.05 with Holm. They are 0.02 with each job and 0.01 with each job and Holm. Without `calibrated`, the four shares are 0.28, 0.01, 0 and 0. Each share comes from 100 families, so its standard error is near 0.05. With Holm, the smallest slowdown read in 80 % or more of the families is 2 % with `calibrated`. Without it, the value is 2.5 %. A run with more families belongs in CI.

The smallest p of a bootstrap is 1 / (finite + 1). The first step of Holm is `level` over the count of cases. With too few runs, no case can pass that step, and `familyRead` prints a line that says so. At 16 cases, the first step is approximately 0.0016, so give the bootstrap more than 640 runs. The default is 10 000.

`familyPower` drew 100 seeded families for each row. Each family had 16 cases, with 12 rounds in each of 2 jobs. The log time of each arm had a normal noise of 0.01. The margin was log(1.015), and the bootstrap had 2000 runs. The first case had the ratio of the row, and the other cases had the ratio 1.

| Ratio of the first case | Read | Families with a false `slower` | First case read `slower` |
| --- | --- | --- | --- |
| 1 | no correction | 0.28 | 0.02 |
| 1 | Holm | 0.01 | 0 |
| 1 | each job | 0 | 0 |
| 1 | each job and Holm | 0 | 0 |
| 1.015 | no correction | 0.26 | 0.8 |
| 1.015 | Holm | 0.01 | 0.34 |
| 1.015 | each job | 0 | 0.28 |
| 1.015 | each job and Holm | 0 | 0.23 |
| 1.025 | no correction | 0.26 | 1 |
| 1.025 | Holm | 0.01 | 0.95 |
| 1.025 | each job | 0 | 0.87 |
| 1.025 | each job and Holm | 0 | 0.87 |

The smallest slowdown read in 80 % or more of the families is 1.5 % with no correction, and 2.5 % with each other read. At 2 %, the shares are 0.97, 0.77, 0.59 and 0.56.

This model has no shift between the jobs, so the read of each job has its best case. The option `jobShift` adds a shift to the candidate of each job. The rows below use the shift 0.0066 for each job, with the other settings of the table above.

| Ratio of the first case | Read | Families with a false `slower` | First case read `slower` |
| --- | --- | --- | --- |
| 1 | no correction | 0.48 | 0.04 |
| 1 | Holm | 0.1 | 0.01 |
| 1 | each job | 0.04 | 0 |
| 1 | each job and Holm | 0.02 | 0 |
| 1.025 | no correction | 0.46 | 0.98 |
| 1.025 | Holm | 0.09 | 0.93 |
| 1.025 | each job | 0.04 | 0.74 |
| 1.025 | each job and Holm | 0.02 | 0.74 |
| 1.03 | each job | 0.04 | 0.9 |

With this shift, the smallest slowdown read at 80 % is 2 % with no correction, 2.5 % with Holm, and 3 % with each job. A shift also adds false `slower` cases, because the candidate of a job is then not equal to its baseline.

A slowdown below the smallest slowdown at 80 % often reads `same` or `cannot decide`. Give this number beside the margin of a bench, because together they set what the bench can find.

## The memory bandwidth of a computer

`measureBandwidth` of the entry `./bandwidth` gives the copy bandwidth of a computer, in bytes per second, at each count of threads. The speed of some jobs follows the memory bandwidth. An example is the answer of a language model on a CPU.

- Each lane is one worker with its own two buffers. All lanes copy at the same signal, and the slowest lane gives the time of the round.
- A copy reads the buffer and writes it, so it moves two times its size, as STREAM counts it.
- The record gives the median of the rounds at each count of threads, with the bootstrap interval of rigor-statistics. The field `best` is the level with the largest median.
- Give a buffer larger than the last cache level. The default is 64 MiB. One thread often does not fill the memory bus, so the default counts of threads are 1, 2 and 4.
- The entry imports no Node module. `browserLanes()` makes each lane a `Worker` of a Blob URL. The entry `./bandwidth/node` adds `nodeLanes()`, with `worker_threads`.

```ts
import { measureBandwidth, nodeLanes } from "@mark1russell7/rigor-bench/bandwidth/node";

const record = await measureBandwidth(nodeLanes(), { threads: [1, 2, 4] });
record.best.bytesPerSecond; // the largest median, for example 2.1e10
```

A shared runner is noisy. Its test checks only that the value is in a sane range, and that the interval holds the median. It is not a speed gate.

## The compute rate of a computer

`measureCompute` of the entry `./compute` gives the rate of int8 multiply-adds of a computer, in operations per second, at each count of threads. The decode of a quantized language model on a CPU has two limits: this rate and the memory bandwidth. The slower limit sets the speed.

- Each lane is one worker with two int8 vectors of 16384 values. The vectors stay in the cache, so the probe measures the cores, not the memory.
- The sum of each dot product goes into the next dot product, so an engine cannot skip the work.
- The lanes are the lanes of `./bandwidth` with the kernel `COMPUTE_LANE_SOURCE`. Give it to `browserLanes(scope, COMPUTE_LANE_SOURCE)` or to `nodeLanes(COMPUTE_LANE_SOURCE)`.
- The kernel is plain JavaScript, with no SIMD. Thus the rate compares the cores of two computers. It is not the rate of a native SIMD kernel.
- The kernel `COMPUTE_SIMD_LANE_SOURCE` uses WebAssembly SIMD. It widens int8 values to int16 and uses `i32x4.dot_i16x8_s`, as the WebAssembly builds of `llama.cpp` do.
- The SIMD kernel gives the same sums as the plain kernel. Its length must be a multiple of 16.
- `WebAssembly.validate(new Uint8Array(COMPUTE_SIMD_WASM))` tells if an engine has WebAssembly SIMD. A page needs `'wasm-unsafe-eval'` in its `script-src`.

```ts
import { nodeLanes } from "@mark1russell7/rigor-bench/bandwidth/node";
import { COMPUTE_LANE_SOURCE, measureCompute } from "@mark1russell7/rigor-bench/compute";

const record = await measureCompute(nodeLanes(COMPUTE_LANE_SOURCE), { threads: [1, 2, 4] });
record.best.opsPerSecond; // the largest median, for example 4e9
```
