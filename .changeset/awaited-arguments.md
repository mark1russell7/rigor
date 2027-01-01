---
"@mark1russell7/rigor-testkit": patch
---

`unawaitedProperties` follows a list of functions that a caller gives to a function, for example `await runAll(rows)`, and one row, for example `await runOne(row)`. It also follows the rows that `ps.map((p) => ({ run }))` makes, and a pattern of a list, for example `const [first, ...others] = rows`. A row of `it.each` that is a list gives each element to its own parameter. A `describe` of `vitest` or `node:test` waits for its callback, so the check accepts a property there. Before, it reported each of these forms, also when the code waited. PATCH: no change of the public API.
