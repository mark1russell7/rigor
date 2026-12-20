# @mark1russell7/rigor-testkit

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
