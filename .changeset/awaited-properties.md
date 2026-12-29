---
"@mark1russell7/rigor-testkit": patch
---

The new entry `/awaits` finds each property test whose promise no code waits for. With `fast-check` 5, such a test passes with no check. `unawaitedProperties` reads the files of a folder and gives the file and the line of each place, and `unawaitedPropertiesOf` does the same for sources in memory. PATCH: new exports before 1.0.0.
