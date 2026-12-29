---
"@mark1russell7/rigor-mutation": patch
---

`scores --test-files` reads each file of a package one time and finds the test files of a selection with one walk back from its files. Before, each selection read all the files again, and each test file parsed the imports of all the files that it reaches again. The findings are the same.
