# The other readers of bench options

`benchOptions` and `reportReads` of `@mark1russell7/rigor-bench` replace the local copies in the bench programs. This table has each place
with a local reader of the command line, and the step for it. The two functions are on npm since 0.5.11.
The versions are those of 2027-01-01.

| Repository | Programs | Step |
| --- | --- | --- |
| `mark1russell7/rigor` | the bench scripts, `calibration` and `selection-replay` in `scripts` | They use `benchOptions`. |
| `mark1russell7/rigor` | `recorded-tables` and `stamp-os` in `scripts` | No change. They take words and no option. |
| `mark1russell7/algebra` | the seven bench packages | The patch `bench-options.algebra.patch`. |
| `mark1russell7/algebra` | `predicate-census` | No change. It counts the inputs of a dump and measures no time. |
| `metrograph-labs/layout-contract` | `bench-text`, `stability`, `stratum-replay` | The patch `bench-options.layout-contract.patch`. |
| `metrograph-labs/layout-contract` | the scripts with `parseCliOptions` | No change at this time. That reader is strict, and it has options with an optional value. |
| `metrograph-labs/layout-contract` | `weekly-data` | No change. It writes the data of a site. The planned home of command-line arguments covers it. |
| `metrograph-labs/alerts` | the measures in `testkit` | No change at this time. The package has rigor-bench 0.3, so a raise with breaking changes comes first. |
| `metrograph-labs/alerts` | the measures of the sources, the rates and the runtime | No change. They read feeds and logs, and their packages do not have rigor-bench. |
| `metrograph-labs/systems` | the targets and the clients of the labs | No change. They are programs under test in container images with no rigor-bench. |
| `metrograph-labs/systems` | `held`, `kind`, `limiter`, `recovery` | No change at this time. They write the data of a site, and the package has rigor-bench 0.2. |
| `mark1russell7/wirelab` | `measures`, `sweep`, `transports` | No change. They read public services and measure no time. The repository does not have rigor-bench. |
| `mark1russell7/template` | the tools for releases, audits and workflows | No change. They are command-line tools. The planned home of command-line arguments covers them. |
| `mark1russell7/geo` | `bench` and `arm` of the package `bench` | The patch `bench-options.geo.patch`. |
| `metrograph-labs/highways` | `screen-verdict` | The patch `bench-options.highways.patch`. |
| `metrograph-labs/highways` | `flip` | No change. It uses `parseArgs` of Node.js in the strict mode. |
| `metrograph-labs/highways` | the 41 other programs in `packages/core/scripts` with a local `opt` or `option` | Request: each of them uses `benchOptions`. Start with `bench`, `bench-join`, `heap`, `profile` and `portfolio-time`, because they measure time or memory. |
| `metrograph-labs/ireko` | `bench`, `arm`, `modules-bench` and `modules-arm` of the package `bench` | The patch `bench-options.ireko.patch`. |
| `metrograph-labs/vex` | `module-cost-child` | No change. Its parent gives it each flag. |
| `metrograph-labs/packing` | `main`, `halving` and the 36 other programs in `packages/packing/bench` that read a flag | No change at this time. The package has rigor-bench 0.3, so a raise with breaking changes comes first. |
| `metrograph-labs/capacity` | the programs of the package `lab` | No change. They use `parseArgs` of Node.js in the strict mode. |
| `metrograph-labs/capacity` | `start-measure` of the package `lab` | No change. It reads two flags of the command of a child, not its own command line. |
| `metrograph-labs/canon` | `rungs-main` | No change. It uses `parseArgs` of Node.js in the strict mode. |
| `metrograph-labs/canon` | `close-rate-main`, `ledger-main` and `runs-main` of the package `gates` | No change. They read records and measure no time. The planned home of command-line arguments covers them. |
| `mark1russell7/crawler` | `eval-data`, `eval-b-data` and `search-figure` | No change. They write the data of a site. The planned home of command-line arguments covers them. |
| `mark1russell7/text` | `growth-gate` | No change. It uses `parseArgs` of Node.js in the strict mode. |
| `mark1russell7/otel-ts` | `memory-child`, `cpu-child` and `heap-probe-child` | No change. Their parents give them each flag. |
| `mark1russell7/system-stack` | `child` of `stack-endurance` | No change. Its parent gives it one flag, `--case`, and the package has rigor-bench 0.3. |
