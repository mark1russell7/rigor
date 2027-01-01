---
"@mark1russell7/rigor-testkit": patch
---

`unawaitedProperties` follows a function in a list, for example `for (const row of rows) await row.run()` and `Promise.all(rows.map(async (row) => row.run()))`. Before, it reported each such function, also when the code waited for it. It reports a lost promise at the call of the function. PATCH: no change of the public API.
