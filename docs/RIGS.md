# The map of the rigs

The file `rigs.json` is the map of the rigs of the test program. A rig is one tool or suite that runs checks in some cells of a space. The entry `@mark1russell7/rigor-testkit/rigs` reads the map and gives its gap query.

## The space

The space has four dimensions:

- `env`: the environment of a check, from one process (`process`) to real hardware (`hardware`). The values follow the layers E0 to E6 of harness.
- `fault`: the fault that the check injects.
- `layer`: the layer where the fault operates.
- `load`: the load during the check. `idle` is no load other than the check. `constant`, `ramp` and `spike` are the load profiles of `rigor-chaos`. A profile of steps counts as `ramp`.

The traits of the values remove the cells that cannot exist. For example, `partition` needs `netns`, and the environment `process` does not give it.

## The states

The gap query gives one state to each pair of values that a cell can hold:

- `gated`: a built rig with a gate holds the pair.
- `ungated`: only built rigs with no gate hold the pair.
- `planned`: only planned rigs hold the pair.
- `gap`: no rig holds the pair.

## The run plan

`rigPlan` gives few runs of full cells that hold each pair that the rigs hold. Each run names its cell and its rig. A cell runs on a gated rig first, then on a built rig, then on a planned rig. The option `from` limits the rigs:

- `gated`: the gated rigs only.
- `built`: each built rig. This is the default.
- `all`: each rig. This plan tells which cells a planned rig must run first.

A plan cannot hold a gap. The pick is `coveringSubset` of `rigor-generators`.

## The sources

Each repository is the one home of its rigs. A repository keeps the records of its rigs in a file next to their code, for example `docs/rigs.json`:

```json
{ "format": "rigor-rig-records/1", "rigs": [{ "id": "capacity.lab", "state": "built", "gated": true, "cells": [] }] }
```

The field `sources` of the map names each file as a repository and a path. `joinRigs` adds the rigs of each file to the map, with the repository of the file. These are problems of the join:

- A source gives no file, or a file with a wrong format.
- A rig of a file names a different repository.
- The map has a rig of a repository that is a source.

The workflow `rig-map.yml` joins the map and its sources each day and on a change of the map. A problem fails the run.

Each source repository also checks its own file on each change of it, with the bin `rigor-rigs` of testkit. The check uses the map and the other sources from their main branches, and the local file in place of the file on main. A problem of the local file fails the check. A change that makes a pair worse, loses a pair or adds a gap also fails it. A problem of another source does not fail it.

## The report

```sh
node scripts/rig-map.ts --out rig-map.json
node scripts/rig-map.ts --local .. --out rig-map.json
```

The script reads the sources from GitHub with `gh api`. With `--local`, it reads them from the checkouts next to this repository.

The report has the counts, the gaps, the pairs that only one gated rig holds, five matrices for a heat map, and the three run plans. The test `packages/testkit/src/rig-catalog.test.ts` keeps the map free of problems.

## The gate probe

A rig with `gated: true` claims that a break of its cells fails a check. The function `gateProblems` of testkit examines the claim. It reads the workflows of the repository of the rig, and gives a problem for each of these:

- The rig names no workflow of its gate. Write each workflow as `ci:<file>` in `runs`.
- A named workflow is not in `.github/workflows` of the repository.
- The rig has no `path`.
- A pull request that changes a path of the rig starts no job of a named workflow.

The probe follows the rules of GitHub and of the template:

- The filter `paths` and `paths-ignore` of the pull request event.
- The inputs `paths` and `paths-ignore` of the action `changes`.
- A call of a local workflow, for example a file `pull-request.yml` that calls `lab.yml`.
- The condition of each job, with `mayRun` of `@mark1russell7/conventions`.

The probe tries the path of the rig and a file `index.ts` in it. The script `rig-map.ts` starts the probe on each gated rig, so a problem fails the workflow `rig-map.yml`.

The probe cannot see which cells a gate job starts. Write a gate that starts only a part of the cells of a rig as two rigs. One rig is gated and has the cells of the gate. The other rig has no gate and has the other cells.

## The baseline

The file `docs/rig-baseline.json` holds the state of each pair at one time. The workflow `rig-map.yml` compares the coverage with it. These changes fail the run:

- A pair is worse than in the baseline, for example `gated` to `ungated`.
- The space lost a pair: a value or a rule went away.
- A new value gives a new pair with the state `gap`.

A pair that is better passes. The summary of the run tells the gain. To accept a change or to keep a gain, write the baseline again and commit it with the change:

```sh
node scripts/rig-map.ts --baseline docs/rig-baseline.json --update
```

The daily run reads the sources from their main branches. Thus a change in another repository can fail the daily run of this repository.

## A second map

A repository can keep a second map with its own dimensions. For example, `mark1russell7/wirelab` keeps `docs/probe-map.json`: the bug class by the environment. The repository keeps the baseline and the test of its map.

A second map shares the words of `env` with the main map. Each value of `env` in the second map must be a value of `env` in `docs/rigs.json`. `sharedWordProblems` of testkit gives a problem for each other value.

```sh
node scripts/rig-map.ts --map mark1russell7/wirelab:docs/probe-map.json
```

With `--map`, the script reads the second map from GitHub, or from the checkouts of `--local`. The report has a matrix only for the pairs of dimensions that the map has. A value of `env` that the main map does not have is a problem, and it fails the run. The workflow `rig-map.yml` reports the probe map of wirelab in the summary of each run. It has no baseline of that map.

## A change of the map

- Add a rig to the file of its repository when the repository gets a new rig. Give each cell set a value list for each dimension.
- Add the file of a new repository to `sources`.
- Set `gated` to `true` only when a pull request of the repository starts the rig and a break fails a check.
- Write a rig that runs only a part of its cells as two rigs: one `built`, one `planned`.
- Update the baseline in the same pull request as a change that adds a value or removes a rig.
