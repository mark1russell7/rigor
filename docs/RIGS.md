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

## The report

```sh
node scripts/rig-map.ts --out rig-map.json
```

The report has the counts, the gaps, the pairs that only one gated rig holds, five matrices for a heat map, and the three run plans. The test `packages/testkit/src/rig-catalog.test.ts` keeps the map free of problems.

## A change of the map

- Add a rig when a repository gets a new rig. Give each cell set a value list for each dimension.
- Set `gated` to `true` only when a pull request of the repository starts the rig and a break fails a check.
- Write a rig that runs only a part of its cells as two rigs: one `built`, one `planned`.
