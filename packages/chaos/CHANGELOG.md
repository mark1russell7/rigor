# @mark1russell7/rigor-chaos

## 0.5.0

### Minor Changes

- b9758a0: A disk fault is now a union of one type for each kind, with the fields of the kind. The family has four new kinds: `torn-write`, `fsync-error`, `full` and `slow`. `DISK_STOP_KINDS` names the kinds that stop the process.

### Patch Changes

- Updated dependencies [5bac6ac]
- Updated dependencies [8b8cad7]
  - @mark1russell7/rigor-generators@0.2.10
