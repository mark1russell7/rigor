---
"@mark1russell7/rigor-testkit": patch
---

New entry `/test-inputs`, setup file `/test-inputs/setup` and child module `/test-inputs/child`. They record the files that each test reads at run time and the folders that it lists, also in its Node.js children, as records `test-inputs/1`. A selection of tests can add these files to the import graph. With no `CI_TEST_INPUTS`, they do nothing. PATCH: new entries that change no old export, before 1.0.0.
