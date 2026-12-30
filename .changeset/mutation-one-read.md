---
"@mark1russell7/rigor-mutation": patch
---

`scores --test-files` reads each folder one time for all the packages of a lane that share it. Before, each package read the files of its folder again. A gate of 31 packages over one folder of 5,563 files reads 5,696 files, not 167,023. The findings are the same.
