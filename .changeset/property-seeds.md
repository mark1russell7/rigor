---
"@mark1russell7/rigor-testkit": patch
---

The new entry `@mark1russell7/rigor-testkit/property-seeds` gives new seeds to property tests. `withRunSeed` gives an `fc.assert` that draws new values for each run seed, also when the test fixes its seed. The error of a failure names the run seed and the seed of the property. List the entry `/property-seeds/setup` in `setupFiles` of vitest, and set the variable `RIGOR_PROPERTY_SEED` in a weekly run. With no variable, the setup file changes nothing.
