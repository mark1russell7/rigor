---
"@mark1russell7/rigor-testkit": patch
---

`unawaitedProperties` follows a list of functions that a caller gives to a function, for example `await runAll(rows)`. It also follows the rows that `ps.map((p) => ({ run }))` makes, and a pattern of a list, for example `const [first] = rows`. A `describe` of `vitest` or `node:test` waits for its callback, so the check accepts a property there. Before, it reported each of these forms, also when the code waited. PATCH: no change of the public API.
