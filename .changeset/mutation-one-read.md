---
"@mark1russell7/rigor-mutation": patch
---

`scores --test-files` reads each folder one time for all the packages of a lane that share it. Before, each package read the files of its folder again. The findings are the same. In one measure of a lane of 31 packages over one folder of 5,563 files, the gate made 5,696 reads, not 167,023.
