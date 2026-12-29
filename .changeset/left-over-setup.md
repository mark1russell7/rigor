---
"@mark1russell7/rigor-mutation": patch
---

A stopped run of Stryker in place leaves its setup file `stryker-setup-<n>.js` in the folder of the package. Each command that reads the files of a package now leaves that file out and names it on stderr, so `disables` counts only the comments of the repository. The commands also leave out the folder of `tempDirName`. PATCH: a fix with no change of the API.
