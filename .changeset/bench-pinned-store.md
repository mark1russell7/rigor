---
"@mark1russell7/rigor-bench": patch
---

The new entry `/pinned` and the new bin `rigor-pinned` keep the input files of a gate in a release of its repository. A gate restores its files from the release and checks each SHA-256, so a mirror that is down does not stop it. `refresh` uploads the missing files, and `refresh --all` also names each mirror that no longer gives the pinned bytes. Reason: a new entry and a new command, compatible with the older versions.
