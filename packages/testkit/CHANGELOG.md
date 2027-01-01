# @mark1russell7/rigor-testkit

## 0.3.24

### Patch Changes

- b305cb5: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.23

### Patch Changes

- c4a11ac: The release train: the ranges of @mark1russell7/files change to a version outside the old range.

## 0.3.22

### Patch Changes

- 41a887f: `unawaitedProperties` follows a list of functions that a caller gives to a function, for example `await runAll(rows)`, and one row, for example `await runOne(row)`. It also follows the rows that `ps.map((p) => ({ run }))` makes, and a pattern of a list, for example `const [first, ...others] = rows`. A row of `it.each` that is a list gives each element to its own parameter. A `describe` of `vitest` or `node:test` waits for its callback, so the check accepts a property there. Before, it reported each of these forms, also when the code waited. PATCH: no change of the public API.

## 0.3.21

### Patch Changes

- 0d104a5: `unawaitedProperties` follows a function in a list, for example `for (const row of rows) await row.run()` and `Promise.all(rows.map(async (row) => row.run()))`. Before, it reported each such function, also when the code waited for it. It reports a lost promise at the call of the function. PATCH: no change of the public API.

## 0.3.20

### Patch Changes

- 4d6c119: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.3.19

### Patch Changes

- 8c3f856: The entry `/rigs` uses `combinations` and `coveringSubset` of `@mark1russell7/rigor-generators` in place of a local copy. Its results do not change. PATCH: no change of the public API.
- Updated dependencies [8c3f856]
  - @mark1russell7/rigor-generators@0.3.1

## 0.3.18

### Patch Changes

- Updated dependencies [43be5d7]
- Updated dependencies [43be5d7]
  - @mark1russell7/rigor-generators@0.3.0
  - @mark1russell7/rigor-statistics@0.2.53
  - @mark1russell7/rigor-chaos@0.5.5

## 0.3.17

### Patch Changes

- bfbab93: `unawaitedProperties` follows three more forms of a property test: a function that an object holds, a promise with `then(ok, failed)`, and a function that a test imports by the name of a package of the folder. The object can also be the result of a function. A lost promise is now at the call in the test, and an awaited one is no finding. `unawaitedPropertiesOf` takes each `package.json` in its record. When the second function of `then` does nothing, the check still reports the lost failure.
- Updated dependencies [bfbab93]
  - @mark1russell7/rigor-statistics@0.2.52

## 0.3.16

### Patch Changes

- 82b7f23: New helpers for the runs of tests. `tempFolders` (entry `/temp-folders`) gives temporary folders that go away at the end of each test. `waitUntil` (entry `/wait-until`) waits until a condition holds, and its error has the last value. `fakeFetch` (entry `/fake-fetch`) gives scripted answers and keeps a record of each call. The entry `/child` gets `startChild`, `childGroup` and `reservePort`. `stopAll` of a group of child servers now also stops a server that is not ready.

## 0.3.15

### Patch Changes

- 7484588: The release train: the ranges of @mark1russell7/files change to a version outside the old range.

## 0.3.14

### Patch Changes

- 97ff5fc: The gate probe of a rig map reads the action `changes` for each job. Before, one job with this action gated each job of its workflow, so a gate that starts on each pull request looked like no gate.

## 0.3.13

### Patch Changes

- e3187a2: The new entry `/awaits` finds each property test whose promise no code waits for. With `fast-check` 5, such a test passes with no check. `unawaitedProperties` reads the files of a folder and gives the file and the line of each place, and `unawaitedPropertiesOf` does the same for sources in memory. PATCH: new exports before 1.0.0.

## 0.3.12

### Patch Changes

- de53aef: The entries `/model`, `/metamorphic`, `/arbitrary` and `/property-limit` work with `fast-check` 5 and with `fast-check` 4. The peer range is `^4.0.0 || ^5.0.0`. No export changes, and with version 4 the types stay the same.
  
  With `fast-check` 5, `fc.assert` always gives a promise. Thus `runModel` and `checkRelations` also give a promise there, and a test must wait for it: `await runModel(...)`. With version 4, they throw at once, as before.
  
  The time limit of `/property-limit` is a global plugin with `fast-check` 5, because version 5 removed the parameter `interruptAfterTimeLimit`.
  
  With both versions, an error that `change` or `param` of a relation throws is now a break of that relation. The other relations still get their check.

## 0.3.11

### Patch Changes

- 70f1ced: The release train: the ranges of @mark1russell7/files change to a version outside the old range.

## 0.3.10

### Patch Changes

- fa8dc36: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.9

### Patch Changes

- aad967e: The entry `/otel` has the new function `metricPointsOf`. It gives the data points of a metric exporter of the program under test, in the form of `metricPoints()` of the capture.
- aad967e: An element of the page of `/document` has the new property `selectedIndex`. It gives and sets the place of the selected option of a `select`, also when two options have equal values.
- aad967e: The entry `/run-guards` has the new function `stepTimes`, and `limitedTry` has the new optional field `times`. They sum the time of each step over the tries of a test file, and `line()` gives the sums for a log, the longest first.
- Updated dependencies [aad967e]
  - @mark1russell7/rigor-statistics@0.2.51

## 0.3.8

### Patch Changes

- 7a9e42d: The release train: the ranges of @mark1russell7/files change to a version outside the old range.

## 0.3.7

### Patch Changes

- 4b21767: `getComputedStyle` of the page of `/document` gives each value also as a field, for example `colorScheme`. Before, a field had the value `undefined`, so a component that reads the color scheme of the page took a wrong branch with no error.

## 0.3.6

### Patch Changes

- b643655: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.5

### Patch Changes

- 1791ce8: New entry `/network-quiet`: `watchNetwork` waits until a page has no open request, and it leaves out the streams that the caller names. At the limit, `NetworkBusyError` gives the open requests.
  
  New entry `/otel-active`: `startCapture` starts a telemetry capture with the async context and the propagator of a host. It throws when a global part is already set, because the capture then stays empty.

## 0.3.4

### Patch Changes

- 65eddea: New entries for tests of browser code in Node.js, with no dependency:
  
  - `/document`: `openTestPage` opens a small page with its tree, events, focus, forms, shadow roots, observers and frames. `left` counts what a component leaves in the page.
  - `/indexed-db`: `fakeIndexedDb` is a store in memory with versions and transactions that undo their writes. `fakeLocks` gives the locks of each tab.
- 65eddea: New entries for the runs of a test program:
  
  - `/clock-shift` moves all clocks of a process by some days: `Date`, the file times and the dates of git. The preload `/clock-shift/setup` does it in each Node.js process of a command, so a run finds a test that depends on the day.
  - `/run-guards` refuses the fetches that a test must not start, counts the flushes to the disk, removes the export settings of OpenTelemetry, and limits a try with no answer.
  - `/program-faults` applies a fault plan of rigor-chaos to a fake program.
  
  New functions of other entries: `importCommits`, `remoteOf` and the option `config` of `/git-fixture`, `traceGitStarts` and `startListProblems` of `/process-starts`, and `shardFromEnv` and `markedCaseShare` of `/test-plan`. `commitOf` of `/git-fixture` also reads a packed ref with no git start.
- Updated dependencies [65eddea]
- Updated dependencies [65eddea]
  - @mark1russell7/rigor-statistics@0.2.50

## 0.3.3

### Patch Changes

- 815c85b: The README gives the bytes of a bundle with one import, for a build with one file and for this build. The level is PATCH: only the docs and the tests change.
- Updated dependencies [815c85b]
- Updated dependencies [815c85b]
  - @mark1russell7/rigor-generators@0.2.13
  - @mark1russell7/rigor-chaos@0.5.2
  - @mark1russell7/rigor-proxy@0.5.5

## 0.3.2

### Patch Changes

- 5457322: The new entry `/screen` checks the layout width of a page before a screenshot. `expectScreenWidth` rejects when `innerWidth` is not the width that the check asked for, and `screenWidthFaults` reads a report. PATCH: a compatible feature before 1.0.0.
- 5457322: A scripted reply with a `stopAfter` of the count of its parts or more keeps the connection open and does not end the reply. Before, the server ended this reply. PATCH: a bug fix.
- 5457322: A WebSocket route of the scripted server with a step `end` and then a step `destroy` closes the connection. Before, Node.js refused the reset, the record had no `closedAt`, and the socket of the server stayed open. The routes use `resetSocket` of `@mark1russell7/rigor-proxy`. PATCH: a bug fix.
- Updated dependencies [5457322]
- Updated dependencies [5457322]
- Updated dependencies [5457322]
  - @mark1russell7/rigor-proxy@0.5.4
  - @mark1russell7/rigor-statistics@0.2.49

## 0.3.1

### Patch Changes

- ea13d85: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.3.0

### Minor Changes

- dca6171: `metricPoints()` of `captureTelemetry` gives the `type` and the `value` of each point, not only its name and its attributes. The value of a counter or a gauge is a number. The value of a histogram has the count, the sum, the smallest and largest value and the buckets. `OtelMetricPoint` is now a union on the field `type`, with the parts `OtelNumberPoint`, `OtelHistogramPoint` and `OtelExponentialHistogramPoint`.
  
  To move: a test that compares a whole point with `toEqual({ name, attributes })` adds `type` and `value`, or it uses `toMatchObject`. MINOR: before 1.0.0, a change that such a test sees raises MINOR.

### Patch Changes

- Updated dependencies [7321567]
  - @mark1russell7/rigor-statistics@0.2.48

## 0.2.23

### Patch Changes

- efb988a: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.2.22

### Patch Changes

- 0dce417: `planTests` places the tests by their work. The work of a test that runs alone is its time multiplied by the workers of the job. Before, the order counted only the time, so a plan with such tests could have a slowest job that was too long.

## 0.2.21

### Patch Changes

- cd14070: The entry `/test-plan` plans the CI jobs of a test suite from the measured time of each test, and selects the tests that a change reaches. The entry `/test-plan/vitest` has the sequencer for vitest. The entry `/warm-pool` keeps browsers, servers and containers warm from test to test. `startChildServer` also reads the port of a child that writes its lines with colors.

## 0.2.20

### Patch Changes

- 6556c10: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.2.19

### Patch Changes

- 27852db: The new entry `/http-peer` starts a scripted server of the entry `/http` in another process, for example in a container. `startRemotePeer` sends the script of one case to a control server, and reads the records of the peer from it. The new bin `rigor-peer` is the control server as a program.

## 0.2.18

### Patch Changes

- bf68799: The new entry `/flip` and the new bin `rigor-flip` run the flip test of a gate. The clean copy must pass, and each fault must turn the check red for the reason that the fault states. A check that is red for any other reason, for example a crash, does not hold. PATCH: a new entry and a new bin before 1.0.0.
- 16f9520: Each square of `rigMatrix` in the entry `/rigs` has the new field `missing`. For an infeasible pair, it names the traits that a value of the pair needs and that no value gives. A page or a ladder can then tell why a square is impossible, with no trait join of its own. PATCH: a new field of a result, before 1.0.0.
- 79fa792: The entry `/folder-fixture` has `folderFixture`. A test file copies a folder tree one time. After each test, `undo` puts back each file that the test changed or removed, and removes each new entry. The undo finds the changes by kind, size, modification time and mode, and by a hash for a file with a time near the copy. Its copy grows with the writes of a test, not with the size of the tree. The fixture sends spans, metrics and log records through the global OpenTelemetry API. PATCH: a new entry, before 1.0.0.
- 79fa792: The new entry `/outcome-pins` holds the outcome of each known fail of a suite. `holdOutcomePins` fails when a known fail changes its outcome, and `pinsFromRuns` makes the pins from the reports of CI runs. PATCH: a new entry that is backward compatible, before 1.0.0.
- 79fa792: The option `baggage: "none"` of `propagationGate` is for a server that takes no caller baggage. The gate then sends no value and checks only the `traceparent`: the span and the log record of the handler are in the trace of the client, and a call to a third party from the handler has a `traceparent` with the same trace id. The check that a third-party call has no `baggage` header stays. PATCH: a new optional option with a default that keeps the old behavior, before 1.0.0.
- 79fa792: New entry `/property-limit` and setup file `/property-limit/setup`. They set `interruptAfterTimeLimit` and `markInterruptAsFailure: true` in the global configuration of fast-check, so a property that runs too long gives a failed test and not a CI time-out. This also stops the shrink of a failing property. The limit is 10000 ms by default, and `RIGOR_PROPERTY_TIME_LIMIT_MS` sets it. PATCH: a new entry that changes no old export, before 1.0.0.
- 79fa792: `runToStop` reads the progress file of its child line by line, so the count of the stop points has no limit. The bin `rigor-rigs` takes files of up to 128 MiB, and an output over the limit gives an error that names the limit. `@mark1russell7/text` is a new dependency. PATCH: a backward-compatible fix with no change of the API.
- bf68799: New entry `/test-inputs`, setup file `/test-inputs/setup` and child module `/test-inputs/child`. They record the files that each test reads at run time and the folders that it lists, also in its Node.js children, as records `test-inputs/1`. A selection of tests can add these files to the import graph. With no `CI_TEST_INPUTS`, they do nothing. PATCH: new entries that change no old export, before 1.0.0.
- Updated dependencies [79fa792]
- Updated dependencies [1a29271]
  - @mark1russell7/rigor-generators@0.2.11

## 0.2.17

### Patch Changes

- f780e83: The entry `/otel` has a probe of the span ends. `capture.spanEnds` records each span that starts, each call of its `end()` and its end in the SDK. `assertSpansEnded(capture)` names each span with no end, which the SDK does not export, and each span that ended more than one time, which the SDK drops with only a diag message. `spanEndFaults` gives the two lists as data, and `createSpanEndProbe` makes a probe for a tracer provider of your own. PATCH: new exports, before 1.0.0.

## 0.2.16

### Patch Changes

- a831692: The reporter of `/test-cpu` gets the option `wallShare`. With it, the reporter compares the wall time of each test that passed with a part of its timeout, for example 0.5. A test needs no CPU record for it, so a test that waits on a child process gets a verdict. The option `wallOut` writes the wall verdicts to a JSONL file, and `fail` also makes the run fail on a test over its limit share. `wallVerdicts` and `wallReport` give the verdicts and the lines with no vitest. PATCH: a new option with a default that keeps the old behavior, before 1.0.0.

## 0.2.15

### Patch Changes

- e90be08: Read each output that grows in chunks. `superviseCases` reads only the new bytes of the progress file at each poll, and a bad line gives a `SyntaxError` with the file, the line, the fault and the start of the line. The deopt count of `eventProbe` reads only the new bytes of the trace. `codeStamp` hashes each data file in chunks, with the same hash as before. The READMEs give the size where each reader fails.

## 0.2.14

### Patch Changes

- 48c3508: The entry `/http` has a connection ledger. `createConnectionLedger` records each TCP connection of a peer: its open and end times on one monotonic clock, the side that ended it, how it ended, and the bytes in each direction. `ledger.end(n)` ends the connection `n` from the peer. The option `ledger` of `startScriptedServer` tracks each connection of the server, and `attach` tracks a raw TCP server. The gates `quietWithin` and `nextEvent` read the stream of events with a time limit, and `connectionsOf` gives the records of a list of events.

## 0.2.13

### Patch Changes

- d3a7095: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.2.12

### Patch Changes

- 51b9b1f: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.2.11

### Patch Changes

- bb224a9: The new entry `/test-cpu` compares the CPU time of each test, times a slow-computer factor, with the timeout of the test. The entry `/test-cpu/setup` is a setup file of vitest. It writes the CPU time of the thread of each test into the meta data of the test.
  
  `TestCpuReporter` prints the tests with the largest share of their timeout, and each test over it. The option `fail` makes the run fail. The option `out` writes a JSONL file. `cpuVerdicts` gives the verdicts on plain records. PATCH: a new entry before 1.0.0.

## 0.2.10

### Patch Changes

- d6254e6: The release train: the ranges of @mark1russell7/files change to a version outside the old range.

## 0.2.9

### Patch Changes

- 2435154: The entry `/rigs` has the gate probe `gateProblems`. It reads the workflows of the repository of a gated rig. It gives a problem for each path of the rig whose change starts no job of its gate. PATCH: a new export before 1.0.0.

## 0.2.8

### Patch Changes

- fb94139: `sharedWordProblems` of the entry `/rigs` compares the words of one dimension in two maps. It gives a problem for each value that the other map does not have. A second map uses it to keep the `env` words of the main map. PATCH: a new feature before 1.0.0.
- 0fdbf00: `@mark1russell7/rigor-generators` is a dependency, not an optional peer. Thus `npx -p @mark1russell7/rigor-testkit rigor-rigs check` starts with no other package. The entry `/behavior` imports it directly.
- Updated dependencies [9077f9d]
  - @mark1russell7/rigor-proxy@0.5.3

## 0.2.7

### Patch Changes

- 05da88f: The entry `/rigs` has a coverage baseline for a gate. `rigBaseline` makes it from a coverage, `checkRigBaseline` gives the problems of a record, and `compareCoverage` gives the pairs that are worse, better, new or lost. `holds` is false for a worse or lost pair, or a new gap.
- 0937a11: `checkRigSource` of the entry `/rigs` checks the rig records of one repository before a change lands. The new bin `rigor-rigs check` does the check in CI.

## 0.2.6

### Patch Changes

- fc10969: Add the entry `/rigs`: the map of the rigs of a test program as data, and its gap query. `traitRules` changes the traits of the values of a space into exact `forbid` rules. `rigCoverage` gives the state of each feasible combination of `t` values: `gated`, `ungated`, `planned` or `gap`. It also gives the combinations that only one gated rig holds, and the problems of the map (`rigProblems`). `rigMatrix` gives the states of two dimensions as a grid. The entry needs `rigor-generators` 0.2.10 or later.
- 8b8cad7: Add `rigPlan` to the entry `/rigs`: few runs of full cells that hold each combination that the rigs of a map hold. Each run names its rig. The option `from` limits the rigs to the gated rigs, the built rigs or all rigs. The option `cost` gives the cost of each run. `rigPlan` needs `rigor-generators` 0.2.10 or later.
- 7d1d06e: Add the rig records of other repositories to the entry `/rigs`. A file of the format `rigor-rig-records/1` holds the rigs of one repository. The field `sources` of a map names these files. `readRigSources` reads them with a given read function, and `joinRigs` adds their rigs to the map and tells the problems of the join.
- Updated dependencies [5bac6ac]
- Updated dependencies [8b8cad7]
- Updated dependencies [b9758a0]
  - @mark1russell7/rigor-generators@0.2.10
  - @mark1russell7/rigor-chaos@0.5.0
  - @mark1russell7/rigor-proxy@0.5.2

## 0.2.5

### Patch Changes

- 9fcd22f: The entry `./model` gets `runModelAsync` and `asyncStep`: model-based tests with steps that wait, for example the calls of a network client. The runner waits for each step, each check and each dispose. `runModel` does not change. PATCH: a new feature before 1.0.0.

## 0.2.4

### Patch Changes

- 638cd7a: Break the import cycle of `child.ts` and `process.ts`. The type `ChildExit` moves to the leaf module `child-exit.ts`. The entry `./child` exports the same name again, so the public API does not change.
