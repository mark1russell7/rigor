---
"@mark1russell7/rigor-mutation": patch
---

The level is PATCH: two bug fixes, and the API stays the same.

- `load-check --collect` reads the same list of test files as `scores --test-files`. A test file that the Vitest config of the package leaves out is no longer a fault. Before, a folder with two lanes, each with its own config, failed for the test files of the other lane, unless `notRead` named each one.
- The collect also uses the `root` of the Vitest config, and the options `configFile` and `dir` of the field `stryker`. Before, it used the folder of the package as the root, so it found no test file for some configs.
- When the system stops the process of a check with the exit code 137, the reason names the memory. Before, the text was `exited with null`.
