# @mark1russell7/rigor-testkit

## 0.2.5

### Patch Changes

- 9fcd22f: The entry `./model` gets `runModelAsync` and `asyncStep`: model-based tests with steps that wait, for example the calls of a network client. The runner waits for each step, each check and each dispose. `runModel` does not change. PATCH: a new feature before 1.0.0.

## 0.2.4

### Patch Changes

- 638cd7a: Break the import cycle of `child.ts` and `process.ts`. The type `ChildExit` moves to the leaf module `child-exit.ts`. The entry `./child` exports the same name again, so the public API does not change.
