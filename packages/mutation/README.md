# @mark1russell7/rigor-mutation

Mutation tests with [Stryker](https://stryker-mutator.io) and Vitest for each package of a repository. A mutation test changes the source a little (a mutant), and starts the tests. A good test fails on the mutant, so it detects the mutant. The score is the percent of the mutants that the tests detect.

This package gives three things:

- The Stryker config of each package, or of each part of a big package, from one lane file.
- The score of each package, with its own gate. A score under the gate fails, and the message names the package.
- A check of the disabled mutants: each `Stryker disable` comment is also in a list, with its reason.

```sh
npm install --save-dev @mark1russell7/rigor-mutation @stryker-mutator/core @stryker-mutator/vitest-runner
```

Use Stryker 10.1.0 or later with Vitest 5. Stryker 10.0 started no test on each mutant with Vitest 5 ([stryker-js#6210](https://github.com/stryker-mutator/stryker-js/issues/6210)). The score then fails, because the tests detect no mutant.

Stryker 10.1 rewrites the `tsconfig.json` of the package in its copy with `parseConfigFileTextToJson`. TypeScript 7 does not have that function, so Stryker stops before the first test. When the folder of the package resolves TypeScript 7 or later, `config` sets `tsconfigFile` to `tsconfig.no-stryker-rewrite.json`. No project has that file, so Stryker does not start the rewrite.

The rewrite changes only a relative `extends` or `references` path. A `tsconfig.json` that extends a package needs no rewrite. To keep the rewrite, set `tsconfigFile` in the lane field `stryker`.

## The lane file

The lane file `mutation.json` is at the root of the repository:

```json
{
  "packages": {
    "collections": {
      "dir": "packages/collections",
      "mutate": ["src/**/*.ts", "!src/**/*.test.ts", "!src/index.ts"],
      "gate": 80,
      "parts": { "impl": ["src/impl/**/*.ts"], "core": ["src/core/**/*.ts"] }
    }
  }
}
```

- `dir` is the folder of the package. Stryker starts in this folder.
- `mutate` has the globs of the files to mutate, from `dir`. A glob with `!` removes the files of the globs before it.
- `gate` is the lowest score in percent that passes. Without a gate, the lane only reports the score.
- `parts` divides a big package. A part has its own globs, and the `!` globs of `mutate` also apply to it. Each file of `mutate` must be in exactly one part.
- A glob with the suffix `:<from>-<to>` gives only those lines of its files, as Stryker reads it. Thus parts can cut one big file: `"a": ["src/module.ts:1-300"]` and `"b": ["src/module.ts:301-600"]`. The ranges of the parts must cover each line of the file one time.
- `vitestConfig` names the Vitest config of the package, from `dir`. Without it, Vitest finds its config.
- `timeoutMS` is the time in milliseconds that the clock adds to the time of the tests for each mutant. The default is 120000. The default of Stryker (5000) is too short on a loaded CI runner.
- `dryRunTimeoutMinutes` is the time in minutes for the run of the tests without mutants. The default is 15.
- `stryker` has more options for the Stryker config of each selection of the package, for example `{ "ignoreStatic": true }`. Its keys replace the keys of the config, but `--concurrency` replaces its `concurrency`. The lane owns `mutate`, `thresholds`, `jsonReporter`, `htmlReporter`, `timeoutMS` and `dryRunTimeoutMinutes`, so `stryker` cannot have them.
- `disables` (at the root of the lane) names the list of the disabled mutants. The default is `mutation-disables.json`.
- `staticLimits` gives the most static runs of each file of the package, from the folder where Stryker starts. The key `*` gives the limit of the other files. `plan-check` reads it.
- `targetMinutes` (at the root of the lane) is the target of the estimate of each selection, in minutes. The default is 100.
- `stopMinutes` (at the root of the lane) is the stop of the estimate of each selection, in minutes. The default is 140. It is not less than `targetMinutes`.
- `planPerClock` (at the root of the lane) is the planned net time of one minute of the clock. The default is 9.8, from a nightly run of Vex.
- `cuts` gives groups of files that the cost maps cut into numbered parts. A group has its globs in `files` and its count of parts in `count`. The globs have no line range.
- `costs` (at the root of the lane) names the file of the cost maps, from the folder of the lane file.

A selection is one Stryker run: a package (`collections`), a part (`collections.impl`) or a numbered part of a group (`collections.base.2`). `rigor-mutation list --runs` gives the selections of a full run: the parts of each package with parts, else the package.

A full run mutates only the files of the parts. Thus a file in no part has no score, and a file in two parts has two scores. `list --runs`, and `config` and `scores` of a part, examine the source files of the package. They fail and name each file that is in no part, in two parts, or in a part but not in `mutate`. For a file in line ranges, they name each gap and each overlap of the ranges, and the lines after the last range. In the example, a file `src/util.ts` is in no part, so the lane fails.

## A run

```sh
pnpm exec rigor-mutation config collections --out reports/stryker.json
cd "$(pnpm exec rigor-mutation dir collections)"
pnpm exec stryker run ../../reports/stryker.json
cd -
pnpm exec rigor-mutation scores collections
```

Each run starts the tests of `dir` only. A test in another folder, for example a test of the repository root, does not detect a mutant of the package. To read such a test, give the package `copies`.

`rigor-mutation scores` reads `<dir>/reports/mutation/mutation.json` and applies the gate. It exits with 1 when a selection fails. With `--summary "$GITHUB_STEP_SUMMARY"`, it adds a table of the scores to the summary of the job. The shared workflow `reusable-mutation.yml` of the template starts these steps on one runner for each selection.

Each score has one of three outcomes: `pass`, `block` or `no read`. A block is a score under its gate. A no read is a score that does not read the tests. Its cause is a missing report, no mutants that count, no detected mutant, or a run that read only some of the tests. A no read is not a pass.

In GitHub Actions (`GITHUB_ACTIONS` is `true`), `scores` writes a warning annotation for each no read, each block and each planned fall. Thus the line is on the check, also when the workflow only reports. The title of a no read gives the count of the no reads and of the selections:

```text
::warning title=Mutation gate%3A no read%2C 1 of 6 selections::collections.maps: the report has no mutants that count: Stryker found no files to mutate, or it did not start
```

A run of mutation tests is long and it uses much memory. Start it in CI, and on a local computer start one part with `--concurrency 2`.

Two options make a run shorter:

- `config --dry-run` gives a config that starts only the tests without mutants. Stryker does not stop at the first failed test. Use it to see if the tests pass under Stryker before a long run.
- `--changed <file>` reads a file with one changed path on each line, from the folder of the lane file. Make the file with `git diff --name-only`. Then `list --runs` gives only the runs with a changed file, and `config` mutates only the changed files of the selection. A changed test file, for example `src/a.test.ts`, selects its source file `src/a.ts` when the selection takes it. `config` fails for a selection with no changed file.

### A run that a time limit stops

The config adds the reporter `rigor-partial` to Stryker. It writes each tested mutant to `partial.jsonl`, next to `mutation.json`, at once.

A time limit can stop Stryker before it writes `mutation.json`. Then `scores` reads `partial.jsonl` and gives a partial score:

```text
lib.rest: 50.00 % (1 of 2, 1 survived), no gate: FAIL: partial: Stryker stopped after 3.0 minutes and tested 2 of 10 mutants. The score of the mutants that ran is 50.00 %. All the mutants need an estimated 11 minutes.
```

A partial score is a no read, because it does not read all the mutants. Its field `partial` gives the costs. Use the estimate to divide the package into parts. The estimate does not count the mutants with an early result, because they take no time.

`scores` reads `partial.jsonl` one line at a time, so the size of the file has no limit. One line can have 67,108,864 characters. A longer line gives a `RangeError`.

The workflow `stryker-stop.yml` checks the reporter in a real run. It stops Stryker on the fixture lane `test/stryker/mutation.json` and examines the partial score.

### The cost plan

After the run of the tests without mutants, Stryker makes a plan of the mutants. The reporter `rigor-partial` writes it to `plan.json`, next to `mutation.json`:

- `files` gives the plan of each file: its mutants, the runs, the static runs, the planned net time and the time limits in milliseconds. `lines` gives the runs, the static runs and the net time of each line.
- `tests` gives the 40 tests of the largest cost. The cost of a test is its time, times the runs that start it.
- `dryRun` gives the run of the tests without mutants: the count of its tests and the sum of their times. A plan before 0.2.6 has no `dryRun`.

Each line of a mutant in `partial.jsonl` also gives its planned net time and its time limit.

`rigor-mutation config <selection> --plan` gives a config that stops Stryker after the plan. Stryker starts no mutant, so the plan costs only the run of the tests.

`rigor-mutation plan-check <selection>...` reads the plan of each selection. It gives the estimate of the clock. It gives a warning when the estimate is over `targetMinutes`, and in GitHub Actions also a warning annotation. The estimate has an error of 28 minutes in the mean, so the target does not fail. These conditions fail a selection:

- The estimate is over `stopMinutes`. Stryker cannot end the selection before the stop, so it cannot give a full score.
- A file has more static runs than its limit in `staticLimits`.

A static run starts each test, so it costs the time of all the tests. Code outside a function gives a static mutant.

```text
vex.kernel: 812 runs, 3 of them static, with a planned net time of 12.4 h. The estimate is 76 minutes of the clock, the target is 100 and the stop is 140.
plan-check: each plan of 1 selections is in its limits
```

`--report <file>` reads the plan of one selection from a file. `--reports <dir>` reads `<dir>/mutation-<selection>/plan.json`. The workflow `stryker-stop.yml` checks the plan in a real run.

### The cut by cost

A group of `cuts` gives the numbered parts `<group>.1` to `<group>.<count>`. A full run reads these parts. The selection `<group>` mutates the full group. A group with the count 1 is one part. For the cover of the files, a group is a part.

```json
{
  "packages": { "vex": { "dir": "packages/core", "mutate": ["src/**/*.ts", "!src/**/*.test.ts"], "cuts": { "base": { "files": ["src/**/*.ts"], "count": 4 } } } },
  "costs": "mutation-costs.json"
}
```

The cut follows the cost maps of the lane:

- The files of a group follow one another in the order of their paths.
- A segment of a file ends on a closing line: a `}` with an indent of 0 to 2 spaces. Its key is the name of its first declaration.
- A cost map gives the planned net time of each segment of a file. A segment spreads its cost over its lines.
- A new segment has the mean cost of a line of its file. A file with no map has the mean cost of a line of its group. With no map, each line has the weight 1.
- A part ends on a closing line or at the end of a file. Thus a mutant of the body of a method stays in one part.
- Of all cuts, the cut has the smallest largest part. Of these cuts, it has the smallest sum of squares.

The cut reads only the files on the disk and the cost maps. Thus each job of a run gets the same parts.

`rigor-mutation costs <run> --reports <dir>` writes the cost maps from the plans of the run `<run>`. It reads `<dir>/mutation-<selection>/plan.json` of each selection. It adds the plan lines of a file over the parts, and a file with no plan line gets a map of 0. The maps of the other files stay. Write the maps again after a large change of a file or of its tests, and commit them.

Each part runs on its own runner, and the speed of the runners differs. In a run of Vex, the same 1191 tests took from 83 s to 149 s. Thus `costs` divides the net time of each part by the speed factor of its runner, and it prints the factors:

- When each plan of a group has a `dryRun` with the same count of tests, the factor uses the dry runs. It is the time of the dry run over the median of the group.
- Otherwise the factor is the median ratio of the time of a shared test to its median time in the group. A shared test takes 200 ms or more (`SPEED_MIN_MS`). At least half of the plans of the group name it, and at least 2 plans.
- A selection alone in its group, or with no shared test, has the factor 1. A factor over 1 is a slow runner.

`rigor-mutation cost-check [<selection>...]` gives the estimate of the clock of each numbered part under the committed maps. A part over `targetMinutes` fails, and so does a group with no map. The check reads no plan, so each commit gives one result. Thus a check of the pull request can hold each part under its target.

`rigor-mutation minutes` gives `target=<minutes>` and `stop=<minutes>` for `GITHUB_OUTPUT`. Thus a workflow can stop Stryker at `stopMinutes` of the lane, and the lane is the one source of the stop.

## The tests of a different package

Stryker reads only the files of the folder of a package. With `copies`, the lane puts other folders of the repository into that folder first. Thus the tests of one package also detect the mutants of a different package.

```json
{
  "packages": {
    "all": {
      "dir": "tools/mutation",
      "mutate": ["work/core/**/*.ts", "!**/*.test.ts"],
      "copies": [
        { "from": "packages/core/src", "to": "work/core" },
        { "from": "packages/compiler/src", "to": "work/compiler" },
        { "from": "packages/compiler/test", "to": "work/test", "tests": false, "imports": { "../src/": "../compiler/" } }
      ]
    }
  }
}
```

- `from` is a folder from the folder of the lane file, and `to` is its copy in `dir`.
- With `"tests": false`, the copy leaves out the test files.
- `imports` changes the start of each relative path in the files of the copy. The longest key that fits a path applies.
- An import by the name of a package reads that package, not its copy. Give the copy an alias in the Vitest config of `dir`.

Each command that reads the files of a package makes the copies first: `config`, `scores`, `load-check`, `disables`, `costs`, `cost-check` and `list --runs`. A command writes only the files that differ. Put the folders of `to` into `.gitignore`. The lane does not change a folder with files that it did not make. The list of the disabled mutants names the file of the repository, not its copy. A changed file of the repository also selects its copy.

## The score

The score counts the detected mutants, out of the mutants that a test covers or that survive. Compile errors, runtime errors and ignored mutants do not count.

A detected mutant has the status `Killed`, or a `Timeout` of the hit limit. Stryker gives the status `Timeout` for two events:

- The hit limit stopped the mutant. The mutant has an endless loop, and its `statusReason` starts with `Hit limit`. The mutant is detected.
- The clock stopped the mutant. The load of the runner can cause this, so the mutant is not detected for certain. It counts as not detected.

The score line gives the count of each kind of time-out. It also gives the score with the clock time-outs counted as detected, as Stryker counts them. The gate does not use that second score.

A selection fails in these conditions:

- The report has no mutants that count. Stryker found no files, or it did not start.
- The report has mutants that count, but the tests detect none. The test runner started no test on the mutants.
- The selection has a gate, and the score is under it.

The gate of a package with parts applies to each part. Each part must have a score at the gate or above it. A part under the gate fails, also when the score of all the parts together is above the gate.

With `"gateOver": "package"`, the gate reads all the parts together. `scores` sums the mutants of the parts of the package, and gives one more line for the package. A part has no gate of its own, but a part that fails for another reason makes the package a no read.

- Give `scores` all the parts in one command, so that the sum reads each part. `--reports <dir>` reads `<dir>/mutation-<selection>/mutation.json` for each selection.
- A read of some of the parts only makes the package a no read, and its line names the missing parts. A run of the changed files is usually report only, so this does not fail it.
- `--alone` gives no line for the package. The job of one part uses it, and the part then fails only for a no read.

## The tests that a run read

A score is a read of the tests only when the run read all of them. A run that read half of the tests gives a score with no meaning. Two options of `scores` find such a run. They need the field `testFiles` of the report, which the Vitest runner gives.

- Each score line gives the count of the tests of the run. `--last <file>` compares it with the last good count of the selection in the file. A fall of more than `maxTestFall` percent fails, also above the gate. The default of `maxTestFall` is 20. `--write-last <file>` writes the counts of the selections that pass.
- `--test-files` compares the test files that the run starts with the test files of the report. A test file that the run starts and that the report does not read fails.
  - The Vitest runner of Stryker starts the test files that load a file of the selection, directly or through other files. So a part does not start the test files of the other parts.
  - The check reads the relative imports of the package, and not its type imports. With `vitest.related` false in the field `stryker`, it expects each test file.
  - The check expects only test files that match the Vitest config of the lane. The Vitest of the package resolves the config, with its `include`, its `exclude` and its `root`. The `root` can be a folder below `dir`.
  - A line of the output gives the count of the test files that the config leaves out.
  - When the check cannot read the config, it expects the test files that the config leaves out too. The reason of the fault then tells this.
- With no `--alone`, `--test-files` also examines each package whose selections the command names in full. This is the gate job, which reads all the parts.
  - A test file that matches the Vitest config and that no report reads fails, unless `notRead` gives its reason. One part does not show such a file, because a part starts only its related test files.
  - An entry of `notRead` fails when its file is not on the disk, or when a report reads it.
  - The fault fails the score of the package with `"gateOver": "package"`. Else it fails each selection of the package.

The lane states each exception with its reason:

```json
{
  "plannedFalls": { "collections.impl": "the tests of the old map moved to the package maps" },
  "packages": {
    "collections": { "dir": "packages/collections", "mutate": ["src/**/*.ts"], "notRead": { "bench/hash.test.ts": "a bench, CI starts it in its own job" } }
  }
}
```

Remove a planned fall after the next good count.

## The load check

Stryker copies the folder of the package and starts the tests in the copy. A relative path that leaves the folder then finds no file. A test file that does not load gives no failed test. Thus each mutant that only that file detects survives, with no error.

`rigor-mutation load-check` examines the files that the run loads. These are the test files, the config files of Vitest and Vite, and each file that they load. It fails and names the file, the line and the path of each relative path that leaves the folder. In a config file, it examines each relative path string, for example a setup file. Start it before Stryker. To correct a path, import the file from its package, or move it into the folder.

```text
packages/compiler/src/module-sheet.test.ts:12: "../../testkit/src/fc-timeout.ts" leaves the folder packages/compiler.
```

The check does not read comments, type imports and paths with a template expression.

### A run in place

A package can need a file outside its folder, for example a Vitest config that imports a shared config. Then set `inPlace` of Stryker in the lane:

```json
{ "stryker": { "inPlace": true } }
```

Stryker then makes no copy. It changes the files in the folder of the package, and puts them back at the end. Thus `load-check` permits a relative path that leaves the folder, and `--collect` starts Vitest in the folder itself.

**A run in place that stops early leaves mutated files.** Start it only in a checkout with no changes. After a stop, restore the files with `git checkout -- <dir>`.

A stopped run also leaves its setup file `stryker-setup-<n>.js` in the folder. That file has a disable comment of its own. It is not a file of the repository, so each command leaves it out and names it on stderr. Remove the file. The commands also leave out the folder of `tempDirName`.

### The collect

With `--collect`, the Vitest of each package also loads each test file, as Stryker does. The check copies the folder of the package to `.stryker-tmp/load-check-*` in that folder, and links its `node_modules`. Stryker makes its sandbox in the same form. The copy takes only the files that Stryker copies. The ignore rules of Stryker 10 and the `ignorePatterns` of the `stryker` field of the lane leave out the other files. The collect of Vitest starts in the copy, in a new process, with `staticParse: false`. Then each file starts, so the check finds a missing package, also through a helper. A path that finds a file only in the folder of the package fails in the copy too. Then for each selection of the package, Vitest gives the test files that its related mode starts for the mutated files. These are faults:

- a test file that does not load,
- a test file that holds no test,
- an error outside a test file,
- a package with no test file,
- a test file of the Vitest config that no selection starts, and that `notRead` does not name,
- an entry of `notRead` for a file that is not on the disk, or that a selection starts,
- a dynamic import with a computed path in a file that the run loads, unless `computedImports` of the package names the file with a reason,
- under Vitest 5, a setup file that loads a mutated file, unless `mutatedSetups` of the package names the file with a reason,
- a Vitest config or project with `isolate: false`, unless `coverageAnalysis` in the field `stryker` is `all` or `off`.

`scores --test-files` and `load-check --collect` read one list of test files. These files match the Vitest config of the package, with the options of the Vitest runner of Stryker. The run starts no test file that the config leaves out, thus such a file is not a fault. The output gives the count of these files.

With `isolate: false`, the test files share a worker, and a module loads one time for all of them. The coverage of each test then misses most mutants. In one measured package, 57 of 67 mutants read `NoCoverage` with shared workers, and 13 of 66 with isolated files.

The related mode does not follow a computed import. A test file that reaches the mutated files only through this import thus starts in no selection, and each mutant that it detects survives.

```json
{ "computedImports": { "src/load-all.test.ts": "it imports each module of src/ops, and ops.test.ts tests each module" } }
```

The related mode of Vitest 5 also follows the imports of the setup files. When a setup file loads a mutated file, each test file starts for that file. Each mutant then costs a run of all the tests, and the check of the test files cannot fail. To correct this, load a copy of the file that no selection mutates. The check follows relative paths only.

The check reads the output of Vitest as a stream and keeps its last 65,536 characters for the reason. The size of the output does not stop the check. The list of the test files comes in one JSON file, which the check reads as one text. A text in Node.js has a limit of 536,870,888 characters.

When the system stops the process of the check with the exit code 137, the reason names the memory. A stop at a time limit of the check has a text of its own.

On a fault, the check fails with a line that starts with `No read`. A score of that package is not a reading.

`--runner <file>` writes the version and the path of the Vitest of each package to the file, as JSON. Each package uses the Vitest that its folder resolves.

```text
rigor-mutation load-check --collect --runner reports/runner.json
```

## A suite on `node:test`

Stryker starts the tests with Vitest. A test file on `node:test` holds no test for Vitest, so it detects no mutant. The entry `@mark1russell7/rigor-mutation/node-test` is a stand-in of `node:test` on Vitest. An alias in the Vitest config of the lane gives it to the test files, and the files do not change:

```ts
// vitest.mutation.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "node:test": "@mark1russell7/rigor-mutation/node-test" } },
  test: { include: ["src/**/*.test.ts"] },
});
```

Vitest differs from `node:test` in some rules, and there the stand-in follows `node:test`:

- `t.skip()` marks the test, and the function goes on. An error after the mark does not fail the test.
- A hook can give a value. Vitest calls a function that a hook gives, and `node:test` does not.
- `t.test` runs a subtest as a part of its test. A failed subtest fails the test at its end, and the next subtest runs.
- `t.after`, `t.beforeEach`, `t.afterEach` and `t.mock` apply to one test. The end of the test puts back what `t.mock` replaced.
- A test or a hook with a second parameter ends at the call of `done`.

These rules stay different:

- A test with the option `todo` does not run.
- A test with no `timeout` has the time limit of the Vitest config. In `node:test` it has none.
- The exports `run`, `snapshot` and `assert` are not in the stand-in, and nor is `t.assert`.

One test file runs on the two runners in the tests of this package, and each test has the same outcome. The workflow `stryker-stop.yml` also gives a score to a mutated file that only a test on `node:test` reads.

## The disabled mutants

A comment `// Stryker disable next-line <Mutator>: <reason>` disables a mutant that is equivalent. The disable raises the score, so each one is also in the list, with its reason. `rigor-mutation disables` compares the comments of the sources of each package with the list. It fails when they are not the same, or when a comment has no reason. After you add or remove a disable, start `rigor-mutation disables --write` and examine the diff of the list.

## The API

```ts
import { parseLane, select, strykerConfig, parseReport, scoreReport, formatScore } from "@mark1russell7/rigor-mutation";

const lane = parseLane(JSON.parse(laneText));
const selection = select(lane, "collections.impl");
const config = strykerConfig(selection, { concurrency: 2 });
const score = scoreReport(parseReport(JSON.parse(reportText)), selection);
console.log(formatScore(score)); // collections.impl: 91.20 % (456 of 500, 44 survived), gate 80 %: pass
```

The package also exports `selectionNames`, `runSelections`, `packageRuns`, `summaryMarkdown`, `findDisables`, `compareDisables`, `leavingPaths`, `relatedTestFiles`, `isConfigFile`, `testCount`, `testFall`, `unreadTestFiles`, `failScore`, `parsePartial`, `readPartial` and `runCli`. `runCli` gives a promise of the exit code. `readPartial` takes the lines of a partial file from `textLines`. The cut by cost has the exports `cutByCost`, `costMapOf`, `segmentsOf`, `lineWeights`, `weightedFiles`, `plannedMs` and `parseCostMaps`.
