---
"@mark1russell7/rigor-mutation": patch
---

A stopped run of Stryker in place leaves its setup file `stryker-setup-<n>.js` in the folder of the package. Each command that reads the files of a package now leaves that file out and names it on stderr, so `disables` counts only the comments of the repository. The commands and the copies also leave out the folder of `tempDirName`, and `config` gives the left-over file a `!` glob. PATCH: a fix, and a new optional field `stryker` of `CopiesOf` before 1.0.0.
