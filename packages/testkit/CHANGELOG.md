# @mark1russell7/rigor-testkit

## 0.2.4

### Patch Changes

- 638cd7a: Break the import cycle of `child.ts` and `process.ts`. The type `ChildExit` moves to the leaf module `child-exit.ts`. The entry `./child` exports the same name again, so the public API does not change.
