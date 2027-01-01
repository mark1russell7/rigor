---
"@mark1russell7/rigor-generators": patch
"@mark1russell7/rigor-statistics": patch
"@mark1russell7/rigor-testkit": patch
"@mark1russell7/rigor-bench": patch
---

Each subject of `@mark1russell7/rigor-generators` has its own entry: `/covering`, `/designs`, `/distributions`, `/hash`, `/shrink`, `/probability` and the earlier `/recorded`. The root entry has the seeded random numbers. It still exports each other name, and each of these exports is deprecated. Version 0.4.0 removes them. To move, change only the path of the import: a name is the same value in the two entries. An editor now shows the deprecation. Before, the build dropped that comment also for the recorded tables.

`@mark1russell7/rigor-statistics` is the home of the special functions. It now also exports `logGamma`, `logBeta`, `betaCdf`, `betaShares` and `millsRatio`, next to `normalCdf` and `normalQuantile`. The source stays in the entry `/probability` of `rigor-generators`, because its input families use the same functions. `rigor-testkit` and `rigor-bench` import from the new entries.

PATCH: new exports before 1.0.0. No export goes away, and no value changes.
