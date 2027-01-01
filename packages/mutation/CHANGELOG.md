# @mark1russell7/rigor-mutation

## 0.4.13

### Patch Changes

- b305cb5: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.4.12

### Patch Changes

- 4d6c119: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.4.11

### Patch Changes

- 43be5d7: The level is PATCH: two bug fixes, and the API stays the same.
  
  - `load-check --collect` reads the same list of test files as `scores --test-files`. A test file that the Vitest config of the package leaves out is no longer a fault. Before, a folder with two lanes, each with its own config, failed for the test files of the other lane, unless `notRead` named each one.
  - The collect also uses the `root` of the Vitest config, and the options `configFile` and `dir` of the field `stryker`. Before, it used the folder of the package as the root, so it found no test file for some configs.
  - When the system stops the process of a check with the exit code 137, the reason names the memory. Before, the text was `exited with null`.
- Updated dependencies [43be5d7]
  - @mark1russell7/rigor-statistics@0.2.53

## 0.4.10

### Patch Changes

- 82b7f23: `scores --test-files` reads each folder one time for all the packages of a lane that share it. Before, each package read the files of its folder again. The findings are the same. In one measure of a lane of 31 packages over one folder of 5,563 files, the gate made 5,696 reads, not 167,023.

## 0.4.9

### Patch Changes

- 74c9bf8: `scores --test-files` reads each file of a package one time and finds the test files of a selection with one walk back from its files. Before, each selection read all the files again, and each test file parsed the imports of all the files that it reaches again. The findings are the same.

## 0.4.8

### Patch Changes

- 665190d: A stopped run of Stryker in place leaves its setup file `stryker-setup-<n>.js` in the folder of the package. Each command that reads the files of a package now leaves that file out and names it on stderr, so `disables` counts only the comments of the repository. The commands and the copies also leave out the folder of `tempDirName`, and `config` gives the left-over file a `!` glob. PATCH: a fix, and a new optional field `stryker` of `CopiesOf` before 1.0.0.

## 0.4.7

### Patch Changes

- fa8dc36: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.4.6

### Patch Changes

- b643655: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.4.5

### Patch Changes

- 1791ce8: New entry `/node-test`: a stand-in of `node:test` on Vitest. With an alias in the Vitest config of a lane, Stryker gives a score to a suite on `node:test`, and the test files do not change.

## 0.4.4

### Patch Changes

- 5457322: `load-check` reads `stryker.inPlace` of the lane. For a run in place it permits a relative path that leaves the folder, and `--collect` starts in the folder itself. `--collect` also fails a Vitest config or project with `isolate: false`, because the coverage of each test is then not complete. The lane check refuses an `inPlace` that is not a boolean. The new functions are `runsInPlace` and `sharedWorkerFaults`. PATCH: a compatible feature before 1.0.0.
- Updated dependencies [5457322]
- Updated dependencies [5457322]
  - @mark1russell7/rigor-statistics@0.2.49

## 0.4.3

### Patch Changes

- ea13d85: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.4.2

### Patch Changes

- efb988a: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.4.1

### Patch Changes

- 6556c10: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.4.0

### Minor Changes

- dfb79a0: A package of the lane can have `copies`: folders of the repository that the lane puts into the folder of the package before a run. The tests of one package thus detect the mutants of a different package. `load-check --collect` also fails for a setup file that loads a mutated file under Vitest 5, unless `mutatedSetups` gives its reason. MINOR: the new fault can fail a lane that passed before.

## 0.3.1

### Patch Changes

- f5cae2e: The package comes from a build with newer versions of the build tools. Its API does not change.

## 0.3.0

### Minor Changes

- 79fa792: `scores` reads `partial.jsonl` one line at a time. `load-check --collect` reads the output of Vitest as a stream, so an output of more than 64 MiB does not stop it. `readPartial` is a new export. **Breaking:** `runCli` gives a promise of the exit code. MINOR: a breaking change of the public API before 1.0.0.

### Patch Changes

- 1563195: `scores --test-files` expects only the test files that match the Vitest config of the lane. The Vitest of the package resolves the config, with its `include`, its `exclude` and its `root`. Before, a lane with an `include` list failed for each related test file that the list leaves out. A test file that matches the config and that the report does not read still fails. When the check cannot read the config, it expects each related test file as before, and the reason tells it. PATCH: a bug fix.
- 7be8529: The release train: the ranges of @mark1russell7/text change to a version outside the old range.
- Updated dependencies [c5cc743]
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

## 0.2.34

### Patch Changes

- c9cf238: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.2.33

### Patch Changes

- 769927c: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.2.32

### Patch Changes

- eaf9370: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.2.31

### Patch Changes

- 83023dd: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.2.30

### Patch Changes

- 5617ea4: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.2.29

### Patch Changes

- d3a7095: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.2.28

### Patch Changes

- 51b9b1f: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.2.27

### Patch Changes

- f07c56f: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.2.26

### Patch Changes

- 5747b3c: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.2.25

### Patch Changes

- e156d84: The release train: the ranges of @mark1russell7/text change to a version outside the old range.
- 26f9982: The release train: the ranges of @mark1russell7/text change to a version outside the old range.
