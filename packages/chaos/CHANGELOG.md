# @mark1russell7/rigor-chaos

## 0.5.5

### Patch Changes

- Updated dependencies [43be5d7]
- Updated dependencies [43be5d7]
  - @mark1russell7/rigor-generators@0.3.0
  - @mark1russell7/rigor-statistics@0.2.53

## 0.5.4

### Patch Changes

- d12aee1: `transactionVerdict` tells if a history of transactions is strictly serializable, and `parseTransactions` reads such a history from lines of JSON. It refuses a write skew, a lost update, a dirty read and a long fork, which a check of each key apart cannot see. The README gives the cost of both checks as a law of the length and of the count of clients, with the knee. PATCH: new exports before 1.0.0.

## 0.5.3

### Patch Changes

- 5284e81: New exports `parseHistory` and `historyVerdict`: the check of a history of a key-value store for linearizability, with a register for each key. The history is one line of JSON for each operation. The new export `linearizable` is the same search for each object with a sequential law.

## 0.5.2

### Patch Changes

- 815c85b: The README gives the bytes of a bundle with one import, for a build with one file and for this build. The level is PATCH: only the docs and the tests change.
- Updated dependencies [815c85b]
- Updated dependencies [815c85b]
  - @mark1russell7/rigor-generators@0.2.13

## 0.5.1

### Patch Changes

- 711a290: Each field of a result has a doc comment. A tool that reads the types can show this text. The values and the types do not
  change.
- Updated dependencies [711a290]
  - @mark1russell7/rigor-generators@0.2.12
  - @mark1russell7/rigor-statistics@0.2.47

## 0.5.0

### Minor Changes

- b9758a0: A disk fault is now a union of one type for each kind, with the fields of the kind. The family has four new kinds: `torn-write`, `fsync-error`, `full` and `slow`. `DISK_STOP_KINDS` names the kinds that stop the process.

### Patch Changes

- Updated dependencies [5bac6ac]
- Updated dependencies [8b8cad7]
  - @mark1russell7/rigor-generators@0.2.10
